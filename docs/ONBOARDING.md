# Onboarding a business

There are two ways in. Owners can sign up by themselves at
`https://app.<platform domain>/criar` (today `app.marcame.pt/criar`),
or the founder can prepare a client file before a visit (below).

## Self-serve sign-up (`/criar`)

Five steps, each a plain form that works on a phone without JavaScript;
progress is saved on the server, so a refresh or coming back days later
loses nothing (drafts last 7 days):

1. **O negócio**: name, trade (massagem, cabeleireiro, barbearia, unhas),
   address, phones, owner's name, email and mobile.
2. **Serviços**: the trade's usual services, prices and times, to edit.
3. **Equipa e horário**: who does the services (optional photos) and the
   opening hours, the same for everyone at first (each person can get their
   own in the dashboard).
4. **Aspeto**: theme (cards show their own name and photo in each), colours,
   logo, cover and up to 8 photos; "see my site in this theme" previews the
   real site before it exists. Skippable.
5. **Endereço e publicar**: `<slug>.<platform domain>`, checked live;
   accept the terms and the data processing agreement (placeholders until a
   lawyer has reviewed them; the accepted versions are recorded).

Publishing creates the business in one go (trial, pay on the day, starter
texts with their name and town, the default sections) and shows a button
that signs them in for 5 minutes. They're emailed a link to confirm their
email: the site isn't indexed until then, gets a reminder on day 10 and is
suspended on day 14 (confirming brings it back). They sign in later with a
password they choose, or with a link from `/entrar`. The agenda shows a
first-steps checklist until they hide it. Emails need Brevo set up
(`EMAIL_PROVIDER=brevo`); until then they're only logged.

Limits: rate limits on every step, a honeypot field, three businesses per
email per day. Assisted sign-ups (the founder runs the wizard with the
owner, who then gets a "choose your password" email) start from `/ops`.

## Platform home page

`<platform domain>/` (also `www.` and `app.`): the four trades, the three
demos, how it works, prices and a contact form. Prices are in
`src/domain/plans.ts` (proposed until confirmed). The WhatsApp number and
email shown come from the Terraform variables `contact_whatsapp` and
`contact_email` (hidden while empty). Contact requests appear in
`/ops/contactos` and are emailed to `FOUNDER_EMAILS` once Brevo is set up.

The phone pictures are screenshots of the demos' home pages at 390×760
(`public/img/home/<slug>.webp`, WebP, 390 px wide). Retake them when a
demo's look changes, and bump `ASSET_VERSION` in `src/web/layout.ts`.

## Founder admin (`/ops`)

`app.<platform domain>/ops`, for addresses in `FOUNDER_EMAILS` (Terraform
variable `founder_emails`; locally `ops@localhost`). First time, or to reset
a lost password or phone:

```bash
npm run ops:founder -- you@example.com                       # local
cd deploy/aws && ./run-task.sh node scripts/ops-founder.ts you@example.com   # production: the link is in the task's log
```

Open the link (valid one hour, once), add the key to an authenticator app,
choose a password of 12+ characters and type the app's code. Sign-in then
asks for email, password and a current code.

- **Negócios**: every business with trade, theme, status and trial end,
  whether the email is confirmed, how it was created, bookings in the last
  30 days. Search by name, address or owner email; filter by status.
- **Criar com o responsável**: starts the sign-up wizard in assisted mode on
  this phone; the owner gets a "choose your password" email.
- Per business: **Entrar como responsável** (the dashboard for 60 minutes,
  with a banner; can't change their password), **Prolongar a experiência**,
  **Suspender** (site, booking and dashboard offline; confirming the email
  doesn't undo it) and **Reativar**. Each action is in the business's
  history (`audit_log`, with the founder's email).
- **Contactos**: requests from the home page's form, open ones first;
  "Marcar como tratado" records who handled it.

## Before the visit: write their client file

Each business is one file, `clients/<slug>.json`: theme, colours, pages and sections,
services, team and hours, gathered from their Instagram, Google listing or
price sheet. Owners rarely do this themselves, and a site with their real
prices is what sells it. Start from the fictional demo closest to them:
`clients/mare.json` (massage, organic direction), `clients/navalha.json`
(barbershop, dark direction) or `clients/esmalte.json` (nail salon, soft
direction, with a second page). Client files name the design with
`"direction"` (older files with `"theme"` still work).

```bash
cp clients/mare.json clients/casa-lotus.json   # then edit it
npm run tenant:apply -- clients/casa-lotus.json --dry-run   # shows what would change
npm run tenant:apply -- clients/casa-lotus.json
```

The first run creates the business and prints the owner's one-time password.
The site is live at `https://casa-lotus.<platform domain>` straight away
(today `casa-lotus.marcame.pt`). Re-running applies only what changed,
so the file is also how you update it while setting it up. Commit the file.

Against production, run it as a one-off task from `deploy/aws`:
`./run-task.sh node scripts/tenant-apply.ts clients/casa-lotus.json` (the
file must be in the deployed image, so commit and release first). The
password appears in the task output printed by `run-task.sh`.

### File format

| Field | Notes |
|---|---|
| `slug` | Lowercase letters, digits, dashes. Becomes `<slug>.<platform domain>`. |
| `name`, `business_type` | `massage`, `salon`, `barber` or `nails` (`beauty` only for older businesses). The type sets the wording ("Terapeuta", "Barbeiro", "Técnica"...). |
| `status` | `trial` (default for new), `active`, or `demo` (simulated payments; only for the fictional demos). |
| `owner` | `{ "email", "name" }`. Created once; an existing password is never touched. Demos only: `password`, so the demo login can be shared. |
| `booking` | `slot_interval_min` (10/15/20/30/60), `min_lead_hours`, `max_advance_days`, `cancel_window_hours`. |
| `payments` | `mode` (`none`/`deposit`/`full`), `deposit_percent`, `pay_at_studio_allowed`, `provider` (`none`/`stripe`; `mock` for demos). `stripe` takes effect once the owner connects their Stripe account in the dashboard. |
| `site.theme` | `spa` (calm, light serif, tide line; massage and spa), `salao` (light, geometric type, arched photos; hair and nails) or `barbearia` (dark, condensed type, framed price board; barbers). |
| `site.look` | `palette` (each theme has its own presets first: spa `salvia`/`terracota`/`oceano`/`oliva`, salão `rosa`/`lilas`/`menta`/`coral`, barbearia `carvao`/`noite`/`sangue`/`oficina`; any preset works); any of `ink`, `paper`, `accent`, `soft` (`#rrggbb`) override it and must keep 4.5:1 contrast. `font`: one of the theme's pairings (spa `serif`/`sans`, salão `geometric`/`serif`, barbearia `condensed`/`sans`). `logo`: image path. |
| `site.content` | Business details: address, `postal_code`, `city`, `map_url` (https), `phone`, `whatsapp` (`+351…`), `email`, `instagram`, `legal_name`, `nif`, `policy_pt`/`policy_en`. |
| `site.pages[]` | The home page first (`"slug": ""`), then up to 9 more (`"slug": "historia"`, `title_pt`, `title_en`; shown in the menu unless `"show_in_nav": false`). Addresses: 2–40 lowercase letters, digits, hyphens, not one the app uses (`marcar`, `admin`...). |
| `pages[].sections[]` | `{ "type", "variant", "data" }`, optionally `"visible": false`. Types and variants are listed below; `data` holds that type's fields, texts as `<field>_pt` / `<field>_en`, photo fields as image paths. The same rules as the dashboard apply, and every problem is reported. |
| `services[]` | `name_pt` (the key, keep it stable), `name_en`, `category`, `category_en`, descriptions, `duration_min`, `buffer_min`, `price_eur`. |
| `staff[]` | `name` (the key), titles and bios, optional `photo` (image path), `services` (`"all"` or a list of `name_pt`), `hours` like `{ "mon": ["10:00-13:00", "14:00-19:00"] }`. |

### Section types

| Type | Variants | Fields in `data` |
|---|---|---|
| `hero` | `photo`, `split`, `text` | `headline`, `intro`, `photo`, `openings` (show next free times; default true) |
| `services` | `list`, `cards`, `board` | `title`, `note`, `categories` (empty = all) |
| `team` | `grid`, `list` | `title`, `intro` (the whole team is shown) |
| `about` | `text`, `photo_left`, `photo_right` | `title`, `body` (blank line = new paragraph), `photo`, `photo2` |
| `history` | `timeline`, `alternating` | `title`, `entries[]`: `label` (e.g. a year), `title`, `text`, `photo` (up to 20) |
| `gallery` | `grid`, `masonry`, `row` | `title`, `photos[]`: `file`, `alt_pt`, `alt_en` (up to 30) |
| `reviews` | `cards`, `quote` | `title`, `items[]`: `quote`, `name`, `date`. Only real customers' words, with permission |
| `faq` | `accordion` | `title`, `items[]`: `q`, `a` (up to 20) |
| `hours_location` | `columns`, `compact` | `title`, `note` (address and hours come from the business) |
| `text_image` | `image_left`, `image_right` | `title`, `body`, `photo`, `button`, `link` |
| `banner` | `bar` (above the header), `block` | `text`, `until` (YYYY-MM-DD; hidden after), `link` |
| `cta` | `centred`, `split` | `title`, `text`, `button` (books an appointment) |
| `video` | `embed` | `title`, `url` (YouTube; played from youtube-nocookie.com) |

`link` is `"booking"`, `"page:<slug>"` or an `https://` address. Texts are
plain (no HTML); a blank line starts a new paragraph.

**Images** are paths relative to the client file, e.g. put the business's
photos in `clients/casa-lotus/` and write `"photo": "casa-lotus/sala.jpg"`.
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
**Site** ("O meu site") is the website editor, built for a phone:

- **Páginas**: the home page and up to 9 more. Add one blank or from the
  "A nossa história" template, rename it or change its address (buttons that
  led to it follow), move it in the menu, hide it from the menu, delete it.
- A page lists its **sections** with a sketch of their layout and a line
  about their content: edit, move up or down, hide or show, undo the last
  changes (up to 20 per section), delete. **Adicionar secção** picks a type
  and a layout. Each section's form has the Portuguese and English texts
  side by side, with "copy from Portuguese".
- **Aspeto**: the theme (cards show the business's own name and headline in
  each one, with a link to preview the whole site in it), font, colours and
  logo. **Negócio**: name, address, contacts, legal details and the
  cancellation policy. **Histórico**: every published version, restorable.

Every change goes into a draft. A bar on every editor page says how many
changes are waiting, with **Pré-visualizar** (their real site, visible only
to them) and **Publicar**. If a draft waits more than a day, the agenda
reminds the owner. Services, prices, team and hours are not part of the
draft: they change the site and the booking page straight away.

## Payments (Stripe)

Customers pay a deposit (or the full price) on Stripe's secure page with MB
WAY or card. Methods that take days to confirm (Multibanco, direct debit,
bank transfer) are never offered: a slot can't be held that long. The money goes to the business's own
Stripe account; Stripe charges its fees to the business (MB WAY and EEA
cards 1.5% + €0.25 at the time of writing) and
Reservo takes nothing.

1. In **Settings → Payments**, the owner clicks **Connect a Stripe account**
   and completes Stripe's sign-up (ID, IBAN, business details; a few
   minutes). Stripe may ask for more later; the dashboard shows when. If
   Stripe offers paid fraud protection (Radar Standard/Plus/Pro), choose
   **Lite (included)**: deposits are small and MB WAY is confirmed in the
   customer's bank app.
2. Card, MB WAY, Apple Pay and Google Pay are on automatically (the app
   asks Stripe to approve MB WAY; that can take a few minutes). The owner
   can change them in **Stripe Dashboard → Settings → Payment methods**.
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
