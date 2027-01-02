# Nothing here has a default that names an account. Copy
# terraform.tfvars.example to the ignored terraform.tfvars.

variable "app_account_id" {
  description = "The 12-digit ID of the AWS account that runs the app (infra/dev)."
  type        = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.app_account_id))
    error_message = "Give the 12-digit account ID."
  }
}

variable "aws_region" {
  description = "The app's aws_region. Models are called in this one Region, in this account."
  type        = string
  default     = "us-east-1"
}
