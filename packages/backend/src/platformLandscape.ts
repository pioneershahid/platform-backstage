import {
  coreServices,
  createBackendPlugin,
} from '@backstage/backend-plugin-api';
import { ConfigReader } from '@backstage/config';
import type { Config } from '@backstage/config';
import express from 'express';
import { readFile } from 'node:fs/promises';
import { get } from 'node:https';

type State = 'healthy' | 'degraded' | 'unhealthy' | 'unknown';
type Signal = { source: string; state: State; detail: string };
type Condition = { type: string; status: string };
type KubernetesStatus = {
  status?: {
    health?: { status?: string };
    sync?: { status?: string };
    conditions?: Condition[];
  };
  items?: Array<{
    metadata?: { deletionTimestamp?: string };
    status?: { phase?: string; conditions?: Condition[] };
  }>;
};

function kubernetesReader(config: Config) {
  const name =
    config.getOptionalString('platformLandscape.cluster') ?? 'k3s-lab';
  const methods =
    config.getOptionalConfigArray('kubernetes.clusterLocatorMethods') ?? [];
  const cluster = methods
    .flatMap(method => method.getOptionalConfigArray('clusters') ?? [])
    .find(candidate => candidate.getString('name') === name);

  return async (path: string): Promise<KubernetesStatus> => {
    if (!cluster) throw new Error('Cluster configuration unavailable');
    const mount = '/var/run/secrets/kubernetes.io/serviceaccount';
    const [token, ca] = await Promise.all([
      cluster.getOptionalString('serviceAccountToken') ??
        readFile(mount + '/token', 'utf8'),
      cluster.getOptionalString('caData')
        ? Buffer.from(cluster.getString('caData'), 'base64')
        : readFile(mount + '/ca.crt'),
    ]);

    return new Promise((resolve, reject) => {
      const request = get(
        new URL(path, cluster.getString('url')),
        {
          ca,
          headers: {
            Authorization: 'Bearer ' + token.trim(),
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(5000),
        },
        response => {
          if (response.statusCode !== 200) {
            response.destroy();
            reject(
              new Error('Kubernetes API returned HTTP ' + response.statusCode),
            );
            return;
          }
          let body = '';
          response.setEncoding('utf8');
          response.on('error', reject);
          response.on('data', chunk => {
            body += chunk;
            if (body.length > 2_000_000) {
              request.destroy(
                new Error('Kubernetes response exceeded size limit'),
              );
            }
          });
          response.on('end', () => {
            try {
              resolve(JSON.parse(body));
            } catch (error) {
              reject(error);
            }
          });
        },
      );
      request.on('error', reject);
    });
  };
}

function segment(value: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(value)) {
    throw new Error('Invalid Kubernetes path segment');
  }
  return value;
}

async function checkStatus(
  check: Config,
  read: ReturnType<typeof kubernetesReader>,
): Promise<Signal[]> {
  const type = check.getString('type');
  const source = check.getString('label');

  if (type === 'http') {
    const url = check.getOptionalString('url');
    if (!url) return [];
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    await response.body?.cancel();
    return [
      {
        source,
        state: response.ok ? 'healthy' : 'unhealthy',
        detail: 'HTTP ' + response.status,
      },
    ];
  }

  if (type === 'runner') {
    const repo = check
      .getString('repository')
      .split('/')
      .map(segment)
      .join('/');
    const name = check.getOptionalString('name');
    if (!name) return [];
    const token = check.getOptionalString('token');
    if (!token)
      return [
        { source, state: 'unknown', detail: 'GitHub credentials unavailable' },
      ];
    const signal = AbortSignal.timeout(5000);
    for (let page = 1; ; page += 1) {
      const response = await fetch(
        'https://api.github.com/repos/' +
          repo +
          '/actions/runners?per_page=100&page=' +
          page,
        {
          headers: {
            Authorization: 'Bearer ' + token,
            Accept: 'application/vnd.github+json',
          },
          redirect: 'error',
          signal,
        },
      );
      if (!response.ok) {
        await response.body?.cancel();
        return [
          {
            source,
            state: 'unknown',
            detail: 'GitHub API returned HTTP ' + response.status,
          },
        ];
      }
      const { runners } = (await response.json()) as {
        runners: Array<{ name: string; status: string; busy: boolean }>;
      };
      const runner = runners.find(item => item.name === name);
      if (runner) {
        return [
          {
            source,
            state: runner.status === 'online' ? 'healthy' : 'unhealthy',
            detail:
              runner.status === 'online' && runner.busy
                ? 'Online · busy'
                : runner.status,
          },
        ];
      }
      if (
        !response.headers.get('link')?.includes('rel="next"') ||
        page === 10
      ) {
        return [
          {
            source,
            state: 'unknown',
            detail: 'Configured runner was not found',
          },
        ];
      }
    }
  }

  if (type === 'pods') {
    const namespace = segment(check.getString('namespace'));
    const selector = encodeURIComponent(check.getString('selector'));
    const { items } = await read(
      '/api/v1/namespaces/' + namespace + '/pods?labelSelector=' + selector,
    );
    const pods =
      items?.filter(
        pod =>
          !pod.metadata?.deletionTimestamp && pod.status?.phase !== 'Succeeded',
      ) ?? [];
    const ready = pods.filter(pod =>
      pod.status?.conditions?.some(
        condition => condition.type === 'Ready' && condition.status === 'True',
      ),
    ).length;
    return [
      {
        source,
        state:
          pods.length === 0
            ? 'unknown'
            : ready === pods.length
            ? 'healthy'
            : ready
            ? 'degraded'
            : 'unhealthy',
        detail: pods.length
          ? ready + ' of ' + pods.length + ' pods ready'
          : 'No active pods match the selector',
      },
    ];
  }

  const configuredName = check.getOptionalString('name');
  if (!configuredName) return [];
  const name = segment(configuredName);
  if (type === 'argo') {
    const namespace = segment(check.getOptionalString('namespace') ?? 'argocd');
    const { status } = await read(
      '/apis/argoproj.io/v1alpha1/namespaces/' +
        namespace +
        '/applications/' +
        name,
    );
    const health = status?.health?.status;
    const sync = status?.sync?.status;
    const healthStates: Record<string, State> = {
      Healthy: 'healthy',
      Progressing: 'degraded',
      Suspended: 'degraded',
      Degraded: 'unhealthy',
      Missing: 'unhealthy',
    };
    return [
      {
        source: source + ' · health',
        state: healthStates[health ?? ''] ?? 'unknown',
        detail: health ?? 'Unavailable',
      },
      {
        source: source + ' · sync',
        state:
          sync === 'Synced'
            ? 'healthy'
            : sync === 'OutOfSync'
            ? 'degraded'
            : 'unknown',
        detail: sync ?? 'Unavailable',
      },
    ];
  }

  if (type === 'crossplane') {
    const api =
      segment(check.getString('group')) +
      '/' +
      segment(check.getString('version'));
    const namespace = check.getOptionalString('namespace');
    const scope = namespace ? 'namespaces/' + segment(namespace) + '/' : '';
    const resource = segment(check.getString('resource'));
    const { status } = await read(
      '/apis/' + api + '/' + scope + resource + '/' + name,
    );
    return check.getStringArray('conditions').map(condition => {
      const value = status?.conditions?.find(
        item => item.type === condition,
      )?.status;
      return {
        source: source + ' · ' + condition,
        state:
          value === 'True'
            ? 'healthy'
            : value === 'False'
            ? 'degraded'
            : 'unknown',
        detail: value ?? 'Condition unavailable',
      };
    });
  }

  return [{ source, state: 'unknown', detail: 'Unsupported check type' }];
}

async function readSignal(
  check: Config,
  read: ReturnType<typeof kubernetesReader>,
): Promise<Signal[]> {
  try {
    return await checkStatus(check, read);
  } catch (error) {
    const detail =
      error instanceof Error &&
      /^Kubernetes API returned HTTP \d{3}$/.test(error.message)
        ? error.message
        : 'Status source unavailable';
    return [
      {
        source: check.getString('label'),
        state: 'unknown' as const,
        detail,
      },
    ];
  }
}

export const platformLandscapeBackend = createBackendPlugin({
  pluginId: 'platform-landscape',
  register(env) {
    env.registerInit({
      deps: {
        config: coreServices.rootConfig,
        httpRouter: coreServices.httpRouter,
      },
      async init({ config, httpRouter }) {
        const router = express.Router();
        const targets =
          config.getOptionalConfigArray('platformLandscape.targets') ?? [];
        const read = kubernetesReader(config);

        async function collect() {
          const entries = await Promise.all(
            targets.map(async target => {
              const checks = await Promise.all(
                target
                  .getConfigArray('checks')
                  .map(check => readSignal(check, read)),
              );
              return [target.getString('entity'), checks.flat()] as const;
            }),
          );
          return {
            checkedAt: new Date().toISOString(),
            entities: Object.fromEntries(entries),
          };
        }

        let cached: Awaited<ReturnType<typeof collect>> | undefined;
        let expires = 0;
        let pending: ReturnType<typeof collect> | undefined;
        router.get('/status', async (_request, response, next) => {
          try {
            if (!cached || Date.now() >= expires) {
              pending ??= collect()
                .then(result => {
                  cached = result;
                  expires = Date.now() + 30_000;
                  return result;
                })
                .finally(() => {
                  pending = undefined;
                });
              await pending;
            }
            response.json(cached);
          } catch (error) {
            next(error);
          }
        });
        const cloudforge = new Map<
          string,
          { expires: number; status: Promise<Signal[]> }
        >();
        router.get('/cloudforge/:name', async (request, response, next) => {
          const { name } = request.params;
          if (!/^[a-z](?:[a-z0-9-]{0,5}[a-z0-9])?-[a-f0-9]{32}$/.test(name)) {
            response
              .status(400)
              .json({ error: 'Invalid CloudForge service name' });
            return;
          }
          const now = Date.now();
          for (const [key, entry] of cloudforge) {
            if (entry.expires <= now) cloudforge.delete(key);
          }
          let entry = cloudforge.get(name);
          if (!entry) {
            if (cloudforge.size >= 100) {
              response.status(429).json({ error: 'Status capacity reached' });
              return;
            }
            const checks = [
              { type: 'argo', label: 'GitOps', name: 'cloudforge-' + name },
              {
                type: 'pods',
                label: 'Python workload',
                namespace: 'idp-svc-' + name,
                selector: 'app.kubernetes.io/name=' + name,
              },
              {
                type: 'crossplane',
                label: 'Floci XBucket',
                group: 'platform.io',
                version: 'v1alpha1',
                resource: 'xbuckets',
                name: name + '-bucket',
                conditions: ['Ready', 'Synced'],
              },
            ];
            entry = {
              expires: now + 30_000,
              status: Promise.all(
                checks.map(check => readSignal(new ConfigReader(check), read)),
              ).then(results => results.flat()),
            };
            cloudforge.set(name, entry);
          }
          try {
            response.json(await entry.status);
          } catch (error) {
            next(error);
          }
        });
        httpRouter.use(router);
      },
    });
  },
});
