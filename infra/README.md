# OpenTofu configuration

**Status: configuration only.** No AWS resources have been deployed from it.

| Directory | Purpose | State key |
| --- | --- | --- |
| `bootstrap/` | One-time creation of the remote-state bucket | `bootstrap/terraform.tfstate` |
| `dev/` | The single development root configuration (no resources yet) | `dev/terraform.tfstate` |

## State design

- One private S3 bucket with versioning, SSE-S3 encryption (SSE-C blocked), all public access blocked, ACLs disabled (`BucketOwnerEnforced`), and a policy that denies non-TLS requests.
- Locking uses S3 native lock files (`use_lockfile`), which create `<key>.tflock` objects. There is no DynamoDB lock table.
- Environments are separated by state key. A future environment needs its own root configuration and key. Keys share one bucket, so they are not an IAM boundary unless policies scope access by key.
- State can contain sensitive values. Treat read access to the bucket as sensitive.
- Not included: access logging, a customer-managed KMS key, cross-region replication, and expiry of old object versions.

## Prerequisites

- OpenTofu 1.10 or later (below 2.0). Terraform is not supported.
- AWS CLI v2 with an IAM Identity Center (SSO) profile that can create and configure an S3 bucket.
- A globally unique bucket name that you choose.

These steps are run manually by the repository owner. Coding agents do not run them (see [AGENTS.md](../AGENTS.md)).

## One-time bootstrap and state migration

Run from a checkout of `main`, not from a feature worktree that will be removed: until step 4 succeeds, the only copy of the bootstrap state is a local file.

1. Sign in and choose the bucket name. Replace both placeholder values.

   ```bash
   export AWS_PROFILE=your-sso-profile
   aws sso login
   aws sts get-caller-identity   # confirm this is the intended account
   export TF_VAR_state_bucket_name=your-globally-unique-bucket-name
   ```

2. Create the local backend settings. Edit `infra/backend.hcl` so `bucket` matches the name above.

   ```bash
   cp infra/backend.hcl.example infra/backend.hcl
   ```

3. Create the bucket using local state. Review the plan before applying it.

   ```bash
   cd infra/bootstrap
   tofu init
   tofu plan -out=bootstrap.tfplan
   tofu apply bootstrap.tfplan
   ```

4. Migrate the bootstrap state into the bucket. Answer `yes` when asked to copy the existing state.

   ```bash
   cp backend.tf.example backend.tf
   tofu init -migrate-state -backend-config=../backend.hcl
   tofu state list   # expect the aws_s3_bucket* resources
   tofu plan         # expect no changes
   ```

5. Only after both checks in step 4 pass, remove the leftover local files.

   ```bash
   rm -f terraform.tfstate terraform.tfstate.backup bootstrap.tfplan
   ```

6. Initialize the development root.

   ```bash
   cd ../dev
   tofu init -backend-config=../backend.hcl
   tofu plan   # expect no resources to add, change, or destroy
   ```

7. `tofu init` writes `.terraform.lock.hcl` in each directory. Commit both files through a pull request so later runs use the same provider build.

## Using a new checkout

Recreate the two ignored files (`infra/backend.hcl`, and `infra/bootstrap/backend.tf` if you need the bootstrap root), then run `tofu init -backend-config=../backend.hcl`. The bootstrap root also needs `TF_VAR_state_bucket_name` set. Do not repeat the bootstrap: without `backend.tf`, the bootstrap root starts from empty local state and tries to create a bucket that already exists.

## Recovery

- Stale lock: confirm no other run is active, then `tofu force-unlock LOCK_ID` using the ID from the error message.
- Damaged or deleted state: restore an earlier object version of the state key in S3. Back up the current object first.
- The bucket has `prevent_destroy`. Removing it is a deliberate manual change, made only after every state stored in it is retired or moved.

## Credential-free checks

```bash
tofu fmt -check -recursive infra
tofu -chdir=infra/dev init -backend=false
tofu -chdir=infra/dev validate
tofu -chdir=infra/bootstrap init -backend=false
tofu -chdir=infra/bootstrap validate
```

`init` downloads the AWS provider from the registry. `-backend=false` does not contact AWS.

The [`opentofu-checks` workflow](../.github/workflows/opentofu-checks.yml) runs these checks on every pull request to `main`, with OpenTofu 1.13.13 and no AWS credentials. Until the lock files from step 7 are committed, each run resolves the newest provider allowed by `~> 6.75`.
