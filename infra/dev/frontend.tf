# F-12: static frontend. Private S3 origin, CloudFront on the Free flat-rate
# plan with AWS WAF, ACM certificate, and Route 53 alias records. Cost and pricing
# decisions are in docs/cost.md.

locals {
  web_dist = "${path.module}/../../src/web/dist"
  # Empty when the app has not been built; the precondition on the distribution
  # stops the plan before that could delete the published site.
  web_files = fileset(local.web_dist, "**")

  # Vite puts content-hashed file names under assets/.
  asset_files = toset([for f in local.web_files : f if startswith(f, "assets/")])
  other_files = setsubtract(local.web_files, local.asset_files)

  content_types = {
    css   = "text/css; charset=utf-8"
    html  = "text/html; charset=utf-8"
    ico   = "image/x-icon"
    jpg   = "image/jpeg"
    js    = "text/javascript; charset=utf-8"
    json  = "application/json"
    png   = "image/png"
    svg   = "image/svg+xml"
    txt   = "text/plain; charset=utf-8"
    webp  = "image/webp"
    woff2 = "font/woff2"
  }
}

data "aws_caller_identity" "current" {}

# ---------------------------------------------------------------------------
# Private origin bucket
# ---------------------------------------------------------------------------

resource "aws_s3_bucket" "site" {
  # A generated suffix keeps the globally unique name out of Git.
  bucket_prefix = "openchat-dev-site-"
}

resource "aws_s3_bucket_public_access_block" "site" {
  bucket = aws_s3_bucket.site.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "site" {
  bucket = aws_s3_bucket.site.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

# SSE-S3: the content is public once served, so a KMS key would add a fixed
# monthly charge without protecting anything.
resource "aws_s3_bucket_server_side_encryption_configuration" "site" {
  bucket = aws_s3_bucket.site.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }

    blocked_encryption_types = ["SSE-C"]
  }
}

data "aws_iam_policy_document" "site" {
  statement {
    sid       = "AllowCloudFrontRead"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.site.arn}/*"]

    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.site.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "AWS:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }

  statement {
    sid     = "DenyInsecureTransport"
    effect  = "Deny"
    actions = ["s3:*"]

    resources = [
      aws_s3_bucket.site.arn,
      "${aws_s3_bucket.site.arn}/*",
    ]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "site" {
  bucket = aws_s3_bucket.site.id
  policy = data.aws_iam_policy_document.site.json

  # Avoid conflicting concurrent bucket configuration calls.
  depends_on = [aws_s3_bucket_public_access_block.site]
}

# ---------------------------------------------------------------------------
# Site content, from the output of `npm run build` in src/web
# ---------------------------------------------------------------------------

resource "aws_s3_object" "assets" {
  for_each = local.asset_files

  bucket        = aws_s3_bucket.site.id
  key           = each.value
  source        = "${local.web_dist}/${each.value}"
  source_hash   = filemd5("${local.web_dist}/${each.value}")
  content_type  = lookup(local.content_types, reverse(split(".", each.value))[0], "application/octet-stream")
  cache_control = "public, max-age=31536000, immutable"

  depends_on = [
    aws_s3_bucket_ownership_controls.site,
    aws_s3_bucket_server_side_encryption_configuration.site,
  ]
}

# index.html and other unhashed files: always revalidate. Uploaded after the
# assets so that new HTML never points at a file that is not there yet.
resource "aws_s3_object" "pages" {
  for_each = local.other_files

  bucket        = aws_s3_bucket.site.id
  key           = each.value
  source        = "${local.web_dist}/${each.value}"
  source_hash   = filemd5("${local.web_dist}/${each.value}")
  content_type  = lookup(local.content_types, reverse(split(".", each.value))[0], "application/octet-stream")
  cache_control = "no-cache"

  depends_on = [aws_s3_object.assets]
}

# ---------------------------------------------------------------------------
# Certificate
# ---------------------------------------------------------------------------

data "aws_route53_zone" "site" {
  zone_id = var.hosted_zone_id

  lifecycle {
    postcondition {
      condition     = trimsuffix(self.name, ".") == "jeffcooper.dev" && !self.private_zone
      error_message = "hosted_zone_id must be the public jeffcooper.dev hosted zone."
    }
  }
}

resource "aws_acm_certificate" "site" {
  provider = aws.us_east_1

  domain_name       = var.site_domain_name
  validation_method = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "certificate_validation" {
  for_each = {
    for option in aws_acm_certificate.site.domain_validation_options : option.domain_name => option
  }

  zone_id         = data.aws_route53_zone.site.zone_id
  name            = each.value.resource_record_name
  type            = each.value.resource_record_type
  records         = [each.value.resource_record_value]
  ttl             = 300
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "site" {
  provider = aws.us_east_1

  certificate_arn         = aws_acm_certificate.site.arn
  validation_record_fqdns = [for record in aws_route53_record.certificate_validation : record.fqdn]
}

# ---------------------------------------------------------------------------
# Cache, origin access, and edge functions
# ---------------------------------------------------------------------------

data "aws_cloudfront_cache_policy" "caching_optimized" {
  name = "Managed-CachingOptimized"
}

resource "aws_cloudfront_origin_access_control" "site" {
  name                              = "openchat-dev-site"
  description                       = "Signed CloudFront access to the OpenChat dev site bucket"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_function" "spa_rewrite" {
  name    = "openchat-dev-spa-rewrite"
  comment = "Serve index.html for client-side routes"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = file("${path.module}/functions/spa-rewrite.js")
}

# The Free plan does not allow custom response headers policies. The managed
# policy gives a baseline, including on error responses, and a viewer-response
# function sets this project's stricter values.
data "aws_cloudfront_response_headers_policy" "security_headers" {
  name = "Managed-SecurityHeadersPolicy"
}

resource "aws_cloudfront_function" "security_headers" {
  name    = "openchat-dev-security-headers"
  comment = "Security headers for the OpenChat dev site"
  runtime = "cloudfront-js-2.0"
  publish = true

  # The CSP lets the app reach the Cognito login domain (F-15) and the API that
  # serves the live site (F-17), when they exist.
  code = templatefile("${path.module}/functions/security-headers.js", {
    login_origin = var.enable_cognito && local.cognito_domain != null ? local.cognito_domain : ""
    api_origin   = try("https://${aws_api_gateway_rest_api.main["web"].id}.execute-api.${var.aws_region}.amazonaws.com", "")
  })
}

# ---------------------------------------------------------------------------
# WAF, covered by the CloudFront Free plan
# ---------------------------------------------------------------------------

# Outside the plan this web ACL is billed separately, so it must never outlive
# the subscription below. See docs/cost.md before changing either.
resource "aws_wafv2_web_acl" "site" {
  provider = aws.us_east_1

  name        = "openchat-dev-site"
  description = "Rate limit for the OpenChat dev site"
  scope       = "CLOUDFRONT"

  default_action {
    allow {}
  }

  rule {
    name     = "rate-limit-per-ip"
    priority = 1

    action {
      block {}
    }

    statement {
      rate_based_statement {
        aggregate_key_type    = "IP"
        evaluation_window_sec = 300
        limit                 = 500
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "openchat-dev-rate-limit"
      sampled_requests_enabled   = true
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "openchat-dev-site"
    sampled_requests_enabled   = true
  }
}

# ---------------------------------------------------------------------------
# CloudFront
# ---------------------------------------------------------------------------

resource "aws_cloudfront_distribution" "site" {
  comment             = "OpenChat dev static site"
  enabled             = true
  is_ipv6_enabled     = true
  http_version        = "http2and3"
  price_class         = "PriceClass_All"
  default_root_object = "index.html"
  aliases             = [var.site_domain_name]
  web_acl_id          = aws_wafv2_web_acl.site.arn

  origin {
    origin_id                = "site-bucket"
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
  }

  default_cache_behavior {
    target_origin_id           = "site-bucket"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.caching_optimized.id
    response_headers_policy_id = data.aws_cloudfront_response_headers_policy.security_headers.id

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.spa_rewrite.arn
    }

    function_association {
      event_type   = "viewer-response"
      function_arn = aws_cloudfront_function.security_headers.arn
    }
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.site.certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }

  lifecycle {
    precondition {
      condition     = fileexists("${local.web_dist}/index.html")
      error_message = "src/web/dist is missing. Run `npm ci && npm run build` in src/web before planning."
    }
  }
}

# ---------------------------------------------------------------------------
# Pricing plan
# ---------------------------------------------------------------------------

# Exactly one distribution and one web ACL. The hosted zone is not attached.
# The provider leaves approval_mode unset, and AWS activates FREE immediately.
resource "aws_pricingplanmanager_subscription" "site" {
  provider = aws.us_east_1

  plan_family = "CloudFront"
  plan_tier   = "FREE"
  resource_arns = [
    aws_cloudfront_distribution.site.arn,
    aws_wafv2_web_acl.site.arn,
  ]
}

# ---------------------------------------------------------------------------
# DNS
# ---------------------------------------------------------------------------

# A and AAAA aliases, published only once the content and bucket policy exist.
resource "aws_route53_record" "site" {
  for_each = toset(["A", "AAAA"])

  zone_id = data.aws_route53_zone.site.zone_id
  name    = var.site_domain_name
  type    = each.value

  alias {
    name                   = aws_cloudfront_distribution.site.domain_name
    zone_id                = aws_cloudfront_distribution.site.hosted_zone_id
    evaluate_target_health = false
  }

  depends_on = [
    aws_s3_bucket_policy.site,
    aws_s3_object.pages,
  ]
}
