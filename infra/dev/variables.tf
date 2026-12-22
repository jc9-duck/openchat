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
