# --- HTTPS (off until there is a domain) ----------------------------------------------
# Two steps once the domain is bought:
#
#   1. Set domain_name = "example.pt" and apply. This requests an ACM
#      certificate for example.pt + *.example.pt.
#      - With route53_zone set (e.g. "example.pt"), Terraform creates the
#        hosted zone, the validation CNAME, example.pt and *.example.pt -> ALB.
#        Point the registrar at the `name_servers` output.
#      - Without it, add the CNAMEs from `acm_validation_records` at your DNS
#        provider and point app.example.pt and *.example.pt at the ALB.
#   2. Once the certificate is issued, set https_enabled = true and apply.
#      That adds the :443 listener, turns :80 into a redirect, sets
#      PUBLIC_BASE_URL=https://app.example.pt and PLATFORM_DOMAIN=example.pt,
#      and moves background jobs from the web task to an EventBridge rule
#      calling POST /internal/cron every minute.
#
# Then re-run the demo seed so mare.example.pt becomes the studio's domain.
# Businesses' own domains (casalotus.pt): domains.tf.
#
# Moving to another domain: create its zone ahead (test_route53_zone or a
# moved block), set old_domain_name to the current domain_name and
# domain_name/route53_zone to the new one. The old domain keeps its
# certificate and DNS, and the app redirects its hosts (OLD_PLATFORM_DOMAINS).
# After the apply: make domain ARGS="move-platform <old domain>".

variable "domain_name" {
  type        = string
  default     = ""
  description = "Platform domain (studios get <slug>.<domain>). Empty = HTTP only on the ALB DNS name"
}
variable "route53_zone" {
  type        = string
  default     = ""
  description = "Route 53 hosted zone to create for DNS (domain_name or a parent of it). Empty = DNS managed elsewhere"
}
variable "https_enabled" {
  type        = bool
  default     = false
  description = "Turn on once the ACM certificate's DNS validation records exist"
}
variable "test_route53_zone" {
  type        = string
  default     = ""
  description = "Second hosted zone (e.g. the founder's own domain) for test domains delegated from it and for old_domain_name. Empty = none"
}
variable "old_domain_name" {
  type        = string
  default     = ""
  description = "Domain the platform used before (inside test_route53_zone). Keeps its certificate and DNS; the app redirects it to domain_name. Empty = none"
}

locals {
  https           = var.domain_name != "" && var.https_enabled
  route53         = var.domain_name != "" && var.route53_zone != ""
  platform_domain = local.https ? var.domain_name : aws_lb.main.dns_name
  public_base_url = local.https ? "https://app.${var.domain_name}" : "http://${aws_lb.main.dns_name}"
  demo_url        = local.https ? "https://mare.${var.domain_name}" : local.public_base_url

  # Platform domains on the load balancer: the current one and the old one
  # (only redirects). Each with the zone its records go in, when it's ours.
  platform_domains = toset(compact([var.domain_name, var.old_domain_name]))
  platform_zone    = { for d in local.platform_domains : d => d == var.domain_name ? (local.route53 ? var.route53_zone : "") : var.test_route53_zone }
  platform_dns     = { for d, z in local.platform_zone : d => z if z != "" }
  zones            = toset(compact([local.route53 ? var.route53_zone : "", var.test_route53_zone]))
}

# --- DNS in Route 53 (optional) ----------------------------------------------------------
# One per zone name (the platform's and the test zone). Recreating a zone
# changes its name servers and breaks the delegation at the registrar, hence
# prevent_destroy. ~$0.50/month each.
resource "aws_route53_zone" "main" {
  for_each = local.zones
  name     = each.key
  lifecycle { prevent_destroy = true }
}

# Moving the platform from reservo.joaoxu.dev to marcame.pt (Nov 2026): the
# zones become keyed by name, and the old domain's certificate and records
# become its entries in the per-domain resources below. Nothing is recreated.
# These can go once applied.
moved {
  from = aws_route53_zone.main[0]
  to   = aws_route53_zone.main["joaoxu.dev"]
}
moved {
  from = aws_route53_zone.next[0]
  to   = aws_route53_zone.main["marcame.pt"]
}
moved {
  from = aws_acm_certificate.main[0]
  to   = aws_acm_certificate.main["reservo.joaoxu.dev"]
}
moved {
  from = aws_acm_certificate_validation.main[0]
  to   = aws_acm_certificate_validation.main["reservo.joaoxu.dev"]
}
moved {
  from = aws_route53_record.acm[0]
  to   = aws_route53_record.acm["reservo.joaoxu.dev"]
}
moved {
  from = aws_route53_record.wildcard[0]
  to   = aws_route53_record.wildcard["reservo.joaoxu.dev"]
}
moved {
  from = aws_route53_record.apex[0]
  to   = aws_route53_record.apex["reservo.joaoxu.dev"]
}

# Apex + wildcard per platform domain.
resource "aws_acm_certificate" "main" {
  for_each                  = local.platform_domains
  domain_name               = each.key
  subject_alternative_names = ["*.${each.key}"]
  validation_method         = "DNS"
  lifecycle { create_before_destroy = true }
}

# Waits until ACM sees the validation records.
resource "aws_acm_certificate_validation" "main" {
  for_each                = local.https ? local.platform_domains : toset([])
  certificate_arn         = aws_acm_certificate.main[each.key].arn
  validation_record_fqdns = contains(keys(local.platform_dns), each.key) ? [aws_route53_record.acm[each.key].fqdn] : null
}

# ACM gives the apex and the wildcard the same validation CNAME, so one record
# covers both.
resource "aws_route53_record" "acm" {
  for_each = local.platform_dns
  zone_id  = aws_route53_zone.main[each.value].zone_id
  name     = one([for o in aws_acm_certificate.main[each.key].domain_validation_options : o.resource_record_name if o.domain_name == each.key])
  type     = one([for o in aws_acm_certificate.main[each.key].domain_validation_options : o.resource_record_type if o.domain_name == each.key])
  records  = [one([for o in aws_acm_certificate.main[each.key].domain_validation_options : o.resource_record_value if o.domain_name == each.key])]
  ttl      = 300
}

# app.<domain> (platform) and <slug>.<domain> (studios) -> ALB.
resource "aws_route53_record" "wildcard" {
  for_each = local.platform_dns
  zone_id  = aws_route53_zone.main[each.value].zone_id
  name     = "*.${each.key}"
  type     = "A"
  alias {
    name                   = aws_lb.main.dns_name
    zone_id                = aws_lb.main.zone_id
    evaluate_target_health = false
  }
}

# The bare domain serves the platform home page (the certificate already covers it).
resource "aws_route53_record" "apex" {
  for_each = local.platform_dns
  zone_id  = aws_route53_zone.main[each.value].zone_id
  name     = each.key
  type     = "A"
  alias {
    name                   = aws_lb.main.dns_name
    zone_id                = aws_lb.main.zone_id
    evaluate_target_health = false
  }
}

resource "aws_vpc_security_group_ingress_rule" "alb_https" {
  count             = local.https ? 1 : 0
  security_group_id = aws_security_group.alb.id
  description       = "HTTPS from anywhere"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_lb_listener" "https" {
  count             = local.https ? 1 : 0
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.main[var.domain_name].certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app.arn
  }
}

# The old platform domain's certificate, picked by SNI, so its links still
# reach the app (which redirects them).
resource "aws_lb_listener_certificate" "old" {
  for_each        = local.https ? setsubtract(local.platform_domains, [var.domain_name]) : toset([])
  listener_arn    = aws_lb_listener.https[0].arn
  certificate_arn = aws_acm_certificate_validation.main[each.key].certificate_arn
}

# --- Background jobs via EventBridge (needs HTTPS) -------------------------------------
# API destinations only call HTTPS endpoints, so until then the web task runs
# the jobs itself (INLINE_WORKER=true, guarded by Postgres advisory locks).
resource "aws_cloudwatch_event_connection" "cron" {
  count              = local.https ? 1 : 0
  name               = "${var.name}-cron"
  authorization_type = "API_KEY"
  auth_parameters {
    api_key {
      key   = "Authorization"
      value = "Bearer ${random_password.cron.result}"
    }
  }
}

resource "aws_cloudwatch_event_api_destination" "cron" {
  count                            = local.https ? 1 : 0
  name                             = "${var.name}-cron"
  connection_arn                   = aws_cloudwatch_event_connection.cron[0].arn
  invocation_endpoint              = "${local.public_base_url}/internal/cron"
  http_method                      = "POST"
  invocation_rate_limit_per_second = 1
}

resource "aws_cloudwatch_event_rule" "cron" {
  count               = local.https ? 1 : 0
  name                = "${var.name}-cron"
  description         = "Expire unpaid holds, reminders, MB WAY reconcile"
  schedule_expression = "rate(1 minute)"
}

resource "aws_iam_role" "cron" {
  count = local.https ? 1 : 0
  name  = "${var.name}-cron"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "events.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy" "cron" {
  count = local.https ? 1 : 0
  role  = aws_iam_role.cron[0].id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "events:InvokeApiDestination", Resource = aws_cloudwatch_event_api_destination.cron[0].arn }]
  })
}

resource "aws_cloudwatch_event_target" "cron" {
  count    = local.https ? 1 : 0
  rule     = aws_cloudwatch_event_rule.cron[0].name
  arn      = aws_cloudwatch_event_api_destination.cron[0].arn
  role_arn = aws_iam_role.cron[0].arn
  retry_policy {
    maximum_retry_attempts       = 0 # the next run is a minute away
    maximum_event_age_in_seconds = 60
  }
}
