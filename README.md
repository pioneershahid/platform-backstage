# Backstage for the Platform Engineering Lab

This directory contains the portal source, configuration, catalog, and templates. Start with the [architecture guide](docs/architecture.md) for the platform layout.

## Develop locally

Run these commands from the directory containing this README and `package.json`. Use Node 24.15.0 to match the image workflow. Set up `.env` from `.env.example` before starting Backstage.

```shell
corepack yarn install --immutable
corepack yarn start
```

Open `http://localhost:3000` and choose **Guest** for local development. To sign in with GitHub, use a GitHub OAuth app with homepage `http://localhost:3000` and callback `http://localhost:7007/api/auth/github/handler/frame`. Register additional GitHub users in `catalog/org.yaml` using their GitHub `node_id`.

The start command loads `.env` from the project root. Restart Backstage after changing `.env`. Variables already set in the shell take precedence over the file.

Local Backstage uses SQLite in `.cache/backstage-sqlite/`, reads the catalog from the checkout, and connects to `k3s-lab` with `K8S_CLUSTER_URL`, `K8S_SERVICE_ACCOUNT_TOKEN`, and the base64-encoded CA certificate in `K8S_CA_DATA`. Keep any workstation-specific YAML overrides in the ignored `app-config.local.yaml`.

Both environments generate TechDocs with MkDocs. For local generation, install `mkdocs-techdocs-core==1.7.1` and put `mkdocs` on your `PATH`. The deployed image already includes it. See the [TechDocs build command](docs/techdocs-publishing.md#prepare-and-publish) to preview the docs.

Production layers `app-config.production.yaml` over `app-config.yaml` for the deployed URLs, PostgreSQL, the OAuth environment and the same catalog entry points on GitHub `main`. The pod connects to `k3s-lab` using its mounted service account and CA. Production leaves the direct Argo CD API locator empty. Keep the workstation `K8S_*` and `ARGOCD_*` settings in the local environment.

Before promoting an image, inject `AUTH_GITHUB_CLIENT_ID` and `AUTH_GITHUB_CLIENT_SECRET` from a Kubernetes Secret using the Backstage chart’s `backstage.extraEnvVars`. Use an OAuth app with callback `<BACKSTAGE_BACKEND_BASE_URL>/api/auth/github/handler/frame`. `GITHUB_TOKEN` configures the GitHub integration for catalog and Scaffolder operations.

For MCP clients that use a static token, add this block to the local config and set `BACKSTAGE_MCP_TOKEN` in the environment.

```yaml
backend:
  auth:
    externalAccess:
      - type: static
        options:
          token: ${BACKSTAGE_MCP_TOKEN}
          subject: mcp-clients
```

```shell
corepack yarn tsc
corepack yarn test --watch=false
corepack yarn build:backend
```

## Maintain and release

The K3s deployment uses the existing Traefik `IngressRoute` for `backstage.platform.home.arpa` and the `backstage` ClusterIP Service on port 7007. Set both Backstage base URLs to `http://backstage.platform.home.arpa` in the deployment. The image workflow builds from this repository's root and reports the digest for GitOps promotion.

- [Catalog and plugins](docs/catalog-and-plugins.md) describes the checked-in catalog, the hand-written application template, and generated Crossplane request forms.
- [Backstage image promotion](docs/k3s-operations.md#promote-or-roll-back-the-backstage-image) explains the build summary, the digest pin and the Argo CD rollout.
- [TechDocs generation and publishing](docs/techdocs-publishing.md) covers the shared documentation site.
