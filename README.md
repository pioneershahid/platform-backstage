# Backstage for the Platform Engineering Lab

This directory contains the portal source, configuration, catalog, and templates. Start with the [architecture guide](docs/architecture.md) for the platform layout.

## Develop locally

Run these commands from the directory containing this README and `package.json`. Use Node 24.15.0 to match the image workflow.

```shell
corepack yarn install --immutable
corepack yarn start
```

Open [http://localhost:3000](http://localhost:3000) and choose **Enter** under Guest. The backend runs on port 7007. Local SQLite databases live in `.cache/backstage-sqlite/`, and the portal loads the lab catalog, organization, and templates from disk.

This revision uses Guest sign-in. Set `GITHUB_TOKEN` in the environment to enable GitHub catalog reads and publishing actions. For local Kubernetes or Argo CD data, copy the corresponding settings into `app-config.local.yaml` and supply the referenced environment variables.

```yaml
# GitHub OAuth for a later revision. It also needs the GitHub auth backend
# module and a frontend sign-in page that offers GitHub.
# auth:
#   providers:
#     github:
#       development:
#         clientId: ${GITHUB_CLIENT_ID}
#         clientSecret: ${GITHUB_CLIENT_SECRET}
#         signIn:
#           resolvers:
#             - resolver: usernameMatchingUserEntityName
# kubernetes:
#   clusterLocatorMethods:
#     - type: config
#       clusters:
#         - name: k3s-lab
#           url: ${KUBERNETES_URL}
#           authProvider: serviceAccount
#           serviceAccountToken: ${KUBERNETES_SERVICE_ACCOUNT_TOKEN}
#           skipTLSVerify: false
# argocd:
#   appLocatorMethods:
#     - type: config
#       instances:
#         - name: primary
#           url: ${ARGOCD_URL}
#           token: ${ARGOCD_AUTH_TOKEN}
```

TechDocs uses Docker locally and MkDocs inside the deployed container. See the [TechDocs build command](docs/techdocs-publishing.md#prepare-and-publish) to preview the docs.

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
