# Onboarding a business

## Before the visit: write their client file

Each business is one file, `clients/<slug>.json`: texts, colours, sections,
services, team and hours, gathered from their Instagram, Google listing or
price sheet. Owners rarely do this themselves, and a site with their real
prices is what sells it. Start from the fictional demo closest to them:
`clients/mare.json` (massage, Classic template) or `clients/navalha.json`
(barbershop, Studio template).

```bash
cp clients/mare.json clients/casa-lotus.json   # then edit it
npm run tenant:apply -- clients/casa-lotus.json --dry-run   # shows what would change
npm run tenant:apply -- clients/casa-lotus.json
```

The first run creates the business and prints the owner's one-time password.
The site is live at `https://casa-lotus.<platform domain>` straight away
(today `casa-lotus.reservo.joaoxu.dev`). Re-running applies only what changed,
so the file is also how you update it while setting it up. Commit the file.

Against production, run it as a one-off task from `deploy/aws`:
`./run-task.sh node scripts/tenant-apply.ts clients/casa-lotus.json` (the
file must be in the deployed image, so commit and release first). The
password appears in the task output printed by `run-task.sh`.

### File format

| Field | Notes |
|---|---|
| `slug` | Lowercase letters, digits, dashes. Becomes `<slug>.<platform domain>`. |
| `name`, `business_type` | `massage`, `salon`, `barber` or `beauty`. The type sets the wording ("Terapeuta", "Barbeiro", "Serviços"...). |
| `status` | `trial` (default for new), `active`, or `demo` (simulated payments; only for the fictional demos). |
| `owner` | `{ "email", "name" }`. Created once; an existing password is never touched. Demos only: `password`, so the demo login can be shared. |
| `booking` | `slot_interval_min` (10/15/20/30/60), `min_lead_hours`, `max_advance_days`, `cancel_window_hours`. |
| `payments` | `mode` (`none`/`deposit`/`full`), `deposit_percent`, `pay_at_studio_allowed`, `provider` (`none`/`stripe`; `mock` for demos). `stripe` takes effect once the owner connects their Stripe account in the dashboard. |
| `site.content` | Texts in `_pt`/`_en`, address, `map_url` (https), `phone`, `whatsapp` (`+351…`), `email`, `instagram`, `legal_name`, `nif`. |
| `site.template` | `classic` (calm, serif; massage, spa, beauty) or `studio` (bold, dark; barbers, salons). |
| `site.theme` | `palette`: `salvia`, `terracota`, `carvao`, `rosa`, `oceano`, `oliva`; any of `ink`, `paper`, `accent`, `soft` (`#rrggbb`) override it and must keep 4.5:1 contrast. `font`: `serif` or `sans` (defaults to the template's). `logo` and `cover`: image paths (see below). |
| `site.sections` | Order and visibility of `hero`, `services`, `about`, `team`, `gallery`, `testimonials`, `faq`, `visit`. Services can't be hidden; empty sections don't show. |
| `site.gallery[]` | Up to 12 `{ "image", "alt_pt", "alt_en" }`. |
| `site.testimonials[]` | Up to 6 `{ "quote_pt", "quote_en", "author" }`. Real clients, with permission. |
| `site.faq[]` | Up to 12 `{ "q_pt", "a_pt", "q_en", "a_en" }`. |
| `services[]` | `name_pt` (the key, keep it stable), `name_en`, `category`, `category_en`, descriptions, `duration_min`, `buffer_min`, `price_eur`. |
| `staff[]` | `name` (the key), titles and bios, optional `photo` (image path), `services` (`"all"` or a list of `name_pt`), `hours` like `{ "mon": ["10:00-13:00", "14:00-19:00"] }`. |

**Images** are paths relative to the client file, e.g. put the business's
photos in `clients/casa-lotus/` and write `"cover": "casa-lotus/sala.jpg"`.
`tenant:apply` uploads them into the business's photo library (named by
content, so re-applying never duplicates) after the same checks as dashboard
uploads: JPEG, PNG or WebP by content, turned upright, metadata stripped,
stored as WebP at 1600, 800 and 400 px. Owners can also upload in the
dashboard under **Fotos**, or straight from the logo, cover and team photo
pickers.

Services and people are matched by name. Remove one from the file and it is
deactivated (past bookings keep pointing at it); rename one and it counts as
removed plus added.

**After hand-over the owner edits in the dashboard.** If they have published
their own site changes, `tenant:apply` leaves the site alone and says so;
`--overwrite-site` replaces it (their versions stay in the history). Services,
team and hours in the file always win, so stop applying the file once the
owner manages those themselves.

## Website edits: draft, preview, publish

In the dashboard, **Fotos** is the photo library (uploads are resized on the
owner's phone and stripped of GPS location before they leave it), and
**Site** holds the texts, look (template, colours, font, logo, cover photo),
section order, gallery, testimonials and FAQ. Changes go into a draft; **Preview** shows it on their real site to signed-in users only;
**Publish** makes it live; **History** can restore any earlier version.

## Payments (Stripe)

Customers pay a deposit (or the full price) on Stripe's secure page with MB
WAY or card. Methods that take days to confirm (Multibanco, direct debit,
bank transfer) are never offered: a slot can't be held that long. The money goes to the business's own
Stripe account; Stripe charges its fees to the business (MB WAY and EEA
cards 1.5% + €0.25 at the time of writing) and
Reservo takes nothing.

1. In **Settings → Payments**, the owner clicks **Connect a Stripe account**
   and completes Stripe's sign-up (ID, IBAN, business details; a few
   minutes). Stripe may ask for more later; the dashboard shows when.
2. In their **Stripe Dashboard → Settings → Payment methods**, turn on
   **MB WAY** (cards are on by default).
3. Back in **Settings → Payments**, choose a deposit (30% is a good default
   for massage; it cuts no-shows without scaring people off).
4. Test with a €1 treatment: book it, pay with MB WAY, check it shows as
   paid, then refund it in the Stripe Dashboard (it shows as refunded here).

## Own domain (optional)

Every business works at `<slug>.<platform domain>` from day one. If they have
(or want) `casalotus.pt`, we host its DNS in Route 53, so their registrar
only needs our name servers. Only the platform admin attaches domains.

1. **Terraform:** add the domain to `deploy/aws/domains.tf` with
   `attach = false`, plan, get the OK, apply. This creates the zone, the
   certificate request and the records (apex and `www.` → load balancer).
   Cost: $0.50/month per domain.
2. **Registrar:** set the domain's name servers to the
   `client_domain_name_servers` output (they, or you with their access).
   Before switching, copy any records they still need (email MX, SPF,
   verification TXT) into the new zone, or their email stops.
3. **Attach:** once `dig NS casalotus.pt` shows the Route 53 servers, set
   `attach = true` and apply. Terraform waits for the certificate, then puts
   it on the HTTPS listener.
4. **App:**
   ```bash
   make domain ARGS="add casa-lotus casalotus.pt"   # casalotus.pt + www., pending
   make domain ARGS="check casa-lotus"              # over HTTPS: DNS, certificate, right business
   make domain ARGS="primary casalotus.pt"
   ```
   (`npm run tenant:domain -- ...` locally.) After `primary`, messages and
   links use the domain, and public pages on `www.` and the platform address
   redirect to it. The dashboard keeps working on the platform address.

To stop using a domain: `make domain ARGS="remove casalotus.pt"` (and
`www.`), then delete it from `domains.tf` and apply.

A test domain that is a subdomain of our own zone (like
`navalha.joaoxu.dev`) uses `delegate = true` instead of step 2, and can be
attached in the same apply.

## Messages

- Email works as soon as Brevo is configured (sent from your domain with the
  studio's name and reply-to address).
- WhatsApp needs two templates approved once in your Meta Business account
  (Utility category, language pt_PT), shared by all studios:
  - `booking_confirmed`: "Olá {{1}}, a sua marcação de {{2}} está confirmada para {{3}}. Código {{4}}. Gerir: {{5}}"
  - `booking_reminder`: "Olá {{1}}, lembramos a sua marcação de {{2}} amanhã, {{3}}. Se não puder vir, cancele aqui: {{4}}"

## Hand-over (15 minutes with the owner)

- Log in on their phone, add the dashboard to the home screen.
- Show the agenda, and how to add a phone/WhatsApp booking with **Nova**.
- Show how to block a day off and how to record a cash payment.
- Put the booking link in their Instagram bio and Google Business profile,
  and set their WhatsApp Business away message to point to it.
- Agree the trial end date and monthly price in writing.
