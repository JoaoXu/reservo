# --- Secrets Manager -----------------------------------------------------------------
# Injected into the task definitions as ECS secrets. Values live in the
# (encrypted) S3 state too, so never share terraform.tfstate.
#
# DATA_ENCRYPTION_KEY: back it up outside AWS after the first apply (see
# README.md). It encrypts secrets stored in the database (none since the move
# to Stripe Connect, which needs no per-business keys), so keep it for later.
resource "random_bytes" "data_key" {
  length = 32
  lifecycle { prevent_destroy = true }
}

resource "random_password" "cron" {
  length  = 48
  special = false
}

locals {
  # RDS Postgres 16 enforces TLS; sslmode=require encrypts without verifying
  # the RDS CA (postgres.js sets rejectUnauthorized=false for "require").
  database_url = "postgres://reservo:${random_password.db.result}@${aws_db_instance.pg.address}:5432/reservo?sslmode=require"
  secrets = {
    DATABASE_URL        = local.database_url
    DATA_ENCRYPTION_KEY = random_bytes.data_key.base64
    CRON_SECRET         = random_password.cron.result
  }
}

resource "aws_secretsmanager_secret" "s" {
  for_each = local.secrets
  name     = "${var.name}/${each.key}"
}

resource "aws_secretsmanager_secret_version" "s" {
  for_each      = local.secrets
  secret_id     = aws_secretsmanager_secret.s[each.key].id
  secret_string = each.value
}

# Secrets whose values come from outside (Stripe's dashboard). Terraform only
# creates them with a placeholder the app reads as "not set"; put the real value
# in with `aws secretsmanager put-secret-value` (deploy/aws/README.md › Stripe),
# then force a new deployment. Terraform never overwrites it afterwards.
# BREVO_API_KEY: from Brevo › SMTP & API › API keys (email_from turns it on).
# Add META_WHATSAPP_TOKEN here when WhatsApp is switched on.
locals {
  external_secrets = toset(["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "BREVO_API_KEY"])
}

resource "aws_secretsmanager_secret" "external" {
  for_each = local.external_secrets
  name     = "${var.name}/${each.key}"
}

resource "aws_secretsmanager_secret_version" "external" {
  for_each      = local.external_secrets
  secret_id     = aws_secretsmanager_secret.external[each.key].id
  secret_string = "unset"
  lifecycle { ignore_changes = [secret_string] }
}


# Provision the value outside Terraform so the OpenAI credential stays out of state.
data "aws_secretsmanager_secret" "openai" {
  name = "${var.name}/OPENAI_API_KEY"
}

# Only the containers are managed here. Set values directly in Secrets Manager.
resource "aws_secretsmanager_secret" "billing" {
  for_each = toset(["STRIPE_BILLING_WEBHOOK_SECRET", "INVOICEXPRESS_API_KEY"])
  name     = "${var.name}/${each.key}"
  lifecycle { prevent_destroy = true }
}

# Reach the app (never the migrate task) only when billing or its webhook staging is on.
locals {
  billing_secrets = [for k, s in aws_secretsmanager_secret.billing : { name = k, valueFrom = s.arn } if var.billing_enabled || var.billing_webhook_staging]
}
