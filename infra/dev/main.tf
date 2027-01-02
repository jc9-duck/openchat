# The single development root configuration. F-12 adds the static frontend in
# frontend.tf; later issues add their resources here.

locals {
  # The address the browser uses. Without a custom domain it is known only
  # after the distribution exists, so nothing the distribution depends on may
  # use it: that would be a cycle.
  site_url = var.use_custom_domain ? "https://${var.site_domain_name}" : "https://${aws_cloudfront_distribution.site.domain_name}"

  # The Vite dev and preview servers.
  local_dev_url = "http://localhost:5173"

  # #4: the deploy pipeline may change only roles that have this boundary.
  role_boundary_arn = (var.role_boundary_name == null ? null
    : "arn:aws:iam::${data.aws_caller_identity.current.account_id}:policy/${var.role_boundary_name}"
  )

  # #334: nothing at all while model_role_arn is blank.
  model_role_environment = var.model_role_arn == "" ? {} : { MODEL_ROLE_ARN = var.model_role_arn }
  model_role_statements = var.model_role_arn == "" ? [] : [{
    Effect   = "Allow"
    Action   = "sts:AssumeRole"
    Resource = var.model_role_arn
  }]

  default_tags = {
    Project     = "openchat"
    Environment = "dev"
    Owner       = var.owner_tag
    CostCenter  = "openchat"
    ManagedBy   = "opentofu"
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = local.default_tags
  }
}

# CloudFront only accepts ACM certificates from us-east-1.
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"

  default_tags {
    tags = local.default_tags
  }
}
