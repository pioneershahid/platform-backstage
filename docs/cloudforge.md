# CloudForge Python Service

CloudForge connects Backstage, GitHub Actions, GitOps, a Python workload on k3s and a private Floci bucket. Use the existing **CloudForge Python Service** template under **Create**. The generated repository has a non-root container and a Helm chart. It exposes `/`, `/healthz`, `/bucket` and `/metrics`.

## Where to make changes

| Repository               | Change here                                                                                                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PlatformBackstage        | Edit the CloudForge template, reusable delivery workflow, catalog UX and status API.                                                                                   |
| platform-engineering-lab | Edit k3s infrastructure, Floci configuration, the Argo CD ApplicationSet, security policies and observability backends. The workstation checkout is `platformProject`. |
| Generated service        | Edit Python code, tests, chart and service-specific telemetry. Promote the tested image through a PR to the GitOps repository.                                         |

## Run the walkthrough

1. Release the Backstage and GitOps changes through their normal review flow. The lab's [CloudForge runbook](https://github.com/pioneershahid/platform-engineering-lab/blob/main/docs/cloudforge.md) covers the exact prerequisites, credentials, RBAC and smoke checks.
2. In Backstage, choose the owner and confirm the lab ingress domain and Floci endpoint. The template creates a private repository and opens a GitOps registration PR. Review the generated name and bucket request and merge the PR.
3. Wait for the namespace, configure the GitHub/GHCR credentials and the namespace-scoped Floci credentials, then run **CloudForge delivery** from the service repository's `main` branch. Review and merge the promotion PR. Argo CD uses the exact commit and tested image digest from that PR.
4. Open **Platform Landscape → CloudForge services**. The service card links to the endpoint, the Floci bucket check, Argo CD, and Grafana. Expand the status panel for GitOps sync and health, pod readiness, and Crossplane bucket readiness.
5. For a service change, merge a new source PR, then approve its new promotion. To roll back, revert that promotion in the GitOps repository.

## Local checks

With Python 3.13 installed, run the generated service's unit tests and start it locally. Without Floci configuration, `/healthz` will serve and `/bucket` will report missing credentials.

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m unittest -v
flask --app 'service:create_app()' run --port 3000
```

The service uses an explicitly configured Floci endpoint with path-style S3 addressing. It checks bucket availability using a read-only HeadBucket call and keeps storage checks out of the liveness probe. The generated repository contains no credential values. CI runs tests, builds and smoke-tests the exact image, and uses Trivy to block fixable high and critical vulnerabilities before publishing. The GitOps repository runs Checkov on Terraform changes.

## Scope

This implementation targets the existing k3s and Floci lab. The separate remote-state probe tests the emulator's S3 lock behavior without moving Proxmox state. Actual AWS VPC, EKS, managed nodes, ALB, autoscaling and IAM belong to the later AWS milestone.
