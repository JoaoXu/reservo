# Reservo

A reusable website + online booking + payments product for massage studios
and spas in Portugal. One deployment serves every studio: each gets its own
site on its own domain, with treatments and prices, team, opening hours,
online booking, MB WAY / card deposits into the studio's own
Stripe account, confirmation and reminder messages, and an owner dashboard
that works on a phone.

Three fictional demo businesses show the range: **Maré** (massage, Lisbon,
spa theme), **Navalha** (barbershop, Porto, barbearia theme) and **Esmalte**
(nail salon, Coimbra, salão theme, with a second page). They are seeded from
`clients/*.json` with `npm run seed:demo`.

## What's included

| Area | What it does |
|---|---|
| Business site | Pages made of sections (13 types: hero with live "next openings", services and prices, team, about, history, gallery, reviews, FAQ, hours and address, text and photo, announcement, booking call to action, video), each with layout variants, in one of three themes that differ in layout and type. Privacy and cancellation pages; Livro de Reclamações link. Portuguese and English, auto-picked for tourists. |
| Booking | Treatment → therapist (or "no preference") → day and time → details → payment. Slots come from each therapist's weekly hours, time off, existing bookings and clean-up buffers, with Lisbon daylight-saving handled. |
| No double bookings | A Postgres exclusion constraint makes overlapping bookings for one therapist impossible, even with many app instances. "No preference" picks the least busy free therapist. |
| Payments | Stripe Connect: each studio's own Stripe account, customers pay on Stripe's page with MB WAY or card (methods that confirm days later, like Multibanco, are never offered). Deposit (%), full payment or none. Leaving the payment page frees the slot at once. Late payments re-instate the booking or alert the owner. A simulated checkout powers the demos. |
| Messages | Confirmation, 24 h reminder, cancellation, owner alerts. WhatsApp (Meta Cloud API templates) or SMS, plus email (Brevo). |
| Customer self-service | Private link to view, add to calendar (.ics) or cancel within the studio's window. |
| Owner dashboard | Day agenda per therapist, booking list and search, phone/WhatsApp bookings, record cash/terminal payments, no-shows, treatments, team and weekly hours, time off, site texts and colours, booking rules, payment keys, customers with CSV export and erasure. |
| Ops | Health checks, JSON logs, background jobs safe to run on many replicas, migrations with locking, Dockerfile, docker-compose, CI, Terraform for AWS. |

## Run it locally

Requirements: Node.js 22.18+ and PostgreSQL 14+ (with the `btree_gist` extension, which ships with Postgres).

```bash
npm install
cp .env.example .env              # defaults work for local development
createdb reservo
npm run migrate
npm run seed:demo -- localhost --with-bookings   # demo studio + sample bookings, on http://localhost:3000
npm run dev
```

- Site: http://localhost:3000
- Dashboard: http://localhost:3000/admin (`demo@reservo.pt` / `mare-demo-2026`)
- In demo mode, payments go through a simulated checkout page (an MB WAY number ending in `0000` is declined).

With Docker instead: `docker compose up --build`, then
`docker compose run --rm app node scripts/seed-demo.ts localhost` and open http://localhost:8080.

## Tests

```bash
createdb reservo_test
npm test           # unit tests + integration tests against Postgres and the real HTTP server
npm run typecheck
```

The integration tests cover concurrent double-booking attempts, the full
online booking flow, Stripe Connect against a fake Stripe API (onboarding,
direct-charge checkouts, signed webhooks and retries, leaving the checkout,
holds running out, refunds, missed webhooks), expired holds and late
payments, customer cancellation, CSRF and studio isolation in the dashboard.

## Adding a business

Each business is a client file: texts, look, services, team and hours.

```bash
cp clients/mare.json clients/casa-lotus.json   # edit it
npm run tenant:apply -- clients/casa-lotus.json --dry-run
npm run tenant:apply -- clients/casa-lotus.json
```

It is live at `casa-lotus.<platform domain>` straight away. Their own domain
(`casalotus.pt`) is attached with `npm run tenant:domain` plus an entry in
`deploy/aws/domains.tf`.

Then follow [docs/ONBOARDING.md](docs/ONBOARDING.md): file format, Stripe, own domain.

## Project layout

```
src/
  server.ts            HTTP server and routes
  worker.ts            background job loop (or use POST /internal/cron)
  config.ts            all settings, from environment variables
  domain/              bookings, availability, payments (Stripe), messages, jobs
  web/                 studio site, booking flow, webhooks, owner dashboard
  http/                routing, headers, sessions, rate limits
  lib/                 time zones, HTML escaping, crypto, validation, i18n
public/                CSS, browser JS, self-hosted fonts
migrations/            SQL schema
clients/               one JSON file per business (mare.json is the fictional demo)
scripts/               migrate, seed demo, apply client file, export static demo
deploy/aws/            Terraform: ECS Fargate + ALB + RDS + S3/CloudFront + Route 53 (live)
docs/                  architecture, deployment, onboarding
```

Three runtime dependencies: the `postgres` driver, `sharp` for image
processing and `busboy` for uploads. Node runs the TypeScript sources
directly, so there is no build step.

More: [Architecture and security](docs/ARCHITECTURE.md) · [Deployment](docs/DEPLOY.md) · [Onboarding a studio](docs/ONBOARDING.md)
