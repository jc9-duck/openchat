# F-19 to F-25 (#139): saved conversations. Nothing here is used unless a user
# chooses to save. See docs/adr/0001-zero-data-retention.md and infra/README.md.
#
# One role reaches the data, and only the signed-in user can unlock it: the
# function passes that user's ID token to STS, which verifies it. The role's
# policy and each key's policy then allow only that token's sub. The function's
# own role reaches no data at all.

locals {
  # Without "https://". IAM names token claims "<this>:sub" and "<this>:aud".
  issuer_host = var.enable_cognito ? "cognito-idp.${var.aws_region}.amazonaws.com/${aws_cognito_user_pool.main[0].id}" : ""

  conversation_slots = var.enable_cognito ? var.conversation_users : {}

  # Slot => sub, for users who have signed in and been mapped.
  conversation_subs = { for slot, user in local.conversation_slots : slot => user.sub if user.sub != null }

  # A slot gets a key from here unless it brings its own.
  conversation_own_keys = toset([for slot, user in local.conversation_slots : slot if user.kms_key_arn == null])

  conversation_key_arns = {
    for slot, user in local.conversation_slots :
    slot => user.kms_key_arn != null ? user.kms_key_arn : aws_kms_key.conversation[slot].arn
  }

  conversation_external_keys = [for user in values(local.conversation_slots) : user.kms_key_arn if user.kms_key_arn != null]

  # The browser adds the ID token in X-Id-Token.
  conversation_paths = {
    conversations = ["GET"]
    conversation  = ["GET", "PUT", "DELETE"]
  }

  conversation_resources = {
    for pair in setproduct(keys(local.apis), keys(local.conversation_paths)) :
    "${pair[0]}/${pair[1]}" => { api = pair[0], path = pair[1] }
  }

  conversation_methods = merge([
    for key, resource in local.conversation_resources : {
      for method in local.conversation_paths[resource.path] :
      "${key}/${method}" => merge(resource, { resource = key, method = method })
    }
  ]...)

  conversation_data_role = one(aws_iam_role.conversation_data[*].arn)
}

# ---------------------------------------------------------------------------
# The role a signed-in user unlocks
# ---------------------------------------------------------------------------

resource "aws_iam_openid_connect_provider" "cognito" {
  count = local.cognito_count

  url            = "https://${local.issuer_host}"
  client_id_list = [aws_cognito_user_pool_client.web[0].id]
}

resource "aws_iam_role" "conversation_data" {
  count = local.cognito_count

  name                 = "openchat-dev-conversations-user"
  max_session_duration = 3600

  # Only an ID token from this app, for a mapped user. With nobody mapped, the
  # placeholder matches no sub.
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = aws_iam_openid_connect_provider.cognito[0].arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "${local.issuer_host}:aud" = aws_cognito_user_pool_client.web[0].id
          "${local.issuer_host}:sub" = length(local.conversation_subs) > 0 ? values(local.conversation_subs) : ["unmapped"]
        }
      }
    }]
  })
}

# "$${...:sub}" reaches IAM as a variable, filled in from the session's token.
resource "aws_iam_role_policy" "conversation_data" {
  count = local.cognito_count

  name = "own-conversations-only"
  role = aws_iam_role.conversation_data[0].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        Effect = "Allow"
        Action = [
          "s3:PutObject",
          "s3:GetObject",
          "s3:GetObjectVersion",
          "s3:DeleteObjectVersion",
          "s3:BypassGovernanceRetention",
        ]
        Resource = "${aws_s3_bucket.conversations[0].arn}/users/$${${local.issuer_host}:sub}/*"
      },
      {
        Effect   = "Allow"
        Action   = "s3:ListBucketVersions"
        Resource = aws_s3_bucket.conversations[0].arn
        Condition = {
          StringLike = { "s3:prefix" = "users/$${${local.issuer_host}:sub}/*" }
        }
      },
      {
        Effect = "Allow"
        Action = [
          "dynamodb:GetItem",
          "dynamodb:PutItem",
          "dynamodb:UpdateItem",
          "dynamodb:DeleteItem",
          "dynamodb:Query",
        ]
        Resource = aws_dynamodb_table.conversations[0].arn
        Condition = {
          "ForAllValues:StringEquals" = { "dynamodb:LeadingKeys" = "$${${local.issuer_host}:sub}" }
        }
      },
      ],
      # A key in this account needs no statement here: its own policy grants the
      # role. A key in another account needs both.
      length(local.conversation_external_keys) == 0 ? [] : [{
        Effect   = "Allow"
        Action   = ["kms:Encrypt", "kms:Decrypt", "kms:GenerateDataKey"]
        Resource = local.conversation_external_keys
      }]
    )
  })
}

# ---------------------------------------------------------------------------
# One key per user
# ---------------------------------------------------------------------------

resource "aws_kms_key" "conversation" {
  for_each = local.conversation_own_keys

  description             = "OpenChat dev saved conversations - ${each.key}"
  enable_key_rotation     = true
  deletion_window_in_days = 30

  # Administration and use are separate. The account may manage the key but not
  # encrypt, decrypt, or create grants. Use is for the data role, and only in a
  # session whose sub is this key's owner. An unmapped key has no user at all.
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([{
      Sid       = "Administer"
      Effect    = "Allow"
      Principal = { AWS = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root" }
      Action = [
        "kms:DescribeKey",
        "kms:GetKeyPolicy",
        "kms:PutKeyPolicy",
        "kms:ListKeyPolicies",
        "kms:GetKeyRotationStatus",
        "kms:ListKeyRotations",
        "kms:EnableKeyRotation",
        "kms:DisableKeyRotation",
        "kms:EnableKey",
        "kms:DisableKey",
        "kms:UpdateKeyDescription",
        "kms:ListResourceTags",
        "kms:TagResource",
        "kms:UntagResource",
        "kms:ListGrants",
        "kms:RevokeGrant",
        "kms:CreateAlias",
        "kms:UpdateAlias",
        "kms:DeleteAlias",
        "kms:ScheduleKeyDeletion",
        "kms:CancelKeyDeletion",
      ]
      Resource = "*"
      }],
      contains(keys(local.conversation_subs), each.key) ? [{
        Sid       = "OwnerSessionOnly"
        Effect    = "Allow"
        Principal = { AWS = aws_iam_role.conversation_data[0].arn }
        Action    = ["kms:Encrypt", "kms:Decrypt", "kms:GenerateDataKey", "kms:DescribeKey"]
        Resource  = "*"
        Condition = {
          StringEquals = { "${local.issuer_host}:sub" = local.conversation_subs[each.key] }
        }
      }] : []
    )
  })

  # Deleting a key makes everything it encrypted unreadable for good.
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_kms_alias" "conversation" {
  for_each = local.conversation_own_keys

  name          = "alias/openchat-dev-${each.key}"
  target_key_id = aws_kms_key.conversation[each.key].key_id
}

# ---------------------------------------------------------------------------
# Documents: versioned, locked, and written only by a user's session
# ---------------------------------------------------------------------------

resource "aws_s3_bucket" "conversations" {
  count = local.cognito_count

  bucket_prefix       = "openchat-dev-conversations-"
  object_lock_enabled = true

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_versioning" "conversations" {
  count = local.cognito_count

  bucket = aws_s3_bucket.conversations[0].id

  versioning_configuration {
    status = "Enabled"
  }
}

# Governance mode: a version cannot be removed before the lock expires except
# with s3:BypassGovernanceRetention, which the bucket policy leaves to users.
resource "aws_s3_bucket_object_lock_configuration" "conversations" {
  count = local.cognito_count

  bucket = aws_s3_bucket.conversations[0].id

  rule {
    default_retention {
      mode = "GOVERNANCE"
      days = var.conversation_lock_days
    }
  }

  depends_on = [aws_s3_bucket_versioning.conversations]
}

resource "aws_s3_bucket_public_access_block" "conversations" {
  count = local.cognito_count

  bucket = aws_s3_bucket.conversations[0].id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "conversations" {
  count = local.cognito_count

  bucket = aws_s3_bucket.conversations[0].id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

# The default is only a backstop: the policy requires every write to name the
# owner's key. No Bucket Key, so each KMS use is tied to one object.
resource "aws_s3_bucket_server_side_encryption_configuration" "conversations" {
  count = local.cognito_count

  bucket = aws_s3_bucket.conversations[0].id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }

    blocked_encryption_types = ["SSE-C"]
  }
}

resource "aws_s3_bucket_policy" "conversations" {
  count = local.cognito_count

  bucket = aws_s3_bucket.conversations[0].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [{
        Sid       = "DenyInsecureTransport"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = [aws_s3_bucket.conversations[0].arn, "${aws_s3_bucket.conversations[0].arn}/*"]
        Condition = { Bool = { "aws:SecureTransport" = "false" } }
        },
        {
          Sid       = "DenyWithoutKms"
          Effect    = "Deny"
          Principal = "*"
          Action    = "s3:PutObject"
          Resource  = "${aws_s3_bucket.conversations[0].arn}/*"
          Condition = { StringNotEquals = { "s3:x-amz-server-side-encryption" = "aws:kms" } }
      }],
      # A write into a user's folder must use that user's key.
      [for slot, sub in local.conversation_subs : {
        Sid       = "DenyOtherKey${replace(slot, "-", "")}"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:PutObject"
        Resource  = "${aws_s3_bucket.conversations[0].arn}/users/${sub}/*"
        Condition = { ArnNotEquals = { "s3:x-amz-server-side-encryption-aws-kms-key-id" = local.conversation_key_arns[slot] } }
      }],
      # Nobody else may write or remove, account administrators included.
      # Teardown removes this statement: see infra/README.md.
      var.conversation_teardown ? [] : [{
        Sid       = "DenyChangesExceptByUsers"
        Effect    = "Deny"
        Principal = "*"
        Action = [
          "s3:PutObject",
          "s3:DeleteObject",
          "s3:DeleteObjectVersion",
          "s3:BypassGovernanceRetention",
          "s3:PutObjectRetention",
          "s3:PutObjectLegalHold",
        ]
        Resource  = "${aws_s3_bucket.conversations[0].arn}/*"
        Condition = { ArnNotEquals = { "aws:PrincipalArn" = local.conversation_data_role } }
      }]
    )
  })

  depends_on = [aws_s3_bucket_public_access_block.conversations]
}

# ---------------------------------------------------------------------------
# Entries: one per saved conversation. Encrypted with a key AWS owns; the title
# is also encrypted with the user's key. No point-in-time recovery, so that a
# delete is final.
# ---------------------------------------------------------------------------

resource "aws_dynamodb_table" "conversations" {
  count = local.cognito_count

  name                        = "openchat-dev-conversations"
  billing_mode                = "PAY_PER_REQUEST"
  hash_key                    = "sub"
  range_key                   = "id"
  deletion_protection_enabled = !var.conversation_teardown

  attribute {
    name = "sub"
    type = "S"
  }

  attribute {
    name = "id"
    type = "S"
  }

  point_in_time_recovery {
    enabled = false
  }
}

resource "aws_dynamodb_resource_policy" "conversations" {
  count = var.conversation_teardown ? 0 : local.cognito_count

  resource_arn = aws_dynamodb_table.conversations[0].arn

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "DenyWritesExceptByUsers"
      Effect    = "Deny"
      Principal = "*"
      Action = [
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
        "dynamodb:BatchWriteItem",
        "dynamodb:PartiQLInsert",
        "dynamodb:PartiQLUpdate",
        "dynamodb:PartiQLDelete",
      ]
      Resource  = aws_dynamodb_table.conversations[0].arn
      Condition = { ArnNotEquals = { "aws:PrincipalArn" = local.conversation_data_role } }
    }]
  })
}

# ---------------------------------------------------------------------------
# Function: its own role may only write its logs
# ---------------------------------------------------------------------------

data "archive_file" "conversations" {
  count = local.cognito_count

  type             = "zip"
  source_file      = "${path.module}/../../src/api/dist/conversations/index.mjs"
  output_path      = "${path.module}/.terraform/api-conversations.zip"
  output_file_mode = "0644"
}

resource "aws_cloudwatch_log_group" "conversations" {
  count = local.cognito_count

  name              = "/aws/lambda/openchat-dev-api-conversations"
  retention_in_days = 14
}

resource "aws_iam_role" "conversations_function" {
  count = local.cognito_count

  name = "openchat-dev-api-conversations"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "conversations_function" {
  count = local.cognito_count

  name = "write-own-logs"
  role = aws_iam_role.conversations_function[0].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "${aws_cloudwatch_log_group.conversations[0].arn}:*"
    }]
  })
}

resource "aws_lambda_function" "conversations" {
  count = local.cognito_count

  function_name = "openchat-dev-api-conversations"
  role          = aws_iam_role.conversations_function[0].arn
  runtime       = "nodejs24.x"
  handler       = "index.handler"
  architectures = ["arm64"]
  memory_size   = 512
  timeout       = 20

  filename         = data.archive_file.conversations[0].output_path
  source_code_hash = data.archive_file.conversations[0].output_base64sha256

  environment {
    variables = {
      CLIENT_ID         = aws_cognito_user_pool_client.web[0].id
      BUCKET            = aws_s3_bucket.conversations[0].bucket
      TABLE             = aws_dynamodb_table.conversations[0].name
      DATA_ROLE_ARN     = aws_iam_role.conversation_data[0].arn
      USER_KEYS         = jsonencode({ for slot, sub in local.conversation_subs : sub => local.conversation_key_arns[slot] })
      MAX_CONVERSATIONS = tostring(var.conversation_max_count)
      MAX_MESSAGES      = tostring(var.conversation_max_messages)
      MAX_BYTES         = tostring(var.conversation_max_bytes)
      MAX_VERSIONS      = tostring(var.conversation_max_versions)
    }
  }

  depends_on = [aws_iam_role_policy.conversations_function, aws_cloudwatch_log_group.conversations]
}

resource "aws_lambda_permission" "conversations" {
  for_each = local.conversation_methods

  statement_id  = "apigateway-${each.value.api}-${each.value.path}-${each.value.method}"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.conversations[0].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn = join("", [
    "${aws_api_gateway_rest_api.main[each.value.api].execution_arn}/${local.api_stage}/${each.value.method}/conversations",
    each.value.path == "conversation" ? "/*" : "",
  ])
  source_account = data.aws_caller_identity.current.account_id
}

# ---------------------------------------------------------------------------
# Routes, on both APIs: /conversations and /conversations/{id}
# ---------------------------------------------------------------------------

resource "aws_api_gateway_resource" "conversations" {
  for_each = local.apis

  rest_api_id = aws_api_gateway_rest_api.main[each.key].id
  parent_id   = aws_api_gateway_rest_api.main[each.key].root_resource_id
  path_part   = "conversations"
}

resource "aws_api_gateway_resource" "conversation" {
  for_each = local.apis

  rest_api_id = aws_api_gateway_rest_api.main[each.key].id
  parent_id   = aws_api_gateway_resource.conversations[each.key].id
  path_part   = "{id}"
}

locals {
  conversation_resource_ids = merge(
    { for api, resource in aws_api_gateway_resource.conversations : "${api}/conversations" => resource.id },
    { for api, resource in aws_api_gateway_resource.conversation : "${api}/conversation" => resource.id },
  )
}

resource "aws_api_gateway_method" "conversations" {
  for_each = local.conversation_methods

  rest_api_id          = aws_api_gateway_rest_api.main[each.value.api].id
  resource_id          = local.conversation_resource_ids[each.value.resource]
  http_method          = each.value.method
  authorization        = "COGNITO_USER_POOLS"
  authorizer_id        = aws_api_gateway_authorizer.cognito[each.value.api].id
  authorization_scopes = ["openid"]
}

resource "aws_api_gateway_integration" "conversations" {
  for_each = local.conversation_methods

  rest_api_id             = aws_api_gateway_rest_api.main[each.value.api].id
  resource_id             = local.conversation_resource_ids[each.value.resource]
  http_method             = aws_api_gateway_method.conversations[each.key].http_method
  type                    = "AWS_PROXY"
  integration_http_method = "POST"
  uri                     = aws_lambda_function.conversations[0].invoke_arn
}

resource "aws_api_gateway_method" "conversations_options" {
  for_each = local.conversation_resources

  rest_api_id   = aws_api_gateway_rest_api.main[each.value.api].id
  resource_id   = local.conversation_resource_ids[each.key]
  http_method   = "OPTIONS"
  authorization = "NONE"
}

resource "aws_api_gateway_integration" "conversations_options" {
  for_each = local.conversation_resources

  rest_api_id = aws_api_gateway_rest_api.main[each.value.api].id
  resource_id = local.conversation_resource_ids[each.key]
  http_method = aws_api_gateway_method.conversations_options[each.key].http_method
  type        = "MOCK"

  request_templates = {
    "application/json" = jsonencode({ statusCode = 200 })
  }
}

resource "aws_api_gateway_method_response" "conversations_options" {
  for_each = local.conversation_resources

  rest_api_id = aws_api_gateway_rest_api.main[each.value.api].id
  resource_id = local.conversation_resource_ids[each.key]
  http_method = aws_api_gateway_method.conversations_options[each.key].http_method
  status_code = "200"

  response_parameters = {
    "method.response.header.Access-Control-Allow-Headers" = true
    "method.response.header.Access-Control-Allow-Methods" = true
    "method.response.header.Access-Control-Allow-Origin"  = true
  }
}

resource "aws_api_gateway_integration_response" "conversations_options" {
  for_each = local.conversation_resources

  rest_api_id = aws_api_gateway_rest_api.main[each.value.api].id
  resource_id = local.conversation_resource_ids[each.key]
  http_method = aws_api_gateway_method.conversations_options[each.key].http_method
  status_code = aws_api_gateway_method_response.conversations_options[each.key].status_code

  response_parameters = {
    "method.response.header.Access-Control-Allow-Headers" = "'Authorization,Content-Type,X-Id-Token'"
    "method.response.header.Access-Control-Allow-Methods" = "'${join(",", local.conversation_paths[each.value.path])},OPTIONS'"
    "method.response.header.Access-Control-Allow-Origin"  = "'${local.apis[each.value.api].origin}'"
  }

  depends_on = [aws_api_gateway_integration.conversations_options]
}
