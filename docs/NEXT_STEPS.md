# Next steps

Prioritised 31 Oct 2026. Status and known issues are in
[PROJECT_STATUS.md](PROJECT_STATUS.md). Items marked **founder** need the
founder (an account, a decision or a click). The rest is code or Terraform
work Claude can do once asked. Every `terraform apply` still waits for the
founder's OK.

## Now: release phase 4 (own domains)

Built and tested locally (see PROJECT_STATUS).

1. **Founder:** `aws login` (the session expired).
2. Commit; build and push the image. Plan, then get the OK. Expected new
   resources:
   - Route 53 zone `navalha.joaoxu.dev` (+$0.50/month) and its NS delegation
     in `joaoxu.dev`;
   - an ACM certificate with 2 validation records;
   - 2 A aliases;
   - the listener certificate;
   - the new task definition.
3. `make migrate-def` → migration `005` → full apply → services stable.
4. `make domain ARGS="add navalha navalha.joaoxu.dev"` →
   `ARGS="check navalha"` → `ARGS="primary navalha.joaoxu.dev"`.
5. Verify in production:
   - https://navalha.joaoxu.dev and `www.` serve Navalha with a valid
     certificate;
   - `navalha.reservo.joaoxu.dev/` returns 301 to the own domain, while its
     `/admin` still works;
   - HSTS on the own domain has no `includeSubDomains`;
   - a forged `X-Forwarded-Host` has no effect;
   - `make smoke` passes.

## P1: before the first paying business

Without these, a real studio can't safely go live.

1. **Payments and messages, end to end** (**founder**: accounts; deferred by
   the founder until after phase 4):
   - ifthenpay: sandbox, then a €1 live test. Confirm the Multibanco sandbox
     path with their support.
   - Brevo: a sending domain and the SMS sender name.
   - Meta: approve the WhatsApp templates `booking_confirmed` and
     `booking_reminder` (text in `ONBOARDING.md`).
   - Then switch the providers from `log` in `ecs.tf` and test the
     reminders.
2. **Data processing agreement** (**founder**, Claude can draft). Under GDPR
   Art. 28, the studio is the controller and Reservo the processor of its
   customers' data, so a written processing contract is required before
   handling a real studio's customers. The draft should cover:
   - the subject and duration of processing;
   - the security measures (from ARCHITECTURE.md);
   - the sub-processors: AWS eu-west-1, CloudFront edges in the EU and North
     America, ifthenpay, Brevo, Meta;
   - breach notification;
   - deletion at the end of the contract.

   Have a Portuguese lawyer review the template once; it is then reused for
   every studio. A privacy notice for the studios' customers already exists
   (`/privacidade`); check that it matches.
3. **RDS restore test**: restore a snapshot to a temporary instance, check
   the data, and delete only that temporary instance with the founder's
   explicit OK.
4. **Refund wording** on cancelled paid bookings: say that refunds are done
   by the studio.
5. **Laptop backup** (**founder**): Time Machine or similar. Nothing
   critical depends on it, but it's cheap.

## P2: Phase 5, hardening

- Postgres row-level security as a second wall behind the `tenant_id`
  filters (app role without `BYPASSRLS`, `set_config('app.tenant_id')` per
  request or transaction).
- Wider cross-tenant tests (every dashboard route with another tenant's ids)
  and caching tests.
- `sslmode=verify-full` with the RDS CA bundle in the image.

## P3: delivery and operations

- **GitHub Actions deploy to AWS with OIDC**: no long-lived keys. Push to
  ECR and run the same order as `make release`, keeping a manual approval
  before apply. Drop the GHCR push or keep it as a mirror.
- Add the own domains to `make smoke` (expect 200 on the primary domain and
  301 on the others).
- A read-only "your website address" panel in the dashboard showing the
  business's domains and their status.

## Later (when there is demand)

- Business plan and pitch deck review (**founder**): pricing and
  founding-partner terms in CLAUDE.md.
- Thumbnails and responsive images. Needs `sharp`, a new dependency (ask
  first), or an image CDN.
- Multi-AZ RDS (about €14/month) and a second task (about €10/month) once
  paying studios depend on uptime.
- More than 25 own domains: raise the ALB certificate quota (up to 100), or
  put CloudFront in front.
- RDS Proxy or PgBouncer as tasks × `DB_POOL_MAX` approaches
  `max_connections`.
- Restaurants (a different booking model: tables and covers), explicitly out
  of scope for now.
- Product name, domain and pricing (**founder**). Switching from
  `reservo.joaoxu.dev` means changing `domain_name` / `route53_zone`,
  applying, delegating, then re-seeding.
