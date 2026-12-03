# Sign-in: a one-time code sent by e-mail (Cognito choice-based sign-in, EMAIL_OTP). No passwords.

resource "aws_sesv2_email_identity" "sender" {
  email_identity = var.ses_identity
}

resource "aws_cognito_user_pool" "main" {
  name                = var.name
  user_pool_tier      = "ESSENTIALS" # e-mail codes are not available on LITE
  deletion_protection = "ACTIVE"

  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  mfa_configuration        = "OFF" # one-time-code sign-in cannot be combined with required MFA

  sign_in_policy {
    allowed_first_auth_factors = ["PASSWORD", "EMAIL_OTP"] # PASSWORD must be listed; no one is given a password
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  # Codes go out through SES: Cognito's built-in sender is capped at a few dozen e-mails a day.
  email_configuration {
    email_sending_account = "DEVELOPER"
    from_email_address    = var.ses_from_address
    source_arn            = aws_sesv2_email_identity.sender.arn
  }

  verification_message_template {
    default_email_option = "CONFIRM_WITH_CODE"
    email_subject        = "Your SMPW Scheduler code"
    email_message        = "Your SMPW Scheduler sign-in code is {####}"
  }
}

# The browser talks to Cognito directly, so the client has no secret.
resource "aws_cognito_user_pool_client" "web" {
  name            = "${var.name}-web"
  user_pool_id    = aws_cognito_user_pool.main.id
  generate_secret = false

  explicit_auth_flows = ["ALLOW_USER_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]

  # js/auth.js tells "new address" from "known address" by the error Cognito returns.
  prevent_user_existence_errors = "LEGACY"

  auth_session_validity  = 10 # minutes to enter the code
  id_token_validity      = 60
  access_token_validity  = 60
  refresh_token_validity = 90 # volunteers stay signed in on their phone for three months
  token_validity_units {
    id_token      = "minutes"
    access_token  = "minutes"
    refresh_token = "days"
  }
}
