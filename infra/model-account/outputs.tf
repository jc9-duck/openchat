# Names the account: paste it into infra/dev's settings, and do not publish it.
output "role_arn" {
  description = "model_role_arn in infra/dev/terraform.tfvars."
  value       = aws_iam_role.model_invoke.arn
}
