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
