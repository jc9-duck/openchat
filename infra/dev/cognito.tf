# F-13: Cognito user pool with Google federation. Sign in with Apple is defined
# but off unless enable_apple is true.
#
# Deny by default: Cognito creates a user for any Google or Apple account that
# completes a federated sign-in, so the pool's pre-sign-up trigger
# (pre-sign-up.tf) allows only the approved Google identities. The login domain
# exists only while local.sign_in_allowed is true. Setting it to false and
# applying closes sign-in.

locals {
  sign_in_allowed = true

  cognito_count  = var.enable_cognito ? 1 : 0
  sign_in_count  = var.enable_cognito && local.sign_in_allowed ? 1 : 0
  apple_count    = var.enable_cognito && var.enable_apple ? 1 : 0
  cognito_domain = var.cognito_domain_prefix == null ? null : "https://${var.cognito_domain_prefix}.auth.${var.aws_region}.amazoncognito.com"
}

resource "aws_cognito_user_pool" "main" {
  count = local.cognito_count

  name = "openchat-dev"

  # Managed login and refresh token rotation need Essentials or higher.
  user_pool_tier      = "ESSENTIALS"
  deletion_protection = "ACTIVE"
  mfa_configuration   = "OFF" # Google and Apple own the second factor.

  # Blocks the SignUp API. It does not block federated sign-up (see above).
  admin_create_user_config {
    allow_admin_create_user_only = true
  }

  # No local passwords exist, so there is nothing to recover.
  account_recovery_setting {
    recovery_mechanism {
      name     = "admin_only"
      priority = 1
    }
  }

  username_configuration {
    case_sensitive = false
  }

  lambda_config {
    pre_sign_up = aws_lambda_function.pre_sign_up[0].arn
  }

  lifecycle {
    # The user's sub is the tenant identifier; recreating the pool changes it.
    # This also fails the plan if enable_cognito is turned off by accident.
    prevent_destroy = true

    precondition {
      condition = alltrue([
        for value in [
          var.cognito_domain_prefix,
          var.google_client_id,
          var.google_client_secret,
        ] : value != null
      ])
      error_message = "enable_cognito needs cognito_domain_prefix and every google_* variable (see infra/README.md)."
    }

    precondition {
      condition     = var.allowed_sign_in_emails != null
      error_message = "enable_cognito needs allowed_sign_in_emails (see infra/README.md)."
    }

    precondition {
      condition = !var.enable_apple || alltrue([
        for value in [
          var.apple_services_id,
          var.apple_team_id,
          var.apple_key_id,
          var.apple_private_key,
        ] : value != null
      ])
      error_message = "enable_apple needs every apple_* variable (see infra/README.md)."
    }
  }
}

resource "aws_cognito_identity_provider" "google" {
  count = local.cognito_count

  user_pool_id  = aws_cognito_user_pool.main[0].id
  provider_name = "Google"
  provider_type = "Google"

  provider_details = {
    client_id        = var.google_client_id
    client_secret    = var.google_client_secret
    authorize_scopes = "openid email profile"
  }

  attribute_mapping = {
    email          = "email"
    email_verified = "email_verified"
    name           = "name"
    username       = "sub"
  }

  lifecycle {
    # Cognito adds these keys itself; without this every plan would remove them.
    ignore_changes = [
      provider_details["attributes_url"],
      provider_details["attributes_url_add_attributes"],
      provider_details["authorize_url"],
      provider_details["oidc_issuer"],
      provider_details["token_request_method"],
      provider_details["token_url"],
    ]
  }
}

# A new Apple key ID replaces the provider, which sends the new private key.
resource "terraform_data" "apple_key_id" {
  count = local.apple_count

  input = var.apple_key_id
}

resource "aws_cognito_identity_provider" "apple" {
  count = local.apple_count

  user_pool_id  = aws_cognito_user_pool.main[0].id
  provider_name = "SignInWithApple"
  provider_type = "SignInWithApple"

  provider_details = {
    client_id        = var.apple_services_id
    team_id          = var.apple_team_id
    key_id           = var.apple_key_id
    private_key      = var.apple_private_key
    authorize_scopes = "email name"
  }

  attribute_mapping = {
    email          = "email"
    email_verified = "email_verified"
    name           = "name"
    username       = "sub"
  }

  lifecycle {
    replace_triggered_by = [terraform_data.apple_key_id[0]]

    # Cognito does not return private_key, so it is ignored after creation.
    ignore_changes = [
      provider_details["private_key"],
      provider_details["attributes_url"],
      provider_details["attributes_url_add_attributes"],
      provider_details["authorize_url"],
      provider_details["oidc_issuer"],
      provider_details["token_request_method"],
      provider_details["token_url"],
    ]
  }
}

# Public single-page app client. Cognito checks PKCE when the client sends a
# code challenge but cannot require one, so the F-15 app must always send S256.
resource "aws_cognito_user_pool_client" "web" {
  count = local.cognito_count

  name            = "openchat-dev-web"
  user_pool_id    = aws_cognito_user_pool.main[0].id
  generate_secret = false

  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid", "email", "profile"]
  callback_urls                        = var.cognito_callback_urls
  logout_urls                          = var.cognito_logout_urls

  # No "COGNITO" entry: local sign-in is not offered.
  supported_identity_providers = concat(
    [aws_cognito_identity_provider.google[0].provider_name],
    aws_cognito_identity_provider.apple[*].provider_name,
  )

  # Leaving this empty would enable password (SRP) sign-in. Custom auth cannot
  # succeed without challenge triggers, and there are none. Refresh token
  # rotation does not allow ALLOW_REFRESH_TOKEN_AUTH.
  explicit_auth_flows = ["ALLOW_CUSTOM_AUTH"]

  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true

  refresh_token_rotation {
    feature                    = "ENABLED"
    retry_grace_period_seconds = 10
  }

  access_token_validity  = 15
  id_token_validity      = 15
  refresh_token_validity = 7

  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "days"
  }
}

resource "aws_cognito_user_pool_domain" "main" {
  count = local.sign_in_count

  domain                = var.cognito_domain_prefix
  user_pool_id          = aws_cognito_user_pool.main[0].id
  managed_login_version = 2

  # Login must not open before Cognito can call the allowlist.
  depends_on = [aws_lambda_permission.pre_sign_up]
}

# Managed login shows no page for a client that has no branding style.
resource "aws_cognito_managed_login_branding" "web" {
  count = local.sign_in_count

  user_pool_id                = aws_cognito_user_pool.main[0].id
  client_id                   = aws_cognito_user_pool_client.web[0].id
  use_cognito_provided_values = true

  depends_on = [aws_cognito_user_pool_domain.main]
}
