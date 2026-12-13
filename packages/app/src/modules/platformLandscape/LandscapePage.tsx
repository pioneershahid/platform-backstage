import { Header, Page, Content } from '@backstage/core-components';
import {
  discoveryApiRef,
  fetchApiRef,
  useApi,
} from '@backstage/core-plugin-api';
import {
  catalogApiRef,
  useEntityRefLink,
} from '@backstage/plugin-catalog-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import './landscape.css';

type CatalogEntity = Parameters<ReturnType<typeof useEntityRefLink>>[0];
type Entity = Extract<CatalogEntity, { metadata: unknown }>;
type State = 'healthy' | 'degraded' | 'unhealthy' | 'unknown' | 'unmonitored';
type Signal = { source: string; state: State; detail: string };
type Status = { checkedAt: string; entities: Record<string, Signal[]> };

const states: State[] = [
  'unhealthy',
  'degraded',
  'unknown',
  'healthy',
  'unmonitored',
];
const labels: Record<State, string> = {
  healthy: 'Healthy',
  degraded: 'Degraded',
  unhealthy: 'Unhealthy',
  unknown: 'Unknown',
  unmonitored: 'Unmonitored',
};

const workflow = [
  { title: 'Request an XBucket', tool: 'backstage' },
  { title: 'Review and merge the pull request', tool: 'github' },
  { title: 'Sync the bucket request', tool: 'argocd' },
  { title: 'Provision the bucket', tool: 'crossplane' },
  { title: 'Use the S3 bucket', tool: 'floci' },
];

function entityRef(entity: Entity) {
  return [
    entity.kind.toLowerCase(),
    ':',
    entity.metadata.namespace ?? 'default',
    '/',
    entity.metadata.name,
  ].join('');
}

function title(entity: Entity) {
  return entity.metadata.title ?? entity.metadata.name;
}

function order(a: Entity, b: Entity) {
  const rank = (entity: Entity) =>
    Number(entity.metadata.annotations?.['platform.io/landscape-order'] ?? 999);
  return rank(a) - rank(b) || title(a).localeCompare(title(b));
}

function relatedTo(entity: Entity, parent: Entity, type: string) {
  return entity.relations?.some(
    relation =>
      relation.type === type && relation.targetRef === entityRef(parent),
  );
}

function ToolTile({
  entity,
  state,
  signals,
  highlighted,
}: {
  entity: Entity;
  state: State;
  signals: Signal[];
  highlighted: boolean;
}) {
  const link = useEntityRefLink();
  const [logoFailed, setLogoFailed] = useState(false);
  const logo = entity.metadata.annotations?.['platform.io/logo'];
  return (
    <li
      className={
        highlighted ? 'landscape-tile is-highlighted' : 'landscape-tile'
      }
    >
      <Link to={link(entity)} className="landscape-tool">
        {logo && /^[a-z0-9]+$/.test(logo) && !logoFailed ? (
          <img
            alt=""
            width={24}
            height={24}
            src={'https://cdn.simpleicons.org/' + logo}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setLogoFailed(true)}
          />
        ) : (
          <span aria-hidden="true" className="landscape-initial">
            {title(entity).slice(0, 2).toUpperCase()}
          </span>
        )}
        <span>
          <strong>{title(entity)}</strong>
          {entity.metadata.annotations?.['platform.io/capabilities'] && (
            <small>
              {entity.metadata.annotations['platform.io/capabilities']}
            </small>
          )}
        </span>
      </Link>
      {signals.length ? (
        <details className="landscape-tile-status">
          <summary>
            <Dot state={state} />
            {labels[state]}
          </summary>
          <ul>
            {signals.map(signal => (
              <li key={signal.source}>
                <Dot state={signal.state} />
                {signal.source} · {signal.detail}
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <div className="landscape-tile-status">
          <Dot state={state} />
          {labels[state]}
        </div>
      )}
    </li>
  );
}

function Dot({ state }: { state: State }) {
  return <span aria-hidden="true" className={'landscape-dot ' + state} />;
}

function CloudForgeService({ entity }: { entity: Entity }) {
  const discovery = useApi(discoveryApiRef);
  const fetchApi = useApi(fetchApiRef);
  const link = useEntityRefLink();
  const [signals, setSignals] = useState<Signal[]>();
  const [unavailable, setUnavailable] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const baseUrl = await discovery.getBaseUrl('platform-landscape');
        const result = await fetchApi.fetch(
          baseUrl + '/cloudforge/' + encodeURIComponent(entity.metadata.name),
          { signal: abort.signal },
        );
        if (!result.ok) throw new Error('Status unavailable');
        const next: Signal[] = await result.json();
        if (!abort.signal.aborted) {
          setSignals(next);
          setUnavailable(false);
        }
      } catch {
        if (!abort.signal.aborted) {
          setSignals(undefined);
          setUnavailable(true);
        }
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(refresh, 30_000);
      }
    }
    void refresh();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [discovery, entity.metadata.name, fetchApi, open]);

  return (
    <li className="landscape-tile">
      <Link to={link(entity)}>
        <strong>{title(entity)}</strong>
      </Link>
      <ul className="landscape-service-links">
        {(entity.metadata.links ?? []).map(item => (
          <li key={item.url}>
            <a href={item.url}>{item.title ?? item.url}</a>
          </li>
        ))}
      </ul>
      <details
        className="landscape-tile-status"
        onToggle={event => setOpen(event.currentTarget.open)}
      >
        <summary>Deployment and bucket status</summary>
        {unavailable && <p role="status">Live status unavailable.</p>}
        {!signals && !unavailable && <p role="status">Checking live status…</p>}
        {signals && (
          <ul>
            {signals.map(signal => (
              <li key={signal.source}>
                <Dot state={signal.state} />
                {signal.source} · {labels[signal.state]} · {signal.detail}
              </li>
            ))}
          </ul>
        )}
      </details>
    </li>
  );
}

export default function LandscapePage() {
  const catalog = useApi(catalogApiRef);
  const discovery = useApi(discoveryApiRef);
  const fetchApi = useApi(fetchApiRef);
  const link = useEntityRefLink();
  const [entities, setEntities] = useState<Entity[]>();
  const [catalogError, setCatalogError] = useState(false);
  const [status, setStatus] = useState<Status>();
  const [statusError, setStatusError] = useState(false);
  const [plane, setPlane] = useState('');
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [showWorkflow, setShowWorkflow] = useState(false);

  useEffect(() => {
    let active = true;
    catalog
      .getEntities({
        filter: [
          { 'metadata.annotations.platform.io/landscape': 'true' },
          { kind: 'Component', 'metadata.tags': 'cloudforge' },
        ],
      })
      .then(result => {
        if (active) setEntities(result.items);
      })
      .catch(() => {
        if (active) setCatalogError(true);
      });
    return () => {
      active = false;
    };
  }, [catalog]);

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const baseUrl = await discovery.getBaseUrl('platform-landscape');
        const result = await fetchApi.fetch(baseUrl + '/status', {
          signal: abort.signal,
        });
        if (!result.ok) throw new Error('Status unavailable');
        const next: Status = await result.json();
        if (!abort.signal.aborted) {
          setStatus(next);
          setStatusError(false);
        }
      } catch {
        if (!abort.signal.aborted) {
          setStatus(undefined);
          setStatusError(true);
        }
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(refresh, 30_000);
      }
    }
    void refresh();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [discovery, fetchApi]);

  const planes = (entities ?? [])
    .filter(entity => entity.kind === 'Domain')
    .sort(order);
  const groups = (entities ?? [])
    .filter(entity => entity.kind === 'System')
    .sort(order);
  const tools = (entities ?? [])
    .filter(entity => ['Component', 'Resource'].includes(entity.kind))
    .sort(order);
  const cloudforge = tools.filter(tool =>
    tool.metadata.tags?.includes('cloudforge'),
  );
  const getSignals = (tool: Entity) => status?.entities[entityRef(tool)] ?? [];
  const getState = (tool: Entity): State => {
    if (!status) return 'unknown';
    const signals = getSignals(tool);
    return (
      states.find(state => signals.some(signal => signal.state === state)) ??
      'unmonitored'
    );
  };
  const visible = planes
    .filter(item => !plane || entityRef(item) === plane)
    .map(item => ({
      plane: item,
      groups: groups
        .filter(group => relatedTo(group, item, 'partOf'))
        .map(group => ({
          group,
          tools: tools.filter(
            tool =>
              relatedTo(tool, group, 'partOf') &&
              (!issuesOnly ||
                ['unhealthy', 'degraded'].includes(getState(tool))),
          ),
        }))
        .filter(group => group.tools.length),
    }))
    .filter(item => item.groups.length);

  return (
    <Page themeId="tool">
      <Header
        title="Platform Landscape"
        subtitle="Tooling and runtime status for the Platform Engineering Lab"
      />
      <Content>
        <div className="landscape">
          <div className="landscape-toolbar">
            <label>
              Plane{' '}
              <select
                value={plane}
                onChange={event => setPlane(event.target.value)}
              >
                <option value="">All planes</option>
                {planes.map(item => (
                  <option key={entityRef(item)} value={entityRef(item)}>
                    {title(item)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={issuesOnly}
                onChange={event => setIssuesOnly(event.target.checked)}
              />{' '}
              Issues only
            </label>
            <button
              type="button"
              aria-expanded={showWorkflow}
              aria-controls="landscape-workflow"
              onClick={() => setShowWorkflow(value => !value)}
            >
              XBucket workflow
            </button>
            <span className="landscape-freshness" aria-live="polite">
              {statusError
                ? 'Live status unavailable'
                : status
                ? 'Last checked ' +
                  new Date(status.checkedAt).toLocaleTimeString()
                : 'Checking live status…'}
            </span>
          </div>
          {showWorkflow && (
            <section
              className="landscape-workflow"
              id="landscape-workflow"
              aria-label="XBucket workflow"
            >
              <ol>
                {workflow.map(step => {
                  const tool = tools.find(
                    item => item.metadata.name === step.tool,
                  );
                  return (
                    <li key={step.tool}>
                      {tool ? (
                        <Link to={link(tool)}>{step.title}</Link>
                      ) : (
                        step.title
                      )}
                    </li>
                  );
                })}
              </ol>
              <a href="https://github.com/pioneershahid/platform-backstage/blob/main/docs/request-xbucket.md">
                XBucket walkthrough
              </a>
            </section>
          )}
          <ul className="landscape-legend" aria-label="Status legend">
            {states.map(state => (
              <li key={state}>
                <Dot state={state} />
                {labels[state]}
              </li>
            ))}
          </ul>
          {catalogError && (
            <p role="alert">The platform catalog could not be loaded.</p>
          )}
          {!entities && !catalogError && (
            <p role="status">Loading the platform catalog…</p>
          )}
          {entities && visible.length === 0 && (
            <p>
              {issuesOnly
                ? 'No confirmed issues match these filters.'
                : 'No landscape tools match these filters.'}
            </p>
          )}
          <div
            className={
              'landscape-grid' + (plane || issuesOnly ? ' is-filtered' : '')
            }
          >
            {visible.map(({ plane: item, groups: planeGroups }) => (
              <section
                key={entityRef(item)}
                className={'landscape-plane plane-' + item.metadata.name}
              >
                <h2>{title(item)}</h2>
                <div className="landscape-groups">
                  {planeGroups.map(({ group, tools: groupTools }) => (
                    <section key={entityRef(group)} className="landscape-group">
                      <h3>{title(group)}</h3>
                      <ul>
                        {groupTools.map(tool => (
                          <ToolTile
                            key={entityRef(tool)}
                            entity={tool}
                            state={getState(tool)}
                            signals={getSignals(tool)}
                            highlighted={
                              showWorkflow &&
                              workflow.some(
                                step => step.tool === tool.metadata.name,
                              )
                            }
                          />
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              </section>
            ))}
          </div>
          <section className="landscape-plane landscape-cloudforge">
            <h2>CloudForge services</h2>
            {cloudforge.length > 0 ? (
              <ul>
                {cloudforge.map(entity => (
                  <CloudForgeService key={entityRef(entity)} entity={entity} />
                ))}
              </ul>
            ) : (
              entities && <p>No CloudForge services are registered.</p>
            )}
          </section>
        </div>
      </Content>
    </Page>
  );
}
