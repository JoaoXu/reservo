# Marcame: visual overhaul and AI website generation

> **Local implementation is in progress. See TASKS.md for milestone status, PROGRESS.md for implementation checkpoints and REVIEW.md for independent verification.**
> Supersedes the visual parts of `REDESIGN_PLAN.md`; its functional work (editor mechanics, sign-up drafts, alerts, calendar links, sharing kit, rescheduling, QA scripts) is kept.


## Working scope (confirmed by João on 14 Dec 2026; this section overrides the plan below where they differ)

**Rules**
- Local only. No pushes, no deploys, no AWS changes, no production data, no real transactions, **no commits**.
- No paid API calls. Never read or reveal credentials (`.env` is off limits). AI is tested against a mock provider.
- Legacy sites keep rendering exactly as today. Production activation stays off (feature flags default off).
- Use fictional fixtures only.

**What to build**
- **A library of 8 genuinely distinct themes**, not 5: modern, editorial, nocturnal, organic, precision, bold, understated, image-light. A registry entry alone does not count: each needs its own compositions. Reject cosmetic recolours, duplicated compositions, clipping and weak contrast.
- **First preview batch of three** for the owner's review: editorial salon (Éditorial), dark Porto barbershop (Noir) and high-tech studio (Future). Report a usable local review URL as soon as they render. **After that, continue with all 8 without waiting.**
- **Theme gallery** in the builder showing every theme, plus **three personalised suggestions**.
- Reusable section variations, global fonts, accessible palettes, editable text and photos, hide and reorder, **safe theme switching without data loss, and undo**.
- **OpenAI wiring** for the real authenticated builder: official SDK, Responses API, server-only `OPENAI_API_KEY`, configurable `gpt-6.3-astra`, behind a default-off flag. Three distinct editable drafts through structured output mapped to supported sections, PT-PT copy, tenant-owned assets only. Strict validation, edits scoped to the selected section, stale writes rejected, booking and payment facts protected, never auto-publish. Bounded cost, rate limits, timeouts, safe fallback, no sensitive logs.

**Tests required**
- The same fixture rendered in all 8 themes.
- A round-trip theme switch and an undo that preserve content, service references and photos.
- Mobile and desktop comparison captures.
- Mock AI integration, tenant isolation, build (type check) and UI checks.

**Theme names and status**

| Direction | Theme (code name) | Status |
|---|---|---|
| editorial | Éditorial (`editorial`) | markup written, styles in progress |
| nocturnal | Noir (`noir`) | markup written, styles in progress |
| bold | Future (`future`) | markup written, styles in progress |
| modern | Studio (`studio`) | planned |
| organic | Aura (`aura`) | planned |
| precision | Linha (`linha`) | planned |
| understated | Sereno (`sereno`) | planned |
| image-light | Tipo (`tipo`) | planned |

## Progress: implemented vs planned (keep current)

**Checkpoint: 14 Dec 2026, afternoon.** Everything below is local and uncommitted. Server: `DATABASE_URL=postgres://postgres:reservo@127.0.0.1:5432/reservo PORT=3000 node --watch src/server.ts`. Reseed: `node scripts/seed-demo.ts localhost --with-bookings --fixtures`. Checks: `node scripts/theme-qa.ts --label <x>` (customer checks and screenshots), `npm test` (80 tests), `npm run typecheck`.

**Implemented**
- **Model:** `src/domain/colour.ts` (OKLCH, `accessibleAccent`); `src/domain/families.ts` (registry: families, palettes with ten roles, font pairs, variants; `tokensFor`, `familyTheme`, `tokenProblems`); schema 3 in `checkSite`; `switchFamily` in `src/domain/site-edit.ts` (keeps content, remaps variants).
- **Rendering:** `src/web/families/{shared,index,noir,editorial,future}.ts`, `public/css/families/{core,noir,editorial,future}.css`, `public/js/site.js`; the family shell in `sitePage` (`src/web/layout.ts`). Booking, legal and error pages inherit the family's colours and type.
- **Three themes built and checked on a phone and a computer:** Éditorial, Noir, Future. Review sites: `casa-lume.localhost:3000`, `ferro.localhost:3000`, `estudio-onze.localhost:3000`; any business in any theme with `?_fam=<family>` (local only).
- **Phone rules in every theme:** one booking action on screen at a time (the fixed button appears only when no booking button of the page is in view), WhatsApp as a quiet link, language switch and menu in the header, team without portraits set in type, galleries that fill for any photo count.
- **Client files:** `site.family`, `site.look.{scheme,fontPair,density,accent}`, `site.focal` (photo framing). Fixtures `casa-lume`, `ferro`, `estudio-onze` (`scripts/make-fixtures.py`).
- **Booking (all sites, old and new designs):** a fresh entry opens on the first day with free times (`/api/days?next=1`); an empty day keeps the chosen date and offers «Ver o primeiro dia livre»; a failed request shows «Tentar novamente» instead of "no times"; every availability answer is numbered and dropped if the service, person or date changed meanwhile. Tests: `first free day…` and `booking page: late or failed availability answers…` (Playwright, 9 scenarios).
- **QA:** `scripts/theme-qa.ts` checks, per theme, on a phone in PT and EN: no overflow, name and town, one booking action, language switch, price and duration on services, booking opens with the service chosen on a day with times, back returns.

**Next, in order**
1. The other five themes, each with its own markup and stylesheet: Studio (modern), Aura (organic), Linha (precision), Sereno (understated), Tipo (image-light). Add them to `FAMILIES`, `scripts/theme-qa.ts` and `scripts/shots.ts`.
2. Migration `017`: `draft_revisions` (one undo and redo history for the draft) and `ai_jobs`. `saveDraft` takes the revision it was based on and refuses stale writes.
3. Editor: theme gallery with three personalised suggestions, switch theme without losing content, undo and redo, per-family variants, palette and font choices, brand colour.
4. OpenAI behind `AI_SITE_GENERATION_ENABLED` (off by default): `config.ai`, the official `openai` package, `src/ai/*` (provider and fake, strict schemas, prompts, validation, job runner, three drafts, scoped edits), endpoints, editor panel, mock tests, cross-business test.
5. Tests: one fixture across all eight themes; switch there and back and undo, keeping content, service references and photos; phone and computer comparison captures.
6. Final report: files, tests, preview links, production steps still to do.

**Known, not yet done**
- New sign-ups still start on the older designs; the sign-up preview and the editor do not offer families yet.
- The schema-2 conversion test failed once in four runs (a time-dependent comparison that predates this work).

## Context

You reviewed the generated websites and found them below the standard you can sell: ugly templates, unattractive colours, generic layouts. I looked again at full-page screenshots with that in mind, and you are right. This plan replaces the visual layer of the business websites and of Marcame itself, and adds real AI generation and AI editing (OpenAI, `gpt-6.3-astra`). It keeps what works underneath: bookings, payments, refunds, sign-up drafts, the editor's save and publish mechanics, alerts, calendar links, the sharing kit.

Nothing is implemented until you approve. After approval I stop again at phase 4, with three prototype websites for you to judge, before building the rest.

## 1. Honest critique of the current designs

From full-page screenshots of Atelier, Navalha, Esmalte, Maré, Bela and Rita at 390 and 1440 px:

- **Every site is the same page.** Bar with links, headline on the left, a list of services with a «Marcar» button on every row, small team tiles, a paragraph, a small gallery, an hours table, a thin footer. The five "directions" only change fonts, colours and corner radius.
- **The identity ends at the first screen.** Navalha is dark for one screen, then becomes a beige document. Atelier has one strong image, then lists.
- **Photography is small and boxed.** No full-bleed images, no art-directed crops. Galleries are thin strips; Atelier's gallery leaves a large empty hole. Team members without photos are black squares with initials.
- **Colours are tinted pastels.** Sage, blush and peach backgrounds with muted mauve or terracotta accents. They read as a 2019 template. The dark style is brick, black and gold: the cliché you asked to avoid.
- **Typography is timid.** Headlines top out around 60 px on a 1440 px screen; body text is 15–16 px; light weights look thin. There is no display moment anywhere.
- **Components are generic.** Pill buttons, pill chips and hairline cards everywhere. The «Próximas vagas» widget dominates the hero and looks like a form, not a brand.
- **On phones the first screen is a list UI**: text, two stacked buttons and a table of times, before any image.
- **Marcame's own home** is cream paper with a serif headline and teal accent. It looks like a tasteful blog, not a technology product, and the product screenshots are small.

## 2. Root causes

1. **One shared markup with CSS skins.** I designed it that way to keep one renderer. A skin cannot change composition, so five styles can never feel like five brands.
2. **A four-colour palette model** (ink, paper, accent, soft) with tints mixed from them. It can only produce tinted pastels and has no surface hierarchy.
3. **Photos treated as optional decoration**, never as the layout's driver.
4. **A conservative type scale and one centred column** for every section.
5. **Quality was checked for correctness** (contrast, overflow, accessibility), not for desirability. Those checks passed while the result stayed mediocre.
6. **Starter copy is rule-based** («Unhas cuidadas em Braga»), so every site also sounds the same.

## 3. Marcame's own identity

Near-black, precise, quiet, with one vivid colour that always means "AI".

- **Surfaces:** `#09090B` base, `#111113` and `#18181B` raised, hairline borders at 8–12% white. Text `#FAFAFA` and `#A1A1AA`.
- **Accent:** an electric blue near `#456BFF`, tuned in OKLCH. It is reserved for AI moments (the prompt field, «Criar com IA», generation progress) and focus rings. Ordinary primary buttons are white on black.
- **Light:** one soft white spotlight behind the main product visual. No coloured blobs, no glass, no rainbow gradients.
- **Type:** Geist only (open licence, variable, good Portuguese support), large and tight for headlines.
- **Shape and motion:** 6–10 px corners, hairlines instead of shadows, pills only for status tags; 150–250 ms transitions on transform and opacity, off under reduced motion.
- **The mark:** the tick stays, redrawn sharper. It doubles as the generation progress mark.
- **Themes:** one token set, two themes. Marketing, sign-up and the editor are dark. The dashboard follows the owner's system setting (light by default), because it is used in bright salons.

## 4. Five website families

Each family has its own markup, not a skin: its own navigation, hero, service list, gallery, section transitions and footer.

| Family | For | Type | Navigation | Hero | Services | Gallery and footer |
|---|---|---|---|---|---|---|
| **Studio** | modern salons, premium independents | Geist, very large and tight | wordmark left, «Marcar» right, full-screen menu | full-bleed photo with the heading anchored bottom-left; with no photos, the name fills the screen | strict typographic index on a 12-column grid, category as a sticky side label | full-bleed frames alternating wide and tall; oversized wordmark cropped by the page edge |
| **Éditorial** | premium hair, beauty brands | Instrument Serif with Instrument Sans | masthead: centred wordmark between thin rules | tall portrait offset to one side, the serif headline overlapping its edge | a contents page: two columns, italic category titles, prices aligned right | a magazine spread (one large, two small, captions); footer set like a colophon |
| **Noir** | barbershops, grooming | Space Grotesk with Inter | transparent over the hero, solid on scroll, «Marcar» always visible | full-screen darkened photo; today's free times as a strip along its bottom edge | rows on near-black, price in the accent, a line highlight on hover | horizontal film strip; hours and address in a fine-bordered grid |
| **Aura** | spas, massage, wellness | Cormorant Garamond with Manrope | quiet bar | two overlapping natural photos beside calm text | treatments as short paragraphs: description first, then time and price | relaxed two-column with generous gaps; centred footer with a booking line |
| **Future** | nail studios, aesthetic clinics | Sora with Inter | square-cornered grid navigation | huge geometric headline, hard-edged image frame with an accent block offset behind it | squared tiles with category tabs and strong hover states | strict square grid with zoom on hover; full-width accent band |

- Every family has a typography-led composition for businesses with no photos, and adapts to one photo, portrait-only photos, one or fifty services, one or many people, and long Portuguese names.
- Booking pages inherit the family's colours and type but keep one predictable interaction pattern.
- Motion per family (image scale on hover, timed reveals, menu transitions) uses CSS and one small script, never blocks booking, and is off under reduced motion.

## 5. Colour and typography systems

- **Ten colour roles per palette** instead of four: background, second background, raised surface, text, secondary text, muted text, accent, text on accent, border, focus. Hover and pressed states are derived in OKLCH.
- **About six curated palettes per family** (around 30 in total), light and dark where the family supports both. Working names: Porcelana, Grafite, Mineral (Studio); Papel, Bordéus, Tinta (Éditorial); Carvão, Meia-noite, Brasa (Noir); Sal, Floresta, Argila (Aura); Cobalto, Sinal (Future). Final values are tuned on screenshots in phases 2 and 3.
- **Custom brand colour:** the owner picks one colour; the server derives the accent, its text colour and states in OKLCH (small conversion code, no dependency, unit-tested). If the colour cannot meet contrast on the palette's background, it keeps the hue, adjusts lightness and says so.
- **Every palette, preset or derived, must pass WCAG AA** for body text, buttons and text over photos (photos get a measured scrim). The existing `scripts/combo-check.ts` is extended to every family, palette and variant.
- **Font pairs are fixed per family** (two or three each), so bad combinations cannot be chosen. All are open-licence, self-hosted, subset to Latin and Latin Extended. A site loads only its own pair.

## 6. Rendering architecture

- **Site schema 3:** `{ schema: 3, design: { family, palette, accent, fontPair, density, nav }, pages: [...] }`.
- **Section types and their content fields stay shared** (hero, services, team, about, gallery, FAQ, visit, CTA…), so content survives a change of family. **Variants become per family**: each family declares its own hero compositions, service presentations and gallery layouts.
- **One module per family** under `src/web/families/` with its markup, plus `public/css/families/<family>.css`. Shared helpers cover images (sizes, focal point, aspect ratio), booking links, facts about the business (photo count and orientation, service count, staff count) and SEO.
- **Dispatch:** `renderPage` and `sitePage` stay the only entry points and send schema-3 sites to the family module. Older sites keep going through today's `src/web/sections.ts` and `public/css/site/*`, frozen.
- **Full scope per family:** all 13 section types (including history, reviews, FAQ, text with image, announcement and video), plus the page shell that also wraps booking, moving a booking, legal and error pages.
- **No silent downgrade:** today `checkSite` rewrites every document as schema 2 and drops sections with unknown variants. Schema 3 gets its own validator (`checkSiteV3`); an unknown variant falls back to the family's default instead of removing the section.
- **Compiler-enforced migration:** `SiteConfig` becomes a two-shape type, so the type checker lists every place that assumes a direction (share image, sharing kit, sign-up preview, editor panels, ops, scripts, client files). The places that read the four colours directly go through one `brandOf(tenant)` helper.
- **Images:** the existing pipeline (sharp, WebP at three sizes, dominant colour, focal points) stays; families add per-slot aspect ratios and `sizes`, so crops are art-directed and stable.
- **Stock imagery for owners without photos:** a small curated set of atmosphere images (materials, light, tools), never shown as the business's own work and never placed in galleries. It comes from Pexels only: its licence lists "a template you sell" as an allowed use, while Unsplash's is unclear about bundling photos inside a product. The demo businesses, which are our own sites, can use both, credited in `clients/CREDITS.md`.

## 7. OpenAI integration

Verified on OpenAI's documentation on 14 Dec 2026: `gpt-6.3-astra` exists (released 11 Dec), works with the Responses API, Structured Outputs (`text.format` with a strict JSON Schema) and image input.

- **Code:** a new `src/ai/` module. `provider.ts` wraps the official `openai` SDK behind one small interface (a fourth runtime dependency, as you asked; version 7, Apache-2.0, no dependencies of its own, Node 22), with a mock provider for tests and for running without a key.
- **Calls:** Responses API, strict schema, `store: false`, an output token cap, a timeout, at most one retry on rate limit or server error, and one repair attempt on invalid output.
- **Generation is one call**: shared content written once, plus three compact design configurations. Three independent calls would cost three times more for the same quality.
- **Asynchronous jobs.** The load balancer cuts requests at 60 seconds, and generation may take longer. A new `ai_jobs` table holds each job; the request returns at once and the page polls the job's real stage every 2 seconds: «A analisar o seu negócio», «A preparar os conteúdos», «A criar o seu design», «A finalizar o website». Stages come from the model's actual stream, with no fake percentages.
- **Its own runner, not the existing cron jobs.** Those hold a database transaction for the whole job on a pool of five connections, which a 60-second AI call would starve. The AI runner claims a job with a short lock, calls OpenAI outside any transaction, renews a lease while it works, and saves the result only if the job is still current. One job runs at a time per server (memory is 512 MB). A double submit returns the existing job, a cancelled job's late result is discarded, and a restart or deploy puts an interrupted job back in the queue.
- **Immediate preview:** within about two seconds the owner sees a rule-based preview in the new families. The AI result replaces it when ready. If AI fails, is disabled or has no key, that preview is the result and manual creation continues.
- **Inputs:** business name, trade, town, services, description, optional prompt, pasted text, logo and chosen photos. Photos go as the 400 px copies the server already stores (no metadata), at low detail, under aliases such as `img1`; the real file names never leave. Bookings, payments and customer data are never sent.
- **Untrusted content:** owner text and images go in clearly marked data blocks. The instructions state that nothing inside them can change the rules.
- **Server-side validation of every result:** allowed ids and combinations, required sections, booking section intact, text lengths, image ids owned by that business, contrast, valid links, and no prices or claims that are not in confirmed data.
- **What AI can never change:** prices, durations, availability, staff, payments, deposits, refunds, permissions, domains. Services read from a pasted list or photo become a proposed import the owner confirms, through the existing «Ler a lista» confirmation screen.
- **Chat editing** in the editor returns a list of small operations applied to the draft only. Simple requests never regenerate the site. Whole-site restyles open as a before and after the owner keeps or discards.
- **One undo and redo history for the draft**, covering manual and AI edits (a new `draft_revisions` table). It replaces today's per-section undo, which would skip AI changes. Each AI turn is one step. Every save carries the revision it was based on, so a response computed against an older draft is refused and offered again instead of overwriting newer edits.
- **Controls:** signed-in owner or sign-up draft only; per-draft, per-business and per-IP limits; request size and image limits; a global daily budget that switches AI off gracefully; a feature flag.
- **Metrics per call:** model, tokens in and out, duration, estimated cost, outcome, failure category, retries. Prompts, images and keys are never logged.
- **Published sites never call OpenAI.** Results are stored as ordinary site configuration.
- **Home page demo:** pre-generated real results for fictional businesses, replayed interactively. No anonymous AI endpoint.

### The journeys this serves

- **Creating a site** is one dark, simple screen: «Crie o website do seu negócio com IA.», a prompt field («Descreva o seu negócio e o estilo que procura…»), three short fields (name, what you do, town), optional logo, photos and pasted price list, a few style choices, then «Criar website com IA». «Continuar sem IA» is always there. The email is asked when the owner presses the button, so the draft can be saved and resumed.
- **Three proposals** arrive on the owner's real data, differing in family, composition and type. The owner can compare them, open each full screen, switch between phone and computer, regenerate one, ask for another direction, or carry on by hand. Everything is a draft until they publish.
- **Photos:** orientation, size and dominant colours are computed on our server. The model judges suitability, picks the hero image and suggests focal points.
- **Chat editing** works in European Portuguese and English. With a section selected, a request changes only that section.
- **The editor** becomes a design studio: top bar (status, undo, redo, device, preview, publish), a collapsible left rail (AI, pages, sections, design, content, settings), the live site as the canvas, and settings that appear for what is selected. Sections reorder by dragging (buttons remain for keyboards), headings and paragraphs edit in place, changes save by themselves. It stays fully usable with AI off.
- **The home page** opens with the prompt field and a large replay of a real generation, then a gallery of generated sites, the booking and management views, how it works, the existing prices, questions and a closing call to action. No invented testimonials or numbers.

## 8. Structured schemas

Generation output (closed lists come from the family registry):

```ts
{
  content: {                       // written once, shared by the three proposals
    headline, intro, about, cta,   // each { pt, en | null }
    seo: { title, description }
  },
  proposals: [ /* exactly 3, different families or compositions */ {
    family, palette, accent | null, fontPair, density, nav,
    sections: [{ type, variant, imageIds: string[], focal: { x, y } | null }],
    why: string                    // one line shown to the owner
  }],
  serviceImport: null | [{ name, durationMin | null, priceEur | null, category | null }],
  notes: string[]                  // what it could not do, shown to the owner
}
```

Editing output:

```ts
{ reply: string, declined: string | null, ops: Op[] }
Op = changeFamily | changePalette | setAccent | changeFontPair | updateSpacing | changeNav
   | changeSectionVariant { sectionId, variant }
   | reorderSection { sectionId, afterId | null }
   | addSection { type, variant, afterId } | removeSection { sectionId }
   | updateText { sectionId, field, locale, value }
   | replaceImage { sectionId, field, imageId } | setFocal { imageId, x, y }
```

## 9. Estimated API costs

Official prices per million tokens: `gpt-6.3-astra` $8 input, $0.40 cached input, $40 output; `gpt-6.2-sol` $2, $0.10, $10; `gpt-6.1-terra` $1, $0.05, $5. Token counts below are my estimates until measured in phase 7.

| Action | Model | Estimated tokens | Estimated cost |
|---|---|---|---|
| Generate three proposals (with up to 7 images) | Astra | about 8,500 in, 4,000–6,000 out including reasoning | $0.20–0.30 |
| Regenerate one proposal | Astra | about 7,000 in, 1,500–2,500 out | $0.08–0.12 |
| One chat edit | Sol | about 5,500 in, 300–900 out | $0.01–0.02 |
| A new business, typical (1 generation, 2 regenerations, 25 edits) | | | about $0.80, once |

- **Edits default to Sol**, a quarter of Astra's price. In phase 8 I measure whether Terra holds quality for simple operations.
- **The real exposure is sign-ups that never pay**, since generation happens before publishing. Limits per draft and per IP, plus the daily budget, bound it. 500 generating drafts a month is about $125–150.
- **Reasoning is billed as output.** Generation runs at low or medium reasoning effort (I measure both), under a cap of 12,000 output tokens, which bounds the worst case at about $0.55 per generation.
- **Fast mode doubles the price** and is off.

## 10. Environment configuration

| Variable | Purpose | Default |
|---|---|---|
| `OPENAI_API_KEY` | secret; Secrets Manager `reservo/OPENAI_API_KEY`, set from your terminal | none: AI is off without it |
| `OPENAI_SITE_GENERATION_MODEL` | generation model | `gpt-6.3-astra` |
| `OPENAI_SITE_EDIT_MODEL` | chat editing model | `gpt-6.2-sol` |
| `OPENAI_BASE_URL` | lets you switch to EU processing later | OpenAI default |
| `AI_SITE_GENERATION_ENABLED` | feature flag | `false` in production until you turn it on |
| `AI_DAILY_BUDGET_USD` | global daily cap | 20 |
| `AI_LIMITS` | generations and edits per draft, business and IP per day | 3 generations and 6 regenerations per draft; 5 generations and 60 edits per business |
| `AI_TIMEOUT_MS`, `AI_PRICES` | request timeout; price table for cost estimates | 90000; the official prices above |

Local development and all tests run without a key.

## 11. Backward compatibility

One fact changes this section: **production still runs the code from before the first redesign.** The five directions, the new editor and the new sign-up exist only in local commits. There are no paying businesses; the live sites are the three demos and your own test studios.

- **Existing sites are not migrated.** They keep rendering through the current code, frozen: it gets no further design work.
- **Old designs are render-only.** To edit, an owner first picks a new design («Ver o meu site nos novos designs»). That builds a draft from the same content; the live site changes only when they publish, and the old version stays in the history. This avoids maintaining two editors.
- **New sign-ups** start on the new families.
- **The demos** (Maré, Navalha, Esmalte) and review fixtures are rebuilt on the new families with cohesive photography.
- **Safe rollout:** the first release can read schema-3 sites but writes none until a flag is turned on, so a rollback can never downgrade a new-design site. Migrations are additive.
- **One release, later.** Nothing ships until you approve the five families (end of phase 5). Then one release carries the functional work already built (rescheduling, alerts, calendar links, sharing kit) with the new designs on and AI off. AI is switched on after phase 8.
- The frozen code is deleted only when you say so.

## 12. Phases

| # | Phase | Ends with |
|---|---|---|
| 1 | Audit (done for this plan) and reference study: live inspection of Linear, Vercel, Framer, Stripe, Raycast and strong salon sites | written notes in `AI_REDESIGN_PLAN.md` |
| 2 | Visual direction, platform tokens, palette engine (ten roles, OKLCH), fonts | palette sheets and type specimens as screenshots |
| 3 | Three prototypes in the real renderer: Éditorial (hair salon, Lisbon), Noir (barbershop, Porto), Aura (spa, Cascais), with sourced, credited, cohesive photography | full pages at 390 and 1440 px |
| 4 | **Stop: your approval of the prototypes** | your yes, or another round |
| 5 | Studio and Future, all variants, edge cases, booking pages in each family | **a side-by-side comparison of all five for your review** |
| 6 | Schema 3 validation, AI job table, limits, metrics, mock provider | tests |
| 7 | Real generation and the AI-first sign-up | mocked tests, then a small real run with your key |
| 8 | AI chat editing with undo and redo | tests on the 16 scenarios in your brief |
| 9 | Editor rebuilt as a design studio: dark chrome, AI panel, drag to reorder, direct text editing, autosave, history, phone editing | walk-through screenshots |
| 10 | Marcame home page, built from the generated sites | screenshots at 7 widths |
| 11 | Dashboard and booking on the new platform tokens | screenshots |
| 12 | Visual QA at 320 to 1920 px, AI tests, performance, accessibility, regression | results in `AI_REDESIGN_PLAN.md` |

`AI_REDESIGN_PLAN.md` in the repository carries the vision, decisions, progress and results throughout.

## Decisions I made that you can change

- **Prototypes first:** Éditorial, Noir and Aura, because they differ most from each other.
- **Edit model:** Sol by default, not Astra.
- **Dashboard light by default**, editor and marketing dark.
- **Photo analysis is on, with a clear notice and a switch** to create without sending photos.
- **Release timing:** one release after you approve the five families, not the current work now.
- **AI is included in every plan** with fair-use limits, not sold as an add-on.

## What I need from you

1. **An OpenAI API key**, created by you and never pasted into the chat. For the real test in phase 7 you start the local server from your own terminal with the key set, because I can't read `.env`.
2. **OpenAI's data processing agreement accepted** on your account. By default the API does not train on your data and keeps abuse logs for up to 30 days. EU processing exists but needs a request to OpenAI's sales team and costs 10% more; I'd launch on the default and apply.
3. **A new version of the DPA and terms** naming OpenAI as a sub-processor. I draft it; owners accept it through the existing notice.
4. **Approval at release time** of one Terraform change (the new secret and variables). I show the plan first, as always.

## Verification

- **Design:** Playwright screenshots of the six fictional businesses at 320, 390, 430, 768, 1024, 1440 and 1920 px, full page and first screen, reviewed by eye against your questions (would someone pay for this, does it look art-directed, is booking obvious). Saved under `.playwright-mcp/shots/`, outside production assets.
- **Guardrails:** `combo-check` over every family, palette and variant; axe on every screen; Lighthouse on phone.
- **AI:** automated tests with the mock provider for every scenario in section 20 of your brief (missing key, timeout, invalid output, refusal, duplicate and concurrent requests, injection text in pasted content, price confirmation, AI off). Then a small real run with fictional data, reported separately from mocked results.
- **Regression:** the existing 78 tests, type check, and the editor, sign-up and accessibility walk-throughs.

## Critical files

- **New:** `src/web/families/*`, `public/css/families/*`, `src/domain/colour.ts`, `src/ai/*`, `migrations/017_*` (`ai_jobs`, `draft_revisions`), `AI_REDESIGN_PLAN.md`.
- **Changed:** `src/domain/design.ts`, `sections.ts`, `sites.ts` (`checkSiteV3`, revisions in `saveDraft`, the `convertToSchema2` guard), `site-edit.ts`, `tenants.ts`; `src/web/layout.ts`, `site.ts`, `booking.ts`, `og-image.ts`; `src/web/signup.ts`, `src/domain/signup.ts`; `src/web/admin/editor.ts`, `public/js/editor*.js`; `src/web/home.ts`; `public/css/platform.css`, `dashboard.css`; `src/config.ts`; `clients/*`.
- **Reused as they are:** draft, publish and history (`src/domain/sites.ts`), the editor's frame protocol, the media pipeline and focal points, sign-up drafts and resume links, `parsePriceList` and its confirmation screen, rate limits, the QA scripts.
