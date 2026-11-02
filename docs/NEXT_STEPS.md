# Next steps

Prioritised 31 Oct 2026. Status and known issues are in
[PROJECT_STATUS.md](PROJECT_STATUS.md). Items marked **founder** need the
founder (an account, a decision or a click). The rest is code or Terraform
work Claude can do once asked. Every `terraform apply` still waits for the
founder's OK.

## P1: before the first paying business

Without these, a real studio can't safely go live.

1. **Switch Stripe on in production.** The code, migration `006` and the
   two secrets (placeholder `unset`, +$0.80/month) were released on 2 Nov
   2026 (`reservo:7`). Left (**founder**): put the real values in the
   secrets from your own terminal and create the Connect webhook endpoint
   (`deploy/aws/README.md` › Stripe), then a €1 test. For live payments the
   platform account must be activated, with Link, iDEAL, Revolut Pay and EPS
   switched off in live mode's Settings › Connect › Payment methods (already
   done in the sandbox).
2. **Messages, end to end** (**founder**: accounts):
   - Brevo: a sending domain and the SMS sender name.
   - Meta: approve the WhatsApp templates `booking_confirmed` and
     `booking_reminder` (text in `ONBOARDING.md`).
   - Then switch the providers from `log` in `ecs.tf` and test the
     reminders.
3. **Data processing agreement** (**founder**, Claude can draft). Under GDPR
   Art. 28, the studio is the controller and Reservo the processor of its
   customers' data, so a written processing contract is required before
   handling a real studio's customers. The draft should cover:
   - the subject and duration of processing;
   - the security measures (from ARCHITECTURE.md);
   - the sub-processors: AWS eu-west-1, CloudFront edges in the EU and North
     America, Stripe, Brevo, Meta;
   - breach notification;
   - deletion at the end of the contract.

   Have a Portuguese lawyer review the template once; it is then reused for
   every studio. A privacy notice for the studios' customers already exists
   (`/privacidade`); check that it matches.
4. **RDS restore test**: restore a snapshot to a temporary instance, check
   the data, and delete only that temporary instance with the founder's
   explicit OK.
5. **Refund wording** on cancelled paid bookings: say that refunds are done
   by the studio.
6. **Laptop backup** (**founder**): Time Machine or similar. Nothing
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
- The first real client domain will exercise the registrar path
  (`delegate = false`, apply with `attach = false`, name servers at the
  registrar, then `attach = true`). That path isn't tested yet.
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
