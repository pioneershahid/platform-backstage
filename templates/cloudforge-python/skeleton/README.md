# CloudForge Python Service

The application exposes:

- `/` identifies the service.
- `/healthz` checks the HTTP process.
- `/bucket` checks the requested private Floci bucket with HeadBucket.
- `/metrics` exposes HTTP count and duration metrics for Prometheus.

Install with `python -m pip install -r requirements.txt` and run `python -m unittest -v`. Start the service with `flask --app 'service:create_app()' run --port 3000`. Set `FLOCI_ENDPOINT`, `FLOCI_BUCKET`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY` to exercise the bucket check against Floci. Provide only lab credentials.

After the Backstage registration PR is merged and repository secrets are configured, run **CloudForge delivery** from `main`. Review the GitOps promotion PR. It pins the source commit and image digest. Revert that PR to roll back. Refer to the [CloudForge lab runbook](https://github.com/pioneershahid/platform-engineering-lab/blob/main/docs/cloudforge.md) for registry access, Grafana, and troubleshooting.
