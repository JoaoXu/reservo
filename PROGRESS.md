# Implementation handoff

Implementation evidence, newest first. The implementer (normally Astra) prepends a short entry for significant milestones. [TASKS.md](TASKS.md) owns current status and claims. Search by ID or topic. Older open questions may have been resolved in [REVIEW.md](REVIEW.md).

**Entry format** — Date · task ID · implementer · revision or checkout. State what changed, checks and environment, limits, blockers and next action for the reviewer. On interruption include unfinished files and the safe point to resume. Never paste credentials, private links or customer data.

## 2026-12-19 · DOMAIN-01 · Astra · isolated registration after 6dc4b3c

Added [single sandbox registration rehearsal](docs/specs/domains.md#single-sandbox-registration-rehearsal). Owner needs to enter sandbox credentials locally. Prior preview only allows searches. No actual create call made. Keep checkout disabled pending holder verification and payment timing.

## 2026-12-19 · DOMAIN-01 · Astra · a53be83 authenticated sandbox

Owner started the local preview. Verified the revised parser through the dashboard using Openprovider sandbox responses. Next validate hosted .pt verification triggers, status reporting and actual costs before payment automation. No production changes.

## 2026-12-18 · DOMAIN-01 · Astra · owner preview after 0de4f93

Shared the sandbox probe with an opt-in demo owner settings tab for .pt and .com. [Local instructions](docs/specs/domains.md#owner-search-preview). No production route activation, orders, DNS changes or charges. Login token only in memory. Next run the preview with owner-entered sandbox credentials, compare availability to the CLI and check provider-managed verification before enabling any paid workflow.

## 2026-12-18 · DOMAIN-01 · Astra · sandbox price evidence after 975ae35

Owner's authenticated run returned free availability and both standard API prices for both extensions. [Evidence and constraints](docs/specs/domains.md#sandbox-findings). Check flag was neither boolean true nor false. Exact representation unknown. Updated probe and tested synthetic variants against reported prices. Seven mocked tests and typecheck passed after correcting a test type error. Pending authenticated retest. No deployment.

## 2026-12-18 · DOMAIN-01 · Astra · price diagnostics after 3bdf910

Owner's sandbox run returned review for both extensions, confirming authentication and free status only. Sandbox dashboard showed .pt €11.98 create / €40.98 renew and .com €10.70 / €15.17. These are test figures. Aligned period with [create only](https://openprovider.help/books/api-integrations/page/3-domains-api-how-to-retrieve-domain-price) and added redacted diagnostics without permitting ambiguous quotes. Five mock tests and typecheck passed. Original cause unresolved pending authenticated rerun. No purchase or deployment.

## 2026-12-18 · DOMAIN-01 · Astra · sandbox setup after 49308eb

Enabled API login on the owner's sandbox contact and verified saved status. Added a hidden password prompt and in-memory login to the [probe](docs/specs/domains.md#first-integration-test). Self-checks passed including four mocked tests, simulated terminal entry with mocked fetch, zsh syntax and typecheck. No real API login or prices verified. Owner must enter credentials locally. No production changes.

## 2026-12-18 · DOMAIN-01 · Astra · research and local probe

[Reseller decision](docs/specs/domains.md). Inspected official pricing and v1 schema. Typecheck and two mocked tests passed. Stripe CLI test mode with two synthetic €1 card PaymentIntents verified manual authorization, cancellation and capture. Replaying the same idempotency keys left €0 and €1 received respectively. The CLI API rejected explicit payment_method_types during initial setup. Retested using the configured methods and a test return URL. No Checkout UI, live charges, reseller requests with credentials, purchases, registration, renewal, DNS or fiscal issuance tested. No production deployment.

## 2026-12-18 · LEGAL-01/R12 · Astra · 5b5a2fc

New signup terms replace only §2.2. Archived the previous template unchanged. Existing December 13 acceptances remain in force even on DPA refresh. Legacy drafts and assisted sites retain explicit acceptance. Retired the unsent proposal, script, job, notice hooks, specific notice test and Terraform switch. No data migration. The previous January plan is obsolete.

Disposable PostgreSQL, synthetic verified draft and existing owner. PT and EN across 375, 390, 1280 and 1440 in Chromium and WebKit. Checked dashboard, business and style submission, unchecked publish checkbox, new terms and archived link. Automated publication tests cover stale forms and acceptance. No live signup or email.

## 2026-12-17 · LEGAL-01/R9 · Astra · e5c3496

Conditional proposal publication in Terraform, a separate one-off pilot and delivery-only scheduled checks. Review the [runbook](docs/legal-access-review.md) before publishing. The proposed 25 January 2027 date was tested locally. It is not configured in the service. No terms cutover or dispatch. The existing §10.1 requires dashboard and email notice 30 days ahead.

Mock Brevo and isolated PostgreSQL passed pilot, blocked remainder before delivery, four remaining, no duplicates, changed recipient, changed date and audience drift. Chromium and WebKit desktop and mobile across both locales matched the full current text except §2.2. Checked current-terms navigation, cancellation contact and proposed date. No genuine payment to reconcile at preflight.

## 2026-12-17 · LEGAL-01/R7 · Astra · 5a29093

Preflight found six owner-confirmed November test records, five suspended and one trial. Four historical bookings on one suspended site, one on another, none on the other four. No future bookings, open sessions, Stripe connections, payments, refunds or custom domains. Rechecked the reviewed set and guards in a serializable transaction. Appended six proposal-specific audit entries only. Production report returned six reviewed, zero legacy exceptions, five eligible and zero posted. Review again on a mismatch. See [revocation and limits](docs/legal-access-review.md).

## 2026-12-17 · BILL-03 · Astra · f78eafa, app 80ac525

Disposable PostgreSQL, synthetic expired trial, Chromium in English and Stripe CLI sandbox transport. Confirmed no booking form before payment. Submitted the local owner Plan form and the hosted card form. Return to Plan showed active, the public booking form reappeared and the hosted portal displayed the €29 amount. Ended the test subscription.

Repeated with a fresh expired fixture. On the same tenant, completed two €29 sandbox purchases, each followed by immediate sandbox API cancellation and a Plan refresh. Confirmed paid session totals, restored bookings on each return and paused bookings after each cancellation. Repeated Plan refresh left one waiting receipt per payment, linked to two distinct subscriptions. No InvoiceXpress call or production writes. This checks polling, not webhook delivery. Added a mocked regression for replacement, repeat refresh and fiscal profile association.

## 2026-12-17 · BILL-02 · Astra · 80ac525

Check current booking access under the tenant lock on creation and present the pause across the site, booking flow and dashboard. Existing appointment management and owner Plan recovery remain available. No schema, price, payment or invoice mode change. See [policy](deploy/aws/BILLING.md) and [review](REVIEW.md).

Synthetic expired business, local WebKit and Chromium at 375, 390, 1280 and 1440 across PT and EN. Viewed site, pause, dashboard and Plan, checked unavailable new entry and recovery after trial extension. Mock payment for a held booking settled after expiry. Moved via the domain and canceled from the browser, with successful mock refund. Stripe subscription transitions simulated. No live charges, fiscal issuance or customer changes.

## 2026-12-17 · BILL-01 · Astra · 4230ddd

Disposable local PostgreSQL, synthetic verified trial and PT Chromium. From the actual Plan consent form, Stripe CLI transported app requests in test mode. Substituted a sandbox customer attached to a test clock for customer_email. No production key, card, invoice issuance or outbound customer email. Hosted Checkout returned to Marca-me on the same subscription. Trial end date matched. Checkout rounded remaining time down to 29 days. Initial charge €0, draft displayed as processing, first €29 paid, next €29 paid, following renewal declined with no new receipt. Corrected the payment method and paid that invoice via the sandbox API. For each of three paid invoices, used actual provider invoice payloads in locally signed events, replayed against the local webhook alongside polling. Six HTTP 200 responses and three waiting receipts. One consent. No webhook delivery through production tested.

Opened Stripe portal from the dashboard, confirmed end-of-period cancellation and advanced beyond it. Both systems recorded cancellation. No extra charge observed. Public booking still opened after trial and cancellation. Deleted the sandbox test clock and its fixture. Hosted test started from an existing trial. The automated test covers separate 30-day provisioning and extension. PT WebKit 375 and EN Chromium 1440 local founder list and detail checks passed. Trial reminder tests cover concurrent jobs, VAT, price, Stripe instructions and paused enrollment.

## 2026-12-17 · LEGAL-01 · Astra · 53b2076

Implemented staged PT/EN notice copy, founder coverage report, owner dashboard publication and Brevo delivery reconciliation. No approval, schedule or email is implied by deploying the code. No new schema or services. Tests used a disposable PostgreSQL database and synthetic provider responses. Typecheck and all 177 tests passed. Checked competing claims, throttling, identity drift, ambiguous provider responses, late dates and retry replay. [Operating guide](docs/legal-access-review.md) and [review evidence](REVIEW.md).

## 2026-12-17 · LEGAL-01 · Astra · c61e22a

Verification reminders now reserve an attempt and the link transactionally, isolate per-business failures, and record provider acceptance and the warning clock atomically. Suspension requires day 14, 96 hours from acceptance and any later grace deadline. The founder can inspect unresolved attempts and request an audited retry after checking non-delivery. [Runbook and proposed terms](docs/legal-access-review.md). Existing terms, DPA and billing settings unchanged. No notices or real provider submissions during QA.

Typecheck and 176 tests passed against an isolated database. Additional fault injection covered token rollback, a 503 without replay, simultaneous operator retries and a 96-hour window. Local synthetic founder views checked at 375 PT WebKit and 1440 EN Chromium. Simulated retry in Chromium remained on hold with sending disabled. Next work is scheduling and tracking advance notices only after text, date and recipient channels are settled.

## 2026-12-17 · OPS-01 · e8e1316

The owner opted to retain manual authenticator enrollment. The short-lived QR release was reverted with its dependency. Kept redaction for founder and calendar credentials in application request and error logs. The previous unactivated founder invitation was invalidated before replacement. Never paste or request enrollment keys or links.

## 2026-12-17 · OPS-01 and PILOT-01 · 07d64f7

Astra renewed only an expired unactivated setup by conditional insert/update. Brevo accepted and reported delivery to the allowlisted owner. Never print setup links or run the reset CLI for an existing active user to check status. Production billing settings unchanged.

Local PT WebKit 375 and EN Chromium 1440 covered founder setup, password plus authenticator, logout, spent-link rejection, delivery confirmation and history. Two local Chromium published business journeys covered booking, rescheduling, cancellation and synthetic payment/refund references. The full-price Maré local mock checkout declined MB WAY then recovered by MB WAY retry in PT and card in EN. Reload retained confirmation. No live charge, fiscal issuance or customer notification in this audit.

## 2026-12-17 · BILL-01 and FISC-01 · a175fc1

Owner declined a separate account. Live provider read found zero visible documents after owner cleanup. Seller, receipt and credit series, M10 and zero tax matched. AT reporting remains manual. Preflight found zero subscriptions, fiscal rows, due trial notices and configured founder logins. One founder email configured.

Astra enabled subscription checkout and the human review workflow. Qualifying Stripe payments prepare drafts. Only the operator can issue and send in InvoiceXpress. Review polls for validated manual completion to link credits. Alerts omit buyer details. No founder login needed for the provider. Check Stripe and InvoiceXpress daily even if no email arrives. Do not mark the first genuine receipt verified until delivery, reporting and fiscal output are reconciled.

Disposable DB suite 175/175 passed. After minor portal copy and access failure alert changes, typecheck and both fiscal identity and billing lifecycle tests passed. Local PT WebKit 375 and EN Chromium 1440 covered stale agreement rejection, renewed acceptance, legal name and NIF entry, unchecked consent and interactive checkboxes, with no main-region axe findings. No paid submission in these browser tests.

## 2026-12-17 · BILL-01 and FISC-01 · activation preflight

Astra checked production ECS 44 and the configured live Stripe portal. Disabled customer edits on the dedicated non-default portal to prevent billing identity drift. Readback twice confirmed history, payment updates and period-end cancellation enabled with pause, plan changes and customer edits disabled. To revert only this change restore customer edits for name, email and address on that portal. The billing webhook was enabled for invoice.paid, refund.created and refund.updated. Production aggregate check returned zero fiscal documents and zero billing profiles. No live transaction or webhook replay.

Configured the previously missing VAT mode for the owner's stated Article 53 regime in ignored deployment inputs. A checkout-paused activation plan passed after the correction. No apply. Even paused activation enables issuance, so stay in staging until verification.

## 2026-12-17 · FISC-01, LEGAL-01 · a9512db

- Astra reconciled owner-confirmed seller name in InvoiceXpress and address in production. Provider also mirrored the billing name. Preserved NIF, series and rates. Annex I corrected with a new DPA version. No terms change. Typecheck and all 175 tests passed, including fail-closed sequencing, date and malformed response checks. PT mobile WebKit and EN desktop Chromium locally rejected previous DPA submissions with 409 and accepted refreshed forms.
- Production API direct test with a synthetic buyer, no buyer NIF or email. Created one €29 receipt draft with M10. GET, PDF and preflight checked. PDF marked draft with correct seller, postal code, exemption and price. Earlier €39 test confirmed in same series. Leave both unissued and reconcile before activation. Not an end-to-end subscription, final document, linked credit or delivery test. No live charge. Checkout and issuance remain off.

## 2026-12-17 · aa28eab · Astra

- Live safeguards, paid checkout and fiscal issuance still disabled. Typecheck and 175/175 tests passed in disposable PostgreSQL. Local PT WebKit 375 and EN Chromium 1440 resumed saved drafts after the email deadline while another browser rejected the expired alias. Initial email aliases, wrong recipients, revocation and legacy compatibility covered in tests.
- BILL-01 sandbox before the fiscal patch. App checkout creation and hosted €29 payment, signed invoice.paid 200, replay one waiting receipt, hosted portal and scheduled cancellation passed. Default sandbox offered pause. Dedicated non-default sandbox configuration retained without pause or plan changes. €10 and €19 refunds produced four accepted signed deliveries and two waiting credits. An earlier listener consumed the body and returned 400, corrected on rerun. Disposable customers and subscriptions removed, test payments refunded. Consent form separately tested. No live portal changes.
- FISC-01 production account read and calculations only. NIF matched, name and address differed. Provider summary returned expected M10 totals for €29 and €10/€19/€29 credits. No issuance. New seller preflight prevents creation on mismatch. Snapshots, numbering, finalization and replay tested against mocks. Require isolated linked credits, provider response shapes, ATCUD, QR, reporting and delivery before activation.
- PILOT-01 two synthetic PT team sites in Chromium. Booked, moved and cancelled, then seeded mock €25 payment and €10 partial refund. At 375 and 1440 the owner recorded both references, two events persisted, queue clear. Staff and tenant restrictions tested separately via integration tests.
- LEGAL-01 bilingual privacy updated. [Notice packet](docs/legal-access-review.md) prepared only. Aggregate snapshot 11 non-demo businesses, 11 acceptances, ten unverified, five owner addresses confirmed controlled by founder. No dispatch, support contact, effective agreement or issuer changes.

## 2026-12-17 · LEGAL-01, PILOT-01, BILL-01, FISC-01 · c8732d9

- Astra implemented version-bound signup and dashboard acceptance, protection for newer dated acceptances, bilingual verification deadline text and owner-only assisted activation. Published terms and DPA versions unchanged. Local typecheck and all 174 tests passed in a disposable database. Old forms (including an old version of just one document) made no partial writes. Local Chromium 1440 EN and WebKit 375 PT rejected a stale dashboard form and accepted the refreshed form. PT Chromium 390 and 1440 ran assisted wizard from synthetic founder draft through password setup and owner activation, using a local set-password token. Booking was unavailable before and available after activation. No live assisted business created.
- Two synthetic home studios, two employees each, signup and publication on desktop and phone. Local PT Chromium at 390px selected the second employee, confirmed, reloaded, moved, dismissed cancellation, cancelled and reloaded. Address absent from public site and initial booking HTML, visible on confirmation. Same employee after move. See [repeat steps](docs/creator-field-test.md). Payment and delivery disabled.
- Stripecheck agent used Stripe test mode only. Application checkout sent through test CLI transport, €29 monthly with zero due during trial, repeated lookup consistent. Unpaid session expired. Separate provider test clocks covered 30-day trial, first invoice, renewal, €10 and €19 refunds, decline to past due, payment method replacement and settlement on the same invoice, scheduled cancellation. Synthetic clocks removed and products archived. Portal configuration inspected. Hosted payment, portal navigation and actual webhook delivery into this app remain unverified.
- Astra read-only InvoiceXpress defaults matched all three ECS identifiers and included M10. Preflight found no waiting fiscal documents. No live sales, fiscal documents, notices or changes to issuer configuration.

## 2026-12-17 · ACCESS-01, QA-01, BILL-01, PILOT-01 · Astra · c61f151

- f7653bb splits signed resume links and browser grants. Reopening a draft does not extend the link. Saving preserves browser access within its own deadline. Tested same-length tampering, changed email, expiry, partial throttling and portfolio limits. c61f151 drains account mail during graceful shutdown.
- 0a3606b restores the real verification step in three creator scripts. Local Chromium covered 13 publications through dashboard entry, three businesses across ten themes and four stress cases including removal down to one service. PT/EN across the runs, isolated Postgres, simulated inbox, no external AI.
- a7f1a39 drops unconditional checkout promises. The first EN test used the URL language and failed because the admin uses its saved locale. Retested with both account locales. New offline €29 test covers extended trial, rejected stale offer, lost checkout response, idempotent retry, activation and duplicate renewal events with one waiting document per invoice. No fiscal issuance.
- Final isolated typecheck and suite passed 174/174. Chromium 1440 EN and WebKit 375 PT covered signup, chooser, recovery, password reset and login, dashboard and expired trial. No axe violations reported within the tested main regions. Synthetic booking keyboard checks passed at 390/1440. Two additional PT publications (fixtures 1 and 11) on disposable port 3469 passed 390px booking, confirmation reload, reschedule, cancellation dismissal, confirmed cancellation, reload and return to booking with no script or HTTP errors. Worker off, pay on site, one employee each. Multi-staff pilot and reminder delivery remain open.

## 2026-12-17 · ACCESS-01 · local handoff

b70b8e2 introduced the account changes. Salvia shipped separately at c0b55b7. Review the merged result with `git diff c0b55b7 7b6e552`. See [ACCESS-01](TASKS.md) for dispatch status. The local combined run passed typecheck and 170 tests. Browser checks used synthetic accounts and intercepted emails. For release review compare the actual source delta against the deployed SHA. Keep the tests for toggle vs submit and the updated sign-in cases. See [review evidence](REVIEW.md#17-december-2026--local-homepage-comparison-and-account-access).

## 2026-12-17 · Forgotten password, local only (Claude)

- **Flow:** `/recuperar` on the platform host (`src/web/recovery.ts`, PT/EN) emails one link per business the address belongs to, suspended ones excluded. Links work once, for 15 minutes, and open the existing `/admin/palavra-passe/<token>` form. Opening the form doesn't use the link.
- **Same answer for everyone:** unknown, invalid and rate-limited addresses see the same page. The email is sent after the response, so timing doesn't show whether an address exists. A restart at that moment loses the email. Limits per hour: 3 per address, 10 per IP.
- **Ways in:** links on the business login, the expired-link page and the account page.
- **New password** (`src/web/admin/auth.ts`): one transaction, under a lock on the user's row, saves it, ends unused `login`, `magic` and `set_password` links and deletes the sessions. A change from the account page keeps the current session. Business password and email-link sign-ins take the same lock, so one already in progress can't outlive the change. Founder links are unchanged.
- **Review fix.** Platform password login now rechecks the verified hash under the same row lock before issuing its short-lived link. The reset email uses the platform's business subdomains.
- **Returning owners.** After a fresh signup code or Google proof, owners can open their existing dashboards or continue with another site. A draft resume token cannot issue dashboard links.
- **Test:** «forgotten password…», at the end of `test/integration.test.ts`. No migration.

Codex checked the local flows in WebKit and Chromium. See REVIEW.md for release limits.

## 2026-12-17 · Email confirmed before sign-up step 2, local only (Claude)

- **Flow:** `POST /criar/1` emails a 6-digit code. Its `action` can be empty (send), `verify`, `resend` or `cancel` (give up a change of email). `/criar/1?alterar=1` corrects the address. Nothing after step 1 opens until the email is confirmed.
- **Code:** works 10 minutes, 5 tries counted under a row lock, 60 seconds between codes to the same address. Limits per hour: 5 codes per address, 30 per IP. Only an HMAC keyed with the draft cookie is stored, and the code is never in the subject. With `EMAIL_PROVIDER=log` outside production, the log still prints the whole email, as it does for sign-in links.
- **Tokens:** confirming replaces the draft's token (`token_hash`; the row id stays), so earlier cookies and links stop working. The resume link goes out only after that.
- **Changing a confirmed email:** the old one stays in use until the new one is confirmed. `owner_email` always follows the draft's email.
- **Publishing** (`claimDraft` in `provision.ts`): locks the draft and checks the confirmation, email and answers, then deletes it in the same transaction. A sign-up can no longer update an existing business with the same address. Self-serve businesses start confirmed, with no second email. Assisted sign-ups work as before.
- **Migration `028_signup_email_code.sql`:** additive. Drafts in progress keep their answers but must confirm the email. After a rollback, the previous image can't find drafts whose token was replaced.
- **Google:** `googleDraft` is in `src/domain/signup.ts`. The button shows only when the browser has no draft.

**Not run:** tests, typecheck, the migration and a visual check (no shell). **Next:** Codex runs them and looks at `/criar/1` on a phone. `scripts/a11y.ts` and `scripts/signup-shots.ts` still expect step 2 straight after the email and need the code step.

## 2026-12-17 · One plan, €29/month per business, local only (Claude)

- **Offer:** `PLAN` in `src/domain/plans.ts` (`marcame`, Marca-me, 2900 cents) replaces `PLANS` and `planForTeam`. Team size no longer affects the price.
- **Older subscriptions:** Solo, Equipa and Salão rows, unfinished checkouts included, keep their stored plan and price, and their Stripe product name. After cancellation the new offer is €29. Forms opened under the old prices are refused.
- **Migration `027_single_plan.sql`:** adds `marcame` to the allowed plan IDs; changes no rows.
- **Dashboard:** `/admin/billing` no longer shows the plan comparison or team count. VAT, trial, fees and flags are unchanged.
- **Tests:** new test «one plan for every team size» covers team sizes, stale forms, Stripe amounts and older plans (pending, active, ended).

**Not run:** tests, typecheck, the migration and a visual check (no shell). **Next:** Codex runs them with its home page changes. Apply 027 before the new code takes subscriptions. A rollback to the previous image can't display or resume `marcame` subscriptions correctly.

## 2026-12-16 · /como-funciona and a shorter home page, local only (Claude)

- **New page:** `/como-funciona` (platform hosts only, PT/EN, own metadata) shows the product tour, editor, sign-up steps, daily examples and a closing action. The header links to it.
- **Home page:** one compact `bookingStory(l, false)` replaces the old story, editor, steps and daily examples. The other sections are unchanged.
- **Files:** `src/web/home.ts`, `src/server.ts`, `public/css/home.css`, `test/integration.test.ts`.

**Depends on:** Codex's new `bookingStory(l, full, mareUrl?)`, with `id="como"` on the compact version and the only `h1` on the full one. Typecheck and the new tests fail until it lands.

**Not run:** tests, typecheck and a visual check (no shell). **Next:** Codex runs them once `booking-story.ts` is in. `/como-funciona` is not in the platform sitemap yet (`src/web/seo.ts`, outside this task).

## 2026-12-16 · Sign-up safety (P0), local only (Claude)

Ten test businesses published through the default path all showed the private sign-in email on their public site, along with suggested services, prices and hours nobody had reviewed.

- **Private email:** the site's email now comes only from the new optional field `public_email` on `/criar/2`, checked on the server and kept in the draft. Drafts already in progress without it publish no email. Sign-in and booking alerts still use the sign-in email. Published sites are unchanged.
- **Summary:** `/criar/publicar` lists every service with its duration and price, the opening hours (lunch break included) and the public contacts, each with an edit link.
- **Confirmation:** a required checkbox appears only while the services or the hours haven't been saved by the person. Its value is a fingerprint of what was shown (`reviewKey`), so it stops counting if they change in another window. `publishDraft` also refuses without it.
- **Files:** `src/domain/signup.ts`, `src/web/signup.ts`, `test/integration.test.ts` (new test «sign-up safety», existing publish tests updated). No migration.

**Side effects:** without a public email, customer emails have no reply-to, so replies go to the platform's sender address (`src/domain/notify.ts`), and the site's privacy page gives no email for data requests. Both need a product decision.

**Not run:** tests, typecheck and a look at the pages on a phone (no shell, and browser access was declined). **Next:** Codex runs `npm run typecheck` and `npm test`, checks `/criar/2` and `/criar/publicar` at 390 px, and adds the new checkbox to any script that publishes from the default path. The ten existing local test sites still show the email until they are recreated.

## 2026-12-16 · Product review, local only (Claude)

- **Review:** `docs/product-review-2026-12.md`, with reports on booking (`docs/booking-audit.md`), design (`docs/designer-audit.md`) and salon invoicing (`docs/salon-invoicing.md`; needs migration 026 before release).
- **Final home page copy** (`src/web/home.ts`, PT and EN): while billing is off or checkout is paused, the prices say that the trial is open, paid subscriptions aren't available, nothing is charged automatically and an extension isn't guaranteed. Also clarified: MB WAY activation, eligible refunds, private addresses, data processing and manual invoicing. Prices and team brackets are unchanged.

**Checks:** 148 tests and 68 axe checks passed before this copy change. Neither was rerun after it (no shell). **Next:** rerun tests, typecheck and axe, and look at the prices section on a phone. Nothing committed or deployed.

## 2026-12-16 · InvoiceXpress: two sequences and V3 receipt validation, local only (Claude)

- **Two sequences:** receipts and credit notes use separate IDs (`INVOICEXPRESS_SEQUENCE_ID` 6693998, `INVOICEXPRESS_CREDIT_SEQUENCE_ID` 6694003), read from each type's `/new` endpoint. 6693996 from `/sequences` is wrong for creating documents. With fiscal documents on, the app won't start unless both are set and different. The real IDs are refused outside production.
- **Validation** (`src/domain/fiscal.ts`): a real V3 receipt draft has the buyer's NIF in `client.fiscal_id`, not at the root. Either place is accepted. Neither present, or any mismatch, goes to review (`document_identity`). The date must be exactly the expected `YYYY-MM-DD` (`document_date`), and there must be exactly one item with the configured tax ID (`document_tax`). All are checked before finalizing and again after.
- **Tests** (`test/integration.test.ts`): the fixture now has the V3 receipt shape. New cases cover NIF, seller, date and line tax, plus stored drafts changed at the provider.

**Unverified:** only a receipt draft read with GET has been seen. The create response and credit notes go through the same checks, so a different shape there would go to review, not be issued.

**Not run:** tests and typecheck (no shell in this session). **Next:** Codex runs both.

## 2026-12-16 · InvoiceXpress access refusals visible in /ops, local only (Claude)

- `src/web/ops.ts`: documents held with `provider_access` are listed first, with a PT/EN hint to check the InvoiceXpress account and API key and a note that the queue retries every 15 minutes.
- `src/domain/fiscal.ts`: the refusal goes through `log.error` with only `HTTP 401` or `HTTP 403`.
- `test/integration.test.ts`: the Article 53 test spies on `log.error`; the ops test checks visibility, order and both languages.

**Not run:** tests and typecheck (no shell in this session). **Next:** Codex runs both.

## 2026-12-16 · Fiscal queue fixes and InvoiceXpress key storage, local only (Claude)

**Changed**
- `src/domain/fiscal.ts`: a paid Article 53 invoice without a billing profile (or with a malformed reference) is now recorded as `review` / `missing_profile` and shows in `/ops`. It used to be dropped. Replaying the event after the profile is restored queues it; other existing rows are untouched.
- `src/domain/fiscal.ts`: a refund now gets its credit note when the original receipt is final but its email is unconfirmed (`check_delivery`). Receipts in review for other reasons still hold it back.
- `test/integration.test.ts`: the Article 53 test covers both fixes, replays and the held-back case.
- `scripts/store-invoicexpress.zsh`: hidden prompt, validation against series 6693996 and tax 1225859, then the first version of `reservo/INVOICEXPRESS_API_KEY` through stdin. Refuses if any version exists.
- `AGENTS.md` (roles) and `deploy/aws/BILLING.md` (empty secrets, exceptions).

**Terraform review** (`secrets.tf`, `ecs.tf`, `billing.tf`, by reading only): with `billing_enabled=false` no billing secret, IAM permission or variable is injected. No change needed. With it on, an empty secret stops new tasks from starting, so both need values first.

**Not run:** tests, typecheck, `terraform validate` and the new script. This session had no shell.

**Next:** Codex runs the checks. The owner then runs the script and stores the billing webhook secret. Keep billing off until the holds in REVIEW.md are cleared.

## 2026-12-15 · InvoiceXpress integration, local only

Added migrations 024–025, domestic exemption handling, NIF validation, a separate signed platform webhook, receipt and credit note processing, exception reporting and a switch to pause new checkouts independently. The InvoiceXpress API tests use fixtures. Terraform validation and four isolated configuration checks passed. The release checklist and a Portuguese test-account request are in deploy/aws/BILLING.md. Obtain an isolated development account, confirm the official IVA regime and complete the provider checks before enabling charges. No secrets, commits or deployment.

## 2026-12-15 · Stripe sandbox pass

Verified hosted test payments using the Stripe CLI in test mode and synthetic accounts. Removed the test customers and clock, expired temporary sandbox registrations, and deactivated the QA product and dedicated test portal configuration. Stripe retains sandbox invoice history. No live changes. Typecheck and all 124 tests passed.

Before enabling billing, apply 022 and 023, verify the live tax and invoicing setup, and set STRIPE_BILLING_PORTAL_CONFIGURATION to a dedicated configuration matching REVIEW.md. Keep BILLING_ENABLED false until ready. The first invoice is now checked before activating the tenant. No automatic suspension.

## 2026-12-15 · Local owner billing

Owner confirmed receipt of the earlier notification test. Claude Fable 5.2 Medium produced the subscription screen and styles. Codex integrated owner access, plan pricing, hosted checkout, subscription refresh, overdue recovery, trial notices and tests. Typecheck and 124/124 tests passed on a fresh PostgreSQL database, including the trial extension guard. Migration 022 is additive. Billing defaults off. No external checkout, live email, commit, push or deployment in this phase.

The worker checks up to ten due subscriptions per pass, and the dashboard refreshes on return. No billing events are sent through the salon booking webhook. Before activation, use a dedicated Stripe sandbox to validate tax, billing address, invoicing, cancellation at the end of the billing period, payment retries and trial transitions. Disable portal plan switching. Review missed renewals and cancellation policy before enabling any service restrictions.

## 2026-12-15 · Notification reliability

Claude Fable 5.2 Medium audited the existing sends and the proposed patch. Codex updated reminder handling, Portuguese and English email content, customer message status and provider failure tests. No schema or provider configuration changes. Previous release 54cd485. Follow up on end-to-end inbox delivery and delivery event tracking.

## 2026-12-15 · Schedule, bookings and clients

Claude Fable 5.2 Medium implemented the expandable client directory and reviewed the dashboard diff. Codex updated the calendar, appointment list, navigation and responsive layout, connected client profiles and added role and tenant isolation tests. No database migration. Previous release 265b53f.

## 2026-12-15 · Booking and dashboard reliability

Implemented the booking audit fixes and added coverage for stale actions, the Stripe checkout handoff, competing payments, search, staff lead time and availability retries. Added email sign-in to the dashboard login page. No schema changes. The preceding release is f4199de. See REVIEW.md for scenarios and outstanding work.

## 2026-12-15 · Designer release candidate

Added waxing and facial studios to signup, with local integration coverage through publication. Refined the AI brief to honour explicit preferences across all three designs and avoid offering services outside the menu. Corrected Portuguese time validation. Type checking and 119 tests passed on a disposable database after the final wording adjustment. No migration needed. Previous release was 203de3b.

## 2026-12-15 · Editor reliability follow-up

Style, content and business edits now share a save queue. The mobile panel has a persistent, keyboard-accessible handle and unsaved tabs are marked. AI preview controls respect pending edits, stale drafts and cancellation. The latest local verification passed type checking and all 118 tests. No release or paid API calls.

## 2026-12-15 · Website designer, local

The approved baseline is commit `203de3b`, tagged locally as `marca-me-pre-designer-203de3b`. Changes since that baseline are in the working tree.

Claude Opus 5.5 implemented Muse and Forma, design context in the AI prompts, proposal diversity, edit safeguards and offline tests. Codex integrated both families, organized the gallery, updated signup, implemented the Style controls and previews, and added a content-preserving proposal mode for the editor.

The editor and signup share 26 colour schemes. The editor offers 11 font pairs, six quick combinations, spacing and shape controls, and a logo picker with local accent sampling. Saved websites keep their previous identifiers. A template switch uses the incoming theme’s curated palette and type pair. Custom accents, spacing and explicit shape choices carry over.

See [the reference collection](docs/designer-references.md) and [independent review](REVIEW.md). The last run passed type checking and all 111 tests. AI was exercised with a mock provider. No production release or paid provider evaluation was performed.

## 2026-12-14 · Local redesign

Claude has implemented all eight registered family renderers, shared styling, schema support and booking availability changes. These are local changes. See AI_REDESIGN_PLAN.md for implementation details.

Codex checked the TypeScript build and 33 unit tests. Browser checks covered fresh service links, first availability and a manual closed-day selection. Four isolated delayed-response and retry checks passed. The full integration suite still needs verification on the final version.

Next milestone is visual and regression testing of the five new families, then draft history. Keep the existing VS Code session as the single implementation session while active.

For each new checkpoint, record date, milestone, changed areas, checks run, unresolved issues and the next action. Never include credentials or customer data.

## 2026-12-14 · Eight families render and pass the customer checks (Claude)

**Changed:** five new families with their own markup and stylesheet (`src/web/families/{studio,aura,linha,sereno,tipo}.ts`, `public/css/families/*.css`), 15 more palettes and 7 font pairs in `src/domain/families.ts` (all 24 palettes pass the contrast rules), phone header and one-booking-action rule in every family, booking request guards and «Tentar novamente» (`public/js/booking.js`).

**Checks run**
- `node scripts/theme-qa.ts --label fam5`: 28 of 28 pass. Covers one salon (Casa Lume) in all eight families, a no-photo business and a 52-service business in all eight, the three family fixtures and old-design Navalha. Phone 390 px in PT and EN, and 1440 px.
- `npm run typecheck`: clean. `npm test`: 80 pass (run before the five new families; rerun pending).
- Booking races: integration test «booking page: late or failed availability answers…» (9 browser scenarios); it fails when the guards are removed.

**Not yet verified:** I have not reviewed screenshots of the five new families by eye; the automated checks do not judge composition. Editor, draft history and AI are not started.

**Known issue:** the schema-2 conversion test failed once in four runs (time-dependent comparison, older than this work).

**Next:** review the five new families' screenshots and fix defects, then migration `017` (draft history, stale-write protection).

## 2026-12-14 · Draft history, theme gallery, stale-write protection (Claude)

**Changed**
- Migrations `017_draft_history.sql` (`draft_revisions`, `site_versions.head`) and `018_draft_write_generation.sql` (`site_versions.rev`).
- `src/domain/sites.ts`: every `saveDraft` records a revision; `stepDraft` (undo, redo), `draftSteps`; the token is `{draftId, rev}`, where `rev` only goes up (save, undo, redo). `publishDraft` and `discardDraft` take the token and check it under the tenant lock.
- `src/web/admin/site.ts`: `editorState` puts the token on `ctx`; `csrfField` adds it to every editor form; `fresh` / `saveCtxDraft` / `draftExpect` require it. A form without a token is refused (409).
- `src/web/admin/themes.ts`, `public/css/themes.css`: «Estilo» tab with three suggestions, all eight themes, «Experimentar» (canvas shows the draft in that theme, nothing saved), «Usar este tema», colours, letters, spacing, brand colour; «Anular» / «Refazer» in the top bar.
- `public/js/editor.js`: after an in-place save all forms take the new token; a 409 shows the stale message with a reload link.

**Review findings answered** (tests in `test/integration.test.ts`)
- P1 undo then branch reuses the token: fixed with `rev`. Test «stale writes…» reproduces the sequence, asserts the history position repeats, and that the stale theme form is refused and theme B kept.
- P1 section saves bypass the check: fixed on every draft-changing route. Same test: two-tab hero save (303 then 409, first text kept), then 11 routes with an old token and one with none, all 409, draft unchanged.
- P1 publish and discard: test «stale confirmations…» (two tabs; 409 on both; public site and newer draft unchanged; a current confirmation still works).
- Suite fixes from REVIEW.md: no-photo suggestion now ranks Tipo first; the test posts the colour form to `?s=look`; delete is sent with `confirm=1`.

**Checks run:** `npm test` 86 of 86 pass (`reservo_test`), `npm run typecheck` clean. Editor walk-through by script on 390 px and 1440 px (try, use, undo): no console errors.

**Left to others / not done**
- Studio phone CSS is with Codex; I have not touched `studio.css` since.
- Per-theme layouts in the section forms were added by Codex (`siteVariants`); I only made `saveSection` validate against them.
- Not verified by me: the editor on a real iPhone; the gallery's specimen cards have had one visual pass only.

**Next:** OpenAI integration behind `AI_SITE_GENERATION_ENABLED` (default off), mock-tested: config, `openai` package, `ai_jobs` migration, provider and fake, strict schemas, validation, three drafts, section-scoped edits, endpoints, editor panel.

## 2026-12-14 · Server-side AI behind a default-off flag: final checkpoint (Claude)

**State:** everything is local and uncommitted. Nothing was pushed, deployed or sent to a paid API; no key was read. Per the last instruction I made no further changes after this entry. Codex's final independent run: 90 of 90 tests, typecheck and diff check clean.

**What exists**
- Config and flag: `config.ai` in `src/config.ts`. `AI_SITE_GENERATION_ENABLED` defaults to false. With it on but no key, AI is still off. Generation model `gpt-6.3-astra`, edit model `gpt-6.2-sol`, timeout, output cap, daily budget and per-business daily limits are all settable by environment variable. The key is read only in `config.ts` and used only in `src/ai/provider.ts`.
- `openai` 7.74.0 (pinned, Apache-2.0) is the fourth runtime dependency. It is loaded on first real call only. The real provider uses the Responses API with a strict JSON Schema, `store: false`, an output cap, a timeout and zero SDK retries. Errors carry a status code only. Tests use a fake provider and make no network call.
- Migrations `019_ai_jobs.sql` and `020_ai_budget_and_claims.sql`.
- `src/ai/`: `provider.ts`, `schemas.ts` (strict schemas), `prompts.ts` (our rules separate from a marked data block; no customers, bookings, payments, prices, people's names or file names are sent), `validate.ts` (identifiers must exist and belong together; photos must be the business's own; texts with prices, durations, offers, dates, awards, reviews or links are dropped; an edit with a section selected cannot touch anything else; the services section cannot be removed; the result must pass `checkSite`), `jobs.ts` (runner).
- Endpoints under `/admin/site/ai/*` and the editor boxes (`src/web/admin/ai.ts`, `public/js/editor-ai.js`). A result is viewed in the canvas without saving, and applying it is one undoable draft step. **Nothing publishes.** Every route answers 404 while AI is off.

**Review findings answered**
- Daily cap across queued and running jobs: each model call reserves its worst case under a database lock before it is sent, and the cap counts spend plus reservations from every process. A repair attempt needs its own room.
- Worst-case bound (`callBound`): UTF-8 bytes of instructions, input and schema, counted one token per byte, plus a framing margin and the full output allowance. A call that fails after being sent, or an answer without usage, is counted at its bound.
- Reservations are released only by settling their own call (not by requeue, takeover or finishing). A reservation from a process that died counts while its job is open, and for 24 hours after the job closed.
- Lease fencing: each run of a job has a claim token. Renewing, finishing and requeueing on shutdown all require it. A stalled worker cannot complete a job another process took over. A cancelled job's late answer is discarded.
- Test «AI budget and claims…» covers all of the above with a mocked provider. It was rewritten with 5-second bounded waits and usage tied to each scenario, after the first version hung.

**Checks:** `npm run typecheck` clean at the last run. Full suite 90 of 90 on Codex's disposable database. The mocked AI tests cover: off by default; marked data block and owner text never in the instructions; no customer data or prices sent; invented facts and foreign photos dropped; a scoped edit; failures (invalid twice, refusal, timeout, unavailable); duplicate request; cancel; stale draft; cross-business isolation; limits; the key not in any page.

**What remains (exactly)**
- **Not tried with the real model.** No real call was made. Output quality, real token counts and cost against the estimates in `AI_REDESIGN_PLAN.md` are unmeasured. This needs a small run from the founder's own terminal with the key set, on fictional data.
- **Signup-side AI.** AI is wired into the authenticated editor only. Codex's signup flow can call `createJob`, but jobs are keyed to a business (`tenant_id`), so a signup draft with no business yet needs either a draft-scoped job or a temporary business. Not built.
- **Photos are not sent to the model** (the plan allowed 400 px images at low detail); only counts and descriptions go. Owner price-list or photo import is not built.
- **Per-IP limit** for AI is not added; limits are per business per day, a per-minute rate limit, and the platform budget.
- **Multi-instance:** the runner works in the web process and cron re-kicks abandoned jobs. Only one ECS task is expected; the claim and reservation design is built to be safe with more, but that has only been tested by simulating two processes in one test.
- **Not verified on a real iPhone:** editor AI box and theme gallery.
- **Production steps, none taken:** add `OPENAI_API_KEY` to Secrets Manager and Terraform `external_secrets` (founder sets the value from their own terminal); pass the `AI_*` variables; apply migrations 015–020; keep `AI_SITE_GENERATION_ENABLED` and `SITE_FAMILIES_ENABLED` off until the founder decides; update the DPA and terms to name OpenAI as a sub-processor and accept OpenAI's data processing terms; Terraform plan shown for approval before any apply.

## 2026-12-14 · AI proposals during sign-up: ready for independent review (Claude)

**Scope:** AI-generated proposals for the current unprovisioned sign-up draft, behind the existing flags: `SITE_FAMILIES_ENABLED` and `AI_SITE_GENERATION_ENABLED` (default off) with a provider behind it. With either off the sign-up page is exactly as before: the three manual proposals, no AI section, every `/criar/ia/*` route answers 404, no script is loaded. With AI on, the three manual proposals still show at once and the AI section is added under them. Local only; no real provider call, secret, commit, push or deployment. Port 3000 was left to João (I stopped my own old dev server and a stuck test run).

**Changed**
- `migrations/021_ai_signup_jobs.sql`: `ai_jobs.tenant_id` nullable, `draft_id` (set to null, not deleted, when the draft goes, so a job's cost keeps counting for 24 h), `ip_hash`, unique indexes per draft. Already applied to the dev database.
- `src/ai/jobs.ts`: one admission path for businesses and drafts. Admission (duplicate request id, one job in progress, per-owner limit, per-address limit, daily cap check, insert) runs in one transaction under an advisory lock keyed by the business, or by the visitor-address hash across all its drafts. The runner loads a draft's starter site, facts and inputs hash; the reservation, claim fencing and shared daily cap are the same code as the editor's.
- `src/domain/signup.ts`: `draftFields`, `draftInputsHash` (business, services, team, chosen photos, introduction), `AiPick` / `pickOf` / `applyPick` (theme, palette, letters, spacing, texts and hero photo, all re-checked when applied), `chooseAiPick`, and `saveDraftStep` now merges into the row as it is (top-level keys; `undefined` removes a key) instead of writing a stale copy. `starterSite` applies a pick, so the preview and the business that gets created come from the same code. `publishDraft` ends any open job of the draft.
- `src/web/signup-ai.ts`, `public/js/signup-ai.js`, routes `/criar/ia/gerar`, `/criar/ia/:id`, `…/cancelar`, `…/escolher`; `src/web/signup.ts` (AI section, `?ia=&n=` preview, `?lingua=en|pt` preview in either language without changing the person's own, manual choices clear a pick); config `AI_SIGNUP_PER_DRAFT` (3) and `AI_SIGNUP_PER_IP` (6 a day).

**Behaviour**
- Sent to the model: business name, trade, town, service names, number of people, the chosen photos' ids, shapes and alt text, current texts, and the person's request (or the introduction they wrote). Not sent: email, phone, address, owner name, prices, photo files. Owner words are in the marked data block only.
- Access is by the draft cookie alone: another draft, no cookie, or a business owner gets 404 on read, cancel, choose and preview, and a sign-up cannot reach a business's job.
- Stale: the result carries the hash of the details it was made from. If they change while it waits, no model call is made; if they change after, the job shows as out of date, cannot be chosen (redirect to `/criar/3?ia=desatualizado`), and a reopened preview says «Proposta desatualizada» / «Out-of-date proposal».
- Choosing checks that hash against the draft's current row and saves the choice under one `for update` lock; later saves from older copies merge and cannot undo it.
- Publishing while a proposal is still being written works; the job is cancelled and its cost stays counted.

**Checks run (disposable database `reservo_sai`, dropped afterwards; fake provider only)**
- `npm run typecheck` clean. Full `npm test`: **93 of 93 pass**.
- New tests: `sign-up AI: off by default…` (off, on-without-key, request contents, injection text, previews in PT and EN saving nothing, choose, manual choice clears it, publish builds the business from the pick, services and prices untouched); `…results go stale…limits and the shared cap hold` (stale before and during a run, scoping against another draft / no draft / a business owner, cancel discards a late answer, per-draft limit, per-address limit with five drafts at once, the sign-up call holding room a business call then cannot have, publishing mid-job); `…choosing is atomic…` (a concurrent business save makes the choice stale; saves merge).
- Mutation checks: with the admission lock removed the five-at-once quota test fails («exactly the quota is admitted»); with `for update` removed the atomic-choice test fails. Both protections restored; the quota test uses a temporary 300 ms insert trigger and a warm pool so the race is real.

**Not done / not verified by me**
- I did not look at the AI section in a browser. João reported mobile generation, preview and selection passing in both languages; client-side network-retry UX in `signup-ai.js` is João's.
- No real model call, so proposal quality and real cost are unmeasured.
- A sign-up with no photos sends none (counts only); photos are never sent as images.
- Jobs wait in the web process queue; only one runs at a time per process.
- Running a single test by name makes the file-level `after` hook fail («reading 'close'») and the process linger; the full suite is unaffected. Older than this work.

## 2026-12-14 · Sign-up team and photos: interaction audit fixes (Claude)

**Scope:** Team and Photos steps in `src/web/signup.ts` and their UI only (`public/js/signup-team.js`, new rules at the end of `public/css/signup.css`). Service validation, navigation and responsive checks are Codex's. Local only; no secrets, real calls, commits or deployment.

**Problems found and fixed**
- **Chosen services did not persist.** «Faz todos os serviços» was a checkbox ticked by default and won over any services ticked below it, silently. Now two explicit choices (`scope_N`: every service / only some). «Only some» with nothing ticked, or services ticked while «every service» is chosen, is refused with a message; ticks are sent by service name, so a list that changed meanwhile (another tab) is noticed instead of misread. The script switches to «only some» when a service is ticked, and sets ticks aside (and brings them back) when «every service» is chosen.
- **Invalid hours were saved.** A bad day was stored as closed, together with everything else in the form, and only then reported. Now a form that fails its checks saves nothing, and is shown again exactly as typed (names, ticks, times) with «Nada foi guardado» / «Nothing was saved». Added checks: empty times, a day that fits entirely inside the lunch break, duplicate names (previously only caught when publishing), nobody left on the team, no open day.
- **Renaming a person dropped their photo** (it was kept only if the name matched). The photo now travels with the form (`photo_cur_N`, accepted only if it is this draft's own, non-gallery media). A photo uploaded in a failed attempt is carried to the retry; photos of rows that did not survive are deleted.
- **Removal was unclear and not undoable.** People, a person's photo and gallery photos now show a button («Tirar» / «Anular», «Remove» / «Undo»), a «Pessoa retirada — Nome» status and a dimmed row; nothing happens until Save and Undo restores what was typed. Without the script the plain checkbox remains, labelled «…ao guardar» / «…when saving». Any person can be removed (previously not the first), as long as one remains.
- **Files:** removed and replaced photos are deleted after the save succeeds (a removed person's photo no longer ends up in the new business's library); the gallery page can no longer delete a team photo with a made-up `drop_` field; uploads beyond the 8-photo gallery limit (kept at 8) are deleted and reported instead of silently dropped and left behind; a second cover/logo in one request is dropped; draft media nothing refers to and older than 10 minutes is cleared on the next successful save. A gallery save that has a rejected file still saves the rest and says so.
- **Found by the browser test:** the plain checkbox stayed visible beside the new button because the site's `.check` display rule overrides `hidden`; fixed in CSS (`.removal[hidden]`).

**Checks run (fresh disposable database `reservo_sai`, dropped afterwards)**
- `npm run typecheck` clean; `git diff --check` clean; full `npm test` **96 of 96**.
- New tests: `sign-up team…` (services persist and round-trip, conflicts and missing choice, stale service list, invalid/empty/lunch hours, no open day, duplicate names, everything-as-typed on failure, nothing saved, PT and EN messages, rename keeps photo, drop photo, remove person, carried photo on a failed save, junk file); `sign-up photos…` (removal only on Save, team photo untouched by a forged `drop_`, replaced cover, 8-photo limit with message in PT and EN, no orphan files, old orphans pruned and recent kept); `sign-up team and photos in a browser…` (Chromium at 390 px, PT and EN: button replaces checkbox, mark/undo restores typed values, photo mark/undo, ticking switches scope, set aside and restored, save removes only what was marked, no script errors).
- `DRAFT_MAX` in `media.ts` was corrected by Codex during this work; the gallery limit stays 8.

**Not done / for review**
- Mobile layout of the new rows is covered by the 390 px browser test only for behaviour, not looked at by eye by me.
- Client-side validation was not added: the server is the authority and re-shows the form as typed.
- If services change after the team is saved, a person set to «only some» keeps names that no longer exist until the team is saved again (publish drops unknown names, as before).
- WebKit not run by me.

## 2026-12-14 · Sign-up: who does each service survives service changes (Claude)

**Scope:** `src/domain/signup.ts`, `src/web/signup.ts`, `test/integration.test.ts`. No script, CSS or migration changes. Closes the last «not done» item above. Local only; no secrets, real calls, commits or pushes.

**Rules now in force**
- **A row is a service, not a name.** Each saved row in the services form carries `was_N` (the name it was saved under). On save the server builds a positive identity map (old name → current name) for the rows that claim a saved service; a person who does «only some» keeps exactly the mapped services. A saved service no row claims is gone, **even if another service now has its name**: remove B and rename A to B in one save gives the renamed service to whoever did A, and whoever did only the old B is left with nothing (not the new B). Swaps work the same way.
- **`was_N` comes from the browser**, so it is believed only for a service the draft has now, once; the row that kept the name wins over a row that claims it.
- **Pasted lists and re-shown stale forms match by exact name only.** «c» is not «C». The paste confirmation says so before saving when it would leave gaps.
- **New services are never added to a restricted person.** «Every service» stays «every service».
- **Gaps block publishing.** A service nobody does, or a person left with no service: the checklist shows an alert naming them with links to Team (and Services), Team shows «A corrigir» / «Needs fixing», `/criar/publicar` (GET and POST) returns to the checklist, and `publishDraft` throws `SignupError('providers')`. The preview still works. The team page opens on the problem with the affected person's list open.
- **The team form refuses to leave a service uncovered** («Ninguém faz «X». Marque… ou tire-o em «Serviços e preços»»), nothing saved, as typed. *This changes earlier behaviour:* a lone person can no longer be set to «only some» of the services.
- **Overlapping saves cannot widen assignments.** `servicesRev` in the draft counts every change to the services (services save, change of trade). Both forms carry it. The services save and the team save each lock the draft row and compare it:
  - a team form made from an earlier list is refused before its ticks are read (a tick is a name and may now mean another service); it comes back with each person's services as saved, the rest as typed, and the current generation, so fixing and saving works;
  - a second services form is refused, re-shown as typed with rows matched by exact name, and saves on the next try;
  - the services save reconciles the team it reads under the lock, so it cannot overwrite a team saved in between.
- All messages PT and EN.

**New domain functions:** `reconcileTeam`, `teamGaps`, `hasGaps`, `saveDraftServices(d, services, origins, rev)`, `saveDraftTeam(d, team, rev)`.

**Checks run (fresh disposable database `reservo_svc`, dropped afterwards)**
- `npm run typecheck` clean; `git diff --check` clean; full `npm test` **98 of 98**.
- New test `sign-up services and team: renames keep…`: rename; remove B + rename A to B; swap; new service with everyone restricted (blocked, refused by the team form, both ways out) and with someone on «every service» (covered); pasted replacement with a case-different name; stale team form after remove + rename (PT and EN, nothing saved, saved state shown, then saves); two services forms with a swap in between (PT and EN, exact-name rematch); forged and duplicate `was_N`; publication, checking `staff_services` row by row and that no published service lacks a person.
- Two earlier tests were adjusted to the coverage rule (they had a lone person on «only some»): the HTTP team test adds a second person who does everything, and the browser test ticks services for Bruno and removes a third person.
- One run of the new test failed once at its first team save and did not reproduce in three later runs (two of the whole file, one of the full suite). Other files were being edited at the time; I could not tie it to a cause.

**Not done / for review**
- Not looked at in a browser by me: the checklist alert, the team page opening with errors, the hidden fields with `signup-services.js` (rows it clones have no `was_N`, which is right for new rows; the script was not changed).
- Publishing itself does not lock the draft: a services save landing between the last check and `applyClient` is still possible in theory. `draftSpec` keeps filtering unknown names, so the worst case there is an uncovered service, not a wrong assignment.
- Drafts made before this change have no `servicesRev` (read as 0) and may hold stale names; they show as gaps on the checklist and are fixed by saving the team.
- A row edited in place into a wholly different service counts as a rename; that is the intended reading.
