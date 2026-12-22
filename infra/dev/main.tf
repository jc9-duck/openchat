# The single development root configuration. F-12 adds the static frontend in
# frontend.tf; later issues add their resources here.

locals {
  default_tags = {
    Project     = "openchat"
    Environment = "dev"
    Owner       = "jc9-duck"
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
