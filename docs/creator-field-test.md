# Website creator field test · 16 December 2026

**Suitable for a guided pilot. Below the premium self-service target.** The previous defaults understated the business, allowed unreviewed rates and repeatedly hid uploaded photographs. The improved version produces a useful mobile website with little input. A professional salon still needs to verify the offer, provide credible information and usually add real photographs. Do not equate a working reservation with readiness for paid sales. [Homepage assessment](homepage-refinement.md) covers the related marketing work.

|First publication and workflow measures|Before|After|
|---|---:|---:|
|Weighted mean|6.52|7.51|
|Median|6.50|7.63|
|Best · Ferro & Navalha|7.25|8.05|
|Lowest · Beatriz Beauty, same category|5.70|6.55|
|Minimal · Espaço Bem-Estar|6.55|7.55|
|Desktop mean|6.55|7.50|
|Phone mean|6.70|7.65|
|Booking mean|7.90|8.30|
|Creator mean|6.88|7.83|
|Distinct families available / selected by default|10 / 5|10 / 5|
|Covers visible after simple save|0 of 8|8 of 8|
|Mobile booking lifecycles completed|10 of 10|10 of 10 plus 3 independent checks|

The 8.5 average, 8 floor, 8.5 editor and 9 booking targets remain open. The lowest case exposed a real industry gap. [Separate home studio retest](/Users/joaoxu/.codex/visualizations/2026/12/14/01a2752a-765e-78f1-8e9a-978226fe65cf/creator/corrected/corrected-8/A/390-full.jpg) using the new category and a single service fixed the mismatch. It is excluded from the paired score. No special-case logic was added for this business. The three fresh businesses averaged **7.85**, a promising small check that cannot establish a population-wide result.

## Evidence and method

[Open the local visual comparison](/Users/joaoxu/.codex/visualizations/2026/12/14/01a2752a-765e-78f1-8e9a-978226fe65cf/creator/index.html). [Reference sites and assessment](creator-benchmark.md). Scores are independent design judgments, not sales forecasts. We tested on a disposable Postgres database with Chromium, no email worker, payment capture or paid AI. We used the browser to enter business data, choose the first suggested design and publish. We did not insert configurations. The production version and data stayed untouched. Local files with the evidence are outside the Docker context.

1. **A** is the first publication, exactly what a rushed owner can get with only the required fields and, for nine cases, a short description. The initial result deliberately shows the proposed menu, one person and no photos because the wizard lets the owner go straight from design to publishing. This measures a floor, not the result of a complete onboarding consultation. The later team sizes below are targets for the expanded test. The new acknowledgement was checked only for these fictitious scenarios.
2. **B** follows team setup, one headline edit and one upload through the visual editor where appropriate. We used the same eight existing repo photographs on both passes. Beatriz and Espaço had none. B tests what the save button actually does. Adding 50 services is a separate scale exercise outside the five-minute edit.
3. **C** explicitly selects a photo composition and a coordinated palette through the editor. It is an achievable curated result, not a claim to have optimised every available setting. The matched C palettes in order are Marfim, Brasa, Pétala, Duna, Floresta, Névoa, Linho, Veludo, Tinta and Mineral. Some deliberately challenge the reference direction. A, B and C share the same business within a pass. No code branches on a test business.
4. Captures include eight requested widths plus 574px at A. Full pages, section crops and the editor are available at 390 and 1440 across the three stages. Booking is a separate 390px mobile task. Business, stage, viewport and section are independently selectable. The gallery uses actual screenshots with no compositing into invented devices. Teams, opening hours, editorial options and booking states can change page length. Times shown are synthetic availability.
5. The rubric was fixed on the baseline. Each score vector follows the requested order. First impression, overall design, typography, colour, spacing, imagery, identity, copy, mobile, booking, trust, conversion and accessibility/performance. Weights are 10, 15, 5, 5, 10, 5, 10, 5, 10, 10, 5, 5 and 5 percent. Overall is the dot product divided by 100. Desktop is a separate visual judgment. Phone uses the mobile component. Only untouched defaults count towards the target. An 8 needs a commercially attractive result, a 9 needs agency quality. Good mechanics cannot compensate for a wrong offer.

## What the system actually does

The trade seeds opening times, durations, prices, one named professional and a proposed design. Family ranking sees service count, team size, trade and available images. Before the checklist it sees a solo operator with no portfolio for practically everyone. The free text is customer-facing copy in its language, not a design brief that magically rethemes the site. The preview uses the same site generation path as publishing but omits real availability. The public site gets live services and time slots. The editor can then alter colours, fonts, media, content, layout, visibility and ordering, with a separate draft and published state. Existing saved styles take precedence.

Three independent template sweeps compared the same hair, nails and massage input across all ten families. Editorial has a newspaper masthead, hairlines and an oversized serif. Noir pairs dark condensed hierarchy with a shop stripe. Aura is symmetrical, illustrated and soft. Sereno uses a quiet column and landscape motif. Studio and Future both use bold sans type but Future is much larger and more graphic. Linha has the strongest directory layout. Tipo uses a restrained centred display. Muse uses a colour block that comes into its own with portfolio photography. Forma gives prices nearly equal importance to the introduction. Gallery crops and menu treatments genuinely differ. Navigation, contact information and the booking interaction keep useful common patterns. Without photos the three bold sans options and the two quiet centred themes converge. Ten is sufficient. Adding more would not fix the poor assumption that all hair clients want the same visual identity.

## Decisions and acceptance criteria

Each change below has no incremental provider charge. Effort and risk are relative for one engineer.

|Priority and evidence|Cause and decision|Customer and business impact|Effort / risk and verification|
|---|---|---|---|
|P0 · All ten exposed the owner email|One address served both login and public contact. Split the fields and keep the login private. Also stop assuming the phone has WhatsApp.|Protect personal information and avoid sending customers to the wrong inbox.|Medium / medium. Public opt-in survives a draft, notifications still use the owner, privacy page offers a phone fallback.|
|P0 · All ten could offer unreviewed rates and opening times|The optional checklist was skippable. Require acknowledgement of outstanding proposals and show the actual schedule, durations, prices and links back.|Reduce incorrect bookings and refund disputes.|Medium / medium. A direct or stale submit must fail. Reviewed owners avoid redundant checks.|
|P1 · All eight uploaded covers remained invisible in B|Text-only layout persisted after an upload. Make selecting a new photo switch the layout in the same undo step.|Owners see a useful result without finding a hidden layout setting. Fewer support requests.|Medium / medium. Verify public image, undo and intentional text override across families.|
|P1 · All ten families clipped unbroken text|Grid minimums followed the unbroken string. Allow natural emergency wrapping.|Protect mobile copy and CTAs from pasted links and long words.|Small / low. Repeat the same malformed inputs at 320, 390 and 1440.|
|P1 · Beatriz was assigned waxing|Nearest available category was misleading. Give lashes and brows a dedicated starting menu and confirm suggestions.|Prevent an unrelated offer and abandonment.|Small / low. Verify independent eye studio. Do not silently reclassify the matched eighth business.|
|P1 · 57-service salon scrolled thousands of pixels with reduced motion|The booking stylesheet forced animation. Honour the system preference here and in the editor frame.|Comfortable category jumps and more accessible editing.|Small / low. Check computed behaviour and actual arrival.|
|P1 · The preview hid the phone layout, ignored colour choice when comparing families and omitted upcoming times without explanation|Give desktop users phone comparison, keep explicitly selected colours and explain when slots appear.|More predictable design decisions before signup completion.|Small / low. Confirm 390px viewport, manual palette carryover and full preview.|
|P1 · Generic first impression on all ten|A trade and city replaced the actual name in the most prominent text. Use an editable category and location line, brand headline and initials where the name would repeat, keep the About placeholder hidden. Disable entrance animations inside design previews.|Faster comparisons and more recognisable sites without new assets.|Medium / medium. Existing headings and logos survive. Verify all ten templates with no photo.|
|P2 · Sparse content and large menus|Offer guided real portfolio and service uploads, encourage a location note or parking information. Investigate service search for large catalogues.|Help visitors decide without adding extra decisions for everyone.|Medium / medium. Validate with observed salon users and booking completion time first.|
|P3 · Social proof, maps and upsells|Keep directions links, hours, galleries, FAQ, Instagram and optional WhatsApp. Defer embedded maps, review APIs, gift cards and staff portfolios.|Avoid third-party requests, privacy and maintenance costs until demand is clear.|High / high. Reassess consent, attribution, costs and measurable demand before adoption.|
|Rejected · More templates, universal paid generation and invented claims|There are already ten compositions. Use deterministic inputs, optional AI for assisted copy and explicit control.|Fast, predictable, no per-site fee or invented evidence.|No build. Revisit only if verified examples beat these defaults consistently.|


## Matched ranking and fresh checks

Desktop and phone columns show before → after. Team counts refer to the expanded tests, with 15 used instead of 12 for the scale case. The first ten rows are ranked by after score. Additional checks follow in creation order.

|Business · town|Trade · people|Theme|Before|After|Gain|Desktop|Phone|Assessment and next action|
|---|---|---|---:|---:|---:|---|---|---|
|Ferro & Navalha · Porto|Barber · 4|Noir|7.25|8.05|0.80|7.5 → 8|8 → 8|Best default. Direct booking, high contrast and compact availability work as at Fellow Barber. Stripe motif feels familiar. Replace the loud orange experiment with softer copper, and add each barber’s work. Publish A after price review. Trust yes.|
|Maison Lumière · Chiado, Lisboa|Hair · 6|Editorial|6.20|7.78|1.58|6 → 7.5|6 → 8|The serif, real name and short availability grid suit a boutique. Small typography and large gaps on desktop still lose impact beside W Hair. Add the owner’s portfolio and real team before promoting. Publish B. Trust with location.|
|Clínica Aurora · Braga|Facials · 5|Forma|7.10|7.75|0.65|7.5 → 8|7 → 7.5|Readable menu with prices beside the hero is stronger than most defaults. There is too much space above the first mobile headline. No practitioner detail like Heyday. Add staff introductions and a relevant real image. Publish after verification. Trust conditional.|
|Cabeleireiro da Ana · Amadora|Hair · 2|Editorial|6.40|7.73|1.32|6 → 7.5|6 → 8|The visible local name and practical slots work without an expensive shoot. Delicate serif and strong editorial spacing are a little formal. A friendly team photo would help as at Cut & Shout. Publish A with the actual team. Trust yes.|
|Studio Inês · Coimbra|Nails · 1|Aura|7.00|7.70|0.70|7 → 7.5|7 → 7.5|Warm palette and balanced type suit a solo artist. The flower is generic and the manicure falls below the first fold in B. Townhouse shows the finish sooner. Lead with a real gallery. Publish B. Trust with examples.|
|Espaço Bem-Estar · Faro|Massage · 1|Sereno|6.55|7.55|1.00|6.5 → 7.5|7 → 8|Minimal input still yields location, price, duration and a clear appointment route. The generic wave and proposed treatment list cannot establish expertise. A personal introduction like WellZen would help. Publish after menu verification. Trust conditional.|
|Sereno Spa · Cascais|Spa · 8|Sereno|6.50|7.43|0.92|6.5 → 7.5|7 → 7.5|Calm pacing and good legibility. The landscape cannot convey the quality of the rooms like CitySpa. Package information and actual imagery still matter. Publish C with accurate treatments. Trust conditional.|
|Lotus Thai Massage · Lisboa|Massage · 3|Sereno|6.50|7.38|0.88|6.5 → 7.5|7 → 7.5|The mood improves dramatically with a deep background and photography. A repeats the spa layout. The supplied 30-minute option does not exist in the proposed menu. Match durations and rates before sharing, following Squeeze’s clarity. Hold. Trust conditional.|
|Studio Central Hair & Beauty · Parque das Nações, Lisboa|Hair · 15|Editorial|5.95|7.20|1.25|6 → 7|6 → 7.5|The name wraps better, and category jumps work on the 57-service version. The first hair-only menu undersells the offer. The 15-person list needs roles and photographs. Consider Linha and service search like a directory. Compare Beauty Bar. Hold A. Trust after configuration.|
|Beatriz Beauty · Setúbal|Eyes · 1|Forma|5.70|6.55|0.85|6 → 7|6 → 7|Privacy is feasible but the matched waxing selection is wrong for lashes. The brief and service catalogue contradict each other. Use the new lashes preset as in the separate retest and explain private arrival instructions, as clearly as WellZen. Hold A. Trust only after correction.|
|Olhar da Rita · Évora|Brows · 1|Forma|—|7.83|—|8|8|Fresh validation. Correct eyebrow and lash menu, visible prices and an independent identity. Forma has excess headroom on mobile. Show a genuine result photo as at Heyday. Publish after review. Trust yes.|
|Dobra · Viseu|Barber · 2|Noir|—|8.05|—|8|8|Fresh validation. Short name, bold treatment, compact slot selection. A local shop image helps distinguish it from the other Noir result. Compare Schorem. Publish after review. Trust yes.|
|Água & Sal · Funchal|Nails · 1|Aura|—|7.68|—|7.5|7.5|Fresh validation. Diacritics and ampersand survive. The large flower and generic introduction do less than a finished manicure at Sundays. Choose a close crop. Publish B. Trust with portfolio.|

## Individual ratings in rubric order

Each vector reads impression / design / type / colour / spacing / imagery / identity / copy / phone / booking / trust / conversion / accessibility and performance. Rounding occurs only after weighting.

|Business|Before|After|
|---|---|---|
|Maison Lumière|6 · 6 · 6 · 7 · 6 · 5 · 5 · 6 · 6 · 8 · 6 · 6 · 8|8 · 7.5 · 7 · 8 · 7.5 · 6 · 8 · 8 · 8 · 8.5 · 7 · 8 · 9|
|Ferro & Navalha|7 · 7 · 8 · 8 · 7 · 6 · 6 · 7 · 8 · 8 · 7 · 8 · 8|8 · 8 · 8 · 8 · 8 · 7 · 8 · 8 · 8 · 8.5 · 8 · 8 · 9|
|Studio Inês|7 · 7 · 7 · 7 · 7 · 6 · 6 · 7 · 7 · 8 · 7 · 7 · 8|8 · 7.5 · 8 · 8 · 7 · 6 · 8 · 8 · 7.5 · 8.5 · 7 · 7.5 · 9|
|Sereno Spa|6 · 6 · 7 · 7 · 7 · 6 · 5 · 6 · 7 · 8 · 6 · 6 · 8|7 · 7 · 8 · 7.5 · 8 · 6 · 7 · 7 · 7.5 · 8.5 · 7 · 7 · 9|
|Lotus Thai Massage|6 · 6 · 7 · 7 · 7 · 6 · 5 · 6 · 7 · 8 · 6 · 6 · 8|7 · 7 · 8 · 7.5 · 8 · 6 · 7 · 6 · 7.5 · 8.5 · 7 · 7 · 9|
|Clínica Aurora|7 · 7 · 8 · 8 · 7 · 6 · 6 · 7 · 7 · 8 · 7 · 7 · 8|8 · 7.5 · 8 · 8 · 7 · 6 · 8 · 8 · 7.5 · 8.5 · 7.5 · 8 · 9|
|Cabeleireiro da Ana|6 · 6 · 6 · 7 · 6 · 5 · 6 · 7 · 6 · 8 · 6 · 7 · 8|7.5 · 7.5 · 7 · 8 · 7.5 · 6 · 8 · 7.5 · 8 · 8.5 · 7.5 · 8 · 9|
|Beatriz Beauty|5 · 6 · 7 · 7 · 6 · 5 · 4 · 4 · 6 · 7 · 4 · 5 · 8|6 · 7 · 8 · 8 · 7 · 5 · 6 · 4 · 7 · 7 · 5 · 5 · 9|
|Studio Central Hair & Beauty|5 · 6 · 6 · 7 · 5 · 5 · 5 · 5 · 6 · 8 · 6 · 6 · 8|7 · 7 · 7 · 8 · 7 · 6 · 7 · 6 · 7.5 · 8 · 7 · 7 · 9|
|Espaço Bem-Estar|6 · 6 · 7 · 7 · 7 · 6 · 5 · 6 · 7 · 8 · 6 · 7 · 8|7 · 7 · 8 · 8 · 8 · 6 · 7 · 7 · 8 · 8.5 · 7 · 8 · 9|
|Olhar da Rita|—|8 · 7.5 · 8 · 8 · 7 · 6 · 8 · 8 · 8 · 8.5 · 8 · 8 · 9|
|Dobra|—|8 · 8 · 8 · 8 · 8 · 7 · 8 · 8 · 8 · 8.5 · 8 · 8 · 9|
|Água & Sal|—|8 · 7.5 · 8 · 8 · 7 · 6 · 8 · 7.5 · 7.5 · 8.5 · 7 · 7.5 · 9|

## Creator experience

For an owner who has never built a site, the most confusing moment was the difference between selecting a photo, saving it, choosing a section layout and publishing. The fix removes one hidden decision. The overview now shows the actual proposed data. The extra confirmation adds a step but exposing wrong hours or a private address costs much more. No owner must select fonts, colours or a template manually. Phone editing still puts too much of the preview behind panels. The difference between picking a colour, saving the draft and publishing remains easy to miss. GlossGenius makes an example feel within reach. Squarespace sets a stronger photography standard. Marca-me has an advantage when a local owner primarily wants a simple service menu and a working appointment link.

Five stages. Six required data entries including the trade and email, plus a generated or chosen slug. The shortest route uses five forward actions and a trade selection, two legal checks and now a conditional third review check. The harness filled the suggested slug field with an isolated identifier. Initial local publish timings ranged from roughly 1.55 to 2.07 seconds, and first previews from 0.31 to 0.68 seconds. After medians were 1.67 and 0.35 seconds. B ran in roughly 1.5–2.7 seconds per owner and C in 1.5–2.3 seconds after the editor loaded. These are scripted times with waits and parallel jobs. They exclude reading, choosing images and preparing staff records. They demonstrate short action paths, not a five-minute human guarantee. No external UX study was conducted.

|Task|Before|After|
|---|---:|---:|
|Onboarding simplicity|8|8|
|Time to useful preview|9|9|
|Instructions|7|8|
|Business data collection|6|8|
|Template choice|7|7.5|
|Automatic design|6|7.5|
|Preview accuracy|6|8|
|Colour controls|7|8|
|Typography|7.5|7.5|
|Image upload and cropping|5|8|
|Logo handling|7|7|
|Content editing|7|8|
|Section editing|7|7.5|
|Ordering|7|7|
|Service management|7|7.5|
|Team management|7|7|
|Mobile editing|6.5|7|
|Desktop editing|7|8|
|Undo and recovery|8|8.5|
|Saving and persistence|7|8.5|
|Preview|7|8.5|
|Publication|5|8|
|Error handling|7|8|
|Overall ease|7|8|

## Verification and release limits

- All 23 primary local journeys reached publication. The matched ten repeated the first design selection and original descriptions. The validation trio was created after the primary design changes. The last preview-only, logo reset and navigation refinements were then checked separately. The baseline booking run preceded team expansion except at Studio Central. The repeat ran with expanded teams. Staff screens therefore differ, and these are task-completion checks, not matched time trials. The 23 phone bookings exercised service, explicit staff when available, later date and time, synthetic contact details, venue payment, confirmation and reload, a changed appointment, cancellation dismissal and completion, reload and return to the booking entry. Two initial attempts reached the local request limit and passed on repeat. The limit was left enabled. Tests used local interfaces and isolated rate windows. The large salon had 57 services across eight categories, 15 staff, long labels and descriptions and different shifts. Its menu still requires substantial scrolling. The time jump now respects reduced motion.
- Tested empty media and missing bios, a single service, low-resolution, tall, wide and square uploads, wide, transparent, circular and white-backed synthetic logos, short and long names, punctuation, accents and an unbroken 190-character sequence. Initial clipping disappeared across the ten families. A tiny source still looks soft. White, black and near-background accents were previewed through the editor. On ivory, white was adjusted to #8c8c8c and matching ivory to #8e8c88. English desktop and Portuguese WebKit phone wizard runs covered every theme, palette and preview return, service removal, undo, validation, team hours, photos and publication form. The third-party model was off for these browser runs. The isolated test suite covers mocked generation. No external messages were delivered.
- The one-service follow-up used a synthetic home address. Neither the street nor postcode nor login appeared in the Portuguese or English home HTML, booking page or privacy page. The privacy page falls back to the public telephone. Owners who want direct email replies should supply a public inbox. Sites published previously keep their contact details until the owner edits them. No existing site was rewritten.
- Across the ten matched C results, 20 public page and viewport checks per round returned zero axe WCAG A/AA findings. No horizontal overflow or broken images in the recorded A/B/C viewport metrics. Median local LCP 116 → 114 ms, median resource transfer 119,612 → 120,520 bytes, observed early layout shift 0 in both samples. No claim of field performance or full accessibility certification. The separate 71-screen audit found no failed screens or serious/critical violations. No hardware screen reader, physical device, real refund, live payment, deposit, fiscal document or live mail delivery was exercised. The payment and subscription settings are unchanged.
- The original mobile sample is a Chromium viewport. WebKit exercised the wizard and marketing flow separately. The three validation businesses used small teams, new names, body copy, two different photos, palettes and service mixes from presets. They did not all use custom menus or test every possible schedule, and no statistical claim is warranted. The single-service retest and menu scaling were separate checks. No home or business performance measurements are production field data.

## Repeating the evaluation

QA-01 updated the signup tests on 17 December 2026. Each of the three scripts starts its own loopback server on an ephemeral port. The shared helper uses `signup-inbox.ts` to take the real six-digit code from simulated delivery in memory. It runs one fixture at a time to avoid mixing codes. Never use production, a shared database or provider credentials.

Use a fresh disposable local PostgreSQL database with the project migrations for each run. Install dependencies and Playwright Chromium first. From the project root, set `QA_DATABASE_URL` to the disposable local connection and run in a clean environment. This example publishes two synthetic businesses and opens their dashboards.

```sh
export TAG="trial$$" OUT="$(mktemp -d)"
env -i HOME="$HOME" PATH="$PATH" DATABASE_URL="${QA_DATABASE_URL:?}" node scripts/migrate.ts
env -i HOME="$HOME" PATH="$PATH" DATABASE_URL="$QA_DATABASE_URL" \
  PLATFORM_DOMAIN=localhost MEDIA_DIR="$OUT/media" LOG_LEVEL=error \
  INLINE_WORKER=false SITE_FAMILIES_ENABLED=true AI_SITE_GENERATION_ENABLED=false \
  QA_LANG=pt TAG="$TAG" OUT="$OUT" node scripts/creator-onboard-qa.mjs 1 11
```

Use a new private output directory and unused lowercase tag for each run. Repeat with `QA_LANG=en` for English UI. The synthetic business copy stays in Portuguese.

- Onboard accepts IDs 1–10 at 1440px and 11–13 at 390px. ID 1 also tests the phone preview. Outputs include screenshots and timings. These include the verification step and cannot be compared directly with the earlier timings.
- Substitute `scripts/creator-themes-qa.mjs 1 3 10` to check the full registry at 1440 and 390px.
- Substitute `scripts/creator-stress-qa.mjs 1 2 3 4` to check photos, long names, overflow at 320, 390 and 1440px and a single remaining service. The first fixture visits all themes, the others their first suggestion.

Optional downstream scripts still need a separate local app at port 3423 with the **same disposable database and media directory** as the onboard run. Keep the original TAG and OUT. Use the same IDs for creator-capture-qa.mjs with STAGE=A, then B after creator-edit-qa.mjs and C after creator-polish-qa.mjs. Run creator-scale-qa.mjs with the full tenant slug, count and trade after A for teams. Omit count and trade for the separate 15-person menu stress. Use creator-booking-qa.mjs with full slugs and creator-audit-qa.mjs with numeric IDs. Run in separate rate windows.

Only onboard writes authenticated storage under `/tmp/mm-auth/<synthetic-slug>/auth.json`. Keep it private and outside the gallery. Remove those test sessions and drop only the disposable database when done.

## Recommendation

Start with guided creation for a handful of real owners after release approval and commercial checks. Watch whether they understand where the photos go, check their prices and publish without help. Next prioritise feedback on real content, small service catalogues and a less obstructive phone editor. Keep the optional AI path off the critical path. Verify paid checkout and invoicing separately before marketing paid availability.

For the multi-person home studio pilot, set `QA_TEAM_HOME=1` on both the onboarding and booking runs. Use a disposable local database, an isolated media directory and the log-only providers above. Start the server against that same database with the worker off and pass its local `PORT` to `scripts/creator-booking-qa.mjs` with the published fixture slugs. Fixtures 1 and 11 cover desktop and phone signup. The 390px booking check selects the added employee, checks the synthetic address is absent before booking and present on confirmation, then verifies the selection after a move. The test cancels the booking. Remove the private test storage state when done.
