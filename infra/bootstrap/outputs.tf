output "state_bucket_name" {
  description = "Name of the state bucket; use it as `bucket` in infra/backend.hcl."
  value       = aws_s3_bucket.state.bucket
}
