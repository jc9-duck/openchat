# F-29: what the chat function needs beyond its route (api.tf): the usage count
# that caps spending, and permission to invoke the approved model families.

locals {
  # Also read by the chat function and the web app. See config/README.md.
  model_config = jsondecode(file("${path.module}/../../config/models.json"))

  # The families the daily check may discover (#162). Chat and the check share
  # this, so a model chat may not call never passes.
  model_arns = [
    for family in local.model_config.discovery.families :
    "arn:aws:bedrock:${var.aws_region}::foundation-model/${family.prefix}*"
  ]

  # The excluded name parts (#179): denied to chat and the check, so that the
  # family wildcards above do not reach them.
  excluded_model_arns = [
    for part in local.model_config.discovery.exclude :
    "arn:aws:bedrock:${var.aws_region}::foundation-model/*${part}*"
  ]
}

# One item per UTC day and month, holding a date and a number. Billed only per
# request and for storage; encrypted with a key that AWS owns, at no charge.
# Deleting the table, or an item, resets that count.
resource "aws_dynamodb_table" "chat_usage" {
  count = local.cognito_count

  name         = "openchat-dev-chat-usage"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "period"

  attribute {
    name = "period"
    type = "S"
  }

  ttl {
    attribute_name = "expiresAt"
    enabled        = true
  }
}

# Usage audit records without content (#254): per reply, and a running total per
# user that #228 can read. Billed per request and for storage only; encrypted
# with a key that AWS owns, at no charge. No point-in-time recovery, so that an
# expired record is gone. The table stays in strict mode, so earlier records
# expire as they would have.
resource "aws_dynamodb_table" "usage_audit" {
  count = local.cognito_count

  name                        = "openchat-dev-usage-audit"
  billing_mode                = "PAY_PER_REQUEST"
  hash_key                    = "sub"
  range_key                   = "id"
  deletion_protection_enabled = true

  attribute {
    name = "sub"
    type = "S"
  }

  attribute {
    name = "id"
    type = "S"
  }

  ttl {
    attribute_name = "expiresAt"
    enabled        = true
  }
}

# A spending budget for each user (#228): the user's ID, what was granted and is
# left, and whether they are exempt. Written in both audit modes, and items do
# not expire. Billed per request and for storage only; encrypted with a key that
# AWS owns, at no charge. Without the table or the permission, chat is refused.
resource "aws_dynamodb_table" "tester_budget" {
  count = local.cognito_count

  name                        = "openchat-dev-tester-budget"
  billing_mode                = "PAY_PER_REQUEST"
  hash_key                    = "sub"
  deletion_protection_enabled = true

  attribute {
    name = "sub"
    type = "S"
  }
}

resource "aws_iam_role_policy" "chat" {
  count = local.cognito_count

  name = "invoke-model-and-count"
  role = aws_iam_role.api_function["chat"].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        # ConverseStream is authorized by this action. Only the approved
        # open-weight models, and no AWS Marketplace permission, so nothing here
        # can subscribe to a model.
        Effect   = "Allow"
        Action   = "bedrock:InvokeModelWithResponseStream"
        Resource = local.model_arns
      },
      {
        Effect   = "Deny"
        Action   = "bedrock:InvokeModelWithResponseStream"
        Resource = local.excluded_model_arns
      },
      {
        # To allow a discovered model only while the last check offers it.
        Effect   = "Allow"
        Action   = "dynamodb:GetItem"
        Resource = aws_dynamodb_table.model_status[0].arn
      },
      {
        # A transaction of updates needs only this.
        Effect   = "Allow"
        Action   = "dynamodb:UpdateItem"
        Resource = aws_dynamodb_table.chat_usage[0].arn
      },
      {
        # To take from and give back to the user's budget (#228).
        Effect   = "Allow"
        Action   = "dynamodb:UpdateItem"
        Resource = aws_dynamodb_table.tester_budget[0].arn
      },
      ],
      # To write usage records (#254): it cannot query or scan them, and has
      # nothing here in strict mode. A transaction of updates needs only this.
      var.usage_audit_mode == "strict" ? [] : [{
        Effect   = "Allow"
        Action   = "dynamodb:UpdateItem"
        Resource = aws_dynamodb_table.usage_audit[0].arn
      }],
      # To call models through another account (#334), only while that is set.
      local.model_role_statements
    )
  })
}
