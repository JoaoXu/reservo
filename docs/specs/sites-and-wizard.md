# Spec: customisable sites + sign-up wizard

Status: approved direction (2 Nov 2026). Build in the phases below, in order.
Stop at the end of each phase, show the result running locally, and wait for
the founder's approval before starting the next.

| Phase | State |
|---|---|
| 1 Photo and logo upload | Approved and committed 2 Nov 2026 (`30302ac`); released 3 Nov 2026 |
| 2 Themes, pages and sections | Approved and committed 3 Nov 2026 (`02b8cbe`); released 3 Nov 2026 |
| 3 Site editor | Approved and committed 3 Nov 2026 (`8d3c4f0`); released 3 Nov 2026 |
| 4 Sign-up wizard | Approved and committed 3 Nov 2026 (`9938535`); released 3 Nov 2026 |
| 5 Founder admin `/ops` | Approved and committed 3 Nov 2026 (`58e958c`); released 3 Nov 2026 |
| 6 Platform home page | Approved and committed 3 Nov 2026 (`c32967d`); released 3 Nov 2026 |

## Decisions made with the founder (2 Nov 2026)

These change the original spec text below; where they conflict, these win.

1. **Draft / preview / publish stays** (Phase 3), instead of "saving makes the
   change live immediately". Owners edit on phones between clients; a draft
   keeps half-finished edits and wrong photos off the live site, and every
   publish is a restorable version. To stop "I changed it but my site didn't
   change": a persistent bar on every editor page ("3 alterações por publicar ·
   Pré-visualizar · Publicar") and a dashboard reminder when a draft has been
   unpublished for more than a day. Business data (services, prices, team,
   hours) already saves live and stays that way. Section-level "Undo" is added
   on top of the existing site versions.
2. **Placeholder platform name: "Marca-me"** (also the Stripe sandbox's
   platform name), from `PLATFORM_NAME` in config. The real name and domain are
   chosen later; never hard-code either.
3. **Trades:** the four trades (`massagem`, `cabeleireiro`, `barbearia`,
   `unhas`) are the business types `massage`, `salon`, `barber` and the new
   `nails` (migration 008); internal keys stay English. `beauty` stays
   allowed for businesses created with it but is no longer offered.
4. **Order stays as written.** The wizard needs Phase 2's default sections.
5. **Phase 1 adjustments** (what already existed, and what was kept):
   - The library, S3 + CloudFront with OAC, the `media` table, byte sniffing
     and per-business storage keys existed before this spec (28 Oct).
   - The browser still shrinks photos (max 2000px) before upload: quicker on
     mobile data, and GPS never leaves the phone. The server processes every
     upload again with sharp regardless, so it's not trusted.
   - Variants are stored as `<name>.w<width>.webp` next to the main file
     (largest copy, at most 1600px), with the widths in `media.variants`.
   - S3 versioning stays **on** (deleted photos recoverable for 30 days, cost
     negligible) instead of "versioning off".
   - Media belonging to a wizard draft (`draft_id`, nullable `tenant_id`) is
     built in Phase 4, when drafts exist.
   - Deleting a photo in use asks for confirmation, then removes it from the
     live site, the draft and team photos.

9. **Phase 5 adjustments:** `/ops` lives only on `app.<domain>` (host-only,
   `SameSite=Strict` cookie, 12-hour sessions). Sign-in is one form: email,
   password and a 6-digit code (RFC 6238, written with `node:crypto`; a code
   works once). Founders are created or reset with `npm run ops:founder --
   <email>` (production: `./run-task.sh node scripts/ops-founder.ts <email>`),
   which prints a single-use setup link valid one hour; there's no QR code
   (it would need a dependency), the page shows the key and an `otpauth://`
   link. "Log in as owner" lasts 60 minutes, can't change the owner's
   password, and ends when the founder leaves `FOUNDER_EMAILS`. Suspensions
   record why: confirming the email lifts only a suspension for not
   confirming, never a founder's; reactivating an unconfirmed business gives
   it 14 more days.
10. **Phase 6 adjustments:** the home page is on every platform root host
    (bare domain, `www.`, `app.`); Terraform adds the bare-domain DNS
    record. Prices live in `src/domain/plans.ts` and stay **proposed** until
    the founder confirms them (team sizes Solo 1 / Equipa up to 4 / Salão
    5+, and VAT, are also proposals). Contact requests go to
    `contact_requests`, are emailed to every address in `FOUNDER_EMAILS`
    (not a separate `FOUNDER_EMAIL`) and listed in `/ops/contactos`;
    handled ones are deleted after 12 months. WhatsApp number and email come
    from `CONTACT_WHATSAPP` / `CONTACT_EMAIL` and are hidden while empty. The
    hero shows screenshots of the three demos (`public/img/home/`), linked
    to the live demos. Fixed on the way: "em Porto" is now "no Porto" in
    site titles and starter texts (`inTown` in `src/lib/i18n.ts`).

## Goal

A business (massage studio, hair salon, barber, nail salon) gets a live,
distinctive website with online booking in about 10 minutes, without the
founder touching code or a terminal. Sites must not all look the same, and
owners must be able to keep changing them afterwards.

Two ways in, same wizard:
- **Self-serve:** the owner signs up at `PLATFORM_DOMAIN/criar`.
- **Assisted:** the founder runs the wizard with the owner during a shop visit,
  often on a phone, taking photos of the shop as they go.

## Principles (also in CLAUDE.md)

1. **One codebase for every business.** Never copy or fork code, templates or
   CSS for one business. A business is data: settings, pages, sections, media.
2. Every customisation request becomes a setting, a section, a section variant
   or a theme that all businesses can use, or it's declined. A new section type
   is built when about three businesses ask for the same thing.
3. **No custom HTML, CSS or JavaScript from owners**, ever. It breaks the CSP
   and is a security and support risk. Owner text is plain text with
   paragraphs; links must be http(s).
4. Mobile first. Owners and the founder use this on phones.
5. Portuguese first, English second. Every owner-facing and customer-facing
   text has `pt` and `en`; `en` falls back to `pt` when empty.
6. Keep the existing security model: strict CSP, tenant scoping on every
   query, server-side validation of everything, no inline scripts or styles
   (theme values go in the nonce'd `<style>` block as today).
7. Don't change payments code. If online-payment onboarding exists (Stripe
   Connect), the dashboard checklist links to it; otherwise "pay on the day".
8. `PLATFORM_NAME` and `PLATFORM_DOMAIN` come from config. The final brand
   name isn't decided; never hard-code it.

## Non-goals for this version

Drag-and-drop page builder, owner HTML/CSS, AI-written text or automatic
translation, Instagram feed, products or gift vouchers, multiple locations,
custom domains set up through the wizard, reviews imported from Google. Note
them in `docs/IDEAS.md` if they come up; don't build them.

---

## Phase 1: photo and logo upload

Owners don't have URLs, they have photos on their phone: real uploads.

- Owners upload JPEG, PNG or WebP from phone or computer
  (`<input type="file" accept="image/*">`, multiple allowed). Detect the type
  from the file's magic bytes, not the extension or MIME header. Max 15 MB per
  file, max 60 images per business.
- Process on the server with `sharp` (approved new dependency), with
  `limitInputPixels` set. Auto-rotate from EXIF, then **strip all metadata**
  (phones embed GPS location). Produce WebP at widths 400, 800 and 1600
  (never upscale) and record width, height and a dominant colour for
  placeholders.
- Multipart parsing with `busboy` (approved new dependency), streaming, with
  limits. Only logged-in owners of that business (or the founder in assisted
  mode, or an in-progress wizard draft) can upload.
- Storage behind a small interface with two drivers: local files under
  `./data/media` served by the app (development) and a private S3 bucket
  served through CloudFront with origin access control and long cache headers
  (`MEDIA_BASE_URL`). Object keys include the tenant id and a random id, never
  the original filename.
- `media` table: id, tenant_id, file, variants, width, height, dominant
  colour, alt_pt, alt_en, created_at. Deleting media removes the files too and
  removes it from anything that uses it.
- Dashboard: a "Fotos" page to upload, add alt text, and delete; logo upload in
  the look settings; team member photos.
- `deploy/aws`: S3 bucket (block public access, encryption, lifecycle to abort
  incomplete uploads), CloudFront with OAC, task-role permission limited to
  that bucket, CSP `img-src` limited to `'self'` and the media domain.
- Tests: rejects non-images and oversized files; strips EXIF GPS; one
  business can't read, list or delete another's media; unauthenticated upload
  refused.

## Phase 2: themes, pages and sections

The public site becomes a list of **pages**, each a list of **sections**,
rendered by a **theme**.

### Data model

- Pages (in the site JSON, see decision 6): id, slug (`''` for home),
  title_pt, title_en, show_in_nav, sections. Custom page slugs: lowercase letters, digits and
  hyphens, 2–40 chars, not one of the system paths (`marcar`, `reserva`,
  `admin`, `api`, `static`, `media`, `pay`, `hooks`, `privacidade`,
  `cancelamentos`, `criar`, `ops`, `healthz`, `readyz`, `internal`). Max 10
  pages per business.
- Sections (in the page): id, type, variant, visible, data.
- Section-level undo: restore a section's previous state from the version
  history.
- Theme settings on the tenant: theme key, palette (preset key or custom
  colours), font pairing key.
- Each section type has a schema in code (hand-written validators in the
  style of `src/lib/validate.ts`; no schema library). Validate on every save.
  At render time, skip and log a section that fails validation instead of
  breaking the page.

### Section types (v1)

| Type | Content | Variants |
|---|---|---|
| `hero` | headline, intro, background photo(s), book button; optional "next openings" panel (existing feature) | full-bleed photo, split photo/text, text only |
| `services` | which categories/services to show (default all), optional note | menu list (current), cards, price board (bold, for barbers) |
| `team` | which team members, optional intro | photo grid, list |
| `about` | title, paragraphs, one or two photos | photo left, photo right, text only |
| `history` | title, entries (year or label, title, text, optional photo), up to 20 | vertical timeline, alternating |
| `gallery` | 3–30 photos with alt text | grid, masonry-like, single row scroller |
| `reviews` | owner-entered reviews: quote, first name, optional date. Label clearly as reviews from their customers; never seed fake ones | cards, single large quote |
| `faq` | question/answer pairs, up to 20 | accordion using `<details>` |
| `hours_location` | uses business hours, address, map link, contacts | two columns, compact |
| `text_image` | title, paragraphs, photo, optional button (link to a page, booking or external https) | image left, image right |
| `banner` | short announcement, optional end date (hidden after it) | top bar, highlighted block |
| `cta` | title, short text, book button | centred, split |
| `video` | YouTube URL, title | embedded via `https://www.youtube-nocookie.com` (add only that to CSP `frame-src`) |

Text fields have length limits. Rich text is plain paragraphs only.

### Themes (v1: three)

Each theme is its own CSS file plus per-section templates for its variants,
self-hosted fonts (CSP `font-src 'self'`), and 3–4 palette presets. Themes
must look clearly different in layout and typography, not just colour:

- **`barbearia`**: dark, bold, condensed display type, strong price board,
  square edges, high contrast. For barbers. (Today's `studio` template is the
  starting point.)
- **`salao`**: light, modern, generous whitespace, rounded photo crops,
  works with brighter palettes. For hair and nail salons.
- **`spa`**: the current Maré look (calm, serif display, tide motif). Refactor
  the existing `classic` template into this theme.

Owners can also set custom colours. Check text/background contrast server-side
and warn (don't block) below 4.5:1. The booking flow, booking/payment pages,
privacy and cancellation pages are system pages that use the active theme's
styles but aren't made of sections.

### Migration

A migration plus script converts every existing tenant's current content
fields into a home page with default sections and theme `spa` (or
`barbearia` for today's `studio` sites), so the demos look the same as
before. Before/after screenshots of Maré (desktop and mobile) prove it.
`scripts/seed-demo.ts` creates pages and sections directly, and two more demo
businesses are added: a barber (`barbearia`) and a nail salon (`salao`) with
realistic content and placeholder photos generated locally (no stock photos
of real people).

### Tests

Rendering of every section type in every theme (no exceptions, valid HTML,
no inline styles); invalid section data is rejected on save and skipped at
render; reserved page slugs rejected; tenant isolation for pages, sections
and versions; Maré renders after migration.

## Phase 3: site editor in the dashboard

Dashboard area "O meu site" (`/admin/site`), mobile first:

- **Aspeto (look):** pick theme (cards showing a preview of *their own* site in
  each theme), palette preset or custom colours, font pairing, logo.
- **Páginas:** list pages; add (from blank or from a template like "A nossa
  história"), rename, reorder, show/hide in navigation, delete (with confirm;
  home can't be deleted).
- **Secções** of a page: list with type, a one-line summary and visibility;
  move up/down (buttons, not drag and drop); add a section (pick type, see a
  small illustration of each variant); edit in a form specific to the type;
  switch variant; hide/show; delete with confirm; **Undo** (restore previous
  state).
- Saving goes to the draft; preview and publish as today (decision 1), with
  the "alterações por publicar" bar on every editor page.
- Text fields show the Portuguese and English versions together, with a
  "copy from Portuguese" button for English.
- "Ver o meu site" opens the public site; preview shows the draft (signed-in
  users of that business only).
- Staff role: can't change the site (owner only), consistent with existing
  role checks.

Tests: owner-only access; CSRF on every POST; reorder and undo work; one
business can't edit another's sections by id.

## Phase 4: sign-up wizard

### Platform routing

The platform hosts serve the homepage, creation wizard and `/entrar`. An
owner can request a single-use link, use a password for a unique business
or use Google when configured. Passwords belong to one business. Where the
same email has multiple dashboards, use a verified mailbox to choose one
or sign in with a password directly on that business’s admin page.

Before the business details, confirm the owner email by a six-digit code
or a verified Google-hosted mailbox. Email codes expire in ten minutes,
allow five guesses and have a one-minute resend delay. Changing the email
requires new proof. The previous address remains in place until then.
Issue the cross-device draft link only after verification.

### Steps

Progress is saved server-side in `signup_drafts` (random id in an HttpOnly
cookie, 7-day expiry), so refreshing or coming back later loses nothing.
Back and forward navigation work. Every step works on a 360px-wide phone.

1. **O negócio:** business name, trade (`massagem`, `cabeleireiro`,
   `barbearia`, `unhas`), address, postcode, town, phone, WhatsApp (checkbox
   "same as phone"), Instagram handle (optional), owner name, owner email,
   owner mobile.
2. **Serviços:** prefilled from the trade's preset list (below). Edit name,
   duration, price; remove; add new. Categories prefilled per trade.
3. **Equipa e horário:** team members (name, optional photo, which services
   they do; default all) and weekly hours with per-trade defaults, a "same for
   everyone" shortcut and an optional lunch break.
4. **Aspeto:** choose one of the three themes, previewed with *their* name,
   services and photos; palette preset; upload logo (optional), a cover photo
   and up to 8 photos of the space and work (on phones, offer the camera).
   Skippable: without photos, use the theme's photo-free hero variant. Media
   uploaded here belongs to the draft (`media.draft_id`, `tenant_id` null).
5. **Endereço e publicar:** choose `<slug>.PLATFORM_DOMAIN` with a live
   availability check (reserved: www, app, admin, api, mail, ops, static,
   media, help, suporte, criar, plus anything in `tenant_domains`); summary of
   everything; checkboxes to accept the **terms of service** and the **data
   processing agreement** (RGPD art. 28: the business is controller, the
   platform is processor). Store accepted document versions with a timestamp.
   Links can point to placeholder documents for now.

### On "Publicar"

In one transaction, using a shared function that `scripts/create-tenant.ts`
also uses:
- Create the tenant (status `trial`, trial ends in 30 days, payment mode
  "pay on the day"), owner user, staff, working hours, services, staff ↔
  service links, theme settings, media (move draft media to the tenant).
- Generate the home page from the trade's **default section set**: hero,
  services, team, about (trade-specific starter text in pt and en, with
  their name and town filled in and marked for them to review), gallery (if
  photos), hours_location, cta. Starter texts must sound natural in European
  Portuguese and must not invent facts (no "founded in", no awards, no
  numbers of clients).
- Self-service publication requires a verified email. Assisted sites remain
  `noindex` until the owner confirms the verification email.
- Redirect to the owner's subdomain dashboard with a **one-time login token**
  (random, single use, expires in 5 minutes, hashed at rest), landing on a
  checklist: verify email if pending, review the starter texts, add more photos, turn on
  online payments (link to the Stripe Connect onboarding), share the link on
  Instagram/WhatsApp/Google.

### Assisted mode

When the founder is logged into `/ops`, they can start the wizard for a
business. The owner chooses no password; instead they get a "set your
password" email (link valid 7 days). The draft records it was assisted.

### Abuse protection

Existing rate limits per IP on every wizard POST, honeypot field, max 3
published businesses per owner email per day, unverified businesses
suspended after 14 days with a warning email at day 10, drafts deleted after
7 days with their media.

### Trade presets (`src/domain/presets.ts`)

Starting defaults the owner edits; not market data. pt names shown, write
the en names too. Duration in minutes, price in euros, buffer after.

**Barbearia** (category "Cortes" / "Barba"): Corte de cabelo 30 €15 ·
Corte à máquina 20 €12 · Corte + barba 45 €22 · Barba 20 €10 · Barba com
toalha quente 30 €15 · Corte criança (até 12 anos) 25 €12 · Desenho/risca 10 €3.
Buffer 0–5. Default hours Tue–Sat 9:00–19:00.

**Cabeleireiro** ("Cortes" / "Cor" / "Tratamentos"): Corte senhora 45 €25 ·
Brushing 30 €18 · Corte + brushing 60 €35 · Corte homem 30 €15 · Coloração
raiz 90 €40 · Madeixas 120 €65 · Tratamento hidratante 30 €20. Buffer 10.
Default hours Tue–Sat 9:30–19:00.

**Unhas** ("Mãos" / "Pés"): Manicure simples 30 €12 · Verniz gel mãos 45 €20 ·
Unhas de gel (construção) 90 €35 · Manutenção de gel 75 €28 · Remoção de gel
20 €8 · Pedicure simples 45 €20 · Pedicure com verniz gel 60 €28. Buffer 10.
Default hours Mon–Sat 10:00–19:00.

**Massagem** ("Massagens" / "Terapias"): Massagem de relaxamento 60 €45 ·
Massagem de relaxamento 90 €65 · Tecidos profundos 60 €55 · Drenagem
linfática 60 €50 · Pedras quentes 75 €65 · Reflexologia 45 €35. Buffer 15.
Default hours Mon–Sat 10:00–20:00.

### Tests

Full self-serve sign-up for each trade; resume after refresh; taken and
reserved slugs; preset services, hours and default sections created
correctly; draft media moved to the tenant and orphan draft media cleaned up;
verification flow and `noindex` before/after; one-time login token single
use and expiry; assisted mode sends set-password instead; rate limits and
honeypot; terms acceptance stored.

## Phase 5: founder admin (`/ops`)

Separate founder login on the platform domain (emails from
`FOUNDER_EMAILS`, scrypt password, TOTP two-factor). Lists every business:
name, trade, theme, status, trial end, email verified, created (self-serve or
assisted), bookings in the last 30 days. Actions: start assisted wizard,
suspend/reactivate, extend trial, "log in as owner" (time-limited session,
banner shown in their dashboard while active, every use written to
`audit_log`).

## Phase 6: platform home page

`PLATFORM_DOMAIN/` in pt and en: what it does for the four trades, live links
to the three demo businesses, pricing (€29 a month per business,
regardless of team size, 30-day free trial,
no commission; keep prices in one config place), how it works in three steps,
contact (WhatsApp, email, form saved to `contact_requests` and emailed to
`FOUNDER_EMAIL`), and "Criar o meu site". Its own look, using the same
security rules.

## Definition of done (whole spec)

- A barber can go from `/criar` to a live site with booking in under 10
  minutes on a phone, and the result looks clearly different from a nail
  salon or massage studio made the same way.
- An owner can afterwards add a "A nossa história" page with a timeline and
  photos, change theme, reorder sections and undo a mistake, without help.
- The founder can do all of the above for an owner from `/ops`.
- No business-specific code, templates or CSS exist anywhere in the repo.
- `npm test` and `npm run typecheck` pass; README, CLAUDE.md, `docs/ONBOARDING.md`
  and `docs/ARCHITECTURE.md` describe the new model.
