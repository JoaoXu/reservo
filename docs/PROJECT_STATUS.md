# Project status

## 16 December 2026 · Product and billing readiness

See the [product review](product-review-2026-12.md) for the updated release checklist and evidence. Earlier snapshots below are historical. The manual salon queue requires migration 026. Keep paid checkout and fiscal issuance off pending identity and fiscal verification.

Snapshot: **2 Nov 2026**. Update this file when a phase ships or a known
issue is fixed. Prioritised work is in [NEXT_STEPS.md](NEXT_STEPS.md); design
detail in [ARCHITECTURE.md](ARCHITECTURE.md).

## Launch redesign (14 Dec 2026, committed locally, not released)

All nine phases of `REDESIGN_PLAN.md` are done and committed on `main`, not
pushed or deployed:
- five site directions on schema 2, with conversion of the old sites;
- the visual editor;
- the new sign-up (email first, three proposals, checklist, resume link);
- the owner app (dashboard on `platform.css`, booking alerts by Web Push, calendar links, sharing kit with QR);
- customer rescheduling;
- the marketing home;
- the quality pass: axe shows no issues on 38 screens; Lighthouse on phone 99–100 performance and 100 accessibility; no overflow at nine widths.

Tests: 77 integration plus unit tests, typecheck clean. Release steps are in
`REDESIGN_PLAN.md`, section «Release». Migrations to apply: `015`, `016`.

## At a glance

| | |
|---|---|
| Last code commit | `0b575e0` (automatic and owner refunds on the studio's Stripe account; terms and DPA versions 2026-12-13; before that `2342dce`: final terms of service) |
| Production | AWS eu-west-1, ECS task definition `reservo:17`, image `0b575e0`, migrations up to `014` (released 14 Dec 2026: sites spec phases 1–6 since 3 Nov, email through Brevo from `reservas@marcame.pt` since 11 Nov, domain `marcame.pt` since 14 Nov; Stripe on live keys since 9 Dec) |
| Schema | migrations `001`–`006` applied in production |
| Tests | 55 (28 unit, 27 integration), all passing; typecheck clean |
| Platform host | https://app.marcame.pt (home page https://marcame.pt); the old `*.reservo.joaoxu.dev` addresses redirect |
| Demos | https://mare.marcame.pt (massage), https://esmalte.marcame.pt (nails); https://navalha.joaoxu.dev (barber, on its own test domain; `navalha.marcame.pt` redirects there) |
| Images | https://media.marcame.pt (CloudFront → private S3) |
| Paying businesses | none yet |

Demo logins are in the client files (`clients/*.json`, `owner` block): they
are fictional businesses and the passwords are deliberately public.

## Architecture in one paragraph

One Node 22 process (TypeScript run directly, dependencies: `postgres`, `sharp`, `busboy`)
serves every business. The tenant is resolved from the Host header
(`tenant_domains`, 30 s per-process cache). One shared Postgres database;
every table carries `tenant_id` with composite foreign keys so rows cannot
point across businesses. A business is described by a client file
(`clients/<slug>.json`) and created or updated with `npm run tenant:apply`.
Public site content is versioned (draft → preview → publish → restore).
Uploaded images live under `t/<tenant_id>/` in S3, served through CloudFront.
Background jobs (reminders, payment expiry) run from an EventBridge rule
calling `POST /internal/cron` every minute.

```
Browser ──HTTPS──> ALB (ACM *.marcame.pt) ──> ECS Fargate task (public subnet, SG: ALB only)
                                                        ├─> RDS Postgres 16 (private subnets)
                                                        ├─> S3 media bucket (gateway endpoint, task role)
                                                        └─> Stripe (Connect) / Brevo / Meta (not live yet)
Browser ──HTTPS──> CloudFront media.marcame.pt ──OAC──> S3 media bucket
EventBridge (every minute) ──HTTPS──> /internal/cron
CloudWatch alarms (6) ──> SNS ──> founder's email
```

## Implemented

### Booking product (before the platform phases)
- Public site, booking flow with slot search; a Postgres exclusion constraint
  makes double bookings impossible; "no preference" staff bookings retry on
  deadlock (40P01).
- Payments (since 31 Oct 2026, replacing ifthenpay): see "Stripe" below.
- Owner dashboard: agenda, manual bookings, days off, cash payments,
  services, staff, settings.
- Reminder and payment-expiry jobs; email (Brevo), SMS and WhatsApp (Meta)
  providers, all defaulting to `log`.
- RGPD export and erasure, customer data retention.
- Payment keys encrypted with `DATA_ENCRYPTION_KEY`.

### Platform phase 1: many businesses (27 Oct)
- Business types: massage, salon, barber, beauty, with per-type wording
  (`tb()` in `i18n.ts`, `staffWord()` in the dashboard).
- Client files plus `tenant:apply`: idempotent, `--dry-run`,
  `--overwrite-site`; errors name the path in the JSON.
- Versioned sites: draft, preview (`?preview=1`, signed-in only, `noindex`),
  publish, discard, restore; section order and visibility.

### Platform phase 2: design (28 Oct)
- Templates: Classic and Studio. Two font pairings, six palettes plus custom
  colours, all checked for 4.5:1 contrast.
- Gallery, testimonials and FAQ sections with dashboard editors.
- English service categories (`category_en`).
- Navalha barbershop demo.

### Platform phase 3: photos (28 Oct)
- `media` table and Fotos page in the dashboard.
- Browser re-encodes uploads (max 2000px, drops GPS). The server re-checks
  the type by content, measures the image and strips metadata.
- Per-business limits: 5 MB per file, 200 files.
- Logo, cover, gallery and staff photos are picked from the business's own
  library; staff photos have a composite FK.
- Client files upload the photos stored next to them, using content-hash
  names.
- S3 calls signed by hand (`src/lib/sigv4.ts`), credentials from the ECS task
  role. CSP `img-src` allows only `'self' data:` and the media origin.
- Verified in production: uploading, serving through CloudFront (cache hit
  on the second request), GPS stripping, and deleting. Direct S3 access
  returns 403.

### Platform phase 4: own domains (released 31 Oct)
- `deploy/aws/domains.tf`, one entry per domain:
  - each domain gets its own Route 53 zone, an ACM certificate for the apex
    and `www.`, A aliases to the ALB, and a listener certificate;
  - `delegate` adds the NS records for test subdomains of our zone;
  - real domains get a `client_domain_name_servers` output to set at the
    registrar;
  - `attach` waits for the certificate.
- Migration `005`: domain status `pending`/`active`, `checked_at`, at most one
  primary domain per business.
- `npm run tenant:domain -- list|add|check|primary|remove`; `make domain
  ARGS=...` runs it in production.
- `check` fetches `https://<domain>/.well-known/reservo-domain`. Getting the
  right slug back proves DNS, the certificate and the mapping in one step.
- Only an active primary domain is used for links. Public GETs on other hosts
  get a 301 to it (cached for a day). The dashboard, previews and the API
  stay on the platform address.
- Reseeding a demo keeps its own domains.
- Security fixes in the same change: `X-Forwarded-Host` is ignored, and HSTS
  `includeSubDomains` is sent only on platform hosts.
- Test domain: `navalha.joaoxu.dev` + `www` for the Navalha demo.
- Verified in production:
  - the check passed for both names;
  - the own domain returns 200 with its own certificate;
  - `www.` and the platform address return 301 to it, with the query kept;
  - the platform `/admin` returns 200, and POSTs aren't redirected;
  - HSTS has no `includeSubDomains` on the own domain but keeps it on
    platform hosts;
  - a forged `X-Forwarded-Host` is ignored;
  - the smoke test, cron, error logs and all 6 alarms are OK.

### Stripe payments (released 2 Nov on sandbox keys, live keys since 9 Dec)
- Stripe Connect: each business connects its own Stripe account (full
  Dashboard, Stripe's sign-up, fees on the business, no platform cut) from
  Settings › Payments; `account.updated` keeps its status current.
- Booking: "Pay now" sends the customer to Stripe Checkout on the business's
  account (MB WAY, card; methods that confirm days later, such as
  Multibanco, are never offered). The slot is held 35 min; the session
  closes 3 min earlier.
- Leaving the checkout ("back" on Stripe's page) expires the session and
  frees the slot at once; the page offers "Choose again" with the same
  treatment, therapist and time prefilled.
- Signed webhooks (`/hooks/stripe`), status polling, the customer's return
  and a reconcile job all re-read the session from Stripe; full refunds in
  the Stripe Dashboard show on the booking.
- Phone bookings from the dashboard can ask for online payment: the owner
  gets a link to send.
- Demos: a simulated checkout with the same flows. Migration `006`; two new
  secrets in Terraform (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  placeholder `unset`).
- Tested: 44 tests including a fake Stripe API, and a full run against the
  Stripe sandbox on 2 Nov 2026 (card, MB WAY approve/decline, back, hold
  expiry). Multibanco was removed the same day after that run: Stripe's
  voucher lasts 7 days and bank confirmations can arrive days late, longer
  than a slot can be held.

### Infrastructure (`deploy/aws/`)
- ECS Fargate ARM64 (1 task, 0.25 vCPU / 512 MB) with a circuit breaker.
- ALB with HTTPS and an HTTP→HTTPS redirect.
- RDS PG16 `db.t4g.micro`: deletion protection, 7-day backups.
- Secrets Manager (3 secrets); ECR with immutable SHA tags.
- Route 53 zones `marcame.pt` (platform, email) and `joaoxu.dev` (test domains, old address); S3 media bucket with versioning and 30-day
  expiry of old versions; CloudFront with OAC.
- 6 CloudWatch alarms to SNS email.
- Terraform state in S3 with a native lockfile.
- Estimated cost: about $56/month plus $0.50 for Route 53. CloudFront and S3
  stay within the free tier at this scale.

## Unfinished

| Item | State |
|---|---|
| Phase 4 leftovers | No dashboard view of the domains (admin CLI only); own domains not in `make smoke`; the registrar path (`delegate = false`, `attach` in two steps) not yet exercised with a real domain. |
| Phase 5: hardening | Not started: Postgres RLS, wider cross-tenant/caching tests, `sslmode=verify-full`. |
| Real payments | Live keys since 9 Dec 2026; €1 live card payment on `first-test` (booking QXJ7Y4) confirmed by the live webhook. Left: refund check, and a live MB WAY payment once Stripe approves MB WAY on that account. |
| Real messages | Email through Brevo works in production (11 Nov 2026). SMS and WhatsApp untested against the real APIs; templates not approved in Meta. |
| Automated deploy | `make release` is manual; `ci.yml` builds and pushes to GHCR, which AWS doesn't use. GitHub Actions → AWS via OIDC not done. |
| Restore test | RDS restore never tested. |
| Sites spec | `docs/specs/sites-and-wizard.md`, six phases. Phase 1 (server-side photo processing, multipart uploads, alt text, `srcset`) committed 2 Nov 2026. Phase 2 (pages, 13 section types with variants, three themes, nail salon demo) committed 3 Nov 2026. Phase 3 (the site editor) committed 3 Nov 2026. Phase 4 (self-serve sign-up wizard at `app.<domain>/criar`, email confirmation, sign-in links, onboarding checklist) committed 3 Nov 2026. Phase 5 (founder admin `/ops`: TOTP sign-in, business list, suspend/reactivate, trial extension, audited log-in-as-owner, assisted sign-ups; migration `011`, Terraform variable `founder_emails`) committed 3 Nov 2026. Phase 6 (platform home page with the demos, proposed prices and a contact form; migration `012`, bare-domain DNS record, Terraform variables `contact_whatsapp` / `contact_email`) committed 3 Nov 2026. All six released 3 Nov 2026 (image `c32967d`, `reservo:8`; photo variants backfilled, demos reseeded). |
| Product name and domain | Runs as "Marca-me" on `marcame.pt` (14 Nov 2026); the brand name is still a placeholder in config (`PLATFORM_NAME`). |

## Known issues and technical debt

- **No row-level security yet.** Isolation relies on every query filtering by
  `tenant_id` and on the composite FKs.
- **Tenant cache is per process (30 s).** With more than one task, settings
  changes take up to 30 s to appear everywhere.
- **DB TLS is `sslmode=require`**, so the CA is not verified.
- **Single AZ, single task.** A task restart or an RDS maintenance window
  means a short outage. Multi-AZ costs about €14/month more.
- **Refunds are manual** in the studio's Stripe Dashboard (shown on the
  booking afterwards), and the cancelled-booking wording doesn't say so yet.
- **Stripe Checkout's Portuguese reads Brazilian in places** ("contato",
  "Salve minhas informações", mostly the Link box). We already send
  `locale=pt`; it's Stripe's translation. Link is off in the sandbox, which
  removes most of it; do the same in live mode.
- **No Multibanco.** Removed on 2 Nov 2026 (see above). Customers without
  MB WAY or a card can still book with "pay on the day" if the studio
  allows it. The `multibanco_hold_hours`, `mb_entity` and `mb_reference`
  columns are unused; drop them in a later migration.
- **MB WAY needs Stripe's approval per studio.** The app requests it when a
  studio connects (and again on return from Stripe's sign-up); until Stripe
  approves it, usually within minutes, Checkout shows cards and wallets only.
  Google Pay only appears in Chrome on Android with a card in Google Wallet.
- **`DATA_ENCRYPTION_KEY` is now unused** (it encrypted ifthenpay keys). The
  `payment_secrets` and `mbway_hold_min` columns are left in place, unused;
  drop them in a later migration.
- **Own domains are attached in two places**: `domains.tf` (certificate,
  DNS) and the database (`tenant:domain`). The `check` step catches a
  mismatch, but nothing syncs them automatically.
- **Redirects are cached by browsers for a day.** If a client's domain lapses,
  remove it (`tenant:domain remove`) and visitors of the platform address
  recover within 24 h.

## Documentation drift

Fixed on 31 Oct 2026:
- `.env.example`: dead `OPERATIONS.md` link removed, `MEDIA_*` variables
  added.
- `DEPLOY.md`: now AWS-only.
- `CONTINUE_IN_VSCODE.md`: marked historical.
- `deploy/aws/README.md`: diagram, file table and cost table updated.
- `ONBOARDING.md` › Own domain: rewritten for phase 4.

`deploy/gcp/` was removed.

## Answers from the founder (31 Oct 2026)

| # | Question | Answer |
|---|---|---|
| 1 | SNS alarm subscription confirmed | Yes |
| 2 | `DATA_ENCRYPTION_KEY` backed up outside AWS | Yes |
| 3 | CI green on GitHub | Yes |
| 4 | Local-only files backed up | Checked: **no**. Time Machine isn't configured and `~/projects` isn't synced. The risk is low: `terraform.tfvars` holds 4 non-secret values (see `.example` and CLAUDE.md), the bootstrap state only describes the state bucket (re-importable), and `.env` is dev-only. A laptop backup is still worth having. |
| 5 | Phase 4 test domain | Build now, on a subzone of `joaoxu.dev` (`navalha.joaoxu.dev`), with support for a real registrar domain |
| 6 | ifthenpay / messaging accounts | Payments: switch to Stripe Connect (31 Oct), ifthenpay removed. Messaging: later |
| 7 | Business plan / pitch deck | Look at later |
| 8 | `deploy/gcp/` | Removed |
| 9 | Data processing agreement template | None yet. One is needed (see NEXT_STEPS) |
| 10 | Terraform credentials | The `credential_process` config still exists in the session scratchpad under `/private/tmp`, but macOS clears that folder eventually. Recreate it as in `deploy/aws/README.md` › Credentials when it's gone. |
