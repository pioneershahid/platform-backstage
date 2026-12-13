# Platform Landscape

Open **Platform Landscape** in the Backstage sidebar. The map shows catalog tools by plane and capability group. Select a tool to open its catalog entity, or expand its status to see the individual checks. **XBucket workflow** highlights the request path and links to the bucket walkthrough.

## Catalog inventory

Keep the map in `platform-catalog/landscape.yaml`, imported through the root catalog location. Existing entities such as Backstage can opt in from their own catalog files. Add `platform.io/landscape: 'true'`, set `spec.system` on tools, and set `spec.domain` on systems. Use `platform.io/landscape-order` to set the order within each level, and `platform.io/logo` for an optional Simple Icons slug. The map uses initials if the logo is unavailable. GitOps-managed application, VM and bucket instances continue to use their existing catalog ingestion.

## Runtime sources

The backend serves the signed-in portal at `/api/platform-landscape/status`. It shares a 30-second snapshot across requests. The page renders catalog data even when the status service is unavailable. **Issues only** shows confirmed degraded or unhealthy checks. **Unknown** covers unreadable sources and missing signals. **Unmonitored** indicates a tile has no enabled check. Expanding a status shows separate Argo CD health and sync results.

`platformLandscape.targets` maps full catalog refs to checks defined in backend config. The Kubernetes calls reuse the `k3s-lab` connection settings and use the mounted token and CA in production. Confirm the configured pod labels against the cluster. The [landscape RBAC draft](drafts/platform-landscape-rbac.yaml) provides the default Application and pod permissions for the Backstage service account in the lab deployment repository.

| Check                                          | Kubernetes permissions                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Argo CD                                        | `get` Applications in `argocd` named `backstage`, `platform-api-xbucket-claim`, and `platform-kyverno-audit`. The [existing draft](drafts/argocd-status-rbac.yaml) shows the Role and RoleBinding pattern.                                                                                                                     |
| Pods                                           | `list` pods in `backstage`, `argocd` and `crossplane-system` for the supplied checks.                                                                                                                                                                                                                                          |
| XBucket                                        | `get` on the selected `xbuckets.platform.io` resource name. Set `LANDSCAPE_XBUCKET_NAME` to a current request and confirm the served API version.                                                                                                                                                                              |
| Optional XQueue, XDatabase and Provider checks | Set `LANDSCAPE_XQUEUE_NAME`, `LANDSCAPE_XDATABASE_NAME` or `LANDSCAPE_CROSSPLANE_PROVIDER_NAME` and grant `get` on the corresponding named object. Confirm the served API version and scope.                                                                                                                                   |
| Additional Crossplane checks                   | Add a `crossplane` entry with the installed group, version, plural resource, object name and conditions, plus namespace where applicable. For Providers, use reported `Installed` and `Healthy` conditions. For XRs, use `Synced` and `Ready`. ProviderConfig checks require an actual reported condition to represent health. |

Set the optional `LANDSCAPE_*_HEALTH_URL` variables in `app-config.yaml` to endpoints that the backend can reach and that return a 2xx status when healthy. These checks use the configured endpoint directly and reject redirects. They can represent reachability only, depending on the selected endpoint. Keep URLs in backend deployment configuration.

Set `LANDSCAPE_RUNNER_NAME` and supply `LANDSCAPE_GITHUB_RUNNER_TOKEN` through the deployment’s Secret configuration to check a repository runner. The configuration targets `pioneershahid/platform-backstage`. Override the check's repository if the runner belongs to another repository and give its token read access to that repository's runners. **Online · busy** still counts as healthy.

The catalog follows the existing Backstage GitOps release process. The production portal reads the root catalog location from GitHub `main`, and the page and status service ship in the Backstage image.
