# Catalog and plugin reference

| Item | Expected portal behavior |
| --- | --- |
| Owners | `catalog-info.yaml` declares the `platform-team` Group and the `backstage` Component. `catalog/org.yaml` contains the GitHub sign-in identities. |
| Handwritten application forms | **Deploy Kubernetes Application (GitOps)** deploys an existing image. **Golden Path Service** creates a Node service and its GitOps registration. Both append the full Scaffolder task ID without hyphens to the requested prefix and show the final name in the task output. |
| Raw bucket exception | **Raw S3 Bucket (Floci)** proposes a raw Bucket in GitOps. Use XBucket for standard requests. |
| Existing manifest edits | **Update Kubernetes Manifest** proposes an edit to the source file of an existing catalog component. |
| Proxmox reference | `packages/backend-snippets/proxmox-template.yaml` pairs with the optional Proxmox modules and OpenTofu setup. |
| Generated forms | TeraSky Kubernetes Ingestor 4.3.0 reads eligible XRDs from `k3s-lab`. Each draft XRD explicitly opts in. Names, owners, namespaces for namespaced APIs, schema fields, and Git publication appear in the generated form. |
| Workload catalog | The Ingestor opts workloads in via `terasky.backstage.io/add-to-catalog`. The XApplication proposal registers its Deployment in Backstage namespace `platform-apps` and adds a Kubernetes selector. The request and workload should have distinct entity references. |
| Kubernetes and Crossplane | The Kubernetes plugin reads matching workloads using the Backstage service account. TeraSky Crossplane Resources links ingested requests and composed resources. Queue, Table, and the new XR reads need explicit RBAC before activation. |
| Argo CD | The Ingestor has Argo integration enabled. A future status card should show sync, health, revision, and a link using read-only Application access. Sync and policy results are separate signals. |
| Policy feedback | Planned Kyverno audit reports appear first in operator commands and as a separate catalog status after the report API and visibility rules are approved. No policy plugin is installed by this draft. |
| Search and TechDocs | Search has catalog and TechDocs collators. TechDocs source builds from the root `mkdocs.yml`. The deployed portal builds with MkDocs, and CI generates a review artifact. See the [TechDocs guide](techdocs-publishing.md). |

Local Backstage reads static catalog files from the checkout and connects to K3s using the workstation credentials. The deployed portal loads static sources from GitHub `main` and connects using its mounted service account. Changes to package or runtime app configuration require an image build and promotion.
