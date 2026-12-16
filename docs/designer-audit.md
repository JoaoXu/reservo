# Website and editor audit · 16 December 2026

## Evidence and implementation brief

Seven Chromium viewports per family (375, 390, 430, 768, 1024, 1440, 1920) showed no page overflow. The desktop editor exposes a section list and guidance. The phone loads the preview and collapsed editing sheet. Touch emulation exposed inline editing chips obscuring the headline, an issue missed by simply narrowing a desktop window. Preserve all ten compositions. Casa Lume's contrast between Editorial, Aura and Noir genuinely communicates variety.

[Beauty Bar Lisbon](https://www.beautybarlisbon.com/) uses strong identity and repeated links to external Fresha booking. [Cut & Shout](https://cutandshout.pt/) pairs pricing with stylist and visit information. Keep Marca-me's integrated booking flow, direct service selection and existing CTAs. Prioritize reliable contact details over decoration.

- P0. With a saved street, postal code and map link, enabling home visits leaked the details in all ten layouts and JSON-LD. Redact structured address fields for home visits and private addresses, including in previews, and explain visibility to the owner.
- P1. Atelier do Cabelo and Estúdio Bela displayed a street with no map action. Preserve explicit HTTPS links. Generate a [Google Maps URL](https://developers.google.com/maps/documentation/urls/get-started) only from a usable public address when no link exists. Deduplicate city and postal code. No API key, automatic requests or scripts.
- P1. A pasted Instagram profile URL produced a repeated host in every layout. Normalize handles and valid Instagram profile links, exclude unrelated websites from social links and metadata.
- P1. At iPhone 13 width a touch-only edit chip covers the end of the Editorial title. Place chips where they will not obscure editable text. Keep the preview representative and inline editing accessible.
- P1. On a phone the Style sheet only shows colours initially. Add direct access to template recommendations beside the current template, without reordering preference controls or affecting preview state.
- P1. On the 52-service test salon only Studio, Forma and Future currently index categories. Add accessible local category jumps to the remaining seven families on long menus only. Retain the current layouts on short menus.

## Results

Implemented the six items above. The seven new category indexes require 12 services and three named categories. Keep the existing directions link when supplied. Visitors contact Google only when following the map link. Defer embedded maps and review widgets. A directions link meets the immediate need without an API account, recurring costs, review moderation or third-party code.

A separate P1 surfaced in the publish test. A returning visitor could see an earlier public address for 60 seconds after the owner published a privacy change. Revalidate generated HTML on navigation, retaining private no-store on previews and existing asset caching. This adds a server request on repeat visits. Multi-instance tenant cache propagation was not tested.

### Independent checks on disposable local fixtures

- Inspected before and after Chromium captures of all ten layouts at the seven widths above, plus the Casa Lume editor and dashboard. Hair, barber, nails, beauty and massage examples included photo-free pages. No horizontal page overflow detected. Long-name stress was a separate run at 375px.
- Checked the first service link and return path in Portuguese mobile and English desktop across ten layouts. All 20 opened the intended service. Automated axe checks found no WCAG A/AA violations on those generated-page samples. This does not certify accessibility or test appointment completion.
- Clicked through the final category of a 52-service, six-category menu in ten layouts at 375, 768 and 1440px. Verified fragment and position. Before the change seven layouts required scrolling through the full list.
- Repeated the privacy reproduction with an active synthetic tenant, long name, private street, saved map and pasted Instagram URL at 375px. All ten layouts retained business JSON-LD and omitted hidden address data and map links. The profile URL resolved to the normalized Instagram path. Owner-entered prose and photos still need review for personal information.
- Ran scripts/editor-shots.ts before and after with Chromium desktop and tablet and WebKit phone. Checked edit chips, inline text and Escape, media framing, style and mobile sheet. On an emulated touch-enabled iPhone 13 at 390px, the chip cleared the title and Ver temas brought recommendations into view without discarding the unsaved palette.
- Saved and reloaded a business draft on the emulated phone. The previous public profile remained unchanged. Confirmed publication and checked that reopening the same URL immediately in the same browser session showed the new profile and removed the map when home visits were selected. Also verified public-address map fallback. For regression checks repeat without bypassing browser cache.
- 13 tests passed in test/site-contact.test.ts and test/category-index.test.ts. Typecheck and git diff --check passed. No external provider calls, live edits or deployments for these checks.

The matrix samples existing fixtures. It does not cover every crop, poor-quality upload, large team, palette combination, device or generated AI response. No performance field metrics were collected in this workstream.
