output "site_bucket_name" {
  description = "Private bucket that holds the built site."
  value       = aws_s3_bucket.site.bucket
}

output "site_distribution_id" {
  description = "CloudFront distribution ID."
  value       = aws_cloudfront_distribution.site.id
}

output "site_cloudfront_url" {
  description = "CloudFront domain for the distribution."
  value       = "https://${aws_cloudfront_distribution.site.domain_name}"
}

output "site_url" {
  description = "Custom URL of the site."
  value       = "https://${var.site_domain_name}"
}

# F-13: public identifiers, not secrets. Null until enable_cognito is true.

output "cognito_user_pool_id" {
  description = "Cognito user pool ID."
  value       = one(aws_cognito_user_pool.main[*].id)
}

output "cognito_app_client_id" {
  description = "Public app client ID for the web app."
  value       = one(aws_cognito_user_pool_client.web[*].id)
}

output "cognito_issuer_url" {
  description = "Token issuer URL."
  value       = one([for id in aws_cognito_user_pool.main[*].id : "https://cognito-idp.${var.aws_region}.amazonaws.com/${id}"])
}

output "cognito_hosted_ui_url" {
  description = "Managed login domain."
  value       = var.enable_cognito ? local.cognito_domain : null
}

output "cognito_idp_redirect_uri" {
  description = "Redirect URI to register with Google and Apple."
  value       = var.enable_cognito && local.cognito_domain != null ? "${local.cognito_domain}/oauth2/idpresponse" : null
}

output "cognito_callback_urls" {
  description = "Application callback URLs configured on the app client."
  value       = var.enable_cognito ? var.cognito_callback_urls : null
}

output "cognito_logout_urls" {
  description = "Application sign-out return URLs configured on the app client."
  value       = var.enable_cognito ? var.cognito_logout_urls : null
}

# F-16: public addresses. The web API serves the live site, the local one only
# http://localhost:5173. Null until enable_cognito is true.

output "api_url" {
  description = "Base URL of the API that serves the live site."
  value       = try(aws_api_gateway_stage.main["web"].invoke_url, null)
}

output "api_local_url" {
  description = "Base URL of the API for local development."
  value       = try(aws_api_gateway_stage.main["local"].invoke_url, null)
}

output "alarm_topic_arn" {
  description = "SNS topic the alarms notify. Subscribe your address to it once."
  value       = one(aws_sns_topic.alarms[*].arn)
}

# #139: saved conversations. Used by tests/live/conversations-smoke.sh.

output "conversations_bucket_name" {
  description = "Private bucket of saved conversations."
  value       = one(aws_s3_bucket.conversations[*].bucket)
}

output "conversations_table_name" {
  description = "Table of saved conversation entries."
  value       = one(aws_dynamodb_table.conversations[*].name)
}

output "conversations_role_arn" {
  description = "Role a signed-in user's ID token unlocks."
  value       = local.conversation_data_role
}

output "conversation_key_arns" {
  description = "Each user slot's KMS key."
  value       = local.conversation_key_arns
}
