variable "aws_region" {
  description = "Region for development resources."
  type        = string
  default     = "us-east-1"
}

# ---------------------------------------------------------------------------
# The site's address. Custom domain (the default) or the CloudFront address.
# ---------------------------------------------------------------------------

# Explicit, so that a missing value stops the plan instead of moving a live
# custom-domain site to the CloudFront address.
variable "use_custom_domain" {
  description = "true serves the site at site_domain_name, with a certificate and DNS records in hosted_zone_id. false serves it at the CloudFront distribution address and needs neither value."
  type        = bool
  default     = true
  nullable    = false
}

variable "site_domain_name" {
  description = "Hostname of the site, such as chat.example.com. It must be inside the hosted_zone_id zone. Required when use_custom_domain is true."
  type        = string
  default     = null

  validation {
    condition = var.use_custom_domain ? (
      var.site_domain_name == null ? false : can(regex("^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$", var.site_domain_name))
    ) : var.site_domain_name == null
    error_message = "With use_custom_domain = true (the default), set site_domain_name to a lowercase hostname you own, without https:// or a trailing dot. With false, remove it."
  }
}

variable "hosted_zone_id" {
  description = "ID of your existing public Route 53 hosted zone that holds site_domain_name. Required when use_custom_domain is true. Set it in the ignored terraform.tfvars or TF_VAR_hosted_zone_id."
  type        = string
  default     = null
  sensitive   = true

  validation {
    condition = var.use_custom_domain ? (
      var.hosted_zone_id == null ? false : can(regex("^Z[A-Z0-9]+$", var.hosted_zone_id))
    ) : var.hosted_zone_id == null
    error_message = "With use_custom_domain = true (the default), set hosted_zone_id to the zone ID itself (it starts with Z), without a /hostedzone/ prefix or the placeholder. With false, remove it."
  }
}

# #310: covers the zone's monthly charge under the flat rate. Off by default, so
# that an existing plan is not changed.
variable "attach_zone_to_plan" {
  description = "true attaches the hosted_zone_id zone to the site's CloudFront flat-rate plan, which then covers that zone's standard costs. The whole zone is attached, with every record in it. Needs use_custom_domain = true."
  type        = bool
  default     = false
  nullable    = false

  validation {
    condition     = !var.attach_zone_to_plan || var.use_custom_domain
    error_message = "attach_zone_to_plan needs a custom domain: set it to false or remove it when use_custom_domain is false."
  }
}

variable "owner_tag" {
  description = "Value of the Owner tag on every resource."
  type        = string
  default     = "openchat"

  validation {
    condition     = can(regex("^[A-Za-z0-9 _.:/=+@-]{1,256}$", var.owner_tag))
    error_message = "Use 1 to 256 letters, digits, spaces, or _ . : / = + @ -"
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
  description = "Replaces the exact OAuth callback URLs. Null (the default) derives them: http://localhost:5173/auth/callback and the site URL followed by /auth/callback"
  type        = set(string)
  default     = null

  validation {
    condition = var.cognito_callback_urls == null ? true : (length(var.cognito_callback_urls) > 0 && alltrue([
      for url in var.cognito_callback_urls : can(regex("^(https://|http://localhost[:/])", url))
    ]))
    error_message = "Give at least one URL. Each must use https, or http on localhost."
  }
}

variable "cognito_logout_urls" {
  description = "Replaces the exact sign-out return URLs. Null (the default) derives them: http://localhost:5173/ and the site URL followed by /"
  type        = set(string)
  default     = null

  validation {
    condition = var.cognito_logout_urls == null ? true : (length(var.cognito_logout_urls) > 0 && alltrue([
      for url in var.cognito_logout_urls : can(regex("^(https://|http://localhost[:/])", url))
    ]))
    error_message = "Give at least one URL. Each must use https, or http on localhost."
  }
}

variable "allowed_sign_in_emails" {
  description = "Google addresses that may create a user: at most 10. Personal data: set only in the ignored terraform.tfvars or TF_VAR_allowed_sign_in_emails."
  type        = set(string)
  default     = null
  sensitive   = true

  validation {
    condition = var.allowed_sign_in_emails == null ? true : (
      length(var.allowed_sign_in_emails) >= 1 &&
      length(var.allowed_sign_in_emails) <= 10 &&
      alltrue([
        for email in var.allowed_sign_in_emails :
        can(regex("^[!-~]+@[!-~]+$", email)) && !can(regex("@example\\.(com|net|org)$", lower(email)))
      ])
    )
    error_message = "Give 1 to 10 real email addresses, without spaces or the example placeholders."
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
  default     = 4096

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

variable "tester_budget_usd" {
  description = "What each user may spend on models and web searches, once, in US dollars (#228). Given at a user's first chat; it does not renew, and changing this does not change budgets already given. Set, top up or exempt a user with npm run budget in src/api. 0 gives new users nothing."
  type        = number
  default     = 5
  nullable    = false

  validation {
    condition     = var.tester_budget_usd >= 0 && var.tester_budget_usd <= 100
    error_message = "Give an amount from 0 to 100."
  }
}

# ---------------------------------------------------------------------------
# #56: titles for saved conversations. One small model call per new saved chat,
# taken from the user's budget and the chat limits. See docs/cost.md.
# ---------------------------------------------------------------------------

variable "chat_titles_enabled" {
  description = "Name each new saved conversation with a model (#56). false keeps the start of its first message, and calls nothing."
  type        = bool
  default     = true
  nullable    = false
}

variable "chat_title_model" {
  description = "Model ID to name conversations with. Empty, the default, or one the model check does not offer, means the cheapest offered model."
  type        = string
  default     = ""
  nullable    = false
}

variable "chat_title_max_output_tokens" {
  description = "Most output tokens for a title, reasoning included. A model that reasons and gets too few writes no title."
  type        = number
  default     = 256
  nullable    = false

  validation {
    condition     = var.chat_title_max_output_tokens >= 16 && var.chat_title_max_output_tokens <= 1024 && floor(var.chat_title_max_output_tokens) == var.chat_title_max_output_tokens
    error_message = "Give a whole number from 16 to 1024."
  }
}

variable "chat_title_max_input_chars" {
  description = "Characters of the first message, and of its reply, that the title model is given, each."
  type        = number
  default     = 1000
  nullable    = false

  validation {
    condition     = var.chat_title_max_input_chars >= 100 && var.chat_title_max_input_chars <= 4000 && floor(var.chat_title_max_input_chars) == var.chat_title_max_input_chars
    error_message = "Give a whole number from 100 to 4000."
  }
}

variable "chat_title_timeout_seconds" {
  description = "Most seconds to wait for a title before giving up."
  type        = number
  default     = 10
  nullable    = false

  validation {
    condition     = var.chat_title_timeout_seconds >= 1 && var.chat_title_timeout_seconds <= 30 && floor(var.chat_title_timeout_seconds) == var.chat_title_timeout_seconds
    error_message = "Give a whole number from 1 to 30."
  }
}

# ---------------------------------------------------------------------------
# #254: usage audit records, without content. See docs/data-kept.md.
# ---------------------------------------------------------------------------

variable "usage_audit_mode" {
  description = "metadata (default) keeps one record per reply: who, when, model, token counts and estimated cost, never content. strict writes no new record. AWS's own logs and the app's counts remain either way; see docs/data-kept.md."
  type        = string
  default     = "metadata"
  nullable    = false

  validation {
    condition     = contains(["metadata", "strict"], var.usage_audit_mode)
    error_message = "Give metadata or strict."
  }
}

variable "usage_audit_retention_days" {
  description = "Days a per-reply usage record is kept. Applies to records written after the change. Running totals per user do not expire."
  type        = number
  default     = 90
  nullable    = false

  validation {
    condition     = var.usage_audit_retention_days >= 1 && var.usage_audit_retention_days <= 3650 && floor(var.usage_audit_retention_days) == var.usage_audit_retention_days
    error_message = "Give a whole number of days from 1 to 3650."
  }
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

variable "invited_users" {
  description = "People who can save at their first sign-in (#234), as slot => Google address, such as { \"user-3\" = \"name@their-domain\" }. Each may sign in and gets a key. Set the address to null to remove someone; never delete the line or reuse the slot. Personal data: set only in the ignored terraform.tfvars."
  type        = map(string)
  default     = {}
  nullable    = false
  sensitive   = true

  validation {
    condition = alltrue([
      for slot, email in var.invited_users :
      can(regex("^user-[0-9]+$", slot)) &&
      (email == null ? true : can(regex("^[!-~]+@[!-~]+$", email)) && !can(regex("@example\\.(com|net|org)$", lower(email))))
    ])
    error_message = "Slots are named user-1, user-2, ...; each value is a real email address without spaces, or null."
  }

  validation {
    condition     = length(distinct([for e in values(var.invited_users) : lower(e) if e != null])) == length([for e in values(var.invited_users) : e if e != null])
    error_message = "Each address may have one slot."
  }
}

variable "max_user_keys" {
  description = "Most KMS keys created for users, counting conversation_users and invited_users, removed people included. Each is about USD 1 a month, up to USD 3 after two yearly rotations (#234)."
  type        = number
  default     = 10
  nullable    = false

  validation {
    condition     = var.max_user_keys >= 0 && var.max_user_keys <= 20 && floor(var.max_user_keys) == var.max_user_keys
    error_message = "Give a whole number from 0 to 20."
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
  default     = 393216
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

# ---------------------------------------------------------------------------
# #150: tools from MCP servers.
# ---------------------------------------------------------------------------

variable "tools_enabled" {
  description = "Create the AgentCore Gateway to the MCP servers in config/tools.json. The app then offers those tools, each call approved by the user. Threat review: docs/mcp-tools-review.md."
  type        = bool
  default     = false
  nullable    = false
}

# ---------------------------------------------------------------------------
# #241 and #242: web search.
# ---------------------------------------------------------------------------

variable "web_search_enabled" {
  description = "Add AWS's Web Search connector to the tools Gateway, creating the Gateway if tools_enabled is false. Each search is billed after the monthly free allowance. Design: docs/web-search-design.md."
  type        = bool
  default     = false
  nullable    = false
}

variable "web_search_blocked_domains" {
  description = "Domains that no search returns, such as example.com. Applied by AWS to every search, and by the chat function, which refuses a request that names one; the model cannot see or change it."
  type        = set(string)
  default     = []
  nullable    = false

  validation {
    condition = alltrue([
      for domain in var.web_search_blocked_domains :
      length(domain) <= 253 && can(regex("^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$", domain))
    ])
    error_message = "Give lowercase domain names only, such as example.com: no https://, path, port, wildcard, or trailing dot. Write other alphabets in their xn-- form."
  }

  validation {
    condition     = length(var.web_search_blocked_domains) <= (var.aws_region == "eu-west-1" ? 400 : 500)
    error_message = "AWS takes at most 500 blocked domains, or 400 in eu-west-1."
  }
}

variable "web_search_blocked_message" {
  description = "What a user is told when a request names a blocked site, with web search on."
  type        = string
  default     = "That site isn't allowed here, so I didn't search for it."
  nullable    = false

  validation {
    condition     = length(trimspace(var.web_search_blocked_message)) > 0 && length(var.web_search_blocked_message) <= 200
    error_message = "Give 1 to 200 characters."
  }
}

variable "web_search_daily_limit_per_user" {
  description = "Most web searches per user per UTC day. 0 allows none."
  type        = number
  default     = 50
  nullable    = false

  validation {
    condition     = var.web_search_daily_limit_per_user >= 0 && floor(var.web_search_daily_limit_per_user) == var.web_search_daily_limit_per_user
    error_message = "Give a whole number, 0 or more."
  }
}

variable "web_search_monthly_limit" {
  description = "Most web searches per UTC calendar month, for all users together. 0 allows none. AWS's first 5,000 a month are free; see docs/cost.md before raising it."
  type        = number
  default     = 4000
  nullable    = false

  validation {
    condition     = var.web_search_monthly_limit >= 0 && floor(var.web_search_monthly_limit) == var.web_search_monthly_limit
    error_message = "Give a whole number, 0 or more."
  }
}

variable "web_search_results" {
  description = "Results asked for in each web search."
  type        = number
  default     = 5
  nullable    = false

  validation {
    condition     = var.web_search_results >= 1 && var.web_search_results <= 10 && floor(var.web_search_results) == var.web_search_results
    error_message = "Give a whole number from 1 to 10."
  }
}

variable "web_search_domain_filter" {
  description = "Cloudflare DNS filter for the sites in search results: family (malware and adult), security (malware only), or off (no lookup, and no source can be clicked)."
  type        = string
  default     = "family"
  nullable    = false

  validation {
    condition     = contains(["family", "security", "off"], var.web_search_domain_filter)
    error_message = "Give family, security, or off."
  }
}

variable "web_search_min_domain_age_days" {
  description = "A result from a domain registered fewer days ago than this is removed. The date comes from the domain's registry over RDAP; 0 asks no registry."
  type        = number
  default     = 30
  nullable    = false

  validation {
    condition     = var.web_search_min_domain_age_days >= 0 && floor(var.web_search_min_domain_age_days) == var.web_search_min_domain_age_days
    error_message = "Give a whole number, 0 or more."
  }
}

variable "memory_max_count" {
  description = "Most memories per user. All of them are sent with each message."
  type        = number
  default     = 20

  validation {
    condition     = var.memory_max_count >= 1 && var.memory_max_count <= 50 && floor(var.memory_max_count) == var.memory_max_count
    error_message = "memory_max_count must be a whole number from 1 to 50."
  }
}

variable "memory_max_chars" {
  description = "Most characters in one memory."
  type        = number
  default     = 500

  validation {
    condition     = var.memory_max_chars >= 1 && var.memory_max_chars <= 1000 && floor(var.memory_max_chars) == var.memory_max_chars
    error_message = "memory_max_chars must be a whole number from 1 to 1000."
  }
}

variable "instruction_max_chars" {
  description = "Most characters in one set of saved instructions: a user's own (#285) or a project's (#284)."
  type        = number
  default     = 2000

  validation {
    condition     = var.instruction_max_chars >= 1 && var.instruction_max_chars <= 2500 && floor(var.instruction_max_chars) == var.instruction_max_chars
    error_message = "instruction_max_chars must be a whole number from 1 to 2500."
  }
}

variable "project_max_count" {
  description = "Most projects per user (#284)."
  type        = number
  default     = 20

  validation {
    condition     = var.project_max_count >= 1 && var.project_max_count <= 50 && floor(var.project_max_count) == var.project_max_count
    error_message = "project_max_count must be a whole number from 1 to 50."
  }
}

# ---------------------------------------------------------------------------
# #4: the deploy pipeline.
# ---------------------------------------------------------------------------

variable "role_boundary_name" {
  description = "Name of the permissions boundary policy that infra/pipeline creates (output boundary_name), put on every role here. Null (the default) for a deployment without the pipeline."
  type        = string
  default     = null
}

# ---------------------------------------------------------------------------
# #334: run models through another account (temporary).
# ---------------------------------------------------------------------------

variable "model_role_arn" {
  description = "Temporary: ARN of a role in another AWS account (output role_arn of infra/model-account) that the chat and model check functions assume for every model call. Blank (the default) calls models in this account. The other account is billed, and prompts are processed there."
  type        = string
  default     = ""
  nullable    = false

  validation {
    condition     = var.model_role_arn == "" || can(regex("^arn:aws:iam::[0-9]{12}:role/[A-Za-z0-9+=,.@_-]+$", var.model_role_arn))
    error_message = "Give the ARN of one IAM role, without a path or wildcards, or leave it blank."
  }
}
