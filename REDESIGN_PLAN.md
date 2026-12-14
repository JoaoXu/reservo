# Marca-me launch redesign

This is the working record of the launch redesign. A new Claude Code session should read it first, then `CLAUDE.md`, `docs/PROJECT_STATUS.md` and `docs/NEXT_STEPS.md`. Update it at the end of every phase, and before context runs out.

- **Plan approved by the founder:** 14 December 2026.
- **Planning document (Claude Doc):** «Marcame redesign plan», https://claude.ai/artifact/7rXMoZxr27ow676KmCAT89.

## 1. Product vision (from the founder's brief)

A salon owner with no technical or design experience should be able to create a beautiful, professional website with online booking in under 10 minutes, and be proud to share it on Instagram, Google and WhatsApp. The result should look agency-made: beautiful, intuitive, premium, trustworthy, fast, consistent, mobile-first, and customisable within sensible limits.

- **For:** hair salons, barbershops, nail technicians, beauty studios, massage therapists, spas, aesthetic clinics and independent beauty professionals.
- **References (principles only, never copied):** Linear, Stripe, Framer, Squarespace, Shopify, Lovable, Fresha and Treatwell, Airbnb.
- **To avoid:**
  - generic AI or SaaS looks (gradients, blobs, glassmorphism, card soup, purple and blue);
  - fake testimonials or statistics;
  - generic copy;
  - advertising features that don't exist.

## 2. Founder decisions (14 Dec 2026)

- **Brand name:** «Marca-me» (hyphenated; `PLATFORM_NAME` in config). Never hard-code it.
- **Existing sites:** convert every site to the new engine and **delete the old renderer and theme CSS**. There are no paying customers; old versions stay in each site's history.
- **In scope beyond visuals:**
  - owner booking alerts (an installable dashboard with Web Push, and a calendar feed);
  - a sharing kit (Open Graph tags, canonical, LocalBusiness JSON-LD, sitemap and robots, share image, story image, QR poster);
  - customer rescheduling.
- **Playwright:** a development dependency only (`npm run shots`). The Docker image installs with `--omit=dev`.
- **Billing:** stays manual, by invoice.
- **How to work:**
  - Go through all phases in order without asking about routine design decisions.
  - Make a local commit at each verified phase boundary.
  - Never deploy, push, touch production data or trigger real transactions.

## 3. Design principles

1. **Studio sites are the colourful part; the platform frames them.** The Marca-me interface is quiet and precise: near-monochrome, with one accent (petróleo `#0E4F4C`). Its one signature is «the mark»: an angled pen tick, the meaning of «marca-me».
2. **Designs must look finished with zero photos.** Type and colour fields carry the page; photos improve it. Never show placeholders, invented reviews, statistics or credentials.
3. **The direction decides the details.** The owner picks:
   - the direction;
   - a palette or custom accent;
   - a font (within the direction);
   - a section's layout and background (from the direction's short list).

   Buttons, corners, density and image treatment belong to the direction.
4. **Every layout of a section takes the same content,** so switching never loses anything.
5. **Mobile first.** Owners edit on phones; customers book on phones. Phone tap targets are at least 44 px; body text is at least 16 px on phones.
6. **Accessibility:** WCAG 2.2 AA contrast (checked in code), visible focus, reduced motion respected, keyboard usable.
7. **Honest claims.** Marketing copy is tied to what is switched on (see `reminderClaim` in `src/web/home.ts`).

## 4. Architectural decisions

- **One server renderer.** `src/web/sections.ts` and `src/web/layout.ts` produce the published site, the editor preview, the sign-up proposals and the booking pages. There is no client renderer, React or build step.
- **Site document v2** lives in the existing JSON (`site_versions`, `tenants.site`):
  - `schema: 2` and `design: { direction, palette | accent, font }`;
  - sections `{ id, type, variant, background, visible, data }`;
  - `data` holds content plus references (services, staff, media ids). Business data is read live and never copied in.
- **Content rules** live in the section templates, fed by one `facts` object per render: number and orientation of photos, team size, menu size and missing fields.
- **Editor** (spike done in phase 1):
  - The draft page is shown in a same-origin iframe (`/?preview=1&edit=1`).
  - In edit mode the renderer adds `data-mc-section` and `data-mc-type` markers (`markSection` in `sections.ts`), and `layout.ts` loads `editor-frame.js` and `editor-frame.css`.
  - The frame reports taps through `postMessage`, with origin and source checked.
  - The editor (`src/web/admin/editor.ts`, `public/js/editor.js`) shows that section's existing form (`fields.ts`) in a side panel, or a bottom sheet under 768 px.
  - Saving posts to the existing `sectionSave` → `saveSection` (validated, in the draft, undoable), then reloads the frame at `#mc-<id>`. Typed headline and title text is mirrored into the frame at once.
  - No patch API and no contenteditable.
- **Framing security:**
  - Every response is `frame-ancestors 'none'` and `X-Frame-Options: DENY`.
  - The one exception is the signed-in edit preview (`ctx.frameSameOrigin`): `frame-ancestors 'self'` and `SAMEORIGIN`.
  - The editor page alone may frame its own origin (`ctx.framesOwnOrigin` → `frame-src 'self'`).
- **Photos:**
  - Inputs use `IMAGE_ACCEPT` (`image/jpeg,image/png,image/webp`), so iOS converts HEIC on pick.
  - `looksHeic()` gives a helpful message when a HEIC file arrives anyway.
  - Focal points arrive in phase 2 (`media.focal_x` and `focal_y`). They are applied through classes or the nonce style block, never inline styles.
- **Owner alerts (phase 6):** Web Push signed and encrypted by hand with `node:crypto` (RFC 8291 and RFC 8292, like `src/lib/sigv4.ts`); a calendar feed behind a revocable token.
- **Rescheduling (phase 7):** reuses `getSlots`; the move happens in one transaction under the existing exclusion constraint; the payment stays on the booking.

## 5. Technical constraints (unchanged from CLAUDE.md)

- **Language:** TypeScript, erasable syntax only. Relative imports end in `.ts`.
- **Runtime dependencies:** only `postgres`, `sharp` and `busboy`. Ask before adding any.
- **Page safety:** strict CSP: no inline scripts or `style=""`; per-page values go in the nonce style block. Server HTML goes through `html`; browser JS uses `textContent`, never `innerHTML` with data.
- **Queries:** tenant scoping on every query; composite foreign keys `(tenant_id, id)` on new tables.
- **Migrations:** additive only. Never edit an applied migration.
- **Off limits:** payment, refund and availability logic; AWS, DNS and secrets.
- **Text:** every customer- and owner-facing text exists in pt and en (`src/lib/i18n.ts` or `tr()`).

## 6. Phases and acceptance criteria

Status: ✅ done · 🔄 in progress · ⬜ not started

| # | Phase | Status | Accepted when |
|---|---|---|---|
| 1 | Quick fixes and spikes | ✅ | Spikes work in desktop Chromium and in WebKit at iPhone size; the screenshot script runs; the home page makes no false claim |
| 2 | Foundations: platform tokens and components, wordmark, schema v2, conversion of all sites, focal-point migration, SEO and sharing head, OG image | ✅ | All sites on the new pipeline, old renderer deleted; WhatsApp link preview; no inline styles; tests pass |
| 3 | Site design: 5 directions (Organic, Soft, Dark, Editorial, Minimal), ~26 layouts, 8 font pairings, ~15 palettes plus accent, content rules, booking restyle, 5 fixtures, demos rebuilt | ✅ (Lighthouse measurement moved to phase 9) | No overflow at 9 widths and no empty blocks in any fixture and direction; directions read as different brands; Lighthouse on phone at least 90 for performance and 95 for accessibility |
| 4 | Editor: panel or sheet over the live draft, layout thumbnails, image (focal point), button and business panels, undo, history, publish dialog | ✅ (the founder's own iPhone run is still to do) | Hero photo, headline, palette and a layout changed on a phone and published without help; live site unchanged before Publish |
| 5 | Creation flow: email first, three proposals plus nudges, checklist (paste a price list), optional address, publish, resumable links | ✅ (a real Instagram in-app browser run is still to do) | Three proposals within 60 seconds on a phone; an email link resumes the draft (including from the Instagram in-app browser) |
| 6 | Owner app: dashboard on `platform.css`, phone-first agenda, installable app with push, calendar feed, sharing kit | ✅ (push on the founder's iPhone and the calendar in iPhone Calendar to check after release) | Push arrives within 10 seconds; the calendar feed works; the QR code scans; dashboard tests unchanged |
| 7 | Customer rescheduling | ✅ | Tests: inside and outside the window, race, payment kept, cross-tenant |
| 8 | Marketing site from real fixture sites | ✅ (Lighthouse measured in phase 9) | Every claim real; Lighthouse on phone at least 95 |
| 9 | Quality pass: WCAG 2.2 AA, performance budget, full screenshot set | ✅ (the founder's iPhone checks remain) | Axe shows no serious issues; layout shift under 0.05 |

## 7. Progress log

### Phase 1: quick fixes and spikes (done 14 Dec 2026)

**Changes:**
- `src/web/home.ts`: `reminderClaim()` lists only the reminder channels switched on in config (today: email). It replaced the false «email, SMS ou WhatsApp».
- `src/lib/images.ts`: `IMAGE_ACCEPT` and `looksHeic()`.
  - Used by every photo input in sign-up and the media library.
  - The sign-up cover input no longer forces the camera (`capture` removed).
  - HEIC files get a helpful message.
- `public/css/admin.css`: under 400 px the bottom menu shows icons only (labels kept for screen readers). At 320 and 375 px, «Definições» had run off the screen. This is interim until the phase 6 menu.
- `scripts/shots.ts` and `npm run shots`, with Playwright 1.57.0 as a dev dependency (Chromium and WebKit installed).
  - Screenshots at 390, 768 and 1440 px; an overflow check at 9 widths; a contact sheet in `.playwright-mcp/shots/<label>/` (git-ignored).
- Editor spike:
  - `src/web/admin/editor.ts` (`GET /admin/site/editor`; returns 404 in production until phase 4);
  - `public/js/editor.js`, `public/js/editor-frame.js`;
  - `public/css/editor.css`, `public/css/editor-frame.css`;
  - edit mode in `src/web/site.ts`, `layout.ts` and `sections.ts`;
  - framing flags in `src/http/core.ts`.
- `src/web/site.ts`: a signed-in `?preview=1` with no draft now shows the published version. Before, it returned nothing, so edit mode never switched on.
- Test: «site editor: only the signed-in edit preview may be framed, by its own origin».

**Verification:**
- `npm test`: 64/64 pass. `npm run typecheck`: clean.
- Editor spike, desktop Chromium 1440: editor and frame ready in 75 ms; live headline mirrored; save plus reload 117 ms; layout swap 101 ms.
- Editor spike, WebKit iPhone 13 emulation: ready in 116 ms; live headline mirrored; save plus reload 170 ms; layout swap 110 ms; bottom sheet works.
- Not tested on a real iPhone (the dev server isn't reachable from the phone). Test it when phase 4 is released, or over the LAN.

**Audit findings to fix later (screenshots in `.playwright-mcp/audit/` and `.playwright-mcp/shots/phase1-*`):**
- **Booking (phase 3):**
  - on a phone, 31 time buttons form one wall; group them by morning and afternoon;
  - the summary box repeats the step headers;
  - make the confirm button a sticky bar showing the amount;
  - step headers wrap the «Alterar» link.
- **Demo checkout (`/pay/mock-checkout`)** uses unstyled native inputs. Prospects see it when trying the demos, so it needs a proper design (phase 3).
- **Confirmation page:** no map or directions link; no «Alterar» (phase 7).
- **Settings (phase 6):** tabs wrap on a phone; two-column fields misalign when labels differ in length.
- **Studio 404 page:** on short pages the footer doesn't reach the bottom of the viewport (phase 3).
- **Sign-up (phase 5):** the sticky «Continuar» covers fields; required-field messages are the browser's own.
- **Editor spike (phase 4):**
  - the sheet covers about 72% of the screen, so it needs a smaller resting height;
  - the two-column bilingual fields are cramped in a 360 px panel; stack them;
  - status text in `editor.js` is hard-coded Portuguese; move it to pt and en strings.

### Phase 2: foundations (done 14 Dec 2026)

**SEO and sharing** (`src/web/seo.ts`):
- canonical, Open Graph and Twitter tags (`seoHead`), with the hero photo or the logo as the card image;
- LocalBusiness JSON-LD on the home page (`businessJsonLd`: only owner-entered facts, opening hours from shifts, schema type by business type);
- `robots.txt` and `sitemap.xml` per studio host (nothing indexable until the email is verified, or while suspended);
- a platform `robots.txt`.

Wired through `PageOpts.seo` in `layout.ts`, never on previews.

**Focal points:**
- migration `015_media_focal.sql`;
- `setFocalPoint()` (tenant-scoped, clamped);
- `photos()` emits a `.ph-<file>` rule (colour and `object-position`) in the nonce style block.

**Site schema v2:**
- `site.design = { direction, palette, font }` replaces `site.theme` (types `SiteDesign` and `SiteConfig` in `tenants.ts`).
- `design.ts`:
  - `DIRECTIONS` (organic, soft, dark for now), `DIRECTION_INFO`;
  - `FONT_PAIRS` (newsreader, figtree, oswald, jost), `FONT_INFO`;
  - `LEGACY_THEME`, `LEGACY_FONT`, `directionOf()`, `fontPairFor()`.
- `sites.ts`: `designOf()` builds the design from v2 or v1, plus the tenant's palette and font; `checkSite` and `normalizeSite` return schema 2.
- `convertToSchema2()` publishes a v1 site as a new v2 version (the v1 one stays in history) and converts drafts in place.
- `scripts/convert-sites.ts` runs it for all businesses. Already run on the local dev database: 4 sites, 1 draft.
- CSS moved:
  - `public/css/site.css` → `public/css/site/base.css`;
  - `themes/{spa,salao,barbearia}.css` → `site/{organic,soft,dark}.css`;
  - classes `.dir-*` and `.font-<pair>`.
- Updated: `layout.ts`, `site.ts` (`?theme=` accepts directions and old names), `signup.ts` (domain and web; drafts keep `look.theme`, read with `directionOf`), `admin/site.ts` (Look tab shown as «Estilo»), `provision.ts` (client files: `"direction"`, `"theme"` still accepted; fonts accept old names), `presets.ts`, `ops.ts` (SQL reads `design.direction` or `theme`), `hooks.ts`, `export-demo.ts`, the client files, CLAUDE.md, ARCHITECTURE, ONBOARDING.

**Platform design system** (`public/css/platform.css`):
- `--mc-*` tokens: colour (petróleo accent), type (Instrument Sans for the UI, Fraunces for display), 4 px spacing, radii, a single shadow, motion.
- `.mc-*` components:
  - wordmark, buttons, fields, checks and switch;
  - segmented control, tabs, panel, list, table, tags;
  - notices, toast, dialog that becomes a bottom sheet under 640 px, menu;
  - empty state, skeleton, stepper, choice tiles.
- Fonts self-hosted in `public/fonts`: `instrument-sans.woff2` and `fraunces.woff2`, with their OFL licences.
- `src/web/brand.ts`: `mark()`, and `wordmark()`, which puts the mark in place of the hyphen in `PLATFORM_NAME`.
- Dev-only gallery: `src/web/design-gallery.ts` at `app.<domain>/_design`.

**Verification:**
- 67/67 tests; typecheck clean.
- New tests: sharing and search; focal points; schema-2 conversion (same HTML before and after, v1 kept in history, idempotent).
- `npm run shots -- --label phase2-schema`: every target 200, no overflow at nine widths; Navalha unchanged on a phone.
- Design gallery reviewed at 1440 px. Switch, segmented-control width and gallery alignment were fixed after the first screenshot.

**Release steps for when it ships:** run migrations up to `015`, then `./run-task.sh node scripts/convert-sites.ts`.

**Not done (moved to phase 3):** a generated share image for sites without photos. The Alpine image has no fonts, so it will use sharp's `text` input with a bundled TTF.

### Phase 3: site design (done 14 Dec 2026)

**Directions** (`design.ts` `DIRECTIONS`): organic, soft, dark, editorial and minimal.
- `public/css/site/editorial.css`:
  - asymmetric 4/8 section grid, sticky section titles on the left;
  - large serif; 21:9 or editorial crop hero;
  - mosaic gallery whose last tile closes the row for any count;
  - pull-quote reviews; ink call-to-action band; masthead footer.
- `public/css/site/minimal.css`:
  - very large tight headline; small firm section titles under a hairline;
  - clean price list; square photos; pill buttons; designed for no photos.
- Organic, soft and dark keep their earlier compositions, plus the shared blocks below.

**Fonts and palettes:**
- Eight font pairs (`FONT_PAIRS`; stacks in `layout.ts` `FONT_PAIRS_CSS`). Self-hosted woff2 files added: Cormorant Garamond, Schibsted Grotesk, Instrument Serif and Bodoni Moda (OFL).
- New palettes: jornal, vinho, grafite (editorial); branco, cinza, azul (minimal). All pass the contrast test.
- `themeStyle()` adds `--on-accent`: white or the ink, whichever contrasts more with the accent.

**Shared blocks in `base.css`:**
- `[data-bg]` full-bleed bands (surface, accent, ink), using the new optional `Section.background` (`SECTION_BACKGROUNDS`, checked in `checkSection`);
- `.menu-jump` category links (sticky on phones) for 3+ categories with 12+ services;
- `.is-single` focused layout for a one-service menu;
- `.v-solo` «Sobre mim»: a person without a photo gets no monogram box;
- hero variant `editorial`, with the headline over the photo on paper-coloured line bands so it always reads;
- balanced wrapping, with hyphenation only in service names.

**Renderer** (`sections.ts`):
- `decorate()` adds `data-bg` and the editor markers;
- solo team; jump links; contacts heading when there is no address (`visit.contact_title`).

**Layout:** the language switch shows only when the site has English text (`hasEnglish`).

**Booking:**
- `booking.js` groups times by morning, afternoon and evening (`book.morning`, `book.afternoon`, `book.evening`);
- the summary appears only once a service is chosen;
- `.book-submit` is sticky on phones.

**Demo checkout** (`hooks.ts` `mockPage`): redesigned as a neutral platform page (`platform.css`, payment-method tiles).

**Share image** (`src/web/og-image.ts`, `GET /og.png`):
- a 1200×630 card for businesses without photos, in their palette and display face;
- TrueType fonts and `fonts.conf` in `src/assets/og-fonts` (copied by the Dockerfile with `src`; Linux fontconfig needs them);
- `seo.ts` uses it whenever there is no photo.
- Verified in the production image (`docker run` with `src` mounted). macOS ignores `fontfile`, so local cards use a system font.

**Fixtures** (`scripts/make-fixtures.py` → `clients/fixtures/*.json`, `seed-demo.ts --fixtures`; photo paths relative to `clients/`):
- `unhas-da-rita`: minimal; no photos, logo or address; 1 person; 9 services.
- `estudio-bela`: soft; 52 services in 6 categories; 5 staff; no English.
- `atelier-cabelo`: editorial; photos; 4 staff.

Demos: reviews removed (no invented testimonials); Esmalte palette is rose (was lilac).

**Development tools:**
- `?_dir=<direction>` (plus `_pal`, `_font`; `devDirection` in `site.ts`, applied in `server.ts`; ignored in production);
- `npm run shots -- --matrix`: six businesses × five directions plus booking.

**Verification:**
- 69/69 tests. New tests: content rules (solo without photos, no English, no address, 52-service jump links, no inline styles) and the share image. Tests updated for the solo team, `--on-accent` and the demos without reviews.
- Matrix `phase3-matrix`: all 36 combinations with no overflow at nine widths.
- Reviewed by eye:
  - Maré in all five directions;
  - Rita in minimal and in dark without photos;
  - Atelier in editorial;
  - Bela's long menu on a phone;
  - booking and the demo checkout on a phone;
  - share cards in the production image.
- Fixed after review:
  - the editorial hero grid on phones;
  - the editorial gallery mosaic;
  - mid-word headline hyphens;
  - the jump-bar background;
  - minimal hour digits and spacing;
  - the slot-group spacing.

**Not yet done:** a Lighthouse measurement (phase 9).

### Phase 4: the editor (done 14 Dec 2026)

**What the owner gets** (`/admin/site/editor`, the dashboard's «Site» link and the onboarding checklist):
- **Computer:** top bar (back, name, «N alterações por publicar», computer/phone preview, «Ver», «Publicar»), a 360 px panel with three tabs (Secções, Estilo, Negócio), and the draft page in a frame.
- **Phone:** the draft fills the screen; the panel is a bottom sheet that rests as a tab bar and opens to 62%. Each section has an «Editar» chip (touch screens only).
- **Selecting:** tap a section in the preview or pick it from the outline. The preview outlines it and, on phones, scrolls it above the sheet.
- **Section panel:**
  - actions: up, down, duplicate, hide, undo (when there is something to undo), delete (with confirmation);
  - layout choices as sketches that show the section's own photos;
  - background (page, soft, accent, dark) in the business's colours;
  - the section's fields, with the bilingual fields stacked;
  - «Enquadramento da foto» for each photo in the section.
- **Saving:**
  - typing mirrors headline, intro, title and body into the preview at once;
  - «Guardar» saves in place, and the preview reloads at the same section;
  - a layout or background change saves at once;
  - refused saves list the problems inside the panel.
- **Style and Business tabs:** the existing direction, font, palette and business forms, saved in place, with a sticky save button.
- **Add a section:** sketches of every type; it goes to the end of the page.
- **Publish:** a dialog with the number of changes. Status, button and dialog update after every save.
- **Photo framing (focal point):** in the editor and in the photo library (`/admin/media`, «Enquadramento»). Tap the photo or use the two sliders (which work without JavaScript). It belongs to the photo, so it applies at once wherever the photo is used, the live site included (the hint says so).
- **Preview language:** the site's main language (`lang=` on the frame). It no longer follows the browser, and a preview never sets the visitor's language cookie.

**Architecture:**
- `src/web/admin/editor.ts` renders every form on the server; `public/js/editor.js` only switches panes, posts forms with `fetch` and copies text back (no `innerHTML`).
- Structural actions are ordinary form posts with `return=editor`; `editorReturn()` in `pages.ts` sends them back to `/admin/site/editor?page=&s=&ok=`.
- New: `duplicateSection` (`site-edit.ts`), `POST /admin/site/pages/:pid/sections/:sid/duplicate`, `background` saved by `sectionSave`, `POST /admin/media/focal` (`mediaFocal`, `focalControl` in `media.ts`), `variantSketch(type, variant, photos)`.
- `editor-frame.js` scrolls only its own window: `scrollIntoView` also scrolled the editor around the frame on iPhone.
- `ASSET_VERSION` is 18 (new editor CSS and JS).

**Verification:**
- 69/69 tests, typecheck clean. New or extended tests: editor markup, duplicate and background with `return=editor`, publish back to the editor, focal point through the route (library and editor returns, a foreign file 404, a bad value 400, no change without a session).
- `scripts/editor-shots.ts` (new, dev only) walks the editor on an iPhone 13 (WebKit, touch) and on a computer (Chromium) and saves `.playwright-mcp/shots/phase4/editor-*.png`. It fails on horizontal overflow, a missing chip or sheet state, or the editor page scrolling. The last run reported no problems.
- Reviewed by eye: phone tab bar, chip tap to the section panel, back to the outline, Style tab, lowered sheet; computer outline, hero with live typing, layout change saved and shown, About panel, add grid, Style, Business, phone-width preview, publish dialog, tablet; framing in the editor and the library; layout sketches with the hero photo.
- Fixed after review:
  - preview in English on an English browser;
  - top-bar status pushed up by a paragraph margin;
  - dashboard fieldset cards inside the panel;
  - side-by-side bilingual fields;
  - radio dots over sketches and photos;
  - «Desfazer» overflowing and its glyph missing from the UI font;
  - frame not reloading after a save (only the hash changed);
  - Publish staying disabled after the first save;
  - the phone sheet dropping to the tab bar on «← Secções»;
  - the selected section staying hidden behind the sheet;
  - the editor page scrolling on iPhone;
  - stuck phone preview at tablet width;
  - stretched photo-library cards;
  - «visível» to «visíveis» in the plural.

**Still to do for phase 4:** the founder's own run on an iPhone (change the hero photo, the headline, the palette and one layout, then publish). It can't be done from the dev machine; do it when phase 4 is released, or over the LAN.

### Phase 5: the creation flow (done 14 Dec 2026)

Built as designed in section 8, with one addition: **«Trabalho em casa» is real**, not wording.

**The flow:**
- **Email first** (`/criar/1`). It creates the draft and emails `/criar/continuar/<token>`, which resumes the draft in any browser (at most 3 a day per address; none for assisted sign-ups).
- **The business** (`/criar/2`): name, trade, town, your name, one phone. The WhatsApp field shows only when unticked.
- **Three proposals** (`/criar/3`): live, framed previews of their own site. They are swipeable on phones and three columns on computers. Nudges («Não é bem isto?», Mais calmo, Mais forte, Mais claro, Mais escuro) add up in `?ajuste=`.
- **The checklist** (`/criar/4`) with «Revisto / Por rever / Opcional», and its pages:
  - services, with «Colar uma lista de preços»;
  - team and hours;
  - photos, with «Mudar o estilo»;
  - where you work;
  - address and publish.

**Where you work:**
- `content.mobile` (home visits) makes the site say «Atendemos ao domicílio em <town>.».
- `content.address_private` (works from home) keeps the address for bookings: confirmation page, messages and calendar file. The public site never shows it: section, footer, JSON-LD, map link (`publicAddress()` in `tenants.ts`). The site says «A morada segue com a confirmação da marcação.».
- Both flags are also on the dashboard's Business tab, and accepted in client files.

**After publishing:** the welcome email carries a sign-in link valid 7 days (single use, `magic`), besides the 5-minute button.

**New code:**
- `src/domain/price-list.ts` (`parsePriceList`), `proposals()` and `NUDGES` in `design.ts`, `emailPlatform()` in `notify.ts`.
- In `signup.ts` (domain): `setDraftEmail`, `emailResumeLink`, `PLACES`, `CHECKLIST`.
- The rewritten wizard in `src/web/signup.ts`, `public/css/signup.css`, and `scripts/signup-shots.ts`. That script runs WebKit through the app as an HTTP proxy, because WebKit doesn't resolve `*.localhost`.

**Verification:**
- 72/72 tests, typecheck clean.
- Unit tests: price list (headings, € before or after, «1h30», «12,50 €», no-price lines, impossible prices, 25-row cap) and proposals (three directions, the trade's first, nudges move them, every palette passes contrast).
- Integration: the full flow for the four trades (studio, home and home-visit cases, pasted list read but not saved, postcode check, framed preview headers, publish, welcome sign-in link), and the resume link in a second cookie jar.
- `signup-shots` (iPhone WebKit and desktop Chromium) reports no problems. Reviewed by eye: email, business, proposals (and swiped), darker nudge, checklist, pasted services, place, team, photos, publish.
- Fixed after review:
  - proposals below the fold on phones (nudges moved under them, shorter intro);
  - serif dashboard title replaced by the platform face;
  - fieldset cards and stacked radios on «Onde atende»;
  - short selects in service rows;
  - loose summary list;
  - a claim («os clientes recebem a morada com a marcação») that wasn't true until `address_private` was built.

**Still to do for phase 5:** a run on a real phone inside Instagram's in-app browser (start there, open the emailed link in Safari). The second-cookie-jar test covers the mechanism.

### Phase 6: the owner app (done 14 Dec 2026)

**Part 1, done 14 Dec 2026 (`2423950`): booking alerts and calendar links**
- «No telemóvel» (`/admin/telemovel`, `src/web/admin/phone.ts`, `push.ts`, `public/js/phone.js`, `sw.js`). Reached from the user menu, Settings («Mais» links, also on phones) and the first-steps checklist.
- **Web Push:**
  - encryption (RFC 8291) and VAPID (RFC 8292) in `src/lib/webpush.ts`, with `node:crypto` only; the unit test matches the RFC 8291 example byte for byte;
  - endpoints only at known push services (Apple, Google, Mozilla, Microsoft): no server-side request forgery;
  - the VAPID pair is made on first use and kept encrypted in `platform_keys`, so there is no new secret and no infrastructure change;
  - new and cancelled bookings (`toOwner` in `notify.ts`, templates `owner_new`, `owner_cancel`, and `owner_moved` for phase 7) go to every device of the business, best effort, beside the email;
  - gone devices (404/410) are forgotten; 8 failures in a row also remove a device;
  - iPhone needs the dashboard on the home screen (iOS 16.4+); the page shows the steps.
- **Installable dashboard:** `/admin/manifest.webmanifest` (scope and start `/admin`), `/admin/sw.js` (notifications only, no caching), `/admin/icon/:size` (the mark on the business's ink colour).
- **Calendar links:**
  - `/calendario/<token>.ics` on the business host, for the whole agenda or one person;
  - the token hash is stored, so the link is shown once, with webcal and Google buttons; links can be revoked; at most 20;
  - events carry the service, the customer's name, who does it and the code, never phone numbers or emails (the calendar provider syncs them);
  - lines are folded at 75 octets.
- Migration `016_owner_app.sql` (additive): `users (tenant_id, id)` unique, `calendar_feeds`, `push_subscriptions` (tenant-scoped, composite foreign keys), `platform_keys`.
- Integration test: feed shown once, contents, other business 404, per person, revoke; push with an SSRF endpoint refused, no session refused, a real booking alert captured and decrypted like a browser, a 410 removes the device; manifest, worker and icon.

**Part 2, done 14 Dec 2026 (`c532447`): the sharing kit**
- «Partilhar» (`/admin/partilhar`, `src/web/admin/share.ts`) offers:
  - the link and a line for the Instagram bio;
  - a WhatsApp message (`wa.me`);
  - a 1080×1920 story image, an A4 poster (150 dpi) and the QR code alone, all PNG, in the business's colours and its direction's display face.
- **QR encoder** `src/lib/qr.ts`: byte mode, level M, versions 1–10, no dependency.
  - Unit tests: the ISO 18004 Reed–Solomon example, the format and version bits, finders and capacity.
  - `scripts/qr-check.ts` decodes every version with OpenCV: all pass. The story and poster QR codes decode too, in all five directions (rendered inside the production image with `scripts/kit-render.ts`, since macOS ignores sharp's `fontfile`).

**Part 3, done 14 Dec 2026: the dashboard on the platform system**
- `public/css/dashboard.css` (after admin.css and platform.css) maps the dashboard's variables onto the `--mc-*` tokens: Instrument Sans, neutral chrome, platform buttons, fields, flashes, badges and tables. `adminPage` no longer injects the studio's colours (`themeStyle`); the brand mark sits beside the business name.
- **Phones:** the bottom bar has five labelled items (Agenda, Marcações, Nova, Site, Mais). «Mais» (`/admin/mais`, `src/web/admin/more.ts`) holds Tratamentos, Equipa, Fotos, Definições, Clientes, Partilhar, No telemóvel, Ver o site, the account and Sair. Before, the account and sign-out were unreachable on phones.
- **Agenda:**
  - «Hoje» (with the date under it) when showing today;
  - on phones, the day as a time-ordered list: time and duration, customer, service and who, status, Ligar, WhatsApp and Abrir buttons; past bookings faded, the next one outlined;
  - an empty day says «Sem marcações» or «Fechado» and links the next booking;
  - computers keep the column grid.
- Form groups are plain, titled by their legend.
- `ASSET_VERSION` is 19.
- `npm run shots` has new targets: `admin-booking-new`, `admin-more`, `admin-phone`, `admin-share`.

**Verification:**
- 76/76 tests (dashboard tests unchanged), typecheck clean.
- `phase6-before` and `phase6-after` screenshot sets: no overflow on any dashboard page at 9 widths.
- Reviewed by eye: agenda today and a busy day on a phone, the computer agenda, «Mais», new booking, bookings list, settings.
- Fixed after review:
  - dark text on dark link-buttons (the platform's link colour won);
  - the brand inside the phone bar;
  - the squeezed empty-day message;
  - leftover half-cards around form groups;
  - duplicate Settings links.

**Still to check after release (founder's iPhone):**
- a test booking shows as a push within 10 seconds;
- the calendar link shows bookings in iPhone Calendar;
- the poster's QR code scans.

### Phase 7: customer rescheduling (done 14 Dec 2026)

**The customer's side:**
- «Alterar dia ou hora» on the booking page (`/reserva/:ref?t=`), shown only while online cancelling is allowed (the same window, `canCustomerCancel`).
- `/reserva/:ref/alterar` (`src/web/reschedule.ts`, server-rendered, no JavaScript needed): free days as a scrolling row («seg., 14 dez.»), 21 at a time with «Mais dias» / «Dias anteriores» up to the booking horizon; the day's times; then a confirmation («Mudar de … para …?», «O que já pagou … fica nesta marcação»).
- Same person by default; «Ver horários com outra pessoa» opens anyone who does the service.

**Domain:** `rescheduleBooking` (`src/domain/reschedule.ts`):
- confirmed bookings only;
- the new time must be one the booking page would offer: `getSlots` with the new `excludeBookingId` option, so the booking doesn't block its own neighbourhood;
- one UPDATE under the exclusion constraint, also checking the old start, so a cancelled or already-moved booking isn't touched;
- the same person first; the reminder is reset;
- an audit entry `booking.moved`;
- payment and refunds untouched.

**Messages:** `notifyMoved`: the customer gets the new time (`moved`), the owner gets email and push (`owner_moved`) when the customer moved it. New strings in pt and en.

**Tests:** one integration test (77/77) covers:
- a move inside the window with a paid booking: a time overlapping its own slot offered, the confirmation text, `paid_cents` kept, no new payment, no refund, reminder reset, both messages, the audit entry;
- a time not offered refused with nothing changed;
- outside the window: no button, 409, `too_late`;
- two moves to the same time at once, exactly one succeeding;
- another business's host 404, another tenant `not_found`, a wrong token 404.

**Found while testing:** the picker only looked 21 days ahead, so a customer couldn't move a booking further out. Paging by 21 days up to `max_advance_days` was added.

**Not built (not in the plan):** the owner moving a booking from the dashboard. The domain function already takes `by: 'owner'`; a «Mudar hora» on the booking page is a small follow-up.

### Phase 8: the marketing site (done 14 Dec 2026)

**The page:** `src/web/home.ts` and `public/css/home.css`, rebuilt on `platform.css` (Fraunces for the big lines, Instrument Sans, paper, ink and petróleo, the wordmark), from top to bottom:
- **Hero:** «O seu site, com marcações, feito no telemóvel.» next to the same business as three phones (organic, editorial, minimal), the proposals the sign-up makes;
- **«Do email ao site publicado»:** the four real steps;
- **Three product rows with real captures:**
  - the editor;
  - the owner's phone agenda, with the alert, calendar and call/WhatsApp claims;
  - the customer's booking page and moving a booking, with refunds and payment kept;
- **the three live demos;**
- **«O que está incluído»** (the reminder claim still comes from config);
- **prices** from `plans.ts`;
- **five questions** (no website skills needed, no photos, home or home visits, payments, own domain);
- **the contact form**, unchanged.

**Every picture is a capture of the product:** `scripts/home-images.ts` (Playwright on the running app, the dev database for a booking link) writes `public/img/home/{proposal-organic,proposal-editorial,proposal-minimal,booking,reschedule,agenda,editor}.webp`. There are no illustrations and no figures.

**Claims checked against the code:**
- alerts for new, changed and cancelled bookings (`owner_new`, `owner_moved`, `owner_cancel`);
- the calendar link;
- moving a booking and automatic refunds inside the window;
- the story image and QR poster;
- own domains (attached by the founder);
- the reminder carrying the link. Its text now says «Para mudar a hora ou cancelar: {link}» (pt and en), because the same link now moves the booking too.

**Verification:**
- 77/77 tests, typecheck clean; `phase8-before` and `phase8-after` screenshots, no overflow at 9 widths; reviewed at 390 and 1440 px.
- Also fixed: a clock-dependent flake in the schema-2 conversion test (the «Próximas vagas» panel is now left out of its before/after page comparison).
- `ASSET_VERSION` is 20.

### Phase 9: quality pass (done 14 Dec 2026)

**Accessibility:**
- `scripts/a11y.ts` runs axe-core 4.10.2 (dev-only; WCAG 2.0, 2.1 and 2.2, A and AA) on 38 screens: the site in five directions, the three demos, three fixtures, booking, the customer's booking page and move, the platform home, every sign-up page, sign-in, 12 dashboard pages at phone width, the editor and the computer agenda. Result: no violations at any impact.
- A control page with known faults was flagged (contrast, image alt, label), so the run is real.
- Reflow: no horizontal overflow at 320 px or any of the nine widths for every `npm run shots` target.
- Every stylesheet with motion has a `prefers-reduced-motion` rule; focus styles come from `base.css` and `platform.css`.
- Not done by machine: a full keyboard-only walk of every flow, and screen-reader runs (VoiceOver). Do them on the founder's iPhone or Mac before launch.

**Performance and SEO:** Lighthouse 12 on mobile emulation, local server:

| Page | Performance | Accessibility | Best practices | SEO | LCP | CLS |
|---|---|---|---|---|---|---|
| Maré (organic, photos) | 99 | 100 | 100 | 100 | 2.0 s | 0 |
| Unhas da Rita (minimal, no photos) | 100 | 100 | 100 | 100 | 1.5 s | 0 |
| Platform home | 99 | 100 | 100 | 92, fixed after the run | 2.3 s | 0 |

The home's SEO miss was relative `hreflang` links: now absolute, with `x-default` and a canonical.

**Screenshots** (in `.playwright-mcp/shots/`):
- the full set: `phase9` (all targets, 390/768/1440, overflow at 9 widths);
- `phase9/editor-*` and `phase9/signup-*` (walk-throughs, no problems);
- before and after pairs: `phase1-before` (sites), `phase6-before` and `phase6-after` (dashboard), `phase8-before` and `phase8-after` (home).

**Also:** local demo data reseeded with `--fixtures`; CLAUDE.md, `docs/PROJECT_STATUS.md` and `docs/NEXT_STEPS.md` updated.

## Pre-launch audit (14 Dec 2026)

An independent-style review of the running app: six businesses (luxury hair salon, independent nail tech, barbershop, wellness spa, a beauty studio with 52 services, and a solo pro who accepts every default), all journeys, and customisation stress.

**Customisation stress:** `scripts/combo-check.ts` runs every direction × palette × section background (72 per site) through axe colour contrast and the overflow check, on a photo-less site and on a photo site. Result: 0 problems.

**Found and fixed:**
- A bug that blocked publishing: a massage sign-up with the default services failed (500, duplicate key in `staff_services`). Two presets shared the name «Massagem de relaxamento». Fixed in `presetServices` (unique names), the 90-minute preset renamed «… longa», and provisioning removes duplicate names. New regression test: publishing with defaults for every trade.
- The public nail demo (Esmalte) used code-drawn clip-art. It now has six real Unsplash photos (credited in `clients/CREDITS.md`). Estúdio Bela has a text-led hero.
- The luxury salon fixture (Atelier) used barbershop photos. It now has seven real hair-salon photos; team cards without photos show initials.
- Phone numbers are formatted on sites and booking pages («+351 912 345 678»).
- The dashboard's services and team lists on phones label every value; «+15» reads «+ 15 min de intervalo»; «Sim» became «Visível» or «Recebe» badges.
- «O meu site»: «Abrir o editor» at the top; «Editar» opens the visual editor; the old page form is «Título e endereço».
- Booking a long menu (3+ categories, 12+ services): a sticky row of categories to jump to.
- Minimal text-only hero on wide screens: the free times fill the right column.
- Free-time day labels are short («Quarta, 16»).
- The editor's services and team panels say where prices and people are edited, with a link; the top bar has «Versões» (history).

**Checked after:** 78/78 tests; axe on 38 screens, no serious issues; the editor and sign-up walk-throughs; 26 screenshot targets without overflow (`audit-before` and `audit-after` sets).

## Release (not done: needs the founder)

Committed locally on `main`; nothing pushed or deployed. In the release order from CLAUDE.md, with the founder's OK at each plan and apply:
1. Commit (done), then build and push the image.
2. Plan, then a targeted apply of `aws_ecs_task_definition.migrate`, then `./run-task.sh` to run migrations `015_media_focal.sql` and `016_owner_app.sql`. Both are additive; the old app keeps running on them.
3. Re-plan, check, full apply, `aws ecs wait services-stable`.
4. Once: `./run-task.sh node scripts/convert-sites.ts`. It stores every published site and draft as schema 2 (a new version; the old one stays in history). The sites render the same without it, because reading converts.
5. `make seed SEED_ARGS=--with-bookings` (the demos changed: no invented reviews; Esmalte's rosa palette).
6. Smoke test, then the founder's iPhone checks:
   - edit and publish on the phone;
   - sign-up from Instagram's in-app browser plus the emailed link;
   - a push within 10 seconds of a test booking;
   - the calendar link in iPhone Calendar;
   - the poster's QR code;
   - VoiceOver on booking.
- **No new secrets or infrastructure.** The Web Push keys are created on first use and kept encrypted in the database with `DATA_ENCRYPTION_KEY`. `ASSET_VERSION` is 20 (cache-busting is built in).

## 8. Remaining tasks

All nine phases are done. What remains is the release above and the founder's checks. Small follow-ups, not in the plan:
- the owner moving a booking from the dashboard (the domain function exists);
- a keyboard-only and VoiceOver walk;
- confirming the prices in `plans.ts` before launch.

The phase 5 design below is kept for reference.

### Phase 5 design (decided 14 Dec 2026)

The wizard in `src/web/signup.ts` keeps its server-side draft (`signup_drafts`, HttpOnly cookie `signup`) and `publishDraft`/`applyClient`. The steps and pages change; every page stays a plain form that works without JavaScript.

| URL | Page | Asks |
|---|---|---|
| `/criar/1` | «Comece pelo seu email» | Email only (+ honeypot). Creates the draft and emails a resume link. |
| `/criar/2` | «O seu negócio» | Business name, trade, town, your name, one phone (WhatsApp the same by default; another number only if unticked). |
| `/criar/3` | «Escolha um começo» | Three proposals of their own site (direction + palette), as live phone-size previews; swipe on phones, three columns on computers. Nudges «Mais calmo / Mais forte / Mais claro / Mais escuro» re-rank them. «Escolher este» saves the look. |
| `/criar/4` | «Falta pouco» (checklist) | Links to the pages below, each marked done or «por rever»; a preview link; «Publicar». |
| `/criar/servicos` | Services and prices | The preset rows, plus «Colar uma lista de preços»: a textarea parsed by `parsePriceList` (src/domain/price-list.ts) into rows that are shown to check before saving. |
| `/criar/equipa` | Team and hours | The existing team and hours form. |
| `/criar/fotos` | Photos and logo | The existing photo inputs (logo, cover, more photos); «Mudar o estilo» goes back to `/criar/3`. |
| `/criar/local` | Where you work | «Tenho um espaço» (address, postcode), «Trabalho em casa» (address not shown on the site), «Vou a casa das clientes» (no address; the site says it visits customers in <town>); Instagram. |
| `/criar/publicar` | Address and publish | The existing slug, summary, terms and DPA. |

- Steps are numeric in `signup_drafts.step`: 1 email, 2 business, 3 proposals, 4 checklist (the checklist pages need step 4). `data.checked` lists the checklist pages the person has saved (for «feito» marks). Older in-flight drafts (all expire in 7 days) still open: a draft with `business` but no look goes to step 3.
- `draft.email` is the owner's email (column exists); `business.owner_email` is kept in sync for `draftSpec`. `owner_phone` goes: the business phone is the contact.
- **Resume link** `/criar/continuar/:token` (the draft's own token, the same secret as the cookie): sets the cookie and continues. Emailed once when the draft is created, so a person who started inside Instagram's in-app browser can carry on in Safari. Rate limits: draft creation per IP, and at most 3 resume emails per address per day.
- **Proposals** (`proposals(trade, nudge)`, rule-based in `src/domain/design.ts` or `signup.ts`): the trade's direction with its first palette, then two others chosen to be far apart (different directions, one light and one dark or strong). Nudges move along two axes: calm↔strong (organic, minimal, soft ↔ editorial, dark) and light↔dark (palette lightness). Each must look good with no photos (they do: phase 3 content rules).
- Previews: `/criar/previa?tema=&cores=` renders the draft as a site; with `moldura=1` it may be framed by its own origin (`frameSameOrigin`), like the editor.
- **Where you work:** `DraftBusiness.place` = `studio | home | mobile`. Address and postcode are optional for all three. `home` keeps the address off the site. `mobile` sets `content.mobile = true`, and the hours and location section then says «Vamos a sua casa em <town>» instead of an address (new i18n key, content rule test).
- The welcome email after publishing carries a sign-in link valid 7 days (single use, purpose `magic`), so «every email link resumes or signs in».
- **Tests to rewrite:** the two sign-up integration tests (`sign-up: the platform host serves the wizard…` and `sign-up: addresses, limits…`), plus the ops assisted sign-up. Add unit tests for `parsePriceList` and `proposals`, an integration test for the resume link in a second cookie jar (the in-app browser case), and the `mobile` content rule.
- **Screens to capture:** every page at 390 and 1440 px (`npm run shots` targets on `app.localhost`), the proposals on an iPhone (WebKit) including a swipe.

## 9. How to run and verify locally

```bash
# Local Postgres (docker compose up -d db); dev DB "reservo", test DB "reservo_test".
DATABASE_URL=postgres://postgres:reservo@127.0.0.1:5432/reservo node --disable-warning=ExperimentalWarning scripts/migrate.ts
DATABASE_URL=postgres://postgres:reservo@127.0.0.1:5432/reservo node --disable-warning=ExperimentalWarning scripts/seed-demo.ts localhost --with-bookings
DATABASE_URL=postgres://postgres:reservo@127.0.0.1:5432/reservo PORT=3000 node --disable-warning=ExperimentalWarning src/server.ts
# Maré at http://localhost:3000 (dashboard /admin, demo@reservo.pt / mare-demo-2026),
# Esmalte at esmalte.localhost:3000, Navalha at navalha.localhost:3000, platform at app.localhost:3000.
npm run shots -- --label <phase>        # screenshots + overflow report
node --disable-warning=ExperimentalWarning scripts/editor-shots.ts --label <phase>   # editor walk-through, iPhone WebKit + desktop
DATABASE_URL=postgres://postgres:reservo@127.0.0.1:5432/reservo_test npm test
npm run typecheck
```

`.env` can't be read by Claude (`.claude/settings.json`), so pass environment variables explicitly. Repeated logins hit the login rate limit; in the local dev database only, clear it with `delete from rate_limits`.
