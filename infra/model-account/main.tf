# #334, temporary: a role in another account that the app's chat and model check
# functions assume to call models, while the app account's model limits are zero.
# Applied by the owner with credentials for that other account. See README.md.

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      project = "conceptchat"
    }
  }
}

data "aws_caller_identity" "current" {}
data "aws_partition" "current" {}

locals {
  # The same lists infra/dev reads (chat.tf). Apply again after changing them.
  model_config = jsondecode(file("${path.module}/../../config/models.json"))

  model_arns = [
    for family in local.model_config.discovery.families :
    "arn:${data.aws_partition.current.partition}:bedrock:${var.aws_region}::foundation-model/${family.prefix}*"
  ]

  excluded_model_arns = [
    for part in local.model_config.discovery.exclude :
    "arn:${data.aws_partition.current.partition}:bedrock:${var.aws_region}::foundation-model/*${part}*"
  ]

  # The two functions' roles in infra/dev.
  app_roles = [
    for name in ["openchat-dev-api-chat", "openchat-dev-model-check"] :
    "arn:${data.aws_partition.current.partition}:iam::${var.app_account_id}:role/${name}"
  ]
}

resource "aws_iam_role" "model_invoke" {
  name        = "conceptchat-model-invoke"
  description = "Invoke models for the ConceptChat app account - temporary"

  # Trusts the app account, narrowed to the two roles by their ARNs. Naming the
  # roles as principals would break the trust when one is recreated.
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { AWS = "arn:${data.aws_partition.current.partition}:iam::${var.app_account_id}:root" }
      Action    = "sts:AssumeRole"
      Condition = {
        ArnEquals = { "aws:PrincipalArn" = local.app_roles }
      }
    }]
  })

  lifecycle {
    precondition {
      condition     = data.aws_caller_identity.current.account_id != var.app_account_id
      error_message = "These credentials are for the app account. Use credentials for the account that has the model limits."
    }
  }
}

# Invoke only: no AWS Marketplace permission, so nothing can subscribe to a model.
resource "aws_iam_role_policy" "model_invoke" {
  name = "invoke-model"
  role = aws_iam_role.model_invoke.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "bedrock:InvokeModelWithResponseStream"
        Resource = local.model_arns
      },
      {
        Effect   = "Deny"
        Action   = "bedrock:InvokeModelWithResponseStream"
        Resource = local.excluded_model_arns
      },
    ]
  })
}
