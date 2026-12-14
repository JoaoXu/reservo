# Architecture and security

## Shape

```
     business domains (mare.marcame.pt, later casalotus.pt, …)          media.<domain>
                               │                                                    │
                       load balancer / TLS                                     CloudFront
                               │                                                    │
            ┌──────────────────┴──────────────────┐                                 │
            │  app (N stateless containers)        │── put/delete (task role) ──► S3 (private)
            │  site · booking · dashboard · hooks  │──── Stripe API (Connect, Checkout: MB WAY, card)
            └──────────────────┬──────────────────┘──── Brevo (email, SMS) · Meta (WhatsApp)
                               │
                         PostgreSQL 16  ◄── EventBridge: POST /internal/cron every minute
```

On AWS this is ECS Fargate behind an ALB, RDS, S3 + CloudFront and
EventBridge, all in Terraform (`deploy/aws/`).

- **Multi-tenant, one database.** Every table carries `tenant_id`. Composite
  foreign keys `(tenant_id, id)` mean a booking can only point at a therapist,
  service or customer of the same studio, enforced by the database. The studio
  is resolved from the request's Host header (its own domain, or
  `<slug>.<PLATFORM_DOMAIN>`), cached for 30 s per instance.
- **Own domains.** Each one has its own Route 53 zone and ACM certificate on
  the ALB listener (`deploy/aws/domains.tf`). A domain is `pending` until a
  check over HTTPS on the domain itself confirms DNS, certificate and
  business; only then can it become primary. Public pages on a business's
  other hosts redirect to the primary; the dashboard stays reachable on the
  platform address.
- **One codebase, many businesses.** A business is data: rows plus a client
  file (`clients/<slug>.json`): business type (wording), theme, curated
  palette and fonts, pages of sections, services, team, hours. Site content is
  versioned: edits are drafts, publishing copies a version into the tenant
  row, any earlier version can be restored.
- **Pages, sections, themes.** A site is a theme and up to 10 pages, each up
  to 30 sections of 13 types with layout variants. Each type is declared once
  as data (fields, limits, variants) in `src/domain/sections.ts`; the same
  declaration cleans stored content, validates saves and will build the
  editor forms. The markup is shared and escaped; design directions (organic,
  soft, dark; see REDESIGN_PLAN.md) are separate stylesheets over a shared base, with self-hosted
  fonts. Pages live inside the versioned site JSON rather than their own
  tables, so draft, publish and restore cover them for free and they can't
  leak between businesses. Sites saved before this shape are converted when
  read. Page addresses can't take the app's own paths; a section that fails
  its rules is refused on save and skipped (and logged) on render. Video
  sections embed only `youtube-nocookie.com` (the CSP's only `frame-src`).
- **Self-serve sign-up** on the platform host (`app.<domain>/criar`): a
  wizard draft on the server (cookie holds a random token, the row its
  hash), photos stored under a business id the draft reserves, and one
  transaction through the same `applyClient` as client files. Single-use
  links (`login_tokens`, hashed) sign the owner in after publishing (5
  minutes), confirm their email (the site is `noindex` until then), let an
  assisted owner choose a password, and sign in from `/entrar` (which never
  says whether an address has a business). Sites of owners who never confirm
  are suspended after 14 days.
- **Platform home page** (`src/web/home.ts`, `public/css/home.css`): its own
  stylesheet under the same CSP; prices from `src/domain/plans.ts`; the
  contact form writes `contact_requests` (platform table, no `tenant_id`,
  handled rows deleted after 12 months) and emails the founders.
- **Founder admin** (`/ops`, only on `app.<domain>`): founders are a
  platform table (no `tenant_id`) gated by `FOUNDER_EMAILS`; password
  (scrypt) plus TOTP (`src/lib/totp.ts`, secret encrypted with
  `DATA_ENCRYPTION_KEY`, replay-proof via the last accepted step); own
  sessions and a `SameSite=Strict` cookie. "Log in as owner" is a 2-minute
  single-use `impersonate` link to the business's host that opens a
  60-minute owner session marked `impersonated_by`; it's audited, shows a
  banner and can't change the password.
- **The editor builds its forms from the same declarations**, so a new
  section type needs no editor code. Page and section edits are pure
  functions over the site JSON (`src/domain/site-edit.ts`), saved to the
  draft; ids are looked up inside the business's own site, so another
  business's ids simply don't exist. Each section change first records the
  previous state (`section_revisions`, last 20) for undo, in the same
  transaction as the save.
- **Images stay inside their business.** Files live at `t/<tenant_id>/<file>`;
  pages store only file names and build URLs with the tenant's own id, so a
  name copied from another business points at nothing. Team photos also have a
  composite foreign key into the business's own media.
- **Stateless app.** Sessions, rate limits and job locks live in Postgres, so
  you can run 1 or 50 containers with no sticky sessions or Redis.
- **No framework.** `node:http` plus a 60-line router. Three runtime dependencies
  (`postgres`). Small attack surface; starts in under half a second and runs in about 100 MB of RAM.

## Booking correctness

- Availability is a pure function (`src/domain/availability.ts`) of weekly
  hours, time off and existing bookings, computed in the studio's time zone.
  Local times are converted through the zone rules, so the March and October
  clock changes produce no phantom or missing slots.
- **Double booking is impossible at the database level:**
  ```sql
  exclude using gist (staff_id with =, tstzrange(starts_at, blocked_until, '[)') with &&)
  where (status in ('pending_payment','confirmed'))
  ```
  `blocked_until` includes the clean-up buffer. Two simultaneous requests for
  the same therapist and time: one commits, the other gets a constraint
  violation and either tries the next free therapist ("no preference") or
  returns "that time was just taken". Postgres can also report such a race as
  a deadlock (40P01); that is retried the same way.
- **Holds.** A booking waiting for payment holds its slot until
  `hold_expires_at`: 35 min while the customer is on the checkout page (the
  Stripe session closes 3 min earlier, so nobody pays for a released slot),
  23 h for a phone booking whose payment link the owner sends. Leaving the
  checkout ("back" on Stripe's page) expires the session and frees the slot
  at once. Only methods that confirm within seconds are offered (MB WAY,
  cards, wallets); Multibanco, SEPA debit, bank transfer and Pay by Bank are
  always excluded, because a confirmation days later could arrive after the
  slot was released (Stripe's Multibanco voucher also says 7 days, which
  can't be changed). Expired holds are released by the job runner, and also inside any booking
  transaction that would overlap them.
- **Payment outcomes are idempotent.** Webhooks, the customer's return from
  the checkout, status polling and the reconcile job all read the checkout's
  current state from Stripe and go through `applyPaymentOutcome`, which locks
  the payment row. Stripe retries webhooks and may deliver them out of order;
  duplicates and stale events are harmless. A payment that arrives after its hold expired re-confirms the
  booking if the slot is still free; otherwise the owner gets an alert.

## Payments

- **Stripe Connect, the business's own account.** Each business connects its
  own Stripe account (full Stripe Dashboard, Stripe's own sign-up and
  checks). Payments are direct charges on that account: money goes from the
  customer to the business, the business pays Stripe's fees, and Reservo
  never holds funds or takes a cut. No payment licence needed, no chargeback
  exposure for the platform, and no per-business secret keys to store.
  Accounts are created with Accounts v2 (`/v2/core/accounts`, JSON, pinned
  `Stripe-Version`), which Stripe requires for new platforms; everything else
  (account status, Checkout, refunds) uses the v1 API, which accepts v2
  account ids. MB WAY isn't a v2 capability: it comes from the platform's
  default payment methods and the business's own Dashboard.
- **Hosted checkout.** Customers pay on Stripe Checkout (MB WAY, card,
  wallets: whatever the business switched on, minus the delayed methods). No Stripe script
  runs on the studio sites, so the CSP stays `script-src 'self'`; card data
  never touches Reservo (PCI scope: SAQ A).
- **Webhooks** (`POST /hooks/stripe`, one Connect endpoint for all
  businesses): the `Stripe-Signature` HMAC-SHA256 is checked over the raw
  body with a 5-minute replay window. Events only trigger a re-read of the
  session from Stripe; the payload is never trusted for amounts or status.
- The Stripe client is plain `fetch` (no SDK), with idempotency keys on every
  create.
- **Refunds** (`src/domain/payments/refunds.ts`): made by the platform on the
  business's account (customer cancels in time: automatic; owner cancels:
  their choice; booking page: full or partial). Each is stored as
  `requested` first and sent with its row id as the idempotency key; the
  refunds job retries unanswered requests (reading Stripe's list first),
  follows pending ones and emails the owner about failures. `charge.refunded`
  re-reads the payment's refunds from Stripe, so Dashboard refunds (partial
  too) show up as `stripe_dashboard`. `applyRefundTotals` keeps
  `payments.refunded_cents` and `bookings.paid_cents` (money held) in step.

## Web security

| Threat | Control |
|---|---|
| XSS | Every value in templates is escaped by default (`html` tagged template). Browser JS builds DOM with `textContent`. Strict CSP: `script-src 'self'`, styles only from our files or a per-response nonce, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`. |
| CSRF | All POSTs require a same-origin `Origin`/`Referer`; dashboard POSTs also need a per-session token. Session cookie is `SameSite=Lax`, `HttpOnly`, and `__Host-` prefixed with `Secure` over HTTPS. |
| SQL injection | All queries are parameterised tagged templates. |
| Credential attacks | scrypt (N=2^15) password hashes; login rate-limited per IP and per account; equal timing for unknown emails; changing password signs out other devices. Founder admin also needs a TOTP code (each code accepted once). |
| Enumeration | Booking links carry an HMAC token derived from the booking id; refs alone reveal nothing. |
| Abuse | Rate limits on slots, booking, status polling, retries and webhooks; honeypot field on the booking form; request body capped at 64 KB; request and header timeouts. |
| Clickjacking, sniffing | `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS over HTTPS (`includeSubDomains` only on the platform domain, never on a business's own domain, where it would force HTTPS on subdomains we don't serve). |
| Host spoofing | The business comes from the `Host` header, which the ALB passes through. `X-Forwarded-Host` is ignored: the ALB never sets it, so it could only come from the client. |
| Open redirects | Redirects are to relative paths, or to the business's primary domain from the database (never from the request). |
| CSV injection | Exported cells starting with `= + - @` are neutralised. |
| Image uploads | Owner only, same-origin check, CSRF token in a header (dashboard script) or as the first form field, checked before any file is stored (a file sent before the token is refused). Multipart streamed with busboy: 15 MB per file, 10 files per request, 60 per business. Format decided from the bytes (JPEG, PNG, WebP; never SVG or the file name), then decoded and re-encoded with sharp (pixel limit 50 MP, one image at a time per process): turned upright, all metadata dropped, WebP at 1600/800/400 px. Stored under server-generated names; served from a separate origin (CloudFront) with `nosniff`. CSP `img-src` allows only our own origin and the media origin. |
| Secrets in logs | Logger redacts key/token/password fields; recipients are masked in the notifications table. |

## Privacy (RGPD / GDPR)

- Each studio is the **controller**; the platform is the **processor**. The
  art. 28 agreement is the EU standard clauses (Decision 2021/915) with the
  platform's annexes (`src/legal/dpa.pt.md`, rendered on `/dpa` by
  `src/lib/markdown.ts`); owners accept it at sign-up or from a dashboard
  notice when `DPA_VERSION` (`src/domain/legal.ts`) changes. The terms of
  service (`src/legal/termos.pt.md`, `/termos`, `TERMS_VERSION`) work the
  same way and share the notice; their section 6.2 is the privacy notice for
  owners' own data, where the platform is the controller. Sub-processors:
  AWS (eu-west-1; public images also cached at CloudFront edges in Europe and
  North America), Brevo, Zoho (support mailbox), Meta only if WhatsApp is
  switched on. Stripe runs on the studio's own account, so it is the studio's
  provider, not ours. Production data shown to AI tools stays non-personal.
- Data minimisation: name, phone, email (required online) and an optional
  note. Explicit privacy consent stored per customer; marketing consent
  separate and opt-in. The note field suggests injuries or pregnancy, so a
  note needs the customer's explicit health-data consent (art. 9), stored as
  `bookings.health_consent_at`.
- Rights: the owner can export customers (CSV) and erase a customer, which
  anonymises personal data while keeping booking history for accounting.
- Retention: customers with no bookings for `CUSTOMER_RETENTION_MONTHS`
  (default 24) are anonymised automatically.
- Fonts are self-hosted (no Google Fonts requests) and there are no
  third-party scripts or trackers on studio sites.
- Photos are re-encoded in the owner's browser before upload, so a phone
  photo's GPS position (often the therapist's home) never leaves the phone;
  the server re-encodes every upload again with no metadata, so uploads that
  skip the browser step are cleaned too. Deleting a photo removes its files
  (and, after the owner confirms, removes it from the live site, the draft
  and team photos); S3 keeps a deleted version for 30 days.

## Scaling notes

- Up to a few hundred studios fit on the smallest RDS instance.
  Booking traffic is tiny; the heaviest query is the slot search, three
  indexed queries per day viewed.
- Watch connection count: instances × `DB_POOL_MAX` must stay below Postgres
  `max_connections`. Add PgBouncer or RDS Proxy before ~200 connections.
- Tenant cache is per instance (30 s). Settings changes show up on other
  instances within 30 s.
- Static assets are served with ETags and immutable caching when versioned;
  put CloudFront in front when traffic grows. Uploaded
  images already go through CloudFront.
- Images are stored at 1600, 800 and 400 px (`<name>.w<width>.webp`) and
  pages use `srcset`, so phones download the small copy (Maré's photos: 47 KB
  on a phone instead of 1.5 MB). Each photo's dominant colour shows while it
  loads, via the nonce'd style block. Processing a 48 MP photo adds about
  20 MB of memory (sharp shrinks JPEGs while decoding).
