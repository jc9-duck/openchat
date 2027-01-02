# Nothing here has a default that names an account, repository, or domain. Copy
# terraform.tfvars.example to the ignored terraform.tfvars.

variable "state_bucket_name" {
  description = "The state bucket that infra/bootstrap created (bucket in infra/backend.hcl)."
  type        = string
}

variable "github_repository" {
  description = "The repository that may deploy, as owner/name."
  type        = string

  validation {
    condition     = can(regex("^[A-Za-z0-9-]+/[A-Za-z0-9_.-]+$", var.github_repository))
    error_message = "Give owner/name, without wildcards."
  }
}

variable "github_repository_id" {
  description = "Its numeric ID: gh api repos/OWNER/NAME --jq .id"
  type        = string

  validation {
    condition     = can(regex("^[0-9]+$", var.github_repository_id))
    error_message = "Give the numeric ID."
  }
}

variable "github_repository_owner_id" {
  description = "The numeric ID of its owner: gh api repos/OWNER/NAME --jq .owner.id"
  type        = string

  validation {
    condition     = can(regex("^[0-9]+$", var.github_repository_owner_id))
    error_message = "Give the numeric ID."
  }
}

variable "github_immutable_subject" {
  description = "Whether GitHub puts the numeric IDs into the token's sub claim: gh api repos/OWNER/NAME/actions/oidc/customization/sub --jq .use_immutable_subject. A wrong value means the role cannot be assumed."
  type        = bool
}

variable "aws_region" {
  description = "Region of infra/dev. The roles may use only it and us-east-1."
  type        = string
  default     = "us-east-1"
}

variable "create_oidc_provider" {
  description = "false if the account already has a provider for token.actions.githubusercontent.com (an account can have only one)."
  type        = bool
  default     = true
}

variable "create_trail" {
  description = "The alert on role use needs a CloudTrail trail that is logging. false if the account already has one, such as an organization trail: a second copy of management events is charged per event."
  type        = bool
  default     = true
}

variable "owner_tag" {
  description = "Value of the Owner tag."
  type        = string
  default     = "openchat"
}

variable "model_role_arn" {
  description = "The same value as model_role_arn in infra/dev (#334): the one role in another account that the chat and model check functions may assume. Blank (the default) adds nothing to the boundary."
  type        = string
  default     = ""
  nullable    = false

  validation {
    condition     = var.model_role_arn == "" || can(regex("^arn:aws:iam::[0-9]{12}:role/[A-Za-z0-9+=,.@_-]+$", var.model_role_arn))
    error_message = "Give the ARN of one IAM role, without a path or wildcards, or leave it blank."
  }
}
