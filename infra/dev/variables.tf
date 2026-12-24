variable "aws_region" {
  description = "Region for development resources."
  type        = string
  default     = "us-east-1"
}

variable "hosted_zone_id" {
  description = "ID of the existing Route 53 public hosted zone for jeffcooper.dev. No default: supply it in the ignored terraform.tfvars or TF_VAR_hosted_zone_id."
  type        = string
  sensitive   = true

  validation {
    condition     = can(regex("^Z[A-Z0-9]+$", var.hosted_zone_id))
    error_message = "Supply the hosted zone ID itself (it starts with Z), without a /hostedzone/ prefix or the placeholder value."
  }
}

variable "site_domain_name" {
  description = "Public hostname of the site. Must be inside the jeffcooper.dev hosted zone."
  type        = string
  default     = "openchat.jeffcooper.dev"

  validation {
    condition     = endswith(var.site_domain_name, ".jeffcooper.dev")
    error_message = "The site hostname must be a subdomain of jeffcooper.dev."
  }
}

# ---------------------------------------------------------------------------
# F-13: Cognito. Supply real values only in the ignored terraform.tfvars or as
# TF_VAR_* environment variables.
# ---------------------------------------------------------------------------

variable "enable_cognito" {
  description = "Create the Cognito user pool, app client, and identity providers. Off by default so a frontend deployment needs no identity credentials."
  type        = bool
  default     = false
}

variable "enable_apple" {
  description = "Also create the Sign in with Apple provider. Needs a paid Apple Developer Program membership."
  type        = bool
  default     = false
}

variable "cognito_domain_prefix" {
  description = "Prefix of the Cognito login domain, unique across the Region. Google and Apple redirect to it."
  type        = string
  default     = null

  validation {
    condition = var.cognito_domain_prefix == null ? true : (
      can(regex("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$", var.cognito_domain_prefix)) &&
      !can(regex("aws|amazon|cognito", var.cognito_domain_prefix))
    )
    error_message = "Use lowercase letters, digits, and inner hyphens (at most 63), without aws, amazon, or cognito."
  }
}

variable "cognito_callback_urls" {
  description = "Exact OAuth callback URLs. /auth/callback is the route F-15 implements."
  type        = set(string)
  default = [
    "http://localhost:5173/auth/callback",
    "https://openchat.jeffcooper.dev/auth/callback",
  ]

  validation {
    condition = length(var.cognito_callback_urls) > 0 && alltrue([
      for url in var.cognito_callback_urls : can(regex("^(https://|http://localhost[:/])", url))
    ])
    error_message = "Give at least one URL. Each must use https, or http on localhost."
  }
}

variable "cognito_logout_urls" {
  description = "Exact sign-out return URLs, including the trailing slash."
  type        = set(string)
  default = [
    "http://localhost:5173/",
    "https://openchat.jeffcooper.dev/",
  ]

  validation {
    condition = length(var.cognito_logout_urls) > 0 && alltrue([
      for url in var.cognito_logout_urls : can(regex("^(https://|http://localhost[:/])", url))
    ])
    error_message = "Give at least one URL. Each must use https, or http on localhost."
  }
}

variable "allowed_sign_in_emails" {
  description = "Google addresses that may create a user: one or two. Personal data: set only in the ignored terraform.tfvars or TF_VAR_allowed_sign_in_emails."
  type        = set(string)
  default     = null
  sensitive   = true

  validation {
    condition = var.allowed_sign_in_emails == null ? true : (
      length(var.allowed_sign_in_emails) >= 1 &&
      length(var.allowed_sign_in_emails) <= 2 &&
      alltrue([
        for email in var.allowed_sign_in_emails :
        can(regex("^[!-~]+@[!-~]+$", email)) && !can(regex("@example\\.(com|net|org)$", lower(email)))
      ])
    )
    error_message = "Give one or two real email addresses, without spaces or the example placeholders."
  }
}

variable "google_client_id" {
  description = "Google Cloud OAuth web client ID."
  type        = string
  default     = null
  sensitive   = true
}

variable "google_client_secret" {
  description = "Google Cloud OAuth client secret."
  type        = string
  default     = null
  sensitive   = true
}

variable "apple_services_id" {
  description = "Apple Services ID (the Sign in with Apple client ID)."
  type        = string
  default     = null
  sensitive   = true
}

variable "apple_team_id" {
  description = "Apple Developer Team ID."
  type        = string
  default     = null
  sensitive   = true
}

variable "apple_key_id" {
  description = "ID of the Sign in with Apple private key."
  type        = string
  default     = null
  sensitive   = true
}

variable "apple_private_key" {
  description = "Contents of the Sign in with Apple .p8 private key."
  type        = string
  default     = null
  sensitive   = true
}
