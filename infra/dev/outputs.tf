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
  description = "Managed login domain. It does not resolve until F-14 allows sign-in."
  value       = var.enable_cognito ? local.cognito_domain : null
}

output "cognito_idp_redirect_uri" {
  description = "Redirect URI to register with Google and Apple. It does not resolve until F-14 allows sign-in."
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
