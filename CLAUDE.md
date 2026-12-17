# Reservo: notes for Claude Code

Read `AGENTS.md` first for the current operating scope, production access and credential handling.

**Shared coordination (read at startup):** `TASKS.md` (work queue), `PROGRESS.md`
(Claude's dated checkpoints: checks run, blockers, next action) and `REVIEW.md`
(Codex's independent review findings). Claude implements and updates
`PROGRESS.md` at milestones; Codex reviews and writes to `REVIEW.md`.
`AI_REDESIGN_PLAN.md` holds the detailed specification.

## What this is

A multi-tenant SaaS for small massage studios in Portugal (Lisbon first): each
studio gets its own website + online booking + MB WAY / card
deposits (into the studio's own Stripe account, via Stripe Connect) + WhatsApp/SMS/email
reminders + an owner dashboard. Sold for €29–39/month, no commission, set up
for the studio by the founder. "Reservo" is a working name; the demo studio is
the fictional "Maré" in Alfama.

The founder is a DevOps engineer building this as a side business. Prefer
explaining infrastructure choices briefly and letting them decide; they know
the tooling.

## Run, test, check

```bash
npm install
cp .env.example .env
createdb reservo && createdb reservo_test
npm run migrate
npm run seed:demo -- localhost --with-bookings
npm run dev                 # http://localhost:3000, dashboard /admin (demo@reservo.pt / mare-demo-2026)
npm test                    # unit + integration (needs Postgres, uses reservo_test and wipes it)
npm run typecheck
```

Local Postgres: `docker compose up -d db` (password `reservo`, so `.env` has
`DATABASE_URL=postgres://postgres:reservo@127.0.0.1:5432/reservo`). `npm test`
doesn't load `.env`: pass
`DATABASE_URL=postgres://postgres:reservo@127.0.0.1:5432/reservo_test`.

Postgres 14+ with `btree_gist` (bundled with Postgres). Node 22.18+ runs the
TypeScript directly: there is no build step.

## Code conventions

- TypeScript with Node's type stripping: **erasable syntax only** (no enums,
  namespaces, parameter properties). Relative imports end in `.ts`.
- Three runtime dependencies: `postgres`, `sharp` (image processing) and
  `busboy` (multipart uploads), the last two approved 2 Nov 2026 for the
  sites spec. Don't add frameworks or packages without a clear reason; ask
  first.

## Product principles (from `docs/specs/sites-and-wizard.md`)

1. **One codebase for every business.** Never copy or fork code, templates or
   CSS for one business. A business is data: settings, pages, sections, media.
2. Every customisation request becomes a setting, a section, a section variant
   or a theme that all businesses can use, or it's declined. A new section
   type is built when about three businesses ask for the same thing.
3. **No custom HTML, CSS or JavaScript from owners**, ever. Owner text is
   plain text with paragraphs; links must be http(s).
4. Mobile first: owners and the founder use this on phones.
5. Portuguese first, English second. Every owner- and customer-facing text has
   `pt` and `en`; `en` falls back to `pt` when empty.
6. Keep the security model: strict CSP, tenant scoping on every query,
   server-side validation, no inline scripts or styles (per-page values go in
   the nonce'd `<style>` block).
7. Don't change payments code for site work; the dashboard links to the Stripe
   Connect onboarding, otherwise "pay on the day".
8. `PLATFORM_NAME` and `PLATFORM_DOMAIN` come from config. The brand isn't
   decided ("Marca-me" is the placeholder); never hard-code it.

Verify each phase and record the results before continuing under the operating scope in `AGENTS.md`.
- Every query is a `sql` tagged template (parameterised). Every table is
  scoped by `tenant_id`; new tables need it plus composite foreign keys
  `(tenant_id, id)` like the existing ones.
- Server HTML goes through the `html` tagged template (auto-escaping). Browser
  JS builds DOM with `textContent`, never `innerHTML` with data.
- CSP forbids inline scripts and inline `style=""`; per-page styles use the
  nonce'd `<style>` block (see `web/admin/bookings.ts` agenda).
- All customer-facing strings live in `src/lib/i18n.ts` in pt and en; the
  dashboard uses `tr(l, pt, en)`.
- Money is integer cents. Times are stored UTC and converted with
  `src/lib/time.ts` (Europe/Lisbon, DST-safe).
- Payment outcomes always go through `settlePayment` / `applyPaymentOutcome`
  (idempotent). Never update payment or booking status around it.
- **Payments are Stripe Connect** (`src/domain/payments/`, decided 31 Oct
  2026; ifthenpay was removed): each business is a Stripe account with its
  own full Dashboard; Checkout Sessions are direct charges (`Stripe-Account`
  header) on that account; we take no application fee. Customers pick MB
  WAY / card on Stripe's hosted page (no Stripe JS on our pages). Methods
  that confirm days later (Multibanco, SEPA debit, bank transfer, Pay by
  Bank) are always excluded (`DELAYED_METHODS`, decided 2 Nov 2026): a slot
  can't wait for them.
  The Stripe client is hand-written `fetch` (no SDK); accounts are created
  with Accounts v2 (Stripe refuses v1 for new platforms), the rest is v1.
  Webhooks and returns
  never trust the payload: they re-read the session (`refreshPayment` →
  `applyCheckoutState`). The demos use the mock checkout
  (`/pay/mock-checkout/:id`), which feeds the same states. Leaving the
  checkout releases the slot (`abandonCheckout`); released bookings get their
  checkout expired (`abandonCheckouts`).
- Schema changes: add a new `migrations/00N_*.sql`; never edit an applied one.
  Keep migrations additive so old and new app versions can run together.
- Run `npm test` and `npm run typecheck` before calling anything done.
  Integration tests hit a real Postgres and real HTTP (`call()` helper in
  `test/integration.test.ts`), store media in a temp folder, and build test
  images with `test/helpers/images.ts`. New tenant-scoped features get a
  cross-tenant isolation test.
- **Public site content is versioned** (`src/domain/sites.ts`): edits go to a
  draft in `site_versions`; publishing copies name/content/theme/site into
  `tenants`, which always holds the published version (everything else reads
  the tenant). Never write those four tenant columns directly.
- **Business-type wording** (massage/salon/barber/beauty): `tb(l, type, key)`
  looks up `key@type` in `i18n.ts`, falling back to `key` (massage wording).
  In the dashboard use `staffWord(ctx)`, never a hard-coded "Terapeuta".
- **Businesses are set up from client files** (`clients/<slug>.json`,
  `src/domain/provision.ts`, `npm run tenant:apply`): idempotent, matched by
  name, missing services/staff deactivated. The demos are fictional and must
  always work end to end: Maré (massage, organic direction), Navalha
  (barbershop in Porto, dark direction) and Esmalte (nail salon in Coimbra,
  soft direction, two pages); `npm run seed:demo` resets all three.
- **Sites are pages of sections** (`src/domain/sections.ts`, `sites.ts`,
  `src/web/sections.ts`): the site JSON (in `site_versions` / `tenants.site`)
  is schema 2: `{ schema: 2, design: { direction, palette, font }, pages: [{ slug, sections: [{ id, type, variant, visible, data }] }] }`.
  Older documents (`{ theme, pages }`, themes spa/salao/barbearia) convert on
  read (`designOf`); `scripts/convert-sites.ts` stores them as schema 2.
  Each section type is declared once as fields (`SECTION_SPECS`), which clean,
  validate and (phase 3) build the editor. Saving refuses problems
  (`checkSite`, `SiteError`); reading skips invalid sections and converts the
  older shape (`normalizeSite` / `siteOf`), so nothing is rewritten at deploy.
  Markup is shared; each design direction is a stylesheet
  (`public/css/site/<direction>.css`) over `public/css/site/base.css`. Never
  put inline styles in markup: per-page values go in the nonce'd style block.
  The launch redesign is tracked in `REDESIGN_PLAN.md` (read it first). All
  nine phases were done on 14 Dec 2026, committed locally but not
  released. Its section «Release» lists the steps (migrations `015`–`016`,
  `scripts/convert-sites.ts`, demo reseed) and the founder's iPhone checks.
- **Owner app** (phase 6):
  - `/admin/telemovel`: Web Push alerts (`src/lib/webpush.ts` and `src/domain/push.ts`; the VAPID keys are made on first use and kept encrypted in `platform_keys`) and private calendar links (`src/domain/calendar-feed.ts`);
  - `/admin/partilhar`: the sharing kit (`src/lib/qr.ts`, a hand-written QR encoder);
  - `/admin/mais`: the phone menu.
  - The dashboard uses `platform.css` plus `dashboard.css`, with no studio colours.
- **Rescheduling** (phase 7): `src/domain/reschedule.ts` and `/reserva/:ref/alterar`. `getSlots` takes `excludeBookingId`; the payment stays on the booking.
- **Dev QA scripts** (Playwright and axe-core are dev-only): `npm run shots`, `scripts/editor-shots.ts`, `scripts/signup-shots.ts`, `scripts/a11y.ts`, `scripts/qr-check.ts`, `scripts/home-images.ts`, `scripts/kit-render.ts` (run it inside the production image for the real fonts).
- **Images come only from the business's own library** (`src/domain/media.ts`):
  stored at `t/<tenant_id>/<file>` (local folder in dev/tests, S3 + CloudFront
  in production); site JSON keeps file names only, URLs are built with the
  tenant's own id; staff photos have a composite FK. Uploads are checked by
  content and stripped of metadata (`src/lib/images.ts`); S3 calls are signed
  by hand (`src/lib/sigv4.ts`, tested against the AWS example). CSP `img-src`
  is `'self' data:` plus the media origin: no external image links.
- **Own domains** (`src/domain/domains.ts`, `npm run tenant:domain`,
  `deploy/aws/domains.tf`): only the platform admin attaches them. A domain is
  `pending` until `check` fetches `https://<domain>/.well-known/reservo-domain`
  and gets the right slug; only active domains become primary, and only the
  active primary is used for links (`tenantBaseUrl`) and redirects. The
  platform address `<slug>.<PLATFORM_DOMAIN>` always stays as a fallback and
  can't be removed. Never trust `X-Forwarded-Host`; HSTS `includeSubDomains`
  only on platform hosts.
- **Design is curated** (`src/domain/design.ts`): design directions (a
  complete brand system each), each with its font pairings and preset
  palettes. Every palette, preset or custom, must pass the contrast rules
  (4.5:1); the dark direction never puts accent-coloured text on ink. The
  platform's own pages use `public/css/platform.css` (`--mc-*` tokens, `.mc-*`
  components; dev-only gallery at `app.<domain>/_design`), never studio styles.

Map: `src/domain/` (bookings, availability, payments/stripe, notify, jobs,
sites, design, media, domains, provision), `src/lib/` (i18n, images, sigv4, time,
crypto), `src/web/` (site, booking flow, hooks, admin), `src/http/` (router,
sessions, rate limits, CSP), `clients/` (one JSON file per business + photos),
`docs/` (ARCHITECTURE, DEPLOY, ONBOARDING, **PROJECT_STATUS**, **NEXT_STEPS**).

Start a session by reading `docs/PROJECT_STATUS.md` (what is built, deployed
and known broken) and `docs/NEXT_STEPS.md` (prioritised work). Keep both
current when a phase ships.

## Current status (28 Oct 2026)

Done and tested locally: template, booking engine (DB exclusion constraint
prevents double bookings), Stripe Connect payments (Checkout with MB WAY /
card, webhooks, onboarding), mock checkout for demos, owner dashboard, reminders job, RGPD
export/erasure, Dockerfile, docker-compose, CI workflow, static demo export
(`npm run demo:export`). 44 tests, typecheck clean. (The GCP Terraform was
removed on 31 Oct 2026: AWS is the only deployment target.)

**Deployed on AWS** since 20 Oct 2026 (`deploy/aws/`). Platform phases 1–4
and the Stripe code are live: image `0b575e0`, ECS task definition
`reservo:17`, migrations up to `014` (released 14 Dec 2026). **Domain
`marcame.pt`** (bought at OVH 4 Nov 2026, DNS delegated to Route 53; moved
there 14 Nov 2026): home page https://marcame.pt, platform host
https://app.marcame.pt, demos https://mare.marcame.pt,
https://esmalte.marcame.pt and https://navalha.joaoxu.dev (Navalha's
own-domain test; its platform address redirects there), images from
https://media.marcame.pt. The old address `reservo.joaoxu.dev` (and every
`<slug>.reservo.joaoxu.dev`) redirects to the same name on `marcame.pt`
(`OLD_PLATFORM_DOMAINS`, Terraform `old_domain_name`). `joaoxu.dev` is the
founder's personal domain (registrar Namecheap, Route 53 zone
`test_route53_zone`), kept for test domains.

Not yet done / not verified:
- **Sites spec complete: phase 6 committed (`c32967d`), released 3 Nov 2026**:
  the platform home page (`src/web/home.ts`, `public/css/home.css`, demo
  screenshots in `public/img/home/`), prices in `src/domain/plans.ts`
  (**proposed**, confirm before launch), contact form → `contact_requests`
  → `/ops/contactos` and an email to the founders. Migration `012`;
  Terraform adds the bare-domain record and `contact_whatsapp` /
  `contact_email`.
- **Phase 5 committed (`58e958c`), released 3 Nov 2026**:
  the founder admin on `app.<domain>/ops` (`src/web/ops.ts`,
  `src/domain/ops.ts`, `src/lib/totp.ts`): founders from `FOUNDER_EMAILS`
  (Terraform `founder_emails`), password + TOTP, set up with
  `npm run ops:founder -- <email>`; business list, suspend/reactivate
  (`suspended_reason`), extend trial, "log in as owner" (60-minute
  `impersonated_by` session, banner, audited), assisted wizard. Migration
  `011`.
- **Local access changes (migration 028)**. Confirm the self-service owner
  email before the business step. A code is valid for ten minutes. Google
  sign-in is optional and configured per `deploy/aws/README.md`. A successful
  verification rotates the draft cookie. Keep the stable draft ID for jobs
  and photos. The publisher claims the verified draft inside its transaction.
- **Phase 4 committed (`9938535`), released 3 Nov 2026**:
  the sign-up wizard on the platform host (`src/web/signup.ts`,
  `src/domain/signup.ts`, `presets.ts`): 5 steps with a server-side draft,
  preview of their own site per theme, publish through `applyClient`
  (`signup` option), single-use links (`login_tokens`: login, verify,
  set_password, magic), `/entrar`, `/verificar`, noindex until verified,
  day-10 reminder and day-14 suspension, agenda checklist. Migration `010`.
- **Phase 3 committed (`8d3c4f0`), released 3 Nov 2026**:
  the site editor (`src/web/admin/site.ts` tabs and draft bar, `pages.ts`
  pages and sections, `fields.ts` forms generated from `SECTION_SPECS`,
  `src/domain/site-edit.ts` pure page/section edits and undo). Migration
  `009` (draft change counter, `section_revisions`). Section forms validate
  strictly (`checkSection(..., { strict: true })`); whole-site saves allow
  empty new sections.
- **Phase 2 committed (`02b8cbe`), released 3 Nov 2026**: pages of sections (13 types with
  variants), three themes (spa, salão, barbearia) as stylesheets over a
  shared base, Oswald and Jost fonts, `nails` business type (migration
  `008`), custom pages at `/<address>`, top-bar announcements, YouTube
  no-cookie embeds, the Esmalte nail salon demo; the dashboard tabs edit
  the home page's sections until phase 3. Old-shape sites convert on read.
- **Phase 1 committed (`30302ac`), released 3 Nov 2026** (2 Nov 2026): uploads processed on the server with sharp
  (upright, no metadata, WebP at 1600/800/400 px, dominant colour), busboy
  multipart uploads (several files, works without JavaScript), 15 MB / 60
  photos per business, alt text, delete-in-use with confirmation, upload
  from the logo/cover/team pickers, `srcset` and colour placeholders on the
  site. Migration `007`; older photos were backfilled with
  `./run-task.sh node scripts/media-variants.ts` at release (10 processed).
- **Stripe runs in production on live keys** since 9 Dec 2026 (platform
  account `acct_1UX5JuRBbAQX4AOS`, PT, activated; live Connect webhook
  `we_1UkqcURBbAQX4A0SjfAhNGno`, events from connected accounts). A €1 live
  card payment on the founder's test studio `first-test` (booking QXJ7Y4)
  was confirmed by the live webhook in 13 s. Studios' accounts get MB WAY
  requested automatically (v1 Capabilities API; Accounts v2 rejects
  `mb_way_payments`); checkout uses the platform's Connect payment method
  defaults (card, MB WAY, Apple Pay, Google Pay on). Studios with Stripe
  Radar: choose Lite (included). Sandbox history: keys from 2 Nov 2026,
  endpoint `we_1UXTsOEVq2MAJk7Z4k1EbVRR`, a live-site MB WAY test (booking
  VJYHLM) passed; the old sandbox link on `test-joao` was cleared before
  the switch. It passed a full sandbox run locally on 2 Nov 2026
  (platform "Marca-me sandbox", Maré connected as a v2 account; card, MB WAY
  test numbers, back/cancel, hold expiry via `stripe listen`; Multibanco was
  then removed and the MB WAY flow re-checked).
- **Deploys are manual** (`make release`); `ci.yml` still pushes to GHCR only.
- **Email is live through Brevo** since 11 Nov 2026: from `reservas@marcame.pt`
  (Terraform `email_from`, secret `reservo/BREVO_API_KEY`), platform emails
  reply to `ola@marcame.pt` (Zoho Mail inbox). Email DNS for `marcame.pt` is
  in `deploy/aws/email.tf`; DMARC is `p=none` for now.
- WhatsApp (Meta Cloud API) and Brevo SMS are written but untested; they default
  to `log` (print only).

## AWS deployment (how it is set up)

Decisions made by the founder: AWS for portfolio value; region `eu-west-1`;
no NAT gateway (tasks in public subnets with a public IP, SG accepts only the
ALB); alarms to the founder's email via SNS. Budget about €50–60/month;
estimate ~$56 plus $0.50 for the Route 53 zone.

- ECS Fargate ARM64 (0.25 vCPU / 512 MB, 1 task) behind an ALB, health check
  `/healthz`, circuit breaker with rollback. ECR tags are immutable git SHAs;
  build with `--provenance=false` (ECR rejects the attestation index).
- RDS Postgres 16 `db.t4g.micro`, private subnets, encrypted, 7-day backups,
  deletion protection + `prevent_destroy`, `sslmode=require`.
- Secrets Manager: `reservo/DATABASE_URL`, `reservo/DATA_ENCRYPTION_KEY`,
  `reservo/CRON_SECRET`.
- HTTPS (`https.tf`): one ACM certificate (apex + wildcard) per platform
  domain, :443 listener, :80 redirects. Zones are keyed by name
  (`aws_route53_zone.main["marcame.pt"]` = `route53_zone`,
  `["joaoxu.dev"]` = `test_route53_zone`). `marcame.pt` and `*.marcame.pt`
  -> ALB; the old domain keeps its certificate (extra listener certificate)
  and records so its links redirect. Moving domain again: see the comment at
  the top of `https.tf`, then `make domain ARGS="move-platform <old>"`.
  A targeted apply of the migrate task definition also applies CloudFront
  and the media certificate (it depends on `MEDIA_BASE_URL`).
- Background jobs: EventBridge rule every minute -> API destination
  `POST https://app.marcame.pt/internal/cron` (`INLINE_WORKER=false`).
- State: S3 bucket `reservo-tfstate-847047140632` (created by
  `deploy/aws/bootstrap/`), native lockfile.
- Credentials: Terraform 1.10's S3 backend can't read `aws login` sessions;
  use a `credential_process` profile (see `deploy/aws/README.md`). Call AWS
  CLI v2 as `/opt/homebrew/bin/aws`: a pyenv CLI v1 shim shadows it.
- Operating it: `deploy/aws/README.md` and the `Makefile` (`release`, `migrate`,
  `seed`, `smoke`).
- Release order (what `make release` does; keep it when running by hand):
  commit → build and push the image tagged with the short SHA → plan and get
  the founder's OK → targeted apply of `aws_ecs_task_definition.migrate` →
  `./run-task.sh` (migrations) → re-plan, check it matches what was approved,
  full apply → `aws ecs wait services-stable` → `make seed
  SEED_ARGS=--with-bookings` if demo data changed → smoke test.
- Media (`media.tf`): bucket `reservo-media-847047140632`, CloudFront
  `E1HIVNIBAF98IP` with a us-east-1 certificate (provider alias `us_east_1`),
  task role `reservo-ecs-task` may only put/delete `t/*`. The app gets
  credentials from the ECS container endpoint; there are no keys anywhere.
- Local-only files that matter (git-ignored, not backed up by the repo):
  `deploy/aws/terraform.tfvars`, `deploy/aws/bootstrap/terraform.tfstate`
  (state of the state bucket), `.env`.

## Platform roadmap (agreed 27 Oct 2026)

Goal: dozens of appointment businesses (massage, salons, barbers, beauty) on
one deployment, each with its own website and, later, its own domain.
Restaurants are out of scope for now (different booking model).
Decisions: one shared database with `tenant_id` everywhere (no per-tenant
DBs); custom domains via **option A**: one ACM certificate per domain on the
ALB, the client's DNS in Route 53 (we register or take over their domain),
platform subdomain kept as preview/fallback; S3 access signed by hand with
`node:crypto` (no AWS SDK) unless the founder says otherwise.

1. **Done (27 Oct):** business types, client files + `tenant:apply`, site
   versions with draft/preview/publish/rollback, Site page in the dashboard,
   section visibility/order. Also fixed: "any therapist" bookings could fail
   with a deadlock (40P01) under concurrency; now retried.
2. **Done (28 Oct):** Classic and Studio templates (CSS over shared
   sections), gallery/testimonials/FAQ sections and editors, six palettes plus
   custom colours with a WCAG contrast check, two font pairings, English
   service categories, the Navalha barbershop demo. (The interim gallery
   https links were replaced by the photo library in phase 3.)
3. **Done (28 Oct):** photo library (`media` table, Fotos page, uploads resized
   and GPS-stripped in the browser, re-checked and stripped on the server),
   logo, cover photo, gallery and team photos from the library, client files
   upload photos next to them, private S3 bucket + CloudFront at
   `media.reservo.joaoxu.dev` (`deploy/aws/media.tf`), ECS task role limited to
   put/delete under `t/*`, S3 gateway endpoint, CSP without `https:` images.
   Demo photos are Unsplash (see `clients/CREDITS.md`). Server-side
   processing came with the sites spec's phase 1 (below).
4. **Done (31 Oct):** own domains. `domains.tf` (zone,
   certificate for apex + www, aliases, listener certificate; `delegate` for
   test subdomains of our zone, name servers output for real domains,
   `attach` once delegated), migration `005` (status pending/active, one
   primary per business), `tenant:domain` command (`make domain`), the
   `/.well-known/reservo-domain` probe, primary-domain redirects, demos keep
   their own domains across reseeds. Also: `X-Forwarded-Host` ignored, HSTS
   `includeSubDomains` only on platform hosts. Test domain:
   `navalha.joaoxu.dev` (+ www) for the Navalha demo, delegated from the
   `joaoxu.dev` zone.
5. Hardening: Postgres row-level security; wider cross-tenant and caching
   tests; `sslmode=verify-full`.

Other open items: GitHub Actions deploy to AWS with OIDC; Multi-AZ
(~€14/month). (Stripe live, the RDS restore test and automatic refunds are
done.)
- **Refunds** (`src/domain/payments/refunds.ts`, migration `014`): a
  customer cancelling inside the window is refunded automatically; the owner
  chooses refund or keep when cancelling, and can refund (fully or partly)
  from the booking page. Refunds are made on the studio's Stripe account,
  recorded as `requested` before Stripe is called (the row id is the
  idempotency key), finished by `jobRefunds` if the call fails, and read back
  from Stripe on `charge.refunded` (Dashboard refunds included). Never change
  `payments.refunded_cents` or `bookings.paid_cents` around
  `applyRefundTotals`. Only the owner (not an impersonating founder) refunds.

## Safety rules for infrastructure work

- Show the `terraform plan` summary and wait for the founder's OK before every
  `apply`. Never run `terraform destroy`, delete RDS instances or snapshots,
  or delete S3 buckets/Secrets without being asked explicitly.
- Never print secret values in the chat or commit them. Use Secrets Manager
  and `random_password`; `.env` stays out of git.
- Use the founder's AWS SSO / `aws login` session. Don't create IAM users or
  long-lived access keys.
- Back up `DATA_ENCRYPTION_KEY` outside Terraform state as well. Nothing uses
  it since Stripe Connect replaced per-studio keys, but it stays for future
  encrypted fields.
- Stripe secrets are set by the founder from their own terminal
  (`put-secret-value`), never pasted into the chat.
- Mention cost whenever a resource adds more than ~€5/month.

## Open business decisions (ask, don't assume)

- Final product name and domain.
- Pricing: one €29 monthly plan per business regardless of headcount (`src/domain/plans.ts`), with a 30-day trial. Preserve accepted legacy terms. The business plan lives in
  the Claude Docs document "Reservo Business Plan"; the pitch deck is
  "Reservo Pitch".
- Founding partner terms: 1 month free, €25/month for life, first 5 studios.
