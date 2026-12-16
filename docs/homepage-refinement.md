# Marca-me homepage · 16 December 2026

**8.5/10 for visual polish.** The product made a good impression before the work, especially the first headline, real website imagery and calendar. The original lost momentum as soon as the visitor started scrolling. At 1280px the copy was only 20px from the edge and the examples took 1244px of height. Phone visitors had to scroll past the sample site to discover that it could change. Visitors who reached prices or the FAQ lost the header.

[Before and after, three palette studies and recordings](/Users/joaoxu/.codex/visualizations/2026/12/14/01a2752a-765e-78f1-8e9a-978226fe65cf/marketing/index.html) · [Phone tour](/Users/joaoxu/.codex/visualizations/2026/12/14/01a2752a-765e-78f1-8e9a-978226fe65cf/marketing/after/phone.mp4) · [Desktop tour](/Users/joaoxu/.codex/visualizations/2026/12/14/01a2752a-765e-78f1-8e9a-978226fe65cf/marketing/after/tour.mp4) · [Eight reference sites and interactions](marketing-benchmark.md). Captures are local to the review machine, outside the build. They use fictional businesses and the local app.

## Ratings

Scores are UX judgments out of ten on the same local setup. Nine means the interaction or design holds up alongside the strongest references. Conversion remains an estimate until real customers use it.

| Category | Original | Revised | Basis |
|---|---:|---:|---|
| First impression | 8 | 8.5 | Better alignment of the first preview and message |
| Navigation | 6 | 8.5 | Persistent CTA, reachable section links, native phone menu |
| Motion | 6 | 8 | Short transitions between related states, no automatic changes |
| Spacing | 6.5 | 8.5 | Larger desktop margins, shorter demonstrations |
| Palette | 8 | 8.5 | The green in the editor is introduced in the opening |
| Typography | 8 | 8 | Retained the editorial pairing and comfortable reading size |
| Hierarchy | 7.5 | 8.5 | Phone layout exposes the template selector before the image |
| Brand identity | 8 | 8.5 | Dark product showcase, ivory policy and pricing information |
| Product presentation | 8 | 8.5 | More compact, still uses real captured states |
| Mobile | 7 | 8 | Better access to actions, sections still lengthy |
| Accessibility | 8 | 8.5 | Escape, focus return, reduced motion and keyboard support |
| Perceived performance | 8.5 | 8.5 | No delayed headline, small extra navigation code |
| Conversion potential | 7.5 | 8 | Lower friction reaching signup or comparing examples |
| Visual polish | 7.5 | 8.5 | More consistent spacing and feedback throughout |

## Decisions and implementation

1. **Keep the first message and remove navigation friction.** Claude Code Opus 5.5 implemented a fixed-height sticky header. After 48px of scrolling the dark surface becomes inset. The links stay still. The panel remains visible in both directions. Its opaque #121215 surface with a #34343b keyline avoids losing contrast over photographs. The phone menu closes on selection, Escape, outside taps, tabbing away and desktop resize. Without scripts it remains a native disclosure and scrolls away on mobile. Sign-in and signup remain visible.
2. **Rebalance the page.** A 1240px measure and fluid 5.25vw gutter give 17px at 320, 20px at 390, 40px at 768 and 67px at 1280. The main section spacing ranges from 52px to 92px. The demonstration browser now has a viewport-sensitive image height. At 1280 × 920 the examples take 976px, down 268px. The editor frame has a 1100px maximum. At 390 × 844 the examples went from 1206 to 1076px. The full businesses remain accessible through their links. The 14px preview corners and restrained dark shadow separate each product from the page.
3. **Choose a palette using rendered components.** We compared full-page studies at 1440 and 390. Cool charcoal #10171e with #f3f8fa and #00585b suited the calendar but felt clinical next to the salon imagery. Espresso #241c17 with #faf0de and #454929 gave the whole site a single salon’s identity. The editorial base #09090b, ivory #f7f3ea and forest #072b29 to #0d4642 best accommodated three different brands. A static #1a302c wash now ties the hero to the editor. Fraunces and Instrument Sans stay. All palette changes are scoped to marketing.
4. **Use motion for choices.** The 160ms control feedback, 260ms disclosure and calendar response, 380ms preview transition and 460ms business colour transition respect reduced motion. The reveal travels 5px with a controlled ease out. There is no waiting for a headline. We retained the calendar's already clear appointment confirmation. Automatic rotation, decorative parallax, a second device over the hero, simulated colour controls in the screenshot and scroll-triggered text reveals would compete with the demonstrations. The optional introduction stays closed beside signup because it passes through to the creator and costs no required field.

## Verification and limits

- Chromium captured opening and full-page layouts at 320, 375, 390, 430, 768, 1024, 1280, 1440, 1920 and 2560px. All fitted the viewport. No capture request or page errors. Additional navigation checks at 359, 360, 601, 720, 759, 760 and 960px covered breakpoints. Tested restored scroll positions, outside clicks, families disabled at four sizes and WebKit phone and desktop scrolling. Verified the sample sites, their booking links, signup, sign-in, terms and data processing pages returned 200 locally.
- Tested the template, business, calendar and editor radios, pricing details, FAQ, empty contact submission, language switch, section anchors, keyboard skip, Escape and focus return, intro transfer and signup links. Used Chromium PT at 390/1440, EN at 768, WebKit EN at 390 and Chromium EN without JavaScript at 320. Empty contact submissions returned the expected 422 with two field errors. No real contact messages were sent. No unexpected console errors in these flows.
- Automated axe checks returned no WCAG A or AA findings on the initial homepage at 390/768/1440. This does not certify screen-reader usability, every expanded state or WCAG compliance.
- Local Chromium 390px at 4× CPU slowdown, 2 Mbps down, 100ms latency, three cold visits per version. Median LCP rose from 912ms to 980ms and median CLS stayed zero. The normal desktop capture at 1280 transferred about 7 KB more resources. Throttled runs counted more completed lazy images at the sampling deadline after the page shortened. These lab measurements vary with machine load. No field Core Web Vitals or measured conversion results are available.
- The editor remains a screenshot tour. A future test with salon owners should measure how often they discover its tabs and reach signup on short phones. The fixed header and mobile menu were tested in browser engines, without a physical phone or screen reader. No new runtime dependencies, operating costs, commercial changes or deployment.
