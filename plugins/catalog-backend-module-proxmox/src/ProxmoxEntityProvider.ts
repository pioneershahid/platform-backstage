import https from 'node:https';
import type {
  LoggerService,
  SchedulerServiceTaskRunner,
} from '@backstage/backend-plugin-api';
import type { Entity } from '@backstage/catalog-model';
import type { Config } from '@backstage/config';
import type {
  EntityProvider,
  EntityProviderConnection,
} from '@backstage/plugin-catalog-node';

interface PveResource {
  id: string;
  type: string; // "qemu" | "lxc" | "node" | "storage" ...
  vmid?: number;
  name?: string;
  node?: string;
  status?: string;
  maxcpu?: number;
  maxmem?: number;
  maxdisk?: number;
  tags?: string; // "a;b;c"
  template?: number;
}

const BACKSTAGE_TAG_RE = /^[a-z0-9:+#]+(\-[a-z0-9:+#]+)*$/;

function getJson<T>(url: string, token: string, insecure: boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: { Authorization: `PVEAPIToken=${token}` },
        agent: new https.Agent({ rejectUnauthorized: !insecure }),
        timeout: 15_000,
      },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          if ((res.statusCode ?? 500) >= 300) {
            reject(
              new Error(`Proxmox responded ${res.statusCode}: ${body.slice(0, 200)}`),
            );
            return;
          }
          try {
            resolve(JSON.parse(body) as T);
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Proxmox request timed out')));
  });
}

export class ProxmoxEntityProvider implements EntityProvider {
  private connection?: EntityProviderConnection;

  static fromConfig(
    config: Config,
    options: { logger: LoggerService; schedule: SchedulerServiceTaskRunner },
  ) {
    const c = config.getConfig('proxmox');
    return new ProxmoxEntityProvider({
      baseUrl: c.getString('baseUrl').replace(/\/$/, ''),
      token: `${c.getString('tokenId')}=${c.getString('tokenSecret')}`,
      insecure: c.getOptionalBoolean('insecure') ?? false,
      defaultOwner: c.getOptionalString('defaultOwner') ?? 'group:default/platform',
      logger: options.logger,
      schedule: options.schedule,
    });
  }

  private constructor(
    private readonly opts: {
      baseUrl: string;
      token: string;
      insecure: boolean;
      defaultOwner: string;
      logger: LoggerService;
      schedule: SchedulerServiceTaskRunner;
    },
  ) {}

  getProviderName(): string {
    return 'proxmox';
  }

  async connect(connection: EntityProviderConnection): Promise<void> {
    this.connection = connection;
    await this.opts.schedule.run({
      id: 'proxmox-entity-provider-refresh',
      fn: async () => {
        await this.refresh();
      },
    });
  }

  async refresh(): Promise<void> {
    if (!this.connection) {
      throw new Error('ProxmoxEntityProvider is not connected');
    }
    const { baseUrl, token, insecure, logger } = this.opts;

    const res = await getJson<{ data: PveResource[] }>(
      `${baseUrl}/api2/json/cluster/resources?type=vm`,
      token,
      insecure,
    );

    const entities = res.data
      .filter(r => (r.type === 'qemu' || r.type === 'lxc') && !r.template)
      .map(r => this.toEntity(r));

    await this.connection.applyMutation({
      type: 'full',
      entities: entities.map(entity => ({
        entity,
        locationKey: 'proxmox-provider',
      })),
    });
    logger.info(`Synced ${entities.length} Proxmox guests into the catalog`);
  }

  private toEntity(r: PveResource): Entity {
    const { baseUrl, defaultOwner } = this.opts;
    const kind = r.type === 'lxc' ? 'lxc' : 'vm';

    const tags = (r.tags ?? '')
      .split(/[;,]/)
      .map(t => t.trim().toLowerCase())
      .filter(t => t.length > 0 && t.length <= 63 && BACKSTAGE_TAG_RE.test(t));

    // The scaffolder action writes "owner-group-<name>" / "owner-user-<name>".
    const ownerMatch = tags
      .map(t => /^owner-(group|user)-(.+)$/.exec(t))
      .find(Boolean);
    const owner = ownerMatch
      ? `${ownerMatch[1]}:default/${ownerMatch[2]}`
      : defaultOwner;

    const location = `url:${baseUrl}`;
    const gib = (b?: number) => (b ? Math.round(b / 1024 ** 3) : undefined);

    return {
      apiVersion: 'backstage.io/v1alpha1',
      kind: 'Resource',
      metadata: {
        name: `pve-${kind}-${r.vmid}`,
        title: r.name ?? `${kind}-${r.vmid}`,
        description:
          `Proxmox ${kind === 'lxc' ? 'LXC container' : 'VM'} ${r.vmid} on ${r.node}` +
          ` (${r.maxcpu ?? '?'} vCPU, ${gib(r.maxmem) ?? '?'} GiB RAM, ${gib(r.maxdisk) ?? '?'} GiB disk)`,
        annotations: {
          'backstage.io/managed-by-location': location,
          'backstage.io/managed-by-origin-location': location,
          'proxmox.io/vmid': String(r.vmid),
          'proxmox.io/node': r.node ?? '',
        },
        labels: { 'proxmox.io/status': r.status ?? 'unknown' },
        tags,
        links: [
          {
            url: `${baseUrl}/#v1:0:=${r.type}/${r.vmid}:4:::::::`,
            title: 'Open in Proxmox',
            icon: 'dashboard',
          },
        ],
      },
      spec: {
        type: kind === 'lxc' ? 'proxmox-lxc' : 'proxmox-vm',
        owner,
      },
    };
  }
}
