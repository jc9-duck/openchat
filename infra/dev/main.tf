# The single development root configuration. It intentionally declares no
# resources yet; later issues add them here.

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = "openchat"
      Environment = "dev"
      Owner       = "jc9-duck"
      CostCenter  = "openchat"
      ManagedBy   = "opentofu"
    }
  }
}
