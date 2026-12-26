# F-16 and F-17: the base API. See infra/README.md.
#
# There are two Regional REST APIs built from the same definition and functions.
# Each allows exactly one browser origin, because a gateway error response such
# as a 401 can carry only a fixed Access-Control-Allow-Origin value. The API
# exists only with Cognito, which it needs for authorization.
#
# POST /chat (F-29, F-30) streams its response: a STREAM integration that
# invokes the function with response streaming. Its table and Bedrock access are
# in chat.tf.

locals {
  apis = var.enable_cognito ? {
    web = {
      origin     = "https://${var.site_domain_name}"
      rate_limit = 2
      burst      = 10
      # One chat every 10 seconds. The spending cap is the count in chat.tf.
      chat_rate_limit = 0.1
      chat_burst      = 3
    }
    local = {
      origin          = "http://localhost:5173"
      rate_limit      = 1
      burst           = 5
      chat_rate_limit = 0.05
      chat_burst      = 2
    }
  } : {}

  api_stage = "dev"

  # Each route is one function and one resource under the API root.
  api_routes = var.enable_cognito ? {
    health = { method = "GET", authenticated = false, stream = false, memory = 128, timeout = 5, environment = {} }
    me = {
      method        = "GET"
      authenticated = true
      stream        = false
      memory        = 128
      timeout       = 5
      environment   = { CLIENT_ID = aws_cognito_user_pool_client.web[0].id }
    }
    chat = {
      method        = "POST"
      authenticated = true
      stream        = true
      memory        = 256
      timeout       = 60
      environment = {
        CLIENT_ID         = aws_cognito_user_pool_client.web[0].id
        CHAT_ENABLED      = tostring(var.chat_enabled)
        DAILY_LIMIT       = tostring(var.chat_daily_limit)
        MONTHLY_LIMIT     = tostring(var.chat_monthly_limit)
        MAX_OUTPUT_TOKENS = tostring(var.chat_max_output_tokens)
        USAGE_TABLE       = aws_dynamodb_table.chat_usage[0].name
      }
    }
  } : {}

  # Every route on every API.
  api_methods = {
    for pair in setproduct(keys(local.apis), keys(local.api_routes)) :
    "${pair[0]}/${pair[1]}" => { api = pair[0], route = pair[1] }
  }
}

# ---------------------------------------------------------------------------
# Functions
# ---------------------------------------------------------------------------

# Built by `npm run build` in src/api (infra/deploy.sh does this).
data "archive_file" "api" {
  for_each = local.api_routes

  type             = "zip"
  source_file      = "${path.module}/../../src/api/dist/${each.key}/index.mjs"
  output_path      = "${path.module}/.terraform/api-${each.key}.zip"
  output_file_mode = "0644"
}

# Created here so retention is bounded; the roles cannot create log groups.
resource "aws_cloudwatch_log_group" "api_function" {
  for_each = local.api_routes

  name              = "/aws/lambda/openchat-dev-api-${each.key}"
  retention_in_days = 14
}

resource "aws_iam_role" "api_function" {
  for_each = local.api_routes

  name = "openchat-dev-api-${each.key}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

# Every function may write its own logs. Only chat has more (chat.tf).
resource "aws_iam_role_policy" "api_function" {
  for_each = local.api_routes

  name = "write-own-logs"
  role = aws_iam_role.api_function[each.key].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "${aws_cloudwatch_log_group.api_function[each.key].arn}:*"
    }]
  })
}

resource "aws_lambda_function" "api" {
  for_each = local.api_routes

  function_name = "openchat-dev-api-${each.key}"
  role          = aws_iam_role.api_function[each.key].arn
  runtime       = "nodejs24.x"
  handler       = "index.handler"
  architectures = ["arm64"]
  memory_size   = each.value.memory
  timeout       = each.value.timeout

  # -1 leaves the function in the account's shared pool.
  reserved_concurrent_executions = each.key == "chat" ? var.chat_reserved_concurrency : -1

  filename         = data.archive_file.api[each.key].output_path
  source_code_hash = data.archive_file.api[each.key].output_base64sha256

  dynamic "environment" {
    for_each = length(each.value.environment) > 0 ? [each.value.environment] : []

    content {
      variables = environment.value
    }
  }

  depends_on = [aws_iam_role_policy.api_function, aws_iam_role_policy.chat, aws_cloudwatch_log_group.api_function]
}

# Only this route on these APIs, in this account, may invoke the function.
resource "aws_lambda_permission" "api" {
  for_each = local.api_methods

  statement_id   = "apigateway-${each.value.api}"
  action         = "lambda:InvokeFunction"
  function_name  = aws_lambda_function.api[each.value.route].function_name
  principal      = "apigateway.amazonaws.com"
  source_arn     = "${aws_api_gateway_rest_api.main[each.value.api].execution_arn}/${local.api_stage}/${local.api_routes[each.value.route].method}/${each.value.route}"
  source_account = data.aws_caller_identity.current.account_id
}

# ---------------------------------------------------------------------------
# REST APIs, routes, and authorization
# ---------------------------------------------------------------------------

resource "aws_api_gateway_rest_api" "main" {
  for_each = local.apis

  name        = "openchat-dev-${each.key}"
  description = "OpenChat dev API - browser origin ${each.value.origin}"

  # Regional allows a five minute idle timeout on streamed responses (F-30).
  endpoint_configuration {
    types = ["REGIONAL"]
  }
}

resource "aws_api_gateway_authorizer" "cognito" {
  for_each = local.apis

  name            = "cognito"
  rest_api_id     = aws_api_gateway_rest_api.main[each.key].id
  type            = "COGNITO_USER_POOLS"
  provider_arns   = [aws_cognito_user_pool.main[0].arn]
  identity_source = "method.request.header.Authorization"

  # No result caching: every request is checked.
  authorizer_result_ttl_in_seconds = 0
}

resource "aws_api_gateway_resource" "route" {
  for_each = local.api_methods

  rest_api_id = aws_api_gateway_rest_api.main[each.value.api].id
  parent_id   = aws_api_gateway_rest_api.main[each.value.api].root_resource_id
  path_part   = each.value.route
}

# Requiring a scope is what makes the authorizer expect an access token. Without
# one it would accept ID tokens. Managed login access tokens carry "openid".
moved {
  from = aws_api_gateway_method.get
  to   = aws_api_gateway_method.route
}

moved {
  from = aws_api_gateway_integration.get
  to   = aws_api_gateway_integration.route
}

resource "aws_api_gateway_method" "route" {
  for_each = local.api_methods

  rest_api_id          = aws_api_gateway_rest_api.main[each.value.api].id
  resource_id          = aws_api_gateway_resource.route[each.key].id
  http_method          = local.api_routes[each.value.route].method
  authorization        = local.api_routes[each.value.route].authenticated ? "COGNITO_USER_POOLS" : "NONE"
  authorizer_id        = local.api_routes[each.value.route].authenticated ? aws_api_gateway_authorizer.cognito[each.value.api].id : null
  authorization_scopes = local.api_routes[each.value.route].authenticated ? ["openid"] : null
}

resource "aws_api_gateway_integration" "route" {
  for_each = local.api_methods

  rest_api_id             = aws_api_gateway_rest_api.main[each.value.api].id
  resource_id             = aws_api_gateway_resource.route[each.key].id
  http_method             = aws_api_gateway_method.route[each.key].http_method
  type                    = "AWS_PROXY"
  integration_http_method = "POST"

  # STREAM passes the reply on as it arrives. Its timeout may exceed 29 seconds.
  response_transfer_mode = local.api_routes[each.value.route].stream ? "STREAM" : "BUFFERED"
  timeout_milliseconds   = local.api_routes[each.value.route].stream ? local.api_routes[each.value.route].timeout * 1000 : 29000
  uri = (local.api_routes[each.value.route].stream
    ? aws_lambda_function.api[each.value.route].response_streaming_invoke_arn
    : aws_lambda_function.api[each.value.route].invoke_arn
  )
}

# ---------------------------------------------------------------------------
# CORS: preflight, and errors that API Gateway answers itself
# ---------------------------------------------------------------------------

resource "aws_api_gateway_method" "options" {
  for_each = local.api_methods

  rest_api_id   = aws_api_gateway_rest_api.main[each.value.api].id
  resource_id   = aws_api_gateway_resource.route[each.key].id
  http_method   = "OPTIONS"
  authorization = "NONE"
}

resource "aws_api_gateway_integration" "options" {
  for_each = local.api_methods

  rest_api_id = aws_api_gateway_rest_api.main[each.value.api].id
  resource_id = aws_api_gateway_resource.route[each.key].id
  http_method = aws_api_gateway_method.options[each.key].http_method
  type        = "MOCK"

  request_templates = {
    "application/json" = jsonencode({ statusCode = 200 })
  }
}

resource "aws_api_gateway_method_response" "options" {
  for_each = local.api_methods

  rest_api_id = aws_api_gateway_rest_api.main[each.value.api].id
  resource_id = aws_api_gateway_resource.route[each.key].id
  http_method = aws_api_gateway_method.options[each.key].http_method
  status_code = "200"

  response_parameters = {
    "method.response.header.Access-Control-Allow-Headers" = true
    "method.response.header.Access-Control-Allow-Methods" = true
    "method.response.header.Access-Control-Allow-Origin"  = true
  }
}

resource "aws_api_gateway_integration_response" "options" {
  for_each = local.api_methods

  rest_api_id = aws_api_gateway_rest_api.main[each.value.api].id
  resource_id = aws_api_gateway_resource.route[each.key].id
  http_method = aws_api_gateway_method.options[each.key].http_method
  status_code = aws_api_gateway_method_response.options[each.key].status_code

  response_parameters = {
    "method.response.header.Access-Control-Allow-Headers" = local.api_routes[each.value.route].method == "POST" ? "'Authorization,Content-Type'" : "'Authorization'"
    "method.response.header.Access-Control-Allow-Methods" = "'${local.api_routes[each.value.route].method},OPTIONS'"
    "method.response.header.Access-Control-Allow-Origin"  = "'${local.apis[each.value.api].origin}'"
  }

  depends_on = [aws_api_gateway_integration.options]
}

# DEFAULT_4XX covers 401 and throttling; DEFAULT_5XX covers integration errors.
# The Cognito authorizer answers a token with a bad signature as ACCESS_DENIED,
# which is 403 unless overridden. Every refused token gets 401.
resource "aws_api_gateway_gateway_response" "cors" {
  for_each = {
    for pair in setproduct(keys(local.apis), ["ACCESS_DENIED", "DEFAULT_4XX", "DEFAULT_5XX"]) :
    "${pair[0]}/${pair[1]}" => { api = pair[0], type = pair[1] }
  }

  rest_api_id   = aws_api_gateway_rest_api.main[each.value.api].id
  response_type = each.value.type
  status_code   = each.value.type == "ACCESS_DENIED" ? "401" : null

  response_parameters = {
    "gatewayresponse.header.Access-Control-Allow-Origin" = "'${local.apis[each.value.api].origin}'"
  }

  # Keeps API Gateway's default body, which setting a response would replace.
  response_templates = {
    "application/json" = "{\"message\":$context.error.messageString}"
  }
}

# ---------------------------------------------------------------------------
# Deployment and stage
# ---------------------------------------------------------------------------

resource "aws_api_gateway_deployment" "main" {
  for_each = local.apis

  rest_api_id = aws_api_gateway_rest_api.main[each.key].id

  # A change to this file or to what it refers to publishes a new deployment.
  triggers = {
    redeployment = sha1(jsonencode([
      filesha1("${path.module}/api.tf"),
      filesha1("${path.module}/conversations.tf"),
      local.conversation_methods,
      local.api_routes,
      each.value,
      aws_cognito_user_pool.main[0].arn,
    ]))
  }

  lifecycle {
    create_before_destroy = true
  }

  depends_on = [
    aws_api_gateway_integration.route,
    aws_api_gateway_integration.options,
    aws_api_gateway_integration_response.options,
    aws_api_gateway_gateway_response.cors,
    aws_api_gateway_integration.conversations,
    aws_api_gateway_integration.conversations_options,
    aws_api_gateway_integration_response.conversations_options,
  ]
}

# Request metadata only: no headers, query strings, bodies, addresses, or claims.
resource "aws_cloudwatch_log_group" "api_access" {
  for_each = local.apis

  name              = "/aws/apigateway/openchat-dev-${each.key}"
  retention_in_days = 14
}

resource "aws_api_gateway_stage" "main" {
  for_each = local.apis

  rest_api_id   = aws_api_gateway_rest_api.main[each.key].id
  deployment_id = aws_api_gateway_deployment.main[each.key].id
  stage_name    = local.api_stage

  # No API cache: it is billed by the hour.
  cache_cluster_enabled = false

  # The functions answer with this origin in Access-Control-Allow-Origin.
  variables = {
    allowedOrigin = each.value.origin
  }

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.api_access[each.key].arn
    format = jsonencode({
      requestId         = "$context.requestId"
      requestTime       = "$context.requestTime"
      method            = "$context.httpMethod"
      resource          = "$context.resourcePath"
      status            = "$context.status"
      responseLength    = "$context.responseLength"
      latencyMs         = "$context.responseLatency"
      integrationStatus = "$context.integrationStatus"
      errorType         = "$context.error.responseType"
    })
  }

  depends_on = [aws_api_gateway_account.main]
}

# The limits apply to each method separately (every route and its OPTIONS).
resource "aws_api_gateway_method_settings" "all" {
  for_each = local.apis

  rest_api_id = aws_api_gateway_rest_api.main[each.key].id
  stage_name  = aws_api_gateway_stage.main[each.key].stage_name
  method_path = "*/*"

  settings {
    throttling_rate_limit  = each.value.rate_limit
    throttling_burst_limit = each.value.burst
    logging_level          = "OFF" # Execution logs can hold request data.
    data_trace_enabled     = false
    metrics_enabled        = false # Detailed metrics are billed.
    caching_enabled        = false
  }
}

# POST /chat costs far more than the other methods, so it has its own limit.
resource "aws_api_gateway_method_settings" "chat" {
  for_each = local.apis

  rest_api_id = aws_api_gateway_rest_api.main[each.key].id
  stage_name  = aws_api_gateway_stage.main[each.key].stage_name
  method_path = "chat/POST"

  settings {
    throttling_rate_limit  = each.value.chat_rate_limit
    throttling_burst_limit = each.value.chat_burst
    logging_level          = "OFF"
    data_trace_enabled     = false
    metrics_enabled        = false
    caching_enabled        = false
  }

  depends_on = [aws_api_gateway_deployment.main]
}

# ---------------------------------------------------------------------------
# Account setting: lets API Gateway write logs, for EVERY API in this account
# and Region. Destroying it clears that setting for all of them.
# ---------------------------------------------------------------------------

resource "aws_iam_role" "api_gateway_logs" {
  count = local.cognito_count

  name = "apigateway-cloudwatch-logs-${var.aws_region}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "apigateway.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_iam_role_policy_attachment" "api_gateway_logs" {
  count = local.cognito_count

  role       = aws_iam_role.api_gateway_logs[0].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonAPIGatewayPushToCloudWatchLogs"
}

resource "aws_api_gateway_account" "main" {
  count = local.cognito_count

  cloudwatch_role_arn = aws_iam_role.api_gateway_logs[0].arn

  depends_on = [aws_iam_role_policy_attachment.api_gateway_logs]

  lifecycle {
    prevent_destroy = true
  }
}

# ---------------------------------------------------------------------------
# Alarms: ten standard alarm metrics, the whole free allowance of ten.
#
# A streamed reply takes as long as the model writes, and a failure partway
# through is still HTTP 200. So there is no API-wide latency alarm, which every
# normal chat would trip, and failed chats are counted from the function's log.
# ---------------------------------------------------------------------------

# Subscribe an address by hand, so that it stays out of Git and state.
resource "aws_sns_topic" "alarms" {
  count = local.cognito_count

  name = "openchat-dev-alarms"
}

# Matches the one fixed line the chat function logs when a chat fails.
resource "aws_cloudwatch_log_metric_filter" "chat_failures" {
  count = local.cognito_count

  name           = "openchat-dev-chat-failures"
  log_group_name = aws_cloudwatch_log_group.api_function["chat"].name
  pattern        = "\"chat_failed:\""

  metric_transformation {
    name      = "ChatFailures"
    namespace = "OpenChat"
    value     = "1"
  }
}

locals {
  alarms = var.enable_cognito ? {
    api-5xx = {
      description = "The live API returned a server error"
      namespace   = "AWS/ApiGateway"
      metric      = "5XXError"
      dimensions  = { ApiName = "openchat-dev-web" }
      statistic   = "Sum"
      percentile  = null
      threshold   = 1
      period      = 300
      periods     = 1
    }
    me-duration = {
      description = "The identity function p95 duration is 3 seconds or more"
      namespace   = "AWS/Lambda"
      metric      = "Duration"
      dimensions  = { FunctionName = "openchat-dev-api-me" }
      statistic   = null
      percentile  = "p95"
      threshold   = 3000
      period      = 300
      periods     = 3
    }
    me-errors = {
      description = "The identity function failed"
      namespace   = "AWS/Lambda"
      metric      = "Errors"
      dimensions  = { FunctionName = "openchat-dev-api-me" }
      statistic   = "Sum"
      percentile  = null
      threshold   = 1
      period      = 300
      periods     = 1
    }
    me-throttles = {
      description = "The identity function was throttled"
      namespace   = "AWS/Lambda"
      metric      = "Throttles"
      dimensions  = { FunctionName = "openchat-dev-api-me" }
      statistic   = "Sum"
      percentile  = null
      threshold   = 1
      period      = 300
      periods     = 1
    }
    chat-errors = {
      description = "The chat function crashed or timed out"
      namespace   = "AWS/Lambda"
      metric      = "Errors"
      dimensions  = { FunctionName = "openchat-dev-api-chat" }
      statistic   = "Sum"
      percentile  = null
      threshold   = 1
      period      = 300
      periods     = 1
    }
    chat-throttles = {
      description = "The chat function was throttled"
      namespace   = "AWS/Lambda"
      metric      = "Throttles"
      dimensions  = { FunctionName = "openchat-dev-api-chat" }
      statistic   = "Sum"
      percentile  = null
      threshold   = 1
      period      = 300
      periods     = 1
    }
    chat-failures = {
      description = "A chat failed, including partway through a reply"
      namespace   = "OpenChat"
      metric      = "ChatFailures"
      dimensions  = {}
      statistic   = "Sum"
      percentile  = null
      threshold   = 1
      period      = 300
      periods     = 1
    }
    chat-duration = {
      description = "A chat ran for 45 seconds or more"
      namespace   = "AWS/Lambda"
      metric      = "Duration"
      dimensions  = { FunctionName = "openchat-dev-api-chat" }
      statistic   = "Maximum"
      percentile  = null
      threshold   = 45000
      period      = 300
      periods     = 1
    }
    conversations-errors = {
      description = "The saved-conversations function crashed or timed out"
      namespace   = "AWS/Lambda"
      metric      = "Errors"
      dimensions  = { FunctionName = "openchat-dev-api-conversations" }
      statistic   = "Sum"
      percentile  = null
      threshold   = 1
      period      = 300
      periods     = 1
    }
    chat-volume = {
      description = "30 or more model calls in an hour"
      namespace   = "AWS/Bedrock"
      metric      = "Invocations"
      dimensions  = { ModelId = local.model.id }
      statistic   = "Sum"
      percentile  = null
      threshold   = 30
      period      = 3600
      periods     = 1
    }
  } : {}
}

resource "aws_cloudwatch_metric_alarm" "api" {
  for_each = local.alarms

  alarm_name          = "openchat-dev-${each.key}"
  alarm_description   = each.value.description
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = each.value.dimensions
  statistic           = each.value.statistic
  extended_statistic  = each.value.percentile
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = each.value.threshold
  period              = each.value.period
  evaluation_periods  = each.value.periods
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms[0].arn]
}
