# Next steps

## 16 December 2026 · Product and billing readiness

See the [product review](product-review-2026-12.md) for the updated release checklist and evidence. Earlier snapshots below are historical. The manual salon queue requires migration 026. Keep paid checkout and fiscal issuance off pending identity and fiscal verification.

Prioritised 31 Oct 2026. Status and known issues are in
[PROJECT_STATUS.md](PROJECT_STATUS.md). Items marked **founder** need the
founder (an account, a decision or a click). The rest is code or Terraform
work Claude can do once asked. Every `terraform apply` still waits for the
founder's OK.

## P0: release the launch redesign (14 Dec 2026)

Committed locally; not pushed or deployed. The founder's OK is needed for each step of the release order in CLAUDE.md. Steps (also in `REDESIGN_PLAN.md`, «Release»):
1. Push and build the image as usual.
2. Run migrations `015` and `016` (additive) with the migrate task.
3. Roll out the app.
4. Run `./run-task.sh node scripts/convert-sites.ts` once: it stores every site as schema 2, keeping the old version in history.
5. Reseed the demos: `make seed SEED_ARGS=--with-bookings`.

Then the founder's checks on a real iPhone:
- editing and publishing from the phone;
- sign-up started inside Instagram's in-app browser and finished from the emailed link;
- a booking alert as a push within 10 seconds (dashboard added to the home screen);
- the calendar link in iPhone Calendar;
- the poster's QR code scanning.

## P1: before the first paying business

Without these, a real studio can't safely go live.

1. **Stripe live mode.** Done 9 Dec 2026: platform activated, live webhook
   and keys in, €1 live card payment confirmed by webhook, MB WAY requested
   automatically on studios' accounts. Refunds made in the Stripe Dashboard
   were confirmed by webhook on 10 Dec (QXJ7Y4, TNX6KN), and a live MB WAY
   payment on 12 Dec (MKL3YP). Nothing left.
2. **Data processing agreement.** Done 12 Dec 2026, no lawyer (founder's
   choice): the EU standard clauses (Decision 2021/915) word for word, plus
   additional clauses and annexes describing the platform, in
   `src/legal/dpa.pt.md`, shown on `/dpa` (version `dpa-2026-12`). New
   businesses accept it at sign-up; existing ones get a dashboard notice
   (owner only). Online booking notes need explicit health-data consent.
   Annex I names the founder as a sole trader (Terraform `legal_*`, set 12
   Dec; `/dpa` is `noindex`). Left (**founder**): check the AWS, Brevo and
   Zoho DPAs are accepted.
   **Terms of service** done 13 Dec 2026 (no lawyer; the founder delegated
   the open points): `src/legal/termos.pt.md` on `/termos` (version
   `termos-2026-12`), accepted with the DPA from the same dashboard notice.
   They also cover the owners' own data (section 6.2), so there is no
   separate platform privacy policy. Decisions and their reasons are in the
   Claude Doc "Termos de serviço". Before the first charge (**founder**):
   register the activity at Finanças and confirm the VAT regime with an
   accountant; choose how invoices are issued and paid; send each business
   the end-of-trial email of clause 3.2 by hand (nothing sends it yet).
   Later: a job that closes accounts suspended over 90 days (clause 9.3
   allows it, with 14 days' notice).
3. **RDS restore test.** Done 13 Dec 2026: point-in-time restore in 8.5
   minutes, row counts identical (steps in `deploy/aws/README.md`).
4. **Refunds.** Done 13 Dec 2026: automatic refund when a customer cancels
   in time; refund-or-keep choice when the owner cancels; full or partial
   refunds from the booking page; Stripe Dashboard refunds picked up by
   webhook; failures emailed to the owner; terms 4.5 and DPA A.3 updated
   (versions `termos-2026-12-13`, `dpa-2026-12-13`).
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
- The first real client domain will exercise the registrar path
  (`delegate = false`, apply with `attach = false`, name servers at the
  registrar, then `attach = true`). That path isn't tested yet.
- A read-only "your website address" panel in the dashboard showing the
  business's domains and their status.

## Later (when there is demand)

- **SMS and WhatsApp** (**founder**: accounts). Decided 12 Dec 2026 to launch
  with email only (live through Brevo since 11 Nov). When a studio asks:
  - SMS: buy Brevo SMS credits and set the sender name (same API key);
  - WhatsApp: approve the Meta templates `booking_confirmed` and
    `booking_reminder` (text in `ONBOARDING.md`);
  - then switch `SMS_PROVIDER` / `WHATSAPP_PROVIDER` from `log` in `ecs.tf`
    and test the reminders;
  - reword the booking form's phone hint (`book.phone_hint`), which now only
    says the number is for contact. Email is required on online bookings
    since 12 Dec because it is the only channel that sends.
- Business plan and pitch deck review (**founder**): pricing and
  founding-partner terms in CLAUDE.md.
- Multi-AZ RDS (about €14/month) and a second task (about €10/month) once
  paying studios depend on uptime.
- More than 25 own domains: raise the ALB certificate quota (up to 100), or
  put CloudFront in front.
- RDS Proxy or PgBouncer as tasks × `DB_POOL_MAX` approaches
  `max_connections`.
- Restaurants (a different booking model: tables and covers), explicitly out
  of scope for now.
- Pricing (**founder**). The platform runs on `marcame.pt` since 14 Nov 2026;
  moving domain again is described at the top of `deploy/aws/https.tf`.
