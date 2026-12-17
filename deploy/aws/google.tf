# Optional, pre-existing Secrets Manager entries. Only the web task needs these.
variable "google_sign_in" {
  type    = bool
  default = false
}

data "aws_secretsmanager_secret" "google" {
  for_each = var.google_sign_in ? toset(["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]) : toset([])
  name     = "${var.name}/${each.key}"
}

locals {
  google_secrets = [for k, s in data.aws_secretsmanager_secret.google : { name = k, valueFrom = s.arn }]
}
