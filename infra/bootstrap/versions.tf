terraform {
  # 1.10 is the first OpenTofu release with S3 native locking (use_lockfile).
  required_version = ">= 1.10.0, < 2.0.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = "openchat"
      Environment = "shared"
      Owner       = "jc9-duck"
      CostCenter  = "openchat"
      ManagedBy   = "opentofu"
    }
  }
}
