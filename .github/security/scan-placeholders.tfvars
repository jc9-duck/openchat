# Made-up values for the IaC scan (#6): never a deployment's settings. With the
# defaults the scanner skips sign-in, saved data and most of the backend, so
# everything optional is turned on here.
site_domain_name      = "chat.example.com"
hosted_zone_id        = "Z0000000000000"
attach_zone_to_plan   = true
enable_cognito        = true
cognito_domain_prefix = "scan-placeholder"
google_client_id      = "scan-placeholder"
google_client_secret  = "scan-placeholder"
allowed_sign_in_emails = ["user@example.com"]
tools_enabled         = true
web_search_enabled    = true
invited_users         = { "user-3" = "user@example.com" }
model_role_arn        = "arn:aws:iam::000000000000:role/scan-placeholder"
app_account_id        = "000000000000"
