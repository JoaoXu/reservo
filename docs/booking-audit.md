# Booking audit, December 2026

## Acceptance criteria

- P0. Keep the date selected by the customer visible in the horizontal calendar after async rerenders. At 390 px, choosing 22 December resets the strip to 16–20 December while the times for 22 December are shown. Keep the pressed day in view without scrolling the whole page.
- P1. Fix keyboard focus. After selecting a service or employee, focus the next step. Preserve focus on date and payment controls through async rerenders. Invalid submission currently leaves focus on BODY. Focus the first invalid field and make errors accessible. When customers correct a note, stale health consent errors must not block submission.
- P1. Give the service and payment groups accessible labels, label the privacy link clearly and disambiguate edit controls for screen readers. Preserve existing visual language, prices, payment behaviour and native date fallback. Avoid extra animation.
- Recheck under narrow and large viewports, delayed availability and failed requests. Verify with a local synthetic booking, self-service reschedule and cancellation, and employee and owner access checks. No external delivery.


- P1. Show an advance warning when a reschedule would disable self-service edits or cancellation. Keep current cancellation rules.
- P0. Prevent a professional’s saved home address appearing on confirmations, client calendar exports or messages when the business goes to customers’ homes. Continue to share a private studio’s location with booked customers.

## Findings and verification

The existing owner agenda is usable. On phones the team view stacks each employee's appointments, while on desktop it uses a timed grid. Retain the list and team switch, day totals, direct contact actions and compact navigation. No new calendar feature or motion was warranted by this audit.

The customer flow now exposes service choices as buttons, returns focus to the appropriate control or next step, announces loaded availability, keeps the selected day visible, and focuses the first invalid field. The bilingual reschedule confirmation explains the cutoff before the customer commits. Payment, pricing and cancellation rules are unchanged. Calendar exports for home visits omit the location and state the type of visit instead. The provider's street is omitted from the booking page and the notification address variable.

- Tested on synthetic Maré data in a disposable local PostgreSQL database. Chromium and Playwright WebKit mobile emulation both created a pay-on-the-day booking, reopened the confirmation, rescheduled outside the cancellation window and cancelled it. Verified the PT and EN warning when moving inside 24 hours. On Chromium an invalid submission focused the name field, then a note without consent focused the health checkbox. Removing the note cleared its consent requirement. After accepting privacy, a keyboard payment change retained focus.
- Signed in as a synthetic employee, created a desk booking and checked that customer directory, billing, editor and settings requests returned 403. Signed in as owner and checked agenda list and team layouts. No live payments, actual customer contacts or external messages.
- Captured services, times, agenda and team views at 375, 390, 430, 768, 1024, 1440 and 1920 px. No document-level overflow. Checked English barber and nail booking screens at 375, 768 and 1440 px. The day strip intentionally scrolls horizontally. Before/after availability differences reflect the test bookings.
- Locally injected axe-core in Chromium for services, times, details, invalid details, agenda and team views at 390 px. No violations reported under WCAG 2.0/2.1 A/AA tags. This does not certify accessibility. No physical iPhone, screen reader or real provider delivery tested.
- Run `node scripts/booking-flow-qa.ts` for the synthetic browser regression at 390 and 1440 px, including delayed availability and failed requests. Both passed. Run `node --test test/booking-location.test.ts` for four passing location tests. A separate local HTTP probe with a synthetic street marker reproduced the mobile disclosure before the fix and verified that the marker was absent from both HTML and calendar after the fix. With private studio mode alone, the marker remained visible in both.
