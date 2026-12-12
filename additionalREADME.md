# IDP platform kit (Backstage + Proxmox + Crossplane/Floci)

Two folders, each meant to be merged into one of your repos.

The Backstage kit files are staged for review. The portal still uses Guest sign-in, and the kit's provisioning actions and templates are pending deployment.

```
backstage-repo/                      -> your Backstage repo
  plugins/scaffolder-backend-module-proxmox/src   proxmox:vm:provision / proxmox:vm:destroy actions (OpenTofu, bpg/proxmox)
  plugins/catalog-backend-module-proxmox/src      Proxmox VMs + LXCs -> catalog Resource entities
  templates/golden-path-service/                  service template + skeleton (app, CI, Helm chart, claims, dashboard)
  templates/proxmox-lxc/                          "Proxmox dev box" template
  packages/backend-snippets/                      backend wiring, app-config, Dockerfile additions

gitops-repo/                         -> your gitops repo
  argocd/applicationsets/idp-services.yaml        auto-deploys every service repo (k3s-local and eks)
  argocd/applicationsets/idp-previews.yaml        PR preview environments (label a PR with "preview")
  kyverno/policies/idp-guardrails.yaml            TTL default, owner label, previews may only use Floci
  platform-api/preview-reaper/reaper.yaml         hourly cleanup of orphaned preview namespaces
```

## How the pieces fit

1. A developer runs **Golden Path Service** in Backstage and picks compute target (`k3s-local` or `eks`), cloud backend (`floci` or `aws`) and which resources to claim (database, bucket, queue).
2. The template creates a private GitHub repo with an app, a CI workflow, a Helm chart (`deploy/chart`), Crossplane claims for the chosen resources, a Grafana dashboard and a `catalog-info.yaml` (Component plus one Resource per claim). The repo gets the topics `idp-service` and `idp-target-<target>`.
3. The ApplicationSets in `gitops-repo` discover repos by those topics and deploy the chart. No gitops PR is needed per service.
4. The claims use `compositionSelector.matchLabels.provider: floci|aws`, so the same claim is served by your Floci composition or the real AWS one. The connection secrets are injected into the pod as `DB_*`, `BUCKET_*`, `QUEUE_*`.
5. A PR with the label `preview` gets `pr-<n>-<service>.lab.example.com`, always on Floci (Kyverno enforces it). Closing the PR removes it.

## Setup

### Backstage repo

1. Generate the two plugin shells, then replace their `src/` with the files here:
   ```
   yarn new --select backend-module     # plugin id: scaffolder, module id: proxmox
   yarn new --select backend-module     # plugin id: catalog,    module id: proxmox-entity-provider
   ```
   Both modules need `@backstage/backend-plugin-api` and `@backstage/config`. Add `@backstage/plugin-scaffolder-node` to the scaffolder module and `@backstage/plugin-catalog-node` and `@backstage/catalog-model` to the catalog module. Add both generated workspace packages to `packages/backend/package.json`.
2. Add the two `backend.add(...)` lines from `packages/backend-snippets/index.additions.ts` (adjust package names to what `yarn new` generated).
3. Merge `app-config.idp.yaml` into your config and append its template locations to the existing catalog list. Set `PROXMOX_URL`, `PROXMOX_TOKEN_ID`, `PROXMOX_TOKEN_SECRET`, and `GITHUB_TOKEN`.
4. Install OpenTofu in the backend image (`Dockerfile.additions`) and persist `/var/lib/backstage/proxmox`.
5. Proxmox side: create an API token for a user that may create containers/VMs (for example role `PVEVMAdmin` plus `PVEDatastoreUser` on the datastores), and make sure the LXC template named in `defaultLxcTemplate` is downloaded. VM clones need a template with `qemu-guest-agent`.

### Gitops repo

1. Replace `YOUR_GITHUB_ORG` and `lab.example.com` in the two ApplicationSets.
2. Create the Secret `github-scm-token` (key `token`) in the `argocd` namespace and give ArgoCD credentials for the private repos (a repo credential template for the org works).
3. Apply the Kyverno policies and the reaper through your existing Argo apps.
4. For the EKS target, register the cluster in ArgoCD with the name `eks`.

## Assumptions to check against your repo

These could not be verified because your XRDs and compositions were not available:

- **Claim API.** The chart assumes Crossplane v1-style claims of kinds `Database`, `Bucket`, `Queue` in `platform.example.org/v1alpha1`, using `spec.compositionSelector` and `spec.writeConnectionSecretToRef`. Set the real group/version and kinds in `deploy/chart/values.yaml` (`platform:`) and in `kyverno/policies/idp-guardrails.yaml`. XRD-specific fields go under `resources.<name>.spec`.
- **Composition labels.** Your Floci and AWS compositions need the label `provider: floci` / `provider: aws`. If you select compositions another way, change `claims.yaml`.
- **Connection secrets.** The pod expects secrets named `<service>-database-conn`, `-bucket-conn`, `-queue-conn`. The pod stays in `CreateContainerConfigError` until the claim publishes them.
- **GitHub Actions.** The generated workflow uses a GitHub-hosted runner for PRs and the lab runner for main builds. It publishes to GHCR from main and same-repository PRs. The main deployment job needs permission to update chart values on main. Private packages require an image pull secret, and the target cluster needs network access to GHCR.
- **Metrics labels.** The Grafana dashboard and alerts filter on `app="<service>"`. Your Prometheus must attach an `app` label (relabel from the pod label `app`). The dashboard ConfigMap works with a Grafana sidecar; for a Grafana outside the cluster, provision from `deploy/chart/dashboards/service.json`. `monitoring.alerts` needs the Prometheus Operator CRDs, so it defaults to off.
- **Compute target vs cloud backend.** The earlier `floci-ecs` idea is split into two choices: compute (`k3s-local`, `eks`) and cloud backend (`floci`, `aws`). Deploying services onto ECS inside Floci is not included.
- **Proxmox owner mapping.** Guests created by the action carry an `owner-group-<name>` or `owner-user-<name>` Proxmox tag. Guests created elsewhere fall back to `proxmox.defaultOwner`.

## Not included yet

- Scorecards / DORA metrics (Backstage Tech Insights plus a Prometheus data source).
- A day-2 template to add a database/bucket/queue to an existing service (needs a PR against the service repo).
- A remote OpenTofu state backend. State is local per guest name under `stateDir`. Before enabling the actions, restrict provisioning and destruction to authorized users and decide how to serialize tasks that target the same guest.

## First test run

1. Run **Proxmox dev box** with an LXC; check it appears in the catalog after about 2 minutes.
2. Run **Golden Path Service** with k3s-local, floci, database only; check ArgoCD creates the Application and `kubectl get <claim kind> -n <service>` goes ready.
3. Open a PR on the new repo, add the label `preview`, and open `pr-1-<service>.lab.example.com`.
