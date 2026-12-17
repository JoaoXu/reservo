# --- Email on the platform domain (route53_zone, marcame.pt) ---------------------------
# Inbox: Zoho Mail (EU data centre), ola@<domain>. Automatic emails: Brevo,
# from reservas@<domain>. None of these values are secret; they live here (not
# in terraform.tfvars) so they're in git. A name holds one TXT record set, so
# every TXT at the apex (verification codes, SPF) goes in apex_txt.

locals {
  email_zone = local.route53 ? aws_route53_zone.main[var.route53_zone].zone_id : null
  apex_txt = [
    # Google Search Console domain ownership for OAuth branding.
    "google-site-verification=h8xIm4y4C0DhNkVhwp_RU7La2KabMbgxAfhTTztSH2s",
    "zoho-verification=zb26014030.zmverify.zoho.eu",
    "brevo-code:275eaefef165292a2317039fa0410fc7",
    # One SPF record for the domain. Brevo doesn't need an include: its mail
    # passes DMARC through DKIM (brevo1/brevo2 below).
    "v=spf1 include:zohomail.eu ~all",
  ]
}

resource "aws_route53_record" "email_mx" {
  count   = local.route53 ? 1 : 0
  zone_id = local.email_zone
  name    = var.route53_zone
  type    = "MX"
  ttl     = 3600
  records = ["10 mx.zoho.eu", "20 mx2.zoho.eu", "50 mx3.zoho.eu"]
}

resource "aws_route53_record" "email_apex_txt" {
  count   = local.route53 ? 1 : 0
  zone_id = local.email_zone
  name    = var.route53_zone
  type    = "TXT"
  ttl     = 300
  records = local.apex_txt
}

# Zoho signs mail sent from the inbox with selector "zmail".
resource "aws_route53_record" "email_dkim_zoho" {
  count   = local.route53 ? 1 : 0
  zone_id = local.email_zone
  name    = "zmail._domainkey.${var.route53_zone}"
  type    = "TXT"
  ttl     = 3600
  records = ["v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCaZv4d+hr5HWP/C6Cl2aiLgxgbqAIuZlpQMhcUed5bHr8otrZOjFsJaPDf3LLhb8gpBOOumK6ruZtZRqnUnb6Z4pIfwKSkzHmjhue3CgkmliPZnOVTjirycb/x9AnOUedbYATNNgehirlLUo6149Bdt8W1OBlTK1zP/i6f/FP7JQIDAQAB"]
}

# Brevo signs the app's emails; the keys live at Brevo, these point to them.
resource "aws_route53_record" "email_dkim_brevo" {
  for_each = local.route53 ? toset(["1", "2"]) : toset([])
  zone_id  = local.email_zone
  name     = "brevo${each.key}._domainkey.${var.route53_zone}"
  type     = "CNAME"
  ttl      = 3600
  records  = ["b${each.key}.marcame-pt.dkim.brevo.com"]
}

# DMARC starts at p=none (monitor only; reports go to Brevo's dashboard). Move
# to quarantine once the reports show only Zoho and Brevo sending as us.
resource "aws_route53_record" "email_dmarc" {
  count   = local.route53 ? 1 : 0
  zone_id = local.email_zone
  name    = "_dmarc.${var.route53_zone}"
  type    = "TXT"
  ttl     = 3600
  records = ["v=DMARC1; p=none; rua=mailto:rua@dmarc.brevo.com"]
}
