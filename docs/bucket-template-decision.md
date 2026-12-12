# Bucket request paths

XBucket is the default design for new Floci buckets. The [XBucket walkthrough](request-xbucket.md) covers the generated form and checks. The [manual procedure](creating-a-bucket-manually.md) covers the raw `Bucket` exception that **Raw S3 Bucket (Floci)** also offers in Backstage.

The forms default to `us-east-1`. The generated owner becomes a Kubernetes owner label. The composition specifies a private ACL, all four public-access blocks, and opt-in versioning. Provider-aws v0.60.0 requires `locationConstraint` in the managed resource and omits the create location configuration for `us-east-1` on the wire.

The XBucket API definition and composition live in the active GitOps paths. The raw form remains available for reviewed exceptions and uses `Orphan` for the external bucket when the managed resource is deleted.

The raw objects for `first-bucket` and `second-bucket` stay under `aws-buckets`. They already have a controller and external identity. Do not create another resource that claims either name.
