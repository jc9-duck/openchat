# #4: the roles GitHub Actions deploys with. Applied once, by the account owner,
# from their own machine. The pipeline never applies this and cannot change it:
# see README.md.

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      # Not "openchat": the roles' denies and grants key off the app's names.
      Project     = "openchat-pipeline"
      Environment = "shared"
      Owner       = var.owner_tag
      CostCenter  = "openchat"
      ManagedBy   = "opentofu"
    }
  }
}

data "aws_caller_identity" "current" {}
data "aws_partition" "current" {}

locals {
  # The app's names (infra/dev) and these roles' own, which must not overlap.
  name     = "openchat-dev"
  pipeline = "conceptchat-pipeline"

  account   = data.aws_caller_identity.current.account_id
  partition = data.aws_partition.current.partition

  github_host  = "token.actions.githubusercontent.com"
  provider_arn = "arn:${local.partition}:iam::${local.account}:oidc-provider/${local.github_host}"

  repository_parts = split("/", var.github_repository)
  subject_repository = (var.github_immutable_subject
    ? "${local.repository_parts[0]}@${var.github_repository_owner_id}/${local.repository_parts[1]}@${var.github_repository_id}"
    : var.github_repository
  )

  # Each role is for one protected GitHub environment.
  roles = {
    plan = {
      environment = "deploy-plan"
      policies    = ["read", "plan", "deny-data", "deny-control"]
    }
    deploy = {
      environment = "deploy"
      policies    = ["read", "deploy", "deny-data", "deny-control"]
    }
  }

  values = {
    partition    = local.partition
    account      = local.account
    region       = var.aws_region
    name         = local.name
    pipeline     = local.pipeline
    project_tag  = "openchat"
    state_bucket = var.state_bucket_name
    boundary_arn = "arn:${local.partition}:iam::${local.account}:policy/${local.pipeline}-boundary"
  }

  boundary = templatefile("${path.module}/policies/boundary.json.tftpl", local.values)
  # #334: one more statement, only while model_role_arn is set.
  boundary_with_model_role = var.model_role_arn == "" ? local.boundary : jsonencode({
    Version = "2012-10-17"
    Statement = concat(jsondecode(local.boundary).Statement, [
      jsondecode(templatefile("${path.module}/policies/boundary-model-role.json.tftpl",
      merge(local.values, { model_role_arn = var.model_role_arn })))
    ])
  })
}

resource "aws_iam_openid_connect_provider" "github" {
  count = var.create_oidc_provider ? 1 : 0

  url            = "https://${local.github_host}"
  client_id_list = ["sts.amazonaws.com"]
}

# The most any role of the app may do, whatever its own policy says.
resource "aws_iam_policy" "boundary" {
  name        = "${local.pipeline}-boundary"
  description = "Ceiling for the roles of the app"
  policy      = local.boundary_with_model_role
}

resource "aws_iam_policy" "pipeline" {
  for_each = toset(flatten([for role in local.roles : role.policies]))

  name   = "${local.pipeline}-${each.key}"
  policy = templatefile("${path.module}/policies/${each.key}.json.tftpl", local.values)
}

resource "aws_iam_role" "pipeline" {
  for_each = local.roles

  name                 = "${local.pipeline}-${each.key}"
  max_session_duration = 3600

  assume_role_policy = templatefile("${path.module}/policies/trust.json.tftpl", {
    provider_arn  = local.provider_arn
    subject       = "repo:${local.subject_repository}:environment:${each.value.environment}"
    repository_id = var.github_repository_id
    owner_id      = var.github_repository_owner_id
    workflow_ref  = "${var.github_repository}/.github/workflows/deploy.yml@refs/heads/main"
  })

  depends_on = [aws_iam_openid_connect_provider.github]
}

resource "aws_iam_role_policy_attachment" "pipeline" {
  for_each = {
    for pair in flatten([
      for name, role in local.roles : [for policy in role.policies : { role = name, policy = policy }]
    ]) : "${pair.role}/${pair.policy}" => pair
  }

  role       = aws_iam_role.pipeline[each.value.role].name
  policy_arn = aws_iam_policy.pipeline[each.value.policy].arn
}

# The hand-over from the plan job to the apply job holds the saved plan, which
# has secrets in it. Nothing else in the bucket expires.
resource "aws_s3_bucket_lifecycle_configuration" "state" {
  bucket = var.state_bucket_name

  rule {
    id     = "expire-deploy-runs"
    status = "Enabled"

    filter {
      prefix = "deploy-runs/"
    }

    expiration {
      days = 14
    }

    noncurrent_version_expiration {
      noncurrent_days = 1
    }
  }
}
