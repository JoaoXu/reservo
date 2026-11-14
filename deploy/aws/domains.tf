# --- Businesses' own domains --------------------------------------------------------------
# One entry per domain. Each gets its own Route 53 zone, an ACM certificate
# for the domain + www., alias records to the ALB and, once attached, a
# certificate on the HTTPS listener (SNI picks it by host name).
#
#   business  slug, for the tags and for reading this list
#   delegate  true when the domain is a subdomain of var.test_route53_zone: the NS
#             delegation is added to that zone (test domains). false for a
#             real domain: set the `client_domain_name_servers` output at its
#             registrar.
#   attach    false until the zone is delegated. Then true: Terraform waits
#             for the certificate and adds it to the listener. (A delegated
#             subdomain can be attached in the same apply.)
#
# The app side: npm run tenant:domain -- add / check / primary (make domain).
# See docs/ONBOARDING.md › Own domain.
#
# Cost: $0.50/month per hosted zone; certificates are free. An ALB takes 25
# extra certificates by default (raisable quota).

locals {
  client_domains = {
    # Test domain standing in for a client's own domain (Navalha, the barber demo).
    "navalha.joaoxu.dev" = { business = "navalha", delegate = true, attach = true }
  }

  # apex and www. of every domain, keyed so for_each keys are known at plan time.
  client_names = merge([
    for d, c in local.client_domains : {
      for n in [d, "www.${d}"] : n => { domain = d, name = n }
    }
  ]...)
  client_attached = { for d, c in local.client_domains : d => c if c.attach && local.https }
}

resource "aws_route53_zone" "client" {
  for_each = local.client_domains
  name     = each.key
  comment  = "Own domain of ${each.value.business}"
  tags     = { Business = each.value.business }
}

# Test domains: delegate the subzone from the platform's zone.
resource "aws_route53_record" "client_delegation" {
  for_each = { for d, c in local.client_domains : d => c if c.delegate && var.test_route53_zone != "" }
  zone_id  = aws_route53_zone.main[var.test_route53_zone].zone_id
  name     = each.key
  type     = "NS"
  ttl      = 300
  records  = aws_route53_zone.client[each.key].name_servers
}

resource "aws_acm_certificate" "client" {
  for_each                  = local.client_domains
  domain_name               = each.key
  subject_alternative_names = ["www.${each.key}"]
  validation_method         = "DNS"
  tags                      = { Business = each.value.business }
  lifecycle { create_before_destroy = true }
}

# Apex and www. each get their own validation record.
resource "aws_route53_record" "client_validation" {
  for_each = local.client_names
  zone_id  = aws_route53_zone.client[each.value.domain].zone_id
  name     = one([for o in aws_acm_certificate.client[each.value.domain].domain_validation_options : o.resource_record_name if o.domain_name == each.key])
  type     = one([for o in aws_acm_certificate.client[each.value.domain].domain_validation_options : o.resource_record_type if o.domain_name == each.key])
  records  = [one([for o in aws_acm_certificate.client[each.value.domain].domain_validation_options : o.resource_record_value if o.domain_name == each.key])]
  ttl      = 300
}

resource "aws_route53_record" "client_alias" {
  for_each = local.client_names
  zone_id  = aws_route53_zone.client[each.value.domain].zone_id
  name     = each.key
  type     = "A"
  alias {
    name                   = aws_lb.main.dns_name
    zone_id                = aws_lb.main.zone_id
    evaluate_target_health = false
  }
}

resource "aws_acm_certificate_validation" "client" {
  for_each                = local.client_attached
  certificate_arn         = aws_acm_certificate.client[each.key].arn
  validation_record_fqdns = [for n in [each.key, "www.${each.key}"] : aws_route53_record.client_validation[n].fqdn]
  depends_on              = [aws_route53_record.client_delegation]
}

resource "aws_lb_listener_certificate" "client" {
  for_each        = local.client_attached
  listener_arn    = aws_lb_listener.https[0].arn
  certificate_arn = aws_acm_certificate_validation.client[each.key].certificate_arn
}
