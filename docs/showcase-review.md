# Marca-me showcase review

## Design direction

Keep the black Casa Lume opening, warm paper, green controls and editorial heading. The old page asks someone to compare three small images, then read two separate phone screens and mentally connect them. The story should follow a single decision at a time. Compare a business, try a time, see what the team sees, explore editing, understand price and start. Use interaction for explanation. Keep real sites bookable and the calendar illustration explicitly fictional.

## Reference observations

Inspected the public pages in Chromium at 1440 and 390 CSS pixels. A second desktop pass exercised menus, selectors, scrolling, video or feature panels and FAQs where available. No account creation or external form submissions. Some consent banners obscured parts of mobile pages. These are visual observations, not comparative conversion statistics.

| Reference | Relevant observation and decision |
| --- | --- |
| [GlossGenius](https://glossgenius.com/) | Their calendar is the first visual proof of the proposition. Give the visitor a usable appointment immediately after the example sites. |
| [GlossGenius builder](https://glossgenius.com/custom-website-builder) | Different salon websites read as distinct brands at large scale. Feature one at a time with its own imagery, opening and booking action. |
| [Squarespace Scheduling](https://www.squarespace.com/scheduling) | Strong tonal continuity between the hero and the scheduling interface. Give every colour change a purpose and keep type restrained. |
| [Framer](https://www.framer.com/) and [its website builder](https://www.framer.com/solutions/website-builder/) | High contrast makes interface details stand out. The moving product is much more useful than animated text. Use purposeful selection feedback and support reduced motion. |
| [Boulevard](https://www.joinblvd.com/) | Industry navigation ties each feature to the operator. Adapt the service, headline and booking journey to each trade. No borrowed credibility badges. |
| [Fresha](https://www.fresha.com/for-business) | The team schedule conveys business value better than a long feature list. Keep the calendar readable on small screens. |
| [Glowy](https://glowy.pt/) | Local language, visible team pricing and practical objections suit a Portuguese small business. Avoid manufacturing promotions, usage counters or reviews. |

## Guardrails

All three examples must use the same schema 3 renderer available to owners, including the booking experience. Do not reseed existing demos or touch unrelated businesses. Preserve historical links. Keep prices and trial disclosures. Site styles should change with the business. The page around them should remain recognisably Marca-me.

## Implementation and repeatable checks

- The real creator's Muse, Sereno and Noir designs are applied by scripts/demo-styles.ts using the same switchFamily function as the editor. Esmalte uses Instrument and Bordeaux with the tortoiseshell manicure. Maré uses a forest palette with a narrow layout. Navalha uses a tighter sans with an edge-to-edge haircut photograph. Prior versions stay in the dashboard history. The old custom hostname remains attached.
- On a fresh disposable local database with SITE_FAMILIES_ENABLED=true, run the usual seed with --fixtures --with-bookings. The CLI styles the three after seeding. Never reseed an existing demo to change its look. To update existing demos, run node scripts/style-demos.ts for a transaction that rolls back, inspect the report and use --apply once. Repeating the operation should show no changes. Photo framing and the primary hostname are separate from restorable content.
- Run scripts/home-images.ts --showcase against local demo data only to refresh the real full-size and mobile captures. Preview booking times illustrate the capture date. Live availability is shown after opening the example. The offline standalone HTML exporter retains its old layout for compatibility.
- The homepage uses native controls with reduced-motion support. Try all 3 Casa Lume options, switch businesses, open each website and booking flow, change the time and confirm the green slot moves in the first staff column. Switch between Style and Content. Expand plan details and FAQs. Check the email capture and all header links. The editor views show real screens without editing any business.
- Local runs covered 375, 390, 430, 768, 1024, 1440 and 1920 CSS pixels in Chromium plus 390 in WebKit. All three demo bookings opened and progressed through the first selection. No real appointment was submitted. Compared 12 trade/layout combinations and 8 additional nail treatments of the same photograph. Replaced the first orange trial with burgundy and the older desktop crop with captures of the actual mobile editor. One serious contrast finding on the Noir footer was fixed. The repeat audit passed 71 screens.

The first production dry run found Esmalte was still using an older photo library. For this case use scripts/style-demos.ts --refresh-pages, inspect the rolled-back plan and run with --refresh-pages --apply to import the missing bundled demo photos and replace only the example pages. This also removes the old placeholder reviews from public view. Existing contacts, account access, staff, services and bookings stay. This operation never deletes older photos. Database updates are transactional. An interrupted storage upload may leave content-addressed demo objects, reused on retry.

Final QA caught a cross-document dissolve overlaying the previous page onto booking even with reduced motion requested. Removed the navigation transition. Confirmed clean booking entry for all three in Chromium at 390 and 1440. The suite including the legacy gallery repair passed 154 tests.
