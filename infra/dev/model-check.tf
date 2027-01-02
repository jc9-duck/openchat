# #154, #162: which models answer. A function asks each open-weight model
# Bedrock lists, once a day and when deploy.sh --check-models asks (#185),
# and stores the result. GET /models and chat (api.tf) read it. No alarm: the free allowance of ten is used up.
# This result is the whole model list, and it is kept however old (#171). Costs:
# docs/cost.md.

locals {
  model_check_name = "openchat-dev-model-check"
}

# One item holding the latest result. Billed only per request and for storage.
# Deleting it leaves no model to offer until the next check.
resource "aws_dynamodb_table" "model_status" {
  count = local.cognito_count

  name         = "openchat-dev-model-status"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "id"

  attribute {
    name = "id"
    type = "S"
  }
}

# The route behind GET /models can only read the result.
resource "aws_iam_role_policy" "models" {
  count = local.cognito_count

  name = "read-model-status"
  role = aws_iam_role.api_function["models"].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = "dynamodb:GetItem"
      # The model list, and the caller's own budget, to show what is left (#228).
      Resource = [aws_dynamodb_table.model_status[0].arn, aws_dynamodb_table.tester_budget[0].arn]
    }]
  })
}

data "archive_file" "model_check" {
  count = local.cognito_count

  type             = "zip"
  source_file      = "${path.module}/../../src/api/dist/model-check/index.mjs"
  output_path      = "${path.module}/.terraform/model-check.zip"
  output_file_mode = "0644"
}

resource "aws_cloudwatch_log_group" "model_check" {
  count = local.cognito_count

  name              = "/aws/lambda/${local.model_check_name}"
  retention_in_days = 14
}

resource "aws_iam_role" "model_check" {
  count = local.cognito_count

  permissions_boundary = local.role_boundary_arn

  name = local.model_check_name

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "model_check" {
  count = local.cognito_count

  name = "probe-models"
  role = aws_iam_role.model_check[0].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.model_check[0].arn}:*"
      },
      {
        # The same models as chat (chat.tf), so that a model chat may not call
        # is not reported as working.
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
        # Listing has no resource to narrow it to.
        Effect   = "Allow"
        Action   = "bedrock:ListFoundationModels"
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:PutItem"]
        Resource = aws_dynamodb_table.model_status[0].arn
      },
      ],
      # To call models through another account (#334), only while that is set.
      local.model_role_statements
    )
  })
}

resource "aws_lambda_function" "model_check" {
  count = local.cognito_count

  function_name = local.model_check_name
  role          = aws_iam_role.model_check[0].arn
  runtime       = "nodejs24.x"
  handler       = "index.handler"
  architectures = ["arm64"]
  memory_size   = 256
  # Models are asked side by side, and each model's levels in turn: four levels,
  # each a 30-second test and a 175-second retry, still fit.
  timeout = 900

  filename         = data.archive_file.model_check[0].output_path
  source_code_hash = data.archive_file.model_check[0].output_base64sha256

  environment {
    variables = merge(local.model_role_environment, {
      # With chat off, no model is called.
      CHAT_ENABLED = tostring(var.chat_enabled)
      # With tools or web search on, the check also tests which models can use
      # a tool (#150, #242).
      TOOLS_ENABLED     = tostring(local.tools_count > 0)
      MAX_OUTPUT_TOKENS = tostring(var.chat_max_output_tokens)
      # The time chat gives a model: its function's timeout less 5 seconds.
      CALL_TIMEOUT_MS = tostring((local.api_routes.chat.timeout - 5) * 1000)
      STATUS_TABLE    = aws_dynamodb_table.model_status[0].name
    })
  }

  depends_on = [aws_iam_role_policy.model_check, aws_cloudwatch_log_group.model_check]
}

# A failed run is not repeated: each one calls every model, and is billed.
resource "aws_lambda_function_event_invoke_config" "model_check" {
  count = local.cognito_count

  function_name                = aws_lambda_function.model_check[0].function_name
  maximum_retry_attempts       = 0
  maximum_event_age_in_seconds = 3600
}

resource "aws_iam_role" "model_check_schedule" {
  count = local.cognito_count

  permissions_boundary = local.role_boundary_arn

  name = "${local.model_check_name}-schedule"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "scheduler.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = {
        StringEquals = {
          "aws:SourceAccount" = data.aws_caller_identity.current.account_id
          "aws:SourceArn"     = "arn:aws:scheduler:${var.aws_region}:${data.aws_caller_identity.current.account_id}:schedule-group/default"
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "model_check_schedule" {
  count = local.cognito_count

  name = "invoke-model-check"
  role = aws_iam_role.model_check_schedule[0].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "lambda:InvokeFunction"
      Resource = aws_lambda_function.model_check[0].arn
    }]
  })
}

resource "aws_scheduler_schedule" "model_check" {
  count = local.cognito_count

  name                = local.model_check_name
  description         = "Daily check of which models answer"
  schedule_expression = "rate(1 day)"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.model_check[0].arn
    role_arn = aws_iam_role.model_check_schedule[0].arn

    # Retries delivery only; the function itself is not rerun (above).
    retry_policy {
      maximum_retry_attempts       = 2
      maximum_event_age_in_seconds = 3600
    }
  }

  depends_on = [aws_iam_role_policy.model_check_schedule]
}
