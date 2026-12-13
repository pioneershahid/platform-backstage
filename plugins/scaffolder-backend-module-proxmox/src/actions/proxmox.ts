import { createTemplateAction } from '@backstage/plugin-scaffolder-node';
import { Config } from '@backstage/config';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// ---------------------------------------------------------------------------
// Settings (app-config.yaml -> proxmox:)
// ---------------------------------------------------------------------------

interface ProxmoxSettings {
  baseUrl: string;
  tokenId: string;
  tokenSecret: string;
  insecure: boolean;
  defaultNode: string;
  defaultLxcTemplate: string;
  tofuBinary: string;
  stateDir: string;
}

function readSettings(config: Config): ProxmoxSettings {
  const c = config.getConfig('proxmox');
  return {
    baseUrl: c.getString('baseUrl').replace(/\/$/, ''),
    tokenId: c.getString('tokenId'),
    tokenSecret: c.getString('tokenSecret'),
    insecure: c.getOptionalBoolean('insecure') ?? false,
    defaultNode: c.getOptionalString('defaultNode') ?? 'pve',
    defaultLxcTemplate:
      c.getOptionalString('defaultLxcTemplate') ??
      'local:vztmpl/debian-13-standard_13.6-1_amd64.tar.zst',
    tofuBinary: c.getOptionalString('tofuBinary') ?? 'tofu',
    stateDir: c.getOptionalString('stateDir') ?? '/var/lib/backstage/proxmox',
  };
}

// ---------------------------------------------------------------------------
// OpenTofu modules. All user input goes through vars.auto.tfvars.json, never
// string-interpolated into HCL, so template input cannot inject HCL.
// Endpoint + token come from PROXMOX_VE_* env vars (read by bpg/proxmox).
// ---------------------------------------------------------------------------

const HCL_HEADER = `
terraform {
  required_providers {
    proxmox = {
      source  = "bpg/proxmox"
      version = ">= 0.60.0"
    }
  }
}

provider "proxmox" {}
`;

const LXC_HCL = `${HCL_HEADER}
variable "name" {
  type = string
}
variable "node" {
  type = string
}
variable "vm_id" {
  type    = number
  default = null
}
variable "description" {
  type    = string
  default = ""
}
variable "tags" {
  type    = list(string)
  default = []
}
variable "cores" {
  type = number
}
variable "memory_mb" {
  type = number
}
variable "disk_gb" {
  type = number
}
variable "datastore" {
  type = string
}
variable "bridge" {
  type = string
}
variable "template_file_id" {
  type = string
}
variable "os_type" {
  type    = string
  default = "debian"
}
variable "ssh_public_key" {
  type    = string
  default = ""
}

resource "proxmox_virtual_environment_container" "this" {
  node_name    = var.node
  vm_id        = var.vm_id
  description  = var.description
  tags         = var.tags
  unprivileged = true
  started      = true

  features {
    nesting = true
  }

  initialization {
    hostname = var.name

    ip_config {
      ipv4 {
        address = "dhcp"
      }
    }

    dynamic "user_account" {
      for_each = var.ssh_public_key == "" ? [] : [1]
      content {
        keys = [var.ssh_public_key]
      }
    }
  }

  network_interface {
    name   = "veth0"
    bridge = var.bridge
  }

  operating_system {
    template_file_id = var.template_file_id
    type             = var.os_type
  }

  cpu {
    cores = var.cores
  }

  memory {
    dedicated = var.memory_mb
  }

  disk {
    datastore_id = var.datastore
    size         = var.disk_gb
  }
}

output "vm_id" {
  value = proxmox_virtual_environment_container.this.vm_id
}
`;

const VM_HCL = `${HCL_HEADER}
variable "name" {
  type = string
}
variable "node" {
  type = string
}
variable "vm_id" {
  type    = number
  default = null
}
variable "description" {
  type    = string
  default = ""
}
variable "tags" {
  type    = list(string)
  default = []
}
variable "cores" {
  type = number
}
variable "memory_mb" {
  type = number
}
variable "clone_vm_id" {
  type = number
}
variable "ssh_public_key" {
  type    = string
  default = ""
}

resource "proxmox_virtual_environment_vm" "this" {
  name        = var.name
  node_name   = var.node
  vm_id       = var.vm_id
  description = var.description
  tags        = var.tags
  started     = true

  # The cloned template must have qemu-guest-agent installed, otherwise the
  # provider waits for the agent until it times out.
  agent {
    enabled = true
  }

  clone {
    vm_id = var.clone_vm_id
    full  = true
  }

  cpu {
    cores = var.cores
    type  = "host"
  }

  memory {
    dedicated = var.memory_mb
  }

  initialization {
    ip_config {
      ipv4 {
        address = "dhcp"
      }
    }

    dynamic "user_account" {
      for_each = var.ssh_public_key == "" ? [] : [1]
      content {
        keys = [var.ssh_public_key]
      }
    }
  }
}

output "vm_id" {
  value = proxmox_virtual_environment_vm.this.vm_id
}
`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function tofuEnv(s: ProxmoxSettings): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PROXMOX_VE_ENDPOINT: s.baseUrl,
    PROXMOX_VE_API_TOKEN: `${s.tokenId}=${s.tokenSecret}`,
    PROXMOX_VE_INSECURE: String(s.insecure),
    TF_IN_AUTOMATION: '1',
    TF_INPUT: '0',
  };
}

async function tofu(
  s: ProxmoxSettings,
  cwd: string,
  args: string[],
  log: (msg: string) => void,
): Promise<string> {
  try {
    const { stdout, stderr } = await execFileAsync(s.tofuBinary, args, {
      cwd,
      env: tofuEnv(s),
      maxBuffer: 32 * 1024 * 1024,
    });
    if (stdout.trim()) log(stdout.trim());
    if (stderr.trim()) log(stderr.trim());
    return stdout;
  } catch (e: any) {
    const detail = [e?.stdout, e?.stderr].filter(Boolean).join('\n');
    throw new Error(`tofu ${args[0]} failed: ${detail || e?.message}`);
  }
}

/** "group:default/platform" -> "group-platform"; "user:default/me" -> "user-me" */
function ownerTag(owner?: string): string | undefined {
  if (!owner) return undefined;
  const [kind, rest] = owner.includes(':')
    ? (owner.split(':') as [string, string])
    : ['group', owner];
  const name = rest.split('/').pop() ?? rest;
  const slug = `${kind}-${name}`.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  return `owner-${slug}`;
}

function cleanTags(tags: Array<string | undefined>): string[] {
  const out = tags
    .filter((t): t is string => !!t)
    .map(t => t.toLowerCase().replace(/[^a-z0-9_.+-]/g, '-'));
  return Array.from(new Set(out));
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export function createProxmoxProvisionAction(options: { config: Config }) {
  const defaults = {
    kind: 'lxc',
    cores: 2,
    memoryMb: 2048,
    diskGb: 8,
    datastore: 'local-lvm',
    bridge: 'vmbr0',
    osType: 'debian',
  } as const;

  return createTemplateAction({
    id: 'proxmox:vm:provision',
    supportsDryRun: true,
    description:
      'Provisions an LXC container or a cloned VM on Proxmox via OpenTofu (bpg/proxmox).',
    schema: {
      input: {
        kind: z => z.enum(['lxc', 'vm']).default(defaults.kind),
        name: z =>
          z
            .string()
            .regex(/^[a-z][a-z0-9-]{1,62}$/, 'lowercase letters, digits, dashes'),
        node: z => z.string().optional(),
        owner: z => z.string().optional(),
        vmId: z => z.number().int().optional(),
        cores: z => z.number().int().min(1).max(32).default(defaults.cores),
        memoryMb: z => z.number().int().min(256).default(defaults.memoryMb),
        diskGb: z => z.number().int().min(2).default(defaults.diskGb),
        datastore: z => z.string().default(defaults.datastore),
        bridge: z => z.string().default(defaults.bridge),
        templateFileId: z => z.string().optional(),
        osType: z => z.string().default(defaults.osType),
        cloneVmId: z => z.number().int().min(100).optional(),
        sshPublicKey: z => z.string().optional(),
        extraTags: z => z.array(z.string()).optional(),
      },
      output: {
        vmId: z => z.number(),
        stateDir: z => z.string(),
      },
    },
    async handler(ctx) {
      const s = readSettings(options.config);
      const i = ctx.input;
      // Scaffolder validates the JSON schema and passes the original input.
      const kind = i.kind ?? defaults.kind;
      if (kind === 'vm' && i.cloneVmId === undefined) {
        throw new Error('cloneVmId is required when kind is "vm"');
      }
      const node = i.node ?? s.defaultNode;
      const tags = cleanTags([
        'backstage',
        ownerTag(i.owner),
        ...(i.extraTags ?? []),
      ]);
      const workdir = path.join(s.stateDir, i.name);

      if (ctx.isDryRun) {
        ctx.logger.info(
          `[dry-run] would provision ${kind} "${i.name}" on node ${node}`,
        );
        ctx.output('vmId', 0);
        ctx.output('stateDir', workdir);
        return;
      }

      let hcl: string;
      let vars: Record<string, unknown>;
      const common = {
        name: i.name,
        node,
        vm_id: i.vmId ?? null,
        description: `Provisioned by Backstage${i.owner ? ` for ${i.owner}` : ''}`,
        tags,
        cores: i.cores ?? defaults.cores,
        memory_mb: i.memoryMb ?? defaults.memoryMb,
        ssh_public_key: i.sshPublicKey ?? '',
      };

      if (kind === 'lxc') {
        hcl = LXC_HCL;
        vars = {
          ...common,
          disk_gb: i.diskGb ?? defaults.diskGb,
          datastore: i.datastore ?? defaults.datastore,
          bridge: i.bridge ?? defaults.bridge,
          template_file_id: i.templateFileId?.trim() || s.defaultLxcTemplate,
          os_type: i.osType ?? defaults.osType,
        };
      } else {
        hcl = VM_HCL;
        vars = { ...common, clone_vm_id: i.cloneVmId };
      }

      await mkdir(workdir, { recursive: true });
      await writeFile(path.join(workdir, 'main.tf'), hcl);
      await writeFile(
        path.join(workdir, 'vars.auto.tfvars.json'),
        JSON.stringify(vars, null, 2),
      );

      const log = (m: string) => ctx.logger.info(m);
      await tofu(s, workdir, ['init', '-input=false'], log);
      await tofu(s, workdir, ['apply', '-auto-approve', '-input=false'], log);
      const raw = await tofu(s, workdir, ['output', '-json'], () => {});
      const outputs = JSON.parse(raw);

      ctx.output('vmId', Number(outputs.vm_id.value));
      ctx.output('stateDir', workdir);
    },
  });
}

export function createProxmoxDestroyAction(options: { config: Config }) {
  return createTemplateAction({
    id: 'proxmox:vm:destroy',
    supportsDryRun: true,
    description:
      'Destroys a Proxmox LXC/VM previously created by proxmox:vm:provision (uses its OpenTofu state).',
    schema: {
      input: {
        name: z => z.string().regex(/^[a-z][a-z0-9-]{1,62}$/),
      },
    },
    async handler(ctx) {
      const s = readSettings(options.config);
      const workdir = path.join(s.stateDir, ctx.input.name);
      if (ctx.isDryRun) {
        ctx.logger.info(`[dry-run] would destroy "${ctx.input.name}"`);
        return;
      }
      const log = (m: string) => ctx.logger.info(m);
      await tofu(s, workdir, ['init', '-input=false'], log);
      await tofu(s, workdir, ['destroy', '-auto-approve', '-input=false'], log);
    },
  });
}
