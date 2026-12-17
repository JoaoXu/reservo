# Marca-me product review, 16 December 2026

> Historical assessment. The plan tiers, branding and release checklist below predate later changes. See [current work](../TASKS.md), [plan definitions](../src/domain/plans.ts) and [release evidence](../REVIEW.md).

## Decision and baseline

Focus on a salon's first completed booking. A visitor should be able to see the site, try a booking and understand the total cost before entering an email. Keep the existing price and team-based plan selection. Portuguese first, equivalent English copy, no new vendors.

I inspected the public homepage and Maré, then ran the local product with seeded businesses and real browser flows. Chromium at 390px showed most of the first screen taken up by a brief form. At 1440px the first design cut off the booking action, the three demo sites were below three long features, and pricing lacked a nearby signup action. Instructions described an older template picker. Two different actions said “Publicar o meu site”. The mobile wizard hid its stage labels. The booking entry, agenda and in-context editor were already usable. Preserve them while testing practical workflows.

## Implementation and acceptance

- **P0** Protect private locations, tenant boundaries, payment and invoice correctness. No fiscal generation for salon bookings. Give owners a manual way to associate an external fiscal document with eligible bookings. No assumption that a payment receipt is a fiscal invoice. Provide durable proof of access checks and handle corrections without losing history.
- **P1** Use the live product as the sales demonstration. Keep the dark intro and warm salon imagery. Show the real Noir booking example first, with three switchable designs. A primary start action should work with no copywriting, an optional description should retain its existing handoff, and a quiet second action should reach bookable demo businesses. Provide a clear visual break into a warm light page, generous typography and a small set of real product views. Focus on appointments, team availability and easy website maintenance. No decorative badges or invented testimonials. Include trial, monthly team brackets, Stripe costs, optional deposits and domain setup. Bring signup next to pricing. Ensure working navigation and focus without JS.
- **P1** Match onboarding to the current picker. Expose meaningful mobile step labels, distinguish review from final publish and avoid sticky controls obstructing legal consent. Preserve existing drafts, optional photos, photos back navigation, editor customization and all publishing controls.
- **P1** Audit appointment selection and management on phone and desktop and test real overlap, cancellations and returning clients. Exercise distinctive site styles with synthetic and difficult content. Improve evidence-backed failures in booking and editing. Verify published and private-state separation.
- **P2** Prefer explicit directions links over embedded maps. Reconsider automated review import and managed fiscal connectors after demand and compliance verification.
- **Rejected** Five-star-only social proof, decorative animation dependencies, changes to plan economics or promises, and publishing a customer location without consent.

Inspect PT and EN, light and dark states where applicable, keyboard and reduced motion. Compare 375, 390, 430, 768, 1024, 1440 and 1920 widths. Check programme tests, accessibility, links, screenshots, actual workflow results and operational risks separately. Do not equate render coverage with functional verification.

## Positioning and references

For the first 50–100 businesses, sell one outcome. Someone who discovers a salon on Instagram can see the work, choose a service and book a real gap in the team's day. The salon keeps its own identity, domain and invoicing process.

| Reference | What to keep in mind |
| --- | --- |
| [Beauty Bar Lisbon](https://www.beautybarlisbon.com/) | Recognisable salon personality, service categories and location. The external Fresha handoff illustrates the value of keeping booking on the salon site. |
| [Fresha](https://www.fresha.com/pt/for-business) and [Booksy](https://biz.booksy.com/pt-pt) | Strong audience targeting and booking discovery. Marketplace breadth would distract from our simpler offer. Never imply built-in customer acquisition. |
| [Treatwell Portugal](https://www.treatwell.pt/partners/precos/) | Separating marketplace and payment charges helps buyers compare costs. Put Stripe fees beside our own prices. |
| [SimplyBook.me](https://simplybook.me/pt/) and [Wix](https://www.wix.com/scheduling-software) | Multiple channels and extensive customisation are useful later. Start customers with an actual business site, with an easy route to a first appointment. |
| [Squarespace Scheduling](https://www.squarespace.com/scheduling) and [Framer](https://www.framer.com/) | Show the product and its result early. Avoid asking a salon owner to design from scratch. |

These are qualitative comparisons of public sites. No competitor checkout, private console, device benchmark or conversion-rate claims. Keep Solo €19, Equipa €39 and Salão €59 monthly. Price by people receiving bookings. Retain the 30-day trial, disclose availability of paid checkout, processor fees and applicable tax. Test conversion with actual prospects before considering plan changes.

## Location and reviews

**P1 delivered.** Preserve the owner's valid destination. Otherwise [Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started) can open a search from a sufficiently complete public address without a key or background request. Suppress the location for private studios and home visits. Confirm directions by hand for ambiguous addresses.

**P2.** [Embed](https://developers.google.com/maps/documentation/embed/usage-and-billing) has no usage charge but needs a billing-enabled project and key. Static Maps has a 10,000 monthly free cap then $2 per thousand at the first paid tier. Both add vendor and privacy work. Assess actual third-party data flows, notices and prior consent for nonessential tracking before loading anything, per [CNPD guidance](https://www.cnpd.pt/media/x2zdus50/nota-informativa-cnpd_cookies_20210625.pdf). Prefer a user-initiated link to the full Google listing.

**P3.** [Google pricing](https://developers.google.com/maps/billing-and-pricing/pricing) lists Place Details Enterprise for ratings at $20 per thousand and Enterprise + Atmosphere for reviews at $25 per thousand after 1,000 free monthly requests each. A hypothetical 100 salons × 100 views × one review request, no other use, would cost about $225 monthly before tax. Recheck EEA terms and prices before adoption. [Place Details](https://developers.google.com/maps/documentation/places/web-service/place-details) offers up to five reviews. Respect [Google attribution, author links and storage limits](https://developers.google.com/maps/documentation/places/web-service/policies). Do not build a permanent cache. Business Profile requires [approved access and an established verified profile](https://developers.google.com/my-business/content/prereqs), [authorisation per verified location](https://developers.google.com/my-business/reference/rest/v4/accounts.locations.reviews/list) and [policy review](https://developers.google.com/my-business/content/policies). This would add onboarding and support costs.

**Rejected.** Five-star-only display is a poor proxy for genuine sentiment. [Google](https://support.google.com/contributionpolicy/answer/7400114?hl=en) bars selectively seeking positive reviews. Display is a separate issue. [EU unfair practices guidance](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A52021XC1229%2805%29) flags misleading suppression of negative feedback. Do not present curated results as representative. No new API was activated.

## Verification and release gates

The previous site had a good booking engine and distinctive designs but put copywriting ahead of showing the product. The homepage now leads with a real example and a direct signup action. People can switch styles without JavaScript and try fictional businesses. All demos carry a visible notice and noindex. The platform sitemap is new. The trial, fee explanation and separate review and publication actions are explicit.

- Local TypeScript, Docker ARM64, 148 automated tests with no skips on a disposable database, npm production audit with no findings, and git diff checks passed. No separate lint target. The original axe script timed out at the old style picker. The updated script verified 70 expected screens without serious or critical findings. Automated scans cannot establish screen-reader usability.
- Chromium baseline and revised screenshots at all seven specified widths. Tested 19 distinct local links, all three switches, disclosure controls, optional text with markup, language switching, consent validation, slug selection and actual local publication at 375, 390, 768 and 1440px, including WebKit and English. Twenty additional signup screenshots per pass included team, uploads and review. Tested the offline demo export. No new paid API, analytics or animation package.
- One cold local Chromium sample at 390px showed homepage LCP 244 ms, zero CLS, 341 KiB of resources and no scripts. A design switch took 48 ms in event timing. Maré LCP was 168 ms and CLS below 0.001 after stabilising the demo font, down from 0.071. Resource size is worth watching on slow connections. These are lab samples, not field Core Web Vitals or an INP assessment.
- Detailed evidence and limits are in [booking](booking-audit.md), [designer](designer-audit.md) and [salon invoicing](salon-invoicing.md). Live customer data, paid AI responses, actual notification delivery, physical devices, real card charges and fiscal issuance were excluded. The tests use fixtures for external services. No measured improvement in conversion is claimed.
- Roll out migration 026 first. Roll back to fa907b1 with the new table retained if required. Leave billing and fiscal flags alone. Paid launch still requires verified issuer identity and consistent fiscal address across controlled legal records, isolated final receipt and linked credit with fiscal identifiers, refund and retry reconciliation, and a separate billing activation decision. No private address belongs in this report.

## Production verification

Release a78fa2d applied 026 successfully on 16 December. ECS reached steady state. The production homepage rendered at 375, 390, 430, 768, 1024, 1440 and 1920px. Verified both languages, the style controls and examples anchor. All six demo entry points served the notice and noindex without fictional business structured data. Checked signup, login, terms, sitemap, robots, health and demo owner login entry. No HTTP or page errors in the browser run. No authenticated customer interactions on production. Billing disabled, checkout paused and InvoiceXpress off verified from the deployed task definition.

Final visual review found the first price could imply a definite VAT surcharge while the tax mode is unset. Follow-up copy qualifies it in PT and EN. No tax setting, charge or pricing change. This follow-up has no migration.
