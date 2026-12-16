# Marketing design benchmark · December 2026

**Keep the product in focus.** Marca-me has a more useful visual asset than a generic technology illustration. A visitor can see a salon's finished site, choose a service and understand what appears in the owner's calendar. Treat these as a continuous story, with a quiet persistent header, a common left margin and restrained transitions between real product states.

## Intelis in detail

[www.intelis.pt](https://www.intelis.pt/) · capture 0. At desktop width the navigation initially spans 1440 × 78 pixels. At 420 pixels down, its visible inner panel measures 1152 × 62, inset 144 pixels from each side and 12 from the top. The same geometry remains at 1030 pixels down and after reversing to 750. The outer header stays 76 pixels high. This distinction matters. The header changes appearance without moving the content below it. A light surface and a soft shadow separate the links from the image passing underneath. Hovering Serviços opens a compact grouped panel. On a phone the menu fits in a short sheet containing its own contact action. The 390px header retains its 76px height and horizontal padding transitions for 500ms.

The opening has a gentle blue wash, ample side margins and a recognisable device. By the second scroll sample, a single changing phone illustration still dominates the desktop while the services heading is only coming into view. Phone visitors reach the service examples sooner. Preserve the depth and clear edges, keep the heading still and let the next product section arrive naturally. A long pinned visual or rotating claim would delay a salon owner's decision.

## Comparisons

| Capture and source | Observed on desktop and phone | Decision for Marca-me |
| --- | --- | --- |
| 1 · [Framer](https://www.framer.com/) | The 64px header stays put on both widths. An expansive dark product menu collapses to short vertical links on mobile with signup still visible. The moving blue editor is the centre of attention. | Use visible signup and low visual noise. Four anchors need no mega-menu. |
| 2 · [Squarespace](https://www.squarespace.com/) | Photography behind white type gives way to a dark navigation surface across lighter content. The mobile menu has its own prominent action at the bottom. | Protect contrast as content passes under the header. Keep the warm editorial photography in the examples. |
| 3 · [GlossGenius](https://glossgenius.com/) | The feature menu pairs a list with product imagery. The mobile sheet groups its actions below large links. One desktop capture caught two lines partially clipped during a headline change. | Demonstrate a stable calendar and let users choose previews. Keep the value proposition readable at every frame. |
| 4 · [Boulevard](https://www.joinblvd.com/) | People and a working calendar share a visual setting. The menu groups visitors by trade. The top announcement plus navigation occupied 104px on mobile. | Show the connection between appointments and real work. Avoid stacking permanent banners. |
| 5 · [Linear](https://linear.app/) | The announcement rolls away. A thin dark header stays in place. A subtle border defines the product menu. The phone list is long. | Use a quiet boundary, consistent dark surfaces and a short menu. Small grey text would hinder non-technical visitors. |
| 6 · [Stripe](https://stripe.com/) | The coloured sweep frames the opening. The desktop menu is dense, while mobile groups choices into rows. The header leaves the sampled viewport during scroll. | A single low-contrast wash can frame the main preview. Keep the action reachable on Marca-me's longer page. |
| 7 · [Apple](https://www.apple.com/) | A slim 44px desktop navigation opens a light full-width panel with blurred content below. Mobile uses generous vertical spacing. Each subsequent scene has a short title, action and product. | Give each section one purpose and preserve comfortable touch targets. Repeating large single-product scenes would stretch a short story. |

## Application and acceptance

- Keep links in a predictable order. At the top align the brand to the hero grid. On scroll bring in a shallow inset panel with a solid dark fallback, fine edge and very light shadow. Keep readable contrast even with blur disabled. Avoid scroll-direction hiding.
- Aim for about 180–250ms to settle. Keep click targets stable, reserve header height and leave clearance for deep links, keyboard focus and the top of each section. Disable nonessential movement for reduced motion. Show content immediately when JavaScript is unavailable.
- At narrow widths prioritise the brand, signup and a labelled menu. Ensure the open sheet fits a short phone, closes by keyboard and restores focus. Preserve language choice and login.
- Reserve richer motion for changes the user initiates, such as selecting a site or seeing the appointment appear in the calendar. No repeated ambient animation, artificial waiting or scroll interception is necessary.

## Evidence scope

Fresh Playwright Chromium visits used Portuguese locale, 1440 × 850 and 390 × 850, with phone emulation at the narrower width. All eight homepages rendered. Wheel scrolls moved approximately 420px, then 610px, then back 280px. Sampled intermediate and settled geometry, returned to the top, hovered desktop navigation and opened phone menus. The local evidence directory `marketing/ref` contains numbered `<capture>-<width>-top.jpg`, `mid`, `down`, `up`, interaction frames (`nav` or `test`) and `read.json` measurements. Intelis includes additional early frames. Regional prompts, varying hero content and cookie choices affect these views. This is visual benchmarking, with no claims about competitor conversion rates, frame rates or accessibility certification.
