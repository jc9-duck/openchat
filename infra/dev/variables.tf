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

# ---------------------------------------------------------------------------
# F-29: chat and its spending cap. Change a value and apply.
# ---------------------------------------------------------------------------

variable "chat_enabled" {
  description = "Turn chat on or off without removing anything."
  type        = bool
  default     = true
}

variable "chat_daily_limit" {
  description = "Most chats per UTC day, for all users together. 0 allows none."
  type        = number
  default     = 100

  validation {
    condition     = var.chat_daily_limit >= 0 && floor(var.chat_daily_limit) == var.chat_daily_limit
    error_message = "Give a whole number, 0 or more."
  }
}

variable "chat_monthly_limit" {
  description = "Most chats per UTC calendar month, for all users together. 0 allows none. See docs/cost.md before raising it."
  type        = number
  default     = 2000

  validation {
    condition     = var.chat_monthly_limit >= 0 && floor(var.chat_monthly_limit) == var.chat_monthly_limit
    error_message = "Give a whole number, 0 or more."
  }
}

variable "chat_max_output_tokens" {
  description = "Longest reply, in model output tokens."
  type        = number
  default     = 1024

  validation {
    condition     = var.chat_max_output_tokens >= 1 && var.chat_max_output_tokens <= 4096 && floor(var.chat_max_output_tokens) == var.chat_max_output_tokens
    error_message = "Give a whole number from 1 to 4096."
  }
}

variable "chat_reserved_concurrency" {
  description = "Most chats running at once, or -1 for no reservation. AWS refuses a reservation that would leave the account under its unreserved minimum."
  type        = number
  default     = -1
}

# ---------------------------------------------------------------------------
# F-19 to F-25 (#139): saved conversations.
# ---------------------------------------------------------------------------

variable "conversation_users" {
  description = "Who may save, by slot. sub is the user's Cognito sub (from GET /me); without it the slot's key exists but nobody can use it. kms_key_arn is optional: name an existing key to use instead of creating one. Set in the ignored terraform.tfvars."
  type = map(object({
    sub         = optional(string)
    kms_key_arn = optional(string)
  }))
  default = {
    "user-1" = {}
    "user-2" = {}
  }

  validation {
    condition = alltrue([
      for slot, user in var.conversation_users :
      can(regex("^user-[0-9]+$", slot)) &&
      (user.sub == null ? true : can(regex("^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$", user.sub))) &&
      (user.kms_key_arn == null ? true : can(regex("^arn:aws:kms:[a-z0-9-]+:[0-9]{12}:key/", user.kms_key_arn)))
    ])
    error_message = "Slots are named user-1, user-2, ...; sub is a lowercase UUID; kms_key_arn is a full key ARN, not an alias."
  }

  validation {
    condition     = length(distinct([for u in values(var.conversation_users) : u.sub if u.sub != null])) == length([for u in values(var.conversation_users) : u.sub if u.sub != null])
    error_message = "Each sub may appear once."
  }
}

variable "conversation_max_count" {
  description = "Most saved conversations per user."
  type        = number
  default     = 100
}

variable "conversation_max_messages" {
  description = "Most messages in one saved conversation."
  type        = number
  default     = 200
}

variable "conversation_max_bytes" {
  description = "Largest save request, in bytes."
  type        = number
  default     = 262144
}

variable "conversation_max_versions" {
  description = "Most saves of one conversation. Every save keeps another object version."
  type        = number
  default     = 200
}

variable "conversation_lock_days" {
  description = "Object Lock (governance) period for each saved version. The owner can still delete."
  type        = number
  default     = 365

  validation {
    condition     = var.conversation_lock_days >= 1 && floor(var.conversation_lock_days) == var.conversation_lock_days
    error_message = "Give a whole number of days, 1 or more."
  }
}

variable "conversation_teardown" {
  description = "Only when killing the site: removes the rules that stop an administrator deleting saved conversations. See infra/README.md."
  type        = bool
  default     = false
}
