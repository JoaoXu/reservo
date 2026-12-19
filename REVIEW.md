# Independent review

Astra records findings and release evidence here, newest first. Attribute independent reviews to the actual reviewer, normally Claude Code, and separate them from Astra’s own tests. Search for the [backlog](TASKS.md) ID or relevant heading. Dated findings describe that revision only. A deployment record supersedes older release status only for the scope it covers.

**Entry format** — Date · ID · reviewer · revision/environment. For a finding include severity, reproduction, expected vs actual, owner and retest result. For release include the deployed revision, scope, rollback target, health, journeys and omissions. Identify self-checks, mocks and blocked checks. Return unresolved work to TASKS.md.

## 2026-12-19 · DOMAIN-01 · Astra self-check after 6dc4b3c

11 domain tests passed with mocks, plus typecheck and zsh syntax. Two mocked Terminal runs using a temporary home returned the same synthetic domain and a reconciliation on replay. Checked concurrent runs, missing replies, quote changes, mismatched records and skipped sensitive fields. Claude CLI unavailable. No authenticated registration, real payment, .pt verification, production changes or independent signoff.

## 2026-12-19 · DOMAIN-01 · Astra self-check · a53be83

Chromium on localhost:3281 using the owner's authenticated sandbox and local demo owner. PT desktop 1440px showed the previous CLI label available for both suffixes. A malformed double suffix returned 422. Mobile 375px showed both Google domains taken and a fresh mixed-case .PT label available under both extensions. Three successful searches took 1.1–2.6 seconds with no horizontal overflow. EN and provider failures covered only by previous local simulations. No orders, identity checks, DNS, production prices or payments exercised.

## 2026-12-18 · DOMAIN-01 · Astra self-check after 0de4f93

Typecheck and 185/185 tests passed on disposable Postgres, including CSRF, access, limits and provider error handling. Inspected Chromium results at 375 and 1440 in PT and EN with a fake lookup and local seeded demo. Invalid input, retry after failure, long name and success passed. Launcher hidden-input test reached healthz using mock authentication. Claude CLI unavailable. No independent signoff, authenticated dashboard lookup, purchase or deployment.

## LEGAL-01/R12–R13 · 18 December 2026 · 5b5a2fc

Claude Code Fable Medium static review found no blocker. Confirmed before and after deployment that production had only five December 13 and six legacy draft records, no earlier dated versions and no notices. Prior source archive matches e5c3496 byte for byte. Only §2.2 differs. Astra corrected the test timestamp comparison to use the immediately prior acceptance. Focused tests including the barber setup fixture and full isolated suite 177/177 passed, as did typecheck.

ECS 55 stable on digest dba5f8426e055d39c0252805d812e01db7fff86157a74224879fdcbbaace63c1 matching ECR. No migration or environment change. Health, Maré, booking and admin login HTTP 200. One current-edition check failed during mixed-version rollout. After drain all four PT/EN browser checks passed on the current text, noindexed archive, clause diff and retired proposal. Local authenticated checks in [handoff](PROGRESS.md). Rollback e5c3496 would hide the new edition, so prefer a forward fix after any new acceptance. No retroactive migration.

## LEGAL-01/R9–R11 · 17 December 2026 · e5c3496

Claude Code Fable Medium static R10 flagged missing bounded entry point. Added the one-off script, digest and reconciliation-only schedule. R11 found no scope escape. Changed audience or unconfirmed pilot blocks the remainder. Check actual delivery, not CLI exit status. Documented recovery constraints. Astra tested the image override and missing-date refusal locally under test configuration. Terraform validation, typecheck, 177 isolated tests and local visual checks passed. No provider send.

Released from 5a29093 with no schema or environment change. ECS 54 stable, one task matching ECR 9b65951294fae7427cde8265587f70a3dd54533886b655ce6f5035fc9e4f5593. Health and three Maré probes HTTP 200. Live PT WebKit 375 and EN Chromium 1440 saw login protection, public proposal 404 and current terms 200. One-off production preview using a process-local date only confirmed five businesses and two inboxes, one verified, zero notices. Live Stripe returned zero paid invoices, no further pages. Zero local platform subscriptions or fiscal documents in production. Rollback 5a29093 before announcement. Preserve any published proposal and ledger after a send.

## LEGAL-01/R7–R8 · 17 December 2026 · 5a29093

Claude Code Fable Medium static review found no blocker. Confirmed no marker use in eligibility or dispatch. Status and timestamp changes can reopen review. Customer or staff edits alone are not detected. Verify control before publication. Astra inspected the diff and tested typecheck and all 177 tests on disposable PostgreSQL. Local synthetic founder views at 375/390/1280/1440 PT and EN showed the label and correct pending count. No production founder session used.

From 80ac525 to ECS 53, no migration or environment change. Stable with one running task matching ECR 801e6fa06fe60a23f9fdbef0080b2ad93291761ef04df5d3a2953facc9deb58a. Four HTTP smoke checks passed. Live anonymous WebKit PT and Chromium EN redirected to founder login, public proposal 404 and current terms 200. Separate production read confirmed six reviewed, zero unresolved legacy records, five eligible, zero posted. All five past bookings retained, five suspended and one trial unchanged. Rollback 80ac525 ignores audit markers. Revoke a decision by superseding its audit entry per the [guide](docs/legal-access-review.md).

## BILL-03 and LEGAL-01 · 17 December 2026 · Astra self-check

Hosted sandbox recovery and repeat activation passed on app 80ac525. See [journey](PROGRESS.md). Focused test, typecheck, 177/177 tests on isolated PostgreSQL and diff checks passed. Only test and evidence files changed. No runtime release or independent review for this verification pass.

Production read-only counts showed zero platform subscription rows, zero fiscal documents and zero paused among six trials. No live subscriber to verify recovery or reconcile. Notice date and dispatch disabled. Of 11 non-demo records, five trials have the December terms and qualify for staged notice. Four of those have unverified email. The other six have the November draft and unverified email, five suspended and one trial. Each business has one owner with an address on file. Resolve legacy coverage individually, preserve acceptance history and recheck the audience before any approved dispatch. No messages sent or acceptance changed.

## BILL-02 · 17 December 2026 · restricted bookings

Claude Code Fable Medium, static reviews from c4dd933. R1 on 2711e33 found a high-impact bypass. Expiring a replacement Checkout deleted the only record distinguishing an ended paid plan from an unmanaged site. Fixed both abandonment paths in 0c6582c. R2 on 0c6582c flagged cancellation after failed collection, notice wording and unused billing identities. 383f7f7 keeps the arrears marker through replacement and expiry, clarifies trial emails and removes unlinked fiscal profiles on expiry. R3 on 383f7f7 found no blocker but flagged first payment processing, missing legacy records and POST notices. Astra changed the first-payment and form paths in 80ac525 and checked the diff. No independent review of that last delta. Dunning remains manual. Unmanaged sites remain exempt. Preflight found six current trials and zero subscriptions.

Astra ran a concurrent expiry on disposable PostgreSQL at 383f7f7. A locked booking waited for expiry, then failed without a customer write. At 80ac525 the added first-payment test left the trial date changed, causing later consent to be rejected as stale. Restored the fixture date between scenarios. Focused test passed. No runtime change.

Release 80ac525 from 4230ddd. Typecheck and 177/177 tests passed on isolated PostgreSQL after the test-only correction. Identical runtime paths. No migration. Reviewed service and task revisions with unchanged environment, InvoiceXpress review mode. ECS 52 stable, one task, digest 85535aecdb34b524bcc0f4a5ccce505e38812826f53d344fc302a7e7e5031dd3 matches ECR. Health, Maré, booking and admin login HTTP 200. Live WebKit 375 PT and Chromium 1440 EN before and after rollout rendered services and redirected anonymous billing access to login without page errors or horizontal overflow. Read-only production check found zero paused of six eligible. No live expired or paid business to exercise. Roll back to 4230ddd via the release procedure to reopen new appointments.

## BILL-01/R1 · 17 December 2026 · subscription review

Claude Code Fable Medium reviewed 782b2e6 to b599822 statically. No high-severity regression. Flagged missing suspension explanation, canceled trials excluded from reminders, manual enforcement and ambiguous mail replay. Astra added the explanation, included canceled trials and introduced an operator review list in 4230ddd. Duplicate concurrent claims are prevented. An uncertain mail outcome can still cause a duplicate on a later retry. The operations warning is not an enforcement mechanism. Verify delivery before any decision. [Sandbox evidence](PROGRESS.md).

Astra · 4230ddd. Typecheck and all 177 tests passed with isolated PostgreSQL. Terraform changes reviewed, image updates only with equivalent port mapping. No schema, billing configuration or terms dispatch change. ECS 51 completed with the expected ECR digest and zero failed tasks. Production read-only review query returned zero expired, ended and overdue cases. Health, Maré home, booking and sign-in returned 200. Unauthenticated PT WebKit 375 and EN Chromium 1440 requested /ops and /admin/billing and reached the corresponding sign-in pages. No live payment or fiscal issuance tested. Rollback image 53b2076 retains the earlier notice behavior.

## LEGAL-01 · 17 December 2026 · staged notices

R5 · Claude Code Fable Medium · static diff a2c7d42 to 233591f. Identified incomplete audience, missing provider evidence and date drift. Astra added provider reconciliation, minimal unverified-account copy, guarded retries, expired-banner handling and a stop on conflicting schedule dates. Suspended and ambiguous accounts remain visible for separate resolution. No automated cutover.

R6 · Claude Code Fable Medium · static diff a2c7d42 to d2bc2b1. Found a missing tenant guard, no recovery for unresolved accepted email and ambiguous provider responses. Fixed in 9370c31 and 53b2076. No reviewer ran tests. Astra checked founder and business owner screens, terms links and cancellation address in PT WebKit 375 and EN Chromium 1440 using synthetic businesses, plus an intercepted founder retry. Brevo production read-only probe returned HTTP 200 and an empty object for a synthetic reference. That is not delivery evidence. Before enabling dispatch, verify a genuine authorized delivery and reconcile the eligible audience. Keep both switches absent for rollback to c61e22a.

Production ECS 50 completed on 53b2076. Digest matched ECR, no failed tasks. Reviewed Terraform image revisions and service, unchanged environment and absent notice variables. Health, Maré home, booking and login returned 200. Live PT WebKit 375 and EN Chromium 1440 verified the proposed public URL returned 404, current public terms remained in force and unauthenticated preview access redirected to founder login. Read-only preflight confirmed scheduling and dispatch off, five eligible of eleven non-demo businesses. Five suspended and one trial with a different recorded version require review. No messages, acceptance writes or customer changes.

## LEGAL-01 · 17 December 2026 · reminder protection

R3 · Claude Code Fable Medium · static diff 76de636 to f9e4731. Raised a stranded reservation if token creation failed, missing operational recovery and possible duplicate POSTs on 5xx. Resolved in 5b9a9f4 with transactional preparation, per-business isolation, confirmed non-delivery retry and automatic retry limited to rate limits. Declined a manual override that could start suspension based on operator input alone.

R4 · Claude Code Fable Medium · static diff 76de636 to 5b9a9f4. No blocker. Highlighted the window between recording provider acceptance and setting the warning clock. Astra closed it in c61e22a and localized the retry history label. Earlier code could suspend after a failed reminder or in the same sweep as a late reminder. Preflight found five unverified accounts, none due. Roll forward if possible. Before reverting to e8e1316, prevent old housekeeping from running on eligible accounts. No schema change.

Astra · production ECS 49 completed on c61e22a, digest matched ECR, no failed tasks. Reviewed Terraform changes to app and migration definitions and service. No environment changes. Health, Maré home, booking and admin login HTTP 200. Live PT WebKit 375 and EN Chromium 1440 showed current terms and redirected unauthenticated preview access to founder login. Authenticated screens and recovery exercised locally only. No live reminder, suspension, formal notice or acceptance submitted.

## OPS-01 · founder credential handling

ECS 48 stable at e8e1316, image digest matched. Health, Maré home, booking and admin login returned 200. Live PT and EN sign-in rendered. Only after the manual version replaced the old task was a fresh invitation sent. Brevo confirmed delivery. A subsequent read-only check confirmed enrollment and a first sign-in, with no pending setup link.

17 December · Astra. Founder setup and calendar paths had been excluded from log masking. Matched router behavior for repeated slashes. Confirmed no active calendar feeds or pending setup token at the pre-reissue check. Existing logs were not altered. Typecheck and 176 tests passed. Local manual setup, login, logout, spent-link rejection and redaction of all six observed setup requests passed in PT WebKit 375 and EN Chromium 1440. No user secret was used for browser testing. Preserve log masking on any rollback.

## OPS-01/R1 · 17 December 2026 · 07d64f7

ECS 46 stable, image digest matched, rollback a175fc1. No environment or migration changes. Health, Maré home, booking and admin login returned 200. Live PT mobile and EN desktop login rendered, signed-out GET and POST redirected to login. Founder enrollment pending, no unresolved fiscal rows at last check.

Claude Code Fable Medium reviewed 8e4449e statically. No blocking findings. History fallback exposed the internal action name. Fixed labels and included the source and document IDs in 07d64f7. Astra retested both languages in the browser. Typecheck passed. 175/175 tests passed before the final presentation changes. Coverage includes pagination, refused draft, missing session, CSRF, unchecked confirmation, mismatched document, two concurrent submissions and one audit event. This records a human assertion, with no automatic proof of delivery or dashboard undo. Fiscal alerts observed locally in simulated mail. No genuine payment to verify a live alert.

## FISC-01/R4 · 17 December 2026 · a175fc1

Claude Code Fable Medium found rollback exposure, cumulative retry exhaustion and outdated runbook guidance in the first candidate. Astra changed the stored state to review, invisible to older issuing workers. Access holds remain visible, transient reads keep retrying and success resets attempts. Tests covered a mode change, refused access, eight transient errors, deletion without replacement, delayed refund and original linkage, no automatic issuance or customer sends. Restoring old Terraform with billing enabled remains unsafe. Use the paired staging rollback in BILLING.md. Do not switch modes with unsettled rows.

Synthetic founder UI in PT 375 initially overflowed by 16px. After CSS correction both PT 375 and EN 1440 fit. Founder setup still pending. Delivery flags require manual reconciliation and /ops lists only 20 rows. Founder alert delivery unverified. ECS 45 stable, deployed image digest matched. Health, Maré home, booking and admin login returned 200. Live endpoint rejected unsigned input, live portal, event subscriptions and secret separation checked. No signed live transaction, real payment or fiscal document generated by this release check.

## 17 December 2026 · FISC-01 · production activation check

Astra rechecked seller alignment, both configured document sequences, M10, zero tax and active registered series. Demo series appears in the account but neither receipt nor credit defaults offers it. Both internal drafts remain unissued. Attempt to archive the €39 draft returned HTTP 422. Stopped before touching €29. Do not equate archiving with resolution. AT credentials are configured, mode is manual and history was empty. No transmission verified. Require a reporting workflow and isolated provider verification before activation. No support contact, issuance or change of reporting mode.

## FISC-01/R3 · a9512db

17 December 2026 · Claude Code Fable Medium static review found no blocker for an atomic address and DPA version change with issuance disabled. Astra verified the provider preflight for an actual unissued receipt, not a linked credit. Earlier-draft holds can cascade. See the [recovery runbook](deploy/aws/BILLING.md#provider-warnings-before-finalization). No automatic replay.

Astra reviewed the application diff and Terraform plan. ECS 44 changed only the image and legal address, no migration. Rollback must pair aa28eab with the prior task configuration, never the updated address with the old DPA version. Earlier document snapshot kept in restricted local storage outside Git. During rolling overlap the previous document was still served intermittently. After old task removal live PT WebKit 375 and EN Chromium 1440 displayed the new DPA and verified address without horizontal overflow. Image digest matched. ECS stable and health, Maré home, booking and admin login returned 200. No production acceptance recorded by QA.

## Production aa28eab

17 December 2026 · FISC-01, ACCESS-03 · Claude Code Fable Medium, static R1/R2. R1 prompted distinct holds after finalization and clearer disclosures. R2 found no blocker for deployment with issuance off. P2 seller mismatches require manual recovery. Astra added [single-source recovery](deploy/aws/BILLING.md#recover-a-seller-mismatch) and tested the exact query in a temporary local table with rollback. One eligible row changed, repeat, existing document and uncertain delivery updated zero. An externally finalized draft might lack the final hold prefix. Always inspect the original. Legacy opaque links can still follow the saved draft lifetime.

Astra reviewed the application diff and Terraform plan, updated the app and migration task images without running migrations. ECS 43 stable, digest matched, rollback c8732d9. Production health, Maré home, booking and admin login returned 200. Chromium EN 1440 and WebKit PT 375 passed signup entry, password visibility, email transfer to password and recovery, synthetic recovery confirmation and privacy copy checks. No horizontal overflow or automated axe findings in the tested main regions. No production inbox test of the new alias. First-test publicly offered full online booking payment for a six-service catalogue. No booking or charge made. This does not verify subscription invoicing.

## Production c8732d9

17 December 2026 · ECS 42 completed with one running task matching the built digest. All four live smoke checks returned 200. No migrations, published terms, trial length, prices or financial switches changed. Previous image c61f151 lacks the activation guard. Before any rollback check for assisted drafts and pending activations. Roll forward if present. See [transition notes](docs/legal-access-review.md).

- LEGAL-01/R1 · Claude Code Fable Medium, static review of the initial working diff from dc8ef10. Found potential downgrade during mixed releases and founder-attributed assisted acceptance. Astra added the newer-version guard, owner activation and public route checks at 534f512. Existing warnings now give the actual deadline. Failed delivery recovery remains open.
- LEGAL-01/R2 · Claude Code Fable Medium, static review dc8ef10 → 534f512. Flagged pre-existing assisted tenants, mixed task versions, uploads and rollback. Read-only preflight returned zero assisted tenants and zero pending assisted drafts. No assisted work started during rollout. Astra protected uploads, replaced confusing inactive dashboard navigation with the activation screen and verified the final delta locally. Claude did not independently test the deployed image.
- ACCESS-01 · Real production Google sign-in with the authorized owner account opened an existing test dashboard and signed out. A separate Google signup correctly showed existing businesses and required an explicit new site choice. On the new task, the unpublished test business was retrieved with the saved design and seven services through a second Google login. Inspected the publication form without submitting it. Expired exactly the new synthetic draft after verification. No existing business edited or legal agreement accepted.
- Chromium EN 1440 and WebKit PT 375 passed live signup, email transfer, password toggle and generic recovery confirmation with no selected axe violations in main. Assisted activation and stale-version refusal tested locally only. No live fiscal or payment calls.
- PILOT-01 · Additional isolated PT mobile staff account saw the appointment in the agenda and the chosen employee in details. Staff received 403 for invoicing, billing, team creation and customers. Owner could open invoicing. A manual SQL simulation with sub-millisecond timestamps missed the exact stale-start guard. Repeating with minute-aligned times like the booking UI produced one simulated email record across two reminder passes, then the customer moved and cancelled. No real delivery. Manual invoice mutation coverage remains a separate integration test.

## Production c61f151

17 December 2026 · ACCESS-01 · Astra. ECS 41 completed with one running task and the built image digest. All four smoke endpoints returned HTTP 200. No migrations, price, checkout, issuance or terms change. Rollback image c0b55b7. See [local checks](PROGRESS.md) and independent reviews below.

Live Chromium 1440 EN and WebKit 375 PT passed signup heading, same-tab email transfer from sign-in to password to recovery, reveal and hide, and generic recovery confirmation. No overflow or selected axe findings in tested main regions. Brevo reported an English sign-in email delivered to the owner test mailbox at 17:33:30 UTC. Link unused. Authenticated chooser, password reset completion, saved draft return, expired billing screens and tenant boundaries verified locally only. Google provider simulated locally. No live charges, fiscal issuance or customer changes.

## ACCESS-01/R2

17 December 2026 · Claude Code Fable Medium · static review c0b55b7 → f7653bb. R1 blocker resolved. P2 sign-in email could be lost when a deployment ended the process after the HTTP response. P3 password processing time can vary by number of matching accounts and throttling. No measured disclosure. Astra reproduced the draft deadline boundary in local Chromium and WebKit with simulated clock and intercepted email. After edits and a save, the original one-hour link returned 404 two hours later in a fresh browser while the existing browser retained the edited business. Browser access still has its own seven-day limit.

## ACCESS-01/R3

17 December 2026 · Claude Code Fable Medium · static review f7653bb → c61f151. No release blocker in changed runtime and tests. Both dispatch paths drain on graceful exit. Astra tested failure isolation and sent SIGTERM to the actual local server with two simulated pending deliveries (250 and 450 ms). Both finished before exit. A crash or the existing ten-second shutdown deadline can still interrupt slow delivery. Synthetic Stripe events in the new lifecycle test exercise domain handling, not provider delivery. See [local checks](PROGRESS.md).

## ACCESS-01/R1

17 December 2026 · Claude Code (Fable Medium), independent static review of `git diff c0b55b7 7b6e552 -- src public test`. Astra checked all paths against the merged snapshot. Only Markdown changed afterward. **Changes requested.** No production changes.

- **P1 · Resumed access expires despite saving.** Astra reproduced locally using a disposable database. Create a verified synthetic draft with an introduction, set its deadline three seconds ahead, obtain the link through `resumeChoices`, and load it with `findDraft`. Call `saveDraftStep` with new text and wait past the original deadline. The resumed token now fails, although the original token still reads the edit and a new link is available. The row deadline moved but the link deadline stayed fixed. `signupResume` stores that same link token in the browser. Domain-level reproduction only. No lost saved data observed.
- **Retest criteria.** The active browser can keep working after a save without reopening email. Expired links cannot be freshly redeemed, and changing the verified address still revokes old access. Cover both deadlines in a permanent test and verify the actual browser journey.
- **Coverage.** The signature test in `test/integration.test.ts` adds a character, exercising a malformed token. Also change one character without changing length. In `src/web/google.ts`, a rate-limited membership is skipped. Test the partial result and ensure the owner has a clear fallback without revealing other businesses. Check the five-password and 50-row boundaries.
- **Unverified observation.** Email sign-in waits for provider delivery. Assess whether response timing differs materially before calling this a confirmed privacy issue. This review did not exercise external providers or certify a release.

## 17 December 2026 · Workflow check · local documentation only

Codex authored the workflow and checked links, operating-scope preservation and task IDs. In separate Claude Code 2.1.351 sessions, a tools-disabled check recovered the startup order and limits, and read-only handoffs identified QA-01 without claiming it. After clarifying review ownership, Claude correctly distinguished the deployed release from ACCESS-01 and the fiscal hold from a live incident. The CLI reported that workspace permission entries were ignored due to trust settings. No settings changed. This tested intake, not unattended implementation, application behavior or current production state.

## 17 December 2026 · Production c0b55b7

HOME-01 released only Salvia on top of 2a13c1d, the rollback image. ECS revision 40 completed. Typecheck and 169 release tests passed. Both production hosts served the exact stylesheet. PT and EN fit seven Chromium widths. No selected axe violations at 390 or 1440. Checked demo switches, FAQ and login. Mobile WebKit reached prices and signup in both languages. The live conditional VAT note takes an extra line on mobile. No pricing changes. The account updates remain local.

## 17 December 2026 · Salvia selected for the homepage

The family homepage uses the selected Salvia design directly. Removed the local comparison server and controls. The separate product tour and tenant sites retain their own styles.

Checked PT and EN at 375, 390, 430, 768, 1024, 1440 and 1920 pixels in Chromium. The PT first screen matched the saved A preview at 390 and 1440 within three RGB levels. No selected axe violations at either size. Verified template, business and dashboard switches, FAQ and sign-in. WebKit at 375 reached pricing via the mobile menu and opened signup in both languages. Typecheck and all 170 tests passed.

## 17 December 2026 · Local homepage comparison and account access

- ACCESS-01 covers the account changes only.
- Previewed three palettes at 375, 390, 430, 768, 1024, 1440 and 1920 CSS pixels without horizontal overflow. Inspected screenshots and ran selected axe checks at 390 and 1440. Switched palettes, collapsed the tray, changed salon styles, example businesses and dashboard views, toggled questions and followed sign-in at both sizes. Production homepage unchanged.
- Verified on WebKit 375 PT and Chromium 1440 EN with synthetic data. Checked signup, returning owner, preserving email from sign-in to password and recovery, show/hide, password reset and subsequent keyboard dashboard entry. Reopened an unfinished introduction in a separate browser via intercepted sign-in email in both languages.
- The editor upload test selected the first button on the login form, now the password toggle. Added checks for both toggle states and explicitly targeted submit. Typecheck and all 169 tests passed on the final run.
- Mailbox proof via Google or email lets users access matching verified self-service drafts with saved content. A business password remains scoped to businesses with that password. More than five password-enabled memberships or a full 50-row result requires email or Google for platform sign-in. Password recovery remains per business.
- The platform carries typed email between same-origin sign-in and recovery forms only with script and tab storage available. Signup codes and single-use dashboard links remain distinct. Clause 2.2 stays queued for a separately announced revision under 10.1. No live mail or provider calls for these changes.

## 17 December 2026 · ACCESS-00 · Dashboard chooser production evidence

2a13c1d reached ECS revision 39. Health and smoke checks passed and both hosts served the expected CSS. The public entry screens were checked live. The authenticated chooser used local synthetic accounts with the live stylesheet. Rollback image 0dd5621.

## 17 December 2026 · Dashboard chooser, local

Checked the sign-in and returning signup screens in Chromium 1440 EN and WebKit 375 PT. Verified keyboard access to the account switch and Enter through to the demo dashboard. Exercised long names using extra synthetic rows in the browser for layout only. No horizontal overflow or axe findings on the tested main regions. Typecheck and all 168 tests passed.

## 17 December 2026 · Production release 0dd5621

ECS revision 38 completed with one healthy task. All four release smoke checks returned 200. No migrations or changes to terms, billing or issuance. Previous image 7b846bb remains available for rollback.

Verified live signup, password login, recovery request and generic confirmation screens on Chromium 1440 EN and WebKit 375 PT. No horizontal overflow or selected axe findings in main. Brevo reported delivery to the owner's test mailbox. Left the link unused to preserve sessions. Verified the full password change and existing-business chooser locally only.

## 17 December 2026 · Returning owners and recovery, local

- Start /criar with an existing business email and verify it. Previously this led straight into a new draft. Now the owner can open a dashboard or explicitly continue creating another site. Fresh proof is required for dashboard links. Draft-only users still resume via their draft link or browser.
- The first browser run caught an origin check failure on “Criar outro site”. Sending the origin alone on the chooser fixed the POST without exposing the Google callback query. Retested with the original brief.
- Tested the password form, recovery request, confirmation, reset and subsequent password login on synthetic data. Checked six screens each with axe and Playwright in Portuguese WebKit at 375px and English Chromium at 1440px. No automated violations reported.
- Typecheck and all 168 tests passed using a disposable database. Email was intercepted locally and Google was simulated. Production delivery remains unverified. A process restart can interrupt recovery email dispatch. No terms change or production release.

## 17 December 2026 · Production release 7b846bb

Applied migrations 027 and 028 and deployed ECS revision 37. The web role gained read access to two Google credential entries. Billing remains paused and fiscal issuance is off. AWS reported a completed rollout and all four release smoke checks returned 200.

Typecheck and 166 tests passed. Checked PT mobile and EN desktop on live sign-in, signup and privacy with no axe findings in the selected WCAG checks, browser errors or failed resources. Verified redirect parameters and invalid state rejection on all three hosts. Completed real Google sign-in to a test dashboard and logout, Google signup to step two and email verification to step two via an owner-controlled mailbox. No site published. Two test drafts expire automatically.

### 17 December 2026 · Google production branding

Google Search Console verified marcame.pt via the additive Route 53 TXT record. Preserve this record. Google Auth Platform is now External, In production, with only openid and userinfo.email declared. Google approved the name, checkmark logo and public URLs. Published the approved branding and observed the name, logo, privacy and terms links on the real chooser. The production callback reached the business picker on both app.marcame.pt (English) and marcame.pt (Portuguese) with the owner's account. No sensitive or restricted scopes. The web service remains at 7b846bb.

Section 2.2 of the terms still describes link confirmation. Align that wording in the next versioned terms update. The new bilingual privacy notice has not received legal review.

**Draft for the next version of clause 2.2, pending review.** Retain the current accepted text in the meantime. Check the notice procedure in section 10.1 before publishing a new version.

> **2.2** No registo autónomo, o responsável confirma o seu endereço de email antes de criar o site, através de um código enviado por email ou de uma conta Google com endereço confirmado. No registo assistido, recebe uma ligação por email para confirmar o endereço. Uma conta sem email confirmado recebe um aviso ao 10.º dia e é suspensa ao 14.º dia.

## 17 December 2026 · Account access, local only

Previously an unverified email could reach publication. The first message carried the draft credential. Self-service now requires email proof before business details, and publishing checks the stored proof and locks the draft. Existing unfinished drafts must confirm before continuing. Assisted signup keeps its founder workflow.

Verified migration 028 locally, typecheck, 165 tests and Terraform validation. Tested wrong and correct codes in Chromium. WebKit phone and Chromium desktop completed the wizard through the publish form. The accessibility audit reached 72 screens with no serious or critical findings. A desktop selector enlarged the Google logo to the size of the site illustration. Scoped it to the figure and rechecked at 320, 390 and 1440 px.

Google testing used signed synthetic tokens, mock exchange and mock keys. Covered state, PKCE, nonce, audience, unverified and third-party emails, a shared mailbox, tenant separation and single-use handoff. Password sign-in for multiple businesses stays on the individual business dashboard. Email links and Google can access the matching businesses.

Production credentials and Google consent remain unverified. Keep Google disabled until client setup and an end-to-end check. See deploy/aws/README.md. Apply migrations 027 and 028 before rollout. Avoid overlapping old and new signup workers. A rollback must retain rotated draft cookie lookup and verified publication checks.

## 17 December 2026 · Single monthly plan, local only

The old team count affected Stripe as well as marketing. Verified €29 for 1, 3 and 6 staff against mocked Stripe, rejection of stale forms and preservation of pending and active legacy subscriptions. Migration 027 preserved legacy rows in an isolated database. Apply it before releasing code. Keep checkout paused. Once new subscriptions exist, rollback requires code that understands the marcame ID.

Full suite passed 163/163. After simplifying legacy label lookup, the isolated homepage test exposed a dependency on the themes test for two demo businesses. Added missing fixture setup. Final typecheck and five focused tests passed. Checked PT and EN pricing, expansion and signup in Chromium at 320–1920 px and WebKit at 390 px. No axe violations in the pricing section at 390 or 1440 px. Verified the trial dashboard has no checkout form. No live charges or invoices.

## 16 December 2026 · Shorter homepage and product tour, local only

The time picker illustrated a single rule and hid the actual owner controls. Replaced it with day and team previews, put the longer journey on /como-funciona and kept one graphite background across example businesses. The mobile homepage at 390 px fell from 8,103 to 5,885 px. Desktop at 1440 px fell from 6,963 to 5,047 px. The previous acquisition comparison predates this split.

The product screens are read-only captures of an isolated Maré fixture in PT and EN. Refresh with scripts/home-images.ts --tour on a fresh local seed. The explicit booking action opens the working demo and the payment capture stops before confirmation. No dashboard sessions or customer records are loaded by the public page. Dates are illustrative.

Verified type checking, 162 tests, PT and EN previews from 320 to 1920 px, Chromium and mobile WebKit, keyboard switching, opening the booking form, both editor views, links to pricing and the editor, and the platform sitemap. Axe returned no WCAG A/AA violations on the four tour views at 390 and 1440 px. No checkout or deployment.

## 16 December 2026 · Homepage acquisition pass, local only

Compared the 0375487 homepage with a light salon portfolio, a calendar-led opening and a compact dark studio composition at 390 and 1440 px. Kept the studio direction. A blind reviewer preferred it overall but favoured the old booking explanation and larger setup steps. Restored that explanation, enlarged the steps and named the selected example in the desktop booking button. At 390 px the first preview moved up about 80 px. The page grew from 7,445 to 8,103 px with visible deposit, rota and reminder examples. The impact on signup is unmeasured.

Reproduce the language issue by opening a demo in English then opening it from the Portuguese homepage. Both the website and booking links now override the previous demo language. Checked signup through step two including the brief and language switch, keyboard selection, reduced motion, anchor clearance, both editor views, template selection, calendar and demo booking starts. Chromium 320–2560 and WebKit phone checks passed. Typecheck and 161 tests passed. The accessibility sweep reported no serious or critical failures on 71 screens. A WebKit timeout during concurrent testing passed on isolated rerun. No changes to billing, checkout or production. The example screenshots remain in Portuguese.

## 16 December 2026 · Homepage preview and Maré gallery, local only

At 1440 × 768 select Maré in the homepage examples. The frame used to crop 367 CSS pixels from the image and meet the next section without a bottom border. The original 840px capture also ended inside the photograph. Recaptured all three desktop previews at 1280 × 968 and scaled each complete frame. Checked image ratios, clearance and overflow in Chromium at 375, 390, 430, 600, 601, 768, 1024, 1440 and 1920 and WebKit at 390, 600, 601, 768 and 1440.

Maré previously repeated all four alt descriptions as visible captions. Its local example now pairs the treatment room with the massage, keeping both descriptions accessible. Verified the Sereno editor after saving and reopening with captions off, on and off again. Editorial and Linha share the preference and retain their prior default. Existing stored demo content needs a scoped gallery update at release. Do not reseed a shared database.

## 16 December 2026 · Creator field test and homepage refinement, local only

Reproduction on edc78b9 in a disposable local environment. Accept the first design, skip optional checklist pages and publish. The owner's login address appears in public contact information and the business accepts the preset rates and hours. From a text-only hero, upload a cover, save and publish. The picture remains hidden on all eight tested businesses. Paste a single 190-character token in the introduction to reproduce clipping across all ten families. When switching themes on a phone the heading fades in from empty again on every preview.

Reproductions and fixes are covered in the [creator evaluation](docs/creator-field-test.md). Private sign-in address, explicit public opt-in, server-side confirmation of unreviewed rates and hours, photo placement with undo, long-word wrapping, new-site identity and motion-safe preview. A private home studio was tested separately with the new lashes preset. Existing sites were left in place. The [marketing review](docs/homepage-refinement.md) covers navigation, layout, three colour treatments and motion. I independently checked Chromium 320–2560 and WebKit phone flows, plus the wizard, build, typecheck and 161 tests. Known limits include sparse photography, team setup, fabricated menu risk when owners approve suggestions without reading, and a 68 ms rise in median throttled homepage LCP. No production changes.

## 16 December 2026 · Creator showcase

The three live examples on 7abf6e7 still served the old direction stylesheets. The previous visual review tested that the examples worked but failed to verify their design generation. Added a check for each named demo's actual family, real editor captures and site conversion tests. See [visual review](docs/showcase-review.md). Protect the demo data by styling in place. Never use seed on live businesses.


## 16 December 2026 · Production release a78fa2d

Migration 026 succeeded, the service stabilised and all public checks passed. Trial use only. The first-screen price needs the same VAT qualification as the full price table when billing is off. Covered in the follow-up with both language variants. See [production verification](docs/product-review-2026-12.md#production-verification).

## 16 December 2026 · Product and billing readiness

See the [product review](docs/product-review-2026-12.md) for the updated release checklist and evidence. Earlier snapshots below are historical. The manual salon queue requires migration 026. Keep paid checkout and fiscal issuance off pending identity and fiscal verification.

Reproduced home-visit disclosure by saving a street and enabling mobile service, then opening the site, confirmation and calendar. Publishing a changed profile could also leave the old page visible within a minute. Verified the corrections on synthetic data. Original accessibility automation timed out on a retired selector. The final run covered 70 screens. Repeated the full suite on isolated PostgreSQL with 148 passes.

## 2026-12-16 · InvoiceXpress provider verification

- Correction to earlier account checks. The general MARCAME series ID 6693996 is unsuitable for the worker. The authenticated document defaults give receipt ID 6693998 and credit note ID 6694003. Both offer M10 and the same PT ISE rate 1225859. The corrected setup script verified all three using the stored AWS key. Terraform rejected zero and duplicate IDs.
- InvoiceXpress's non-persisting calculator returned the expected total and zero tax on €19, €39 and €59 for each type, plus credits of €15, €24, €0.01 and €38.99. A Stripe sandbox subscription paid €39 and received two successful refunds of €15 and €24. Feeding the payment and refund data twice each through the isolated worker yielded one simulated receipt and two simulated credit notes. Production's fiscal queue was empty at inspection.
- One user-authorized draft only, marked as an internal test. No buyer NIF, email or real charge. The create response returned draft, M10, EUR 39 and zero VAT. The GET response had the configured seller number, nested client fiscal field and correct line tax. The PDF showed the exemption, M10, €39 and Rascunho in the NIF fields. Neither future-date nor earlier-draft warnings were present before finalization. Leave the test unissued.
- Release hold. The organization name on the account is the brand. Verify the legal seller name and address before issuing. An anonymous draft does not validate a B2B buyer, final numbering, ATCUD, QR code, reporting, delivery or a linked credit note. No support contact requested by owner. Keep checkout paused and issuance off.

## 2026-12-16 · Subscription webhook deployed with fiscal issuance off

- Release `82d97a3` applied migrations 022–025. The production app task uses the two billing secret references. Verified the current AWS InvoiceXpress key against the selected series and tax via read-only requests. The prior checks below describe earlier states.
- The new Stripe platform endpoint is enabled for invoice.paid, refund.created and refund.updated. A synthetic non-billing event signed with the dedicated secret returned 200. Invalid and Connect signatures both returned 400. This checks signature isolation, not Stripe delivery or actual fiscal processing.
- Checkout is paused, billing disabled and InvoiceXpress mode off. Staging records matching events for later review. The live Stripe portal is active. No customer charge, email or fiscal document was used for verification.
- Independent checks passed for TypeScript, all 128 tests on a disposable database, key setup with fake CLI responses, Terraform validation and a clean post-apply plan. The tests now cover missing profiles, credit notes after uncertain delivery, access refusal and recovery, and bilingual ops alerts.
- Before enabling issuance, validate isolated end-to-end issuance and credit notes, M10, seller registration and receipt output, review queued events, and verify real Stripe delivery. A persistent permission error can hold other documents. Monitor the founder dashboard.

## 2026-12-16 · Production billing preparation

- Applied a targeted Terraform plan containing only two new Secrets Manager entries. Verified both had no versions and the running ECS service was healthy at 1/1. Neither key was available to the running task. A separate full plan showed task replacements and an OpenAI IAM change. That plan was not applied. With billing disabled neither planned task definition referenced billing credentials.
- Before release, test a signed paid event for a missing billing profile. A successful response without a queue record prevents Stripe retries. Also test a refund after a finalized receipt has an uncertain email delivery. Issuance must stay idempotent and a delivery error must not suppress a credit note.
- The [InvoiceXpress change-state contract](https://docs.invoicexpress.com/v3/invoices) lists a .json suffix. Align the worker and test double with the documented path. Check handling of provider authentication failures before release. Never infer successful provider finalization from mocked responses.

## 2026-12-16 · InvoiceXpress read-only check passed

The owner ran the local check with the account key and reported successful authentication and list matching. MARCAME maps to `invoicexpress_sequence_id = 6693996` and Isento PT ISE maps to `invoicexpress_zero_tax_id = 1225859`. These IDs are specific to this account. The check did not persist the key, create a document or configure AWS.

The current Terraform billing switch selects issue mode even when checkout is paused. Keep billing disabled during setup. Verify the M10 draft and issuer identity in isolation before enabling issuance.

## 2026-12-15 · InvoiceXpress connection follow-up

The owner completed AT setup. The dashboard now shows an active AT connection, registered default MARCAME series, and default Isento 0% PT (ISE). This supersedes the earlier account checks. API authentication, provider response shapes, effective Article 53 status and M10 on actual documents remain unverified. Keep issuance off.

The local read-only check uses the v3 series and tax lists. It rejects ambiguous IDs, unexpected data and multiple pages. A successful result identifies candidate IDs only. It does not configure the service, validate the seller or issue a document. The original 125 tests passed on a disposable local database. Three additional mocked checks cover read-only requests, mismatched data and suppressed error details.

## 2026-12-15 · InvoiceXpress account review

The subscription screen now shows X10 monthly and zero documents used. The existing account is a paid account. Do not treat it as an isolated development environment. The AT connection is inactive and the default series is unregistered. The default tax is IVA23. An Isento entry exists, but its displayed region is unknown. Verify the exemption and M10 mapping on a safe draft before enabling issuance. No credentials, fiscal documents or account changes were made in this review.

Follow [InvoiceXpress’s AT setup guide](https://invoicexpress.helpscoutdocs.com/article/334-guia-passo-a-passo-para-criar-e-registar-series-e-obter-o-atcud) for the WFA and WSE sub-user. The seller must enter the credentials directly in InvoiceXpress. The dashboard login does not configure the application API.

## 2026-12-15 · Article 53 and fiscal documents

- **Release hold** — The owner reports eligibility. The effective registration, seller details, registered series, zero-rate tax, fiscal obligations and real provider output are unverified. No InvoiceXpress account yet. Do not equate Stripe PDF validation with validation of a Portuguese fiscal document.
- **Scope** — Domestic Portuguese business subscriptions only. M10 and the exemption notice are applied to the fiscal draft. A checkbox confirms domestic establishment. An address mismatch or a payment finalized on a different day is routed to review after payment. Agree handling of delayed receipts, non-PT addresses and withholding before opening checkout.
- **Recovery** — Duplicate webhook deliveries and a lost draft response reuse the document reference. A delivery timeout requires manual reconciliation. Stripe and InvoiceXpress must be reconciled separately for missed events. The founder dashboard displays exceptions without recipient details.
- **UX** — Verified the Portuguese form and invalid NIF handling at 320, 390 and 1366 pixels. The identifier stays out of the URL. No live configuration changes or fiscal document issuance during this phase.

## 2026-12-15 · Live Stripe follow-up

Chrome sign-in completed. Created and reopened the separate live “Marca-me · Subscrições” configuration. Payment updates, invoice history and period-end cancellation are enabled. Pause, quantity changes and switching plans are disabled. The original default pause option was restored. The dedicated portal ID is in the ignored local Terraform settings, with billing off. Terraform validation passed. No infrastructure apply or app release.

Stripe Tax shows Portugal as the head office and prompts for setup. This does not establish the seller’s VAT regime. Confirm the VAT regime and fiscal invoice and credit note process before enabling customer charges.

## 2026-12-15 · Production subscription readiness

The running ECS service has the three seller identity fields set. Subscription checkout is off and the portal configuration ID is absent. The authorized CLI profile only has test access. Chrome requires sign-in. No production changes were made.

Local Terraform now passes the two billing settings only when enabled. Validation and four isolated Terraform plans passed with synthetic inputs. They cover default-off, missing portal, missing seller and complete configuration. They do not verify the live ID, Stripe account or tax registration.

Before enabling, verify the seller's VAT regime and how fiscal invoices and credit notes are issued and reported. The sandbox PDF does not resolve those questions. See [AT VAT regimes](https://info.portaldasfinancas.gov.pt/pt/apoio_contribuinte/questoes_frequentes/pages/faqs-00101.aspx) and [AT series and document identifiers](https://info.portaldasfinancas.gov.pt/pt/apoio_contribuinte/questoes_frequentes/pages/faqs-00594.aspx). Use a dedicated live portal with invoice history, payment updates and cancellation at period end. Verify pause and plan switching are disabled. Keep subscriptions off pending these checks.

## 2026-12-15 · Stripe sandbox verification

- **Checkout navigation** — An HTTP test saw a valid redirect, but Chromium blocked the cross-origin redirect after POST under the site’s form policy. Both actions now return an uncached same-site document with immediate navigation and a fallback link. Verified the full dashboard → Checkout → dashboard → portal path with a free trial. The browser displayed Subscription confirmed and Stripe reported zero due.
- **First invoice** — Advancing the sandbox clock beyond trial expiry returned active with a draft invoice, then past due on decline. We now expand the latest invoice and show processing until paid. Paying the same invoice with a replacement payment method restored active status.
- **Portal** — Stripe initially offered pause. Require a dedicated portal configuration, with payment method updates, invoice history and end-of-period cancellation enabled, and pause and plan changes disabled. Verified the restricted portal. Tested cancellation separately and observed the scheduled end date in the app.
- **VAT** — Without a sandbox registration the Equipa checkout showed zero VAT. With a temporary standard PT sandbox registration and Lisbon test address, the hosted charge and paid Stripe invoice agreed at €39 + €8.97 = €47.97. This checks one scenario only. The live tax registration and fiscal invoicing setup remain unverified.

## 2026-12-15 · Owner subscriptions, local review

- **High** — Open checkout during a trial, then extend the trial from operations. The two dates could diverge. Acceptance and extensions now lock the same tenant, and an extension is refused while checkout or a subscription is outstanding.
- **High** — Returning to the dashboard with a fabricated session ID must never activate a plan. Tested a forged URL, foreign subscription metadata, a tampered price, missing consent, repeated checkout, payment failure and recovery with a fake Stripe API. Only the server's stored checkout and matching Stripe record can change state.
- **UX** — Tested the desktop sidebar and mobile More menu in Chromium at 320, 390 and 1366 px. Checked the required checkbox, Portuguese and English text and the link to the contact form when no support address is configured.
- **Release hold** — This is a local implementation. Hosted Stripe pages, tax calculation, invoice issuance and portal cancellation still require sandbox validation. No automatic suspension, deletion or paid plan changes.

## 2026-12-15 · Notifications

- **High** — The worker marked up to 200 reminders sent before attempting delivery. A rejected request or restart lost messages. Each attempt now has a record before dispatch. The booking timestamp is set only after provider acceptance for the same time. Explicit transient rejections have bounded retries. An uncertain outcome is left for review to avoid replaying a message that may have arrived.
- **High** — Demo businesses and log-only channels must not report success. The booking panel now distinguishes accepted, unconfirmed and skipped attempts and omits recipient addresses, provider errors and message bodies. The old sent records are not presented as evidence of acceptance.
- **Medium** — The reminder window includes today. Fixed both languages to state the date instead of assuming tomorrow. Checked app-generated action links, stale changes, simulated failures, recovery, cancellation and mobile resend feedback.
- Live checks covered the scheduled trigger and a single platform test email. The provider accepted the request. The event report had no matching delivery record during the check. SMS and WhatsApp remained disabled. The tests used fake provider responses for booking content and retries. No real booking was needed.

## 2026-12-15 · Owner dashboard redesign

- The older team calendar passed one-based months into a zero-based date constructor. Verified the new week strip and selected day use the same local date, including Monday-first week navigation. Existing appointments for inactive staff now have a column.
- Followed a booking into the client profile and back to the appointment. The first directory draft linked all appointments to the past tab. The new link filters all statuses by customer ID, with paging. The customer directory and profile links are restricted to owners.
- Corrected clipped controls on narrow phones and reduced wrapping on booking detail pages. Tested a fictional five-appointment day and an empty week at 320, 390, 768, 840 and 1366 pixels in Chromium (PT) and WebKit (EN). Checked team/list switching, week navigation, opening a booking, profile history, search, filters, sorting and the new-booking form. No page-level horizontal overflow observed.
- Scope limits include drag-and-drop rescheduling and attendance corrections. This release keeps the existing appointment actions.

## 2026-12-15 · Booking and dashboard audit

Claude Opus 5.5 High reviewed the paths independently and reviewed the payment patch again. Reproduction and verification used fictional businesses.

- **High** — A stale confirmation or resend after cancellation could send an invalid confirmation. Reject outdated actions and check current status when preparing the message. Resending no longer duplicates the owner's new booking alert.
- **High** — Two tabs could both record the same partial payment. Recheck the displayed paid amount and balance under lock. A completed appointment with money due still accepts payment. With a simulated Stripe checkout, delivery of the expiry event during a cash payment kept the slot confirmed. An online payment already completed before its webhook prevented the manual charge.
- **High** — In the dashboard an upcoming slot inside the public lead time could be offered then rejected. The walk-in test covers the same time accepted for staff and refused online. Eight simultaneous requests for one person sometimes waited over 20 seconds for database deadlock retries. Serializing inserts per business and local day preserves the single winner. Three additional concurrency runs passed.
- **Medium** — Alphabetic searches returned unrelated people through an empty phone filter. Verified searches by name, formatted number and missing name. Delayed availability errors no longer erase a later answer. A failed request offers retry. Rescheduling retains date and staff choice on changing windows and retrying a taken time.

Local Chromium completed booking, rescheduling and cancellation in Portuguese and English. Mobile owner checks covered the agenda, booking list, customer search, account, creating and cancelling a walk-in and the new email sign-in link. Integration checks covered publishing, founder sign-in, trial extension, suspension, reactivation and assisted access. No real payment or external email was required.

Remaining work includes correcting mistaken attendance status, subscription billing and independent delivery testing with the external providers. Email links restore dashboard access. Changing an existing password still requires the current password.

## 2026-12-15 · Six-trade generation audit

Five initial briefs lost text because “escolha a hora” triggered duration validation. The regression test distinguishes choosing a time from claiming a duration. Replayed six fictional briefs through GPT-6.3 Astra via Codex with the generation schema, then through local validation and rendering. All 18 proposals reached booking in Portuguese on mobile and English on desktop. Photos were present for three trades. No production API call was made.

Claude Opus 5.5 High reviewed the outputs. The final prompt adds guidance on service translation, specialisms, solo practitioners and price visibility after this sample run. Generated copy still merits owner review.

## 2026-12-15 · Concurrent saves and AI previews

Reproduced on a fictional business by changing an unsaved headline, switching to Style and saving a new palette. The previous native submission interrupted the text edit. The queued save now preserves the text and updates the revision used for its later save. Cancel restores the most recently saved style. An out-of-date second tab receives an error and keeps its unsaved choices, even when the server redirects to a page with valid form tokens.

Claude Opus 5.5 High reviewed the AI preview changes and identified two further issues. Saving during generation could cause the next prompt to attach to the older job, and a single failed poll could end tracking. Verified a new request on the current draft supersedes the obsolete job while an old tab cannot cancel the new one. Verified temporary network failure recovers by polling the same job. Cancellation, switching tabs and late results are covered by offline tests.

Type checking and 118 tests passed. WebKit phone and Chromium desktop and tablet editor checks passed. Rechecked logo upload, removal and undo, tab indicators and a two-tab stale save locally. AI tests used a mock provider.

## 2026-12-15 · Style editor and signup

Reviewed the [50 site references](docs/designer-references.md) and the two new renderers. Reproduced the following issues and verified fixes.

- Open a photo-led Aura site at 320, 390 or 430 pixels. The backing arch used to extend past the viewport. The inset now respects the page gutter.
- Choose a light palette on Noir. The original black photo overlay obscured dark lettering. Its tint now follows the palette background.
- Apply an AI proposal with a font or palette outside the theme’s short list. Signup previously fell back to the starter combination. The full registry now survives validation and provisioning.
- Open Style on a family site. Logo management used to be available only in the older style form. Verified upload, colour sampling, save, removal, undo and restoration with a fictional tenant.
- Preview a style with generated headline text and an alternate photo. The editor keeps the original section data. The separate signup generator can still create starting content.

Local checks passed with a disposable Postgres database. TypeScript, 111 automated tests, 8,580 combinations of theme, palette, font pair and density. Chromium and WebKit each passed 240 layout checks across ten themes, PT and EN, with and without photos at 320, 390, 430, 768, 1024 and 1440 pixels. These checks cover overflow and booking links, not a visual sign-off on every possible combination. Exercised service booking links at 320 and 1440 for each family and completed phone and desktop signup checks through the unpublished final step.

The mock AI browser flow covered three proposals, switching between previews, returning to the draft, applying a proposal, preserving copy and undo. Real provider output quality, production CDN logo sampling and deployment remain unverified. When the browser cannot sample a logo, direct colour entry remains available.

## 2026-12-14 · Tipo salon redesign

Compared [W Hair Experience](https://www.whairexperience.com/) and [Cut & Shout](https://cutandshout.pt/) on desktop and phone layouts. The new Tipo uses an original photographic cover or a centred type-only introduction. All three palette keys and existing font choices remain valid. New designs default to Bodoni Moda and Instrument Sans. The previous colours change on existing Tipo pages, too.

Claude Opus 5.5 implemented service, team, gallery and footer styling. Codex reviewed and adjusted it to honour the selected fonts. The embedded mobile preview showed duplicate booking actions. The floating action is now limited to full previews and public sites, with integration coverage for both preview sizes.

Verified all three palette choices in WebKit and Chromium and checked 80 layout combinations across five fictional sites, eight widths and two languages. Completed four local bookings through both the service picker and the suggested times and verified owner visibility. Physical devices and arbitrary owner photos remain outside the test sample.

## 2026-12-14 · Salon and wellness design audit

Codex and Claude Opus 5.5 reviewed mobile and desktop screenshots independently. Reference sites included [Hershesons Fitzrovia](https://www.hershesons.com/pages/berners-street), [Fellow Barber](https://www.fellowbarber.com/), [Townhouse](https://townhouse.co.uk/) and [The NOW](https://www.thenowmassage.com/). We looked at booking prominence, imagery, service information and hierarchy. The shipped graphics and layouts are original.

- Create a single-person salon, barber, nail studio and massage practice without photos. Three previously opened with the same red headline, including a split word on the nail site. New recommendations use Editorial, Noir, Aura and Sereno respectively. Check the headline, an available time with the correct service and the booking action. A long menu still favours Linha. Existing owner choices remain intact.
- Compare Casa Lume and Estúdio Onze with photos at 390 and 1440 px. The editorial intro and actions previously fell below the desktop viewport. They now align with the top of the photo. The geometric layout pairs copy and a square photo on desktop. Check 820 and 821 px at the layout switch.
- A sliver of a booking link used to hide the floating action. Now the link needs 90% visibility. Seven sites across eight widths in Portuguese and English passed the initial viewport, text clipping and mobile booking checks. No automated check substitutes for a physical device.
- Walked signup to the publish screen in WebKit and Chromium. Separately provisioned four local businesses using the actual starter generator. Tested standard booking and preselected openings, a simulated 429 followed by retry, confirmation and owner visibility for each. Corrected the service label and replaced massage-specific prompts for unrelated trades. The existing limit was unchanged.
- AI output was mocked in the suite. No live customer bookings, paid generations, charges or outgoing reminders were used. This is a visual and booking release gate, not a full accessibility or payments certification.

## 2026-12-14 · Release gate for overlapping saves

Delay the first save, submit two different edits on the same form and one on another section, then keep typing. The original code sent the same revision and the response arriving last replaced newer tokens. The new browser test failed before Claude's fix and passed afterward. Saves now retain submitted values, take the latest revision at dispatch and keep later edits unsaved. Opus 5.5 reviewed the queue. An HTTP success page without draft tokens cannot clear the unsaved state.

## 2026-12-14 · Inline editing and section design, local only

Tap the main headline, type into the preview, and check the sidebar field. Escape restores the previous value. Save writes a draft, then Undo restores the original headline. Section design groups existing layouts and background choices. The top bar flags unsaved changes and disables publication until forms are saved.

WebKit touch emulation initially produced touchend without a click. A stationary tap now selects the field. The editor screenshot script exercises inline typing and Escape on WebKit and Chromium. A separate Chromium touch check scrolled 346 px without opening an editor, then saved and undid a headline change. All 99 tests passed, with mock AI only. Physical iOS keyboard behavior remains unverified.

## 2026-12-14 · Local visual editor pass

Codex implemented and tested this pass directly. To reproduce on a fictional site, open Website → Sections. Drag the second handle below the fourth row, reload, and confirm the order. Focus a handle and press Arrow Up. Use + on the second row to insert Text and photo. Confirm it lands third and previews two paragraphs while typing. Click a preview headline, edit it, switch back to Text and photo and save only that section. Its outline summary should refresh while the headline remains marked and visible in the preview. Reload should warn before losing the headline.

Passed in Chromium with the Maré fixture on an isolated database. Desktop and emulated touch covered dragging, field focus, preview, save and reload. Keyboard and cross-section unsaved edits were checked on desktop. TypeScript, diff check and 99 automated tests passed. AI tests used mocks. Real-device Safari and a live AI request remain unverified. Field targeting uses supported text markers. Other clicks open section controls.

## 2026-12-14 · Production revision 21

ECS completed the rollout of image `d561f72-10f6c4055c83` (base commit plus the release diff, asset version 34). No schema changes. The live health, demo homepage, booking and sign-in endpoints returned 200. An unpublished synthetic mobile signup generated three AI proposals, opened the large preview and preserved the selected headline through reload. The same draft passed the rename collision, stale team tab, direct publish guard, pasted menu and reassignment recovery checks. The first browser run stopped before generation because the test matched both Generate and Cancel. Targeting the submit button fixed the walkthrough.

## 2026-12-14 · Local follow-up after the release

Independent verification passed all 98 tests on a disposable database, TypeScript and the diff check. The stale team form now checks the service revision before validating outdated ticks.

- Two people, one service each. Delete the second service, give the first its name, and save. Only the original first provider should keep the renamed service. Reopen Team in another tab that still has the old list, submit it, and verify the saved assignments survive. Independently passed in Portuguese and English using synthetic drafts.
- Paste a replacement price list with one retained name and one new service. The checklist names the missing assignment. Going directly to Publish returns to the checklist until someone is assigned. Both languages passed. Phone WebKit and desktop Chromium also preserved a restricted assignment after rename with an unrestricted teammate.
- AI proposal requests now ignore late status responses after cancellation. Simulated a delayed poll and a lost generation response in both languages with a local fake provider. Retry reused the original request ID with one provider invocation. Checked the proposal layout at 320, 390, 768, 960, 1024 and 1440 CSS pixels. Preview images open the large preview and each result offers the alternate language.

## 2026-12-14 · Production release d561f72

The production migration exited successfully. ECS revision 20 completed its rollout with both AI generation and site families enabled. The live mobile-width signup test generated three proposals, opened the first preview, selected it and verified that its headline persisted after reload. The synthetic business stayed unpublished. Health, demo homepage, booking and sign-in endpoints returned HTTP 200 after rollout.

At 20:09 UTC the load balancer reported a healthy target and ECS reported one running task out of one desired. A CloudWatch query from 20:04:32 through 20:09:07 UTC scanned 18 log records with no matches for application error/fatal levels or uncaught-exception signatures. The task has no daily AI budget override and inherits the release default of USD 20 per day in estimated usage.

## 2026-12-14 · Creator interactions

Final independent run passed all 95 tests on an isolated local database, TypeScript, and both browser walkthroughs.

The previous screenshot walkthrough visited the services page and pasted a price list. It did not click Remove or check what the draft contained on reopening it. The permanent walkthrough in `scripts/signup-shots.ts` now exercises the controls and asserts visible state and saved values on phone WebKit and desktop Chromium.

- Services now exposes one Add service button. Removing a row immediately shows Undo, and restoring a row preserves unfinished edits. The form rejects removing every service. A rejected save retains row order, removal choices and the entered price beside its error. A blank price requires correction and an explicit zero is valid.
- Opening a full preview or editing photos from the theme picker and returning restores the selected family and palette. The walkthrough loads all eight family previews with the entered business name.
- The check covers location validation and persistence, team service assignments, invalid opening hours, removal and undo for people and photos, uploading a cover and saving its removal, and the final address checker after editing and clearing it.
- Reproduced horizontal overflow on the Team page at 320 CSS pixels. The weekday now sits above the time fields on narrow screens. Rechecked services, place, team, photos and the publish form at 320, 390, 768 and 1440 pixels in both languages. Automated WCAG A/AA checks on business, style, checklist and those five forms returned no violations in the scanned states.
- Rechecked mobile editor conflicts using two tabs. An old theme choice after Undo and a new edit could not overwrite the new branch. A conflicting section edit kept the first save and offered reload. Switching the Studio hero from photo to type and back retained its image. Mock AI generation, preview, selection and retry also passed in both languages.
- The old draft media limit counted staff portraits against the ten slots intended for the cover, logo and gallery. The storage allowance now accounts for eight team portraits and temporary files from one replacement submission. The visible gallery limit remains eight.
- Scope is local synthetic data. Browser checks use device emulation. The integration suite exercises publication and draft concurrency. Real mail delivery, payments and live model output require separate verification.

## 2026-12-14 · Local checks

- Verified Ferro mobile page width at 360 and 390 px after fixing the oversized grid. The introduction and WhatsApp link fit. The mobile language switch works.
- Verified Navalha Fade opens on the first available day. Choosing a closed Monday preserves the choice and offers a working shortcut to Tuesday. Price and duration stayed at €18 and 40 minutes.
- Verified Estúdio Onze gel polish (€22, 45 minutes) and Casa Lume Balayage (€120, 180 minutes) open on a day with times. No booking was submitted.

## Open checks

- Review all eight themes on the same business, including long names, sparse photos, large service menus and a no-photo case. Confirm contrast and no page-wide overflow.
- Walk through creation, theme switching and undo on mobile. Check exactly one prominent booking action, stable service selection and an accessible retry after connection failure.
- Confirm protected facts, tenant isolation, manual fallback and AI disabled by default before recommending release.

Codex records findings here with reproduction steps and expected results. Claude records fixes and evidence in PROGRESS.md. No production approval is implied.

## 2026-12-14 · Draft history and theme gallery review

- **P1 — A stale edit can pass the version check after undo and a new edit.** In a fictional draft, save theme A and open its editor in a second tab. In the first tab, undo theme A, then save theme B. Submit the old theme form from the second tab. `saveDraft` reuses the same `head` when it replaces the redo branch, so the two different states have the same `{draftId, head}` and the stale form is accepted. Expected: refuse the stale submission and preserve theme B. Use a write generation that advances independently of the undo cursor and add this branch sequence to the integration test. See `src/domain/sites.ts` (`saveDraft`, `draftToken`, `stepDraft`).
- **P1 — Existing section saves bypass the draft version check.** Open one section's edit form in two tabs, save a text change in the first, then save different text from the second without reloading. The existing handlers in `src/web/admin/pages.ts` call `saveDraft` without `expect`, so the second save can overwrite the first. Expected: reject the stale change. Apply the same check across draft-mutating editor paths and cover the two-tab flow.

Both findings are from source review. `npm run typecheck`, `git diff --check` and all 33 unit tests passed on the reviewed working tree.

### Mobile visual review

Reviewed the 390 px first-screen captures for all eight families on Casa Lume and the no-photo fixture. Éditorial, Noir, Aura, Linha and Tipo have identifiable compositions at this width. Studio and Future are too close: both stack a heavy sans headline, short intro, filled booking button alongside WhatsApp, and a landscape photo. With no photo they still use the same headline and action arrangement above a boxed availability panel. Give Studio the planned image-led hero and a stronger typography-led composition without a photo, then recapture both fixtures alongside Future. Compare `same-{studio,future}-390-first.jpg` and `bare-{studio,future}-390-first.jpg` in `.playwright-mcp/shots/fam5/`.

Desktop comparison at 1440 px covered all eight Casa Lume first screens. Studio and Future are visually distinct there. Full `npm test` passed 80/80 against a separate disposable local PostgreSQL database, including the booking availability browser test and the previously intermittent schema-2 conversion. The two stale-write cases above still need targeted regression tests.

### Follow-up on publish and discard

**P1 — An old confirmation can publish or discard newer work.** Open a publish or discard confirmation in tab A, save more changes in tab B, then submit A. In `src/web/admin/site.ts`, `sitePublish` publishes before reading the form and `siteDiscard` ignores the form. Both domain operations target the current draft. Compare the submitted generation under the tenant lock before either action. Cover both paths with two-tab HTTP tests that assert the published site and newer draft survive a stale confirmation.

### Independent verification and resume point

Two independent full runs on disposable local databases each returned 81/84. The original theme-branch and two-tab section-save assertions both passed before the test reached its wider route matrix. The first tab's section text and the replacement theme both survived the late submissions. Type checking passed.

Remaining suite failures at this checkpoint were the no-photo recommendation (Sereno ranked ahead of the expected Tipo), the old colour form (400 vs expected 409), and the section-delete test (303 before mutation because the test omitted the confirmation field). Re-run the latter with a confirmed form. Claude has been sent the publish/discard finding above. Resume by checking the live working tree and the latest PROGRESS.md, independently rerunning the full suite, and reviewing the mobile editor before clearing this milestone. Continue the agreed local queue, with mock-only AI verification.

Studio mobile now opens with a full-width business photo and inset booking panel. Without a photo, the name or headline is set at display size. The Studio matrix passed on Casa Lume, Unhas da Rita and the 52-service fixture, including PT/EN phone checks, desktop layout and service-to-booking navigation. Captures are in `.playwright-mcp/shots/codex-studio-mobile/`. The owner editor walkthrough also passed on iPhone WebKit, desktop and tablet (`.playwright-mcp/shots/codex-editor-history/`).

**Editor follow-up:** the family hero registry supports `photo` and `type`, but both section forms enumerate legacy `SECTION_SPECS.hero.variants`. An owner switching to Studio cannot select its typography-led hero in the editor. Use the actual family's variant list in the visual and standalone forms, add-section flow and save validation. Verify changing a Studio hero from photo to type and back.

**Verified both original P1 fixes through the mobile visual editor.** Two Chromium tabs at iPhone 13 dimensions shared a fictional owner login on a disposable database. After switching to Noir, undoing and switching to Aura, the stale tab's Tipo request returned the stale notice and the draft stayed Aura. Two open hero editors then submitted different headlines. The first saved, the second received HTTP 409 with a visible reload link, and the database kept the first headline. The gallery showed eight choices and three recommendations.

Live text preview now targets the family renderer’s field markers, preserving the legacy selectors. The two-tab mobile check also verified that each typed headline appears in its preview before submission.

**Resolved the family layout finding.** The visual and standalone forms, add-section chooser, template creation and save validation now use the active theme's supported variants. Verified a mobile Studio hero switching from photo to type and back with its photo reference intact. Added a unit regression for section and story-page creation. All 34 unit tests and type checking passed.

**Regression and rollout checkpoint:** the complete local suite passed 86/86, including stale publish/discard, draft history and theme preservation. The editor family gallery and its save route are gated by `SITE_FAMILIES_ENABLED`, default off in production and on in local development. With the flag explicitly off, a signed-in owner saw zero gallery cards; a same-origin family POST returned 404 and the database had no draft. Existing sites still use their stored design. Use the same switch for new-family signup proposals.

Casa Lume also passed the full phone/desktop customer matrix in all eight families after removing its photographs on a disposable database. See `.playwright-mcp/shots/codex-casa-sem-fotos/qa.json`.

### AI runner review in progress

- **P1 — Queued jobs can spend beyond the daily cap.** `createJob` counts only finished spend. Several businesses can enqueue while the first provider call is pending. The runner executes each queued job without reserving or rechecking the remaining budget. Use a mocked provider and a small daily cap to verify that queued work cannot cause paid calls after the cap is reached, including with multiple workers and repair attempts.
- **P1 — Lease expiry does not fence an earlier worker.** The lease is extended on stage changes. A long provider call can outlive it and a second process can claim the job. The earlier process may then write the result because completion matches only ID and running status. Require an attempt-specific claim on lease renewal, completion and shutdown requeue. Test with two simulated claims.

### Manual signup and homepage

New manual signups can preview three distinct family designs with their own business data. The selected family and palette survive photo uploads through publication. Older drafts continue with their stored direction. The homepage demo switches between real Portuguese and English captures of Casa Lume. The introduction form carries the owner's text into the editable business step. The 320, 390, 430, 768, 1024, 1440 and 1920 px checks passed in both languages; the homepage-to-signup handoff passed in both. After correcting contact form and CTA contrast, axe reported zero WCAG A/AA violations at 390 and 1440 px in both languages with CSP enforced. Captures are in `.playwright-mcp/shots/codex-family-signup/`.

### Independent checkpoint, 14 December, 16:02 UTC

The Portuguese creation walkthrough reached the publish confirmation on both iPhone WebKit and desktop Chromium on a disposable database. All three personalised previews loaded the fictional business name. Swiping, choosing a darker proposal, service import, location, team and photo pages passed without horizontal overflow. Captures are in `.playwright-mcp/shots/codex-creation/`.

The server-side Responses adapter exists behind the default-off flag. In the first budget regression the second concurrent worker was refused while the first held its reservation. The third simulated call then waited indefinitely after the first settled and freed enough room. The full suite was stopped at that point. Claude has the exact job sequence and is revising the mocked budget checks, the reservation estimate and the handling of unknown usage after a timeout. Repeat the complete suite on a fresh disposable database before closing the AI milestone. No provider traffic is needed.

Strengthened AI copy validation for written durations and common booking hours/payment claims in PT and EN. The edit validator also preserves the services section's visibility and refuses unknown insertion positions. The new bilingual copy regression and type check pass.

The 390 px signup screens for business details, personalized choices and setup checklist preserved PT-PT and English and had zero axe WCAG 2 A/AA or 2.1 A/AA violations in either language. Mobile booking entry passed on the eight-family fixture matrix, and the independent suite passed the legacy render/conversion cases. The homepage/creation review is complete.

The isolated full run also caught a currency amount from the owner's free text in a provider request. Prompt preparation now redacts currency amounts, phone numbers and emails in free text. The SDK's transparent retry was disabled so the runner owns each call reservation.

Independent mobile browser check with an injected fake provider passed. The owner generated three proposals, previewed a second family and saw the generated headline before any draft existed. Applying that proposal saved Noir to the draft with exactly one mock provider call. The other outstanding work is the budget and concurrency review. Resume with `npm run typecheck` and `npm test` pointing at a new disposable local database. The suite resets the database it targets.

The actual OpenAI SDK also passed a loopback HTTP contract check with a synthetic Responses object. It posted the configured model and strict JSON schema to /v1/responses with store=false and parsed both output and usage. With the new budget test isolated, all 89 remaining tests passed. The stale-AI-request test now sends its original form revision through the test helper.

### Final independent verification, 14 December, 16:18 UTC

All 90 tests passed on a new disposable local database. Type checking and `git diff --check` passed. The two AI runner findings above are closed. The tests cover concurrent jobs competing for one budget, a repair that would exceed the cap, missing usage, timeout after dispatch, takeover of an expired claim, stale requeue, and aging out a crashed worker's reservation. The SDK request and the mobile editor preview/apply flow were also verified using local fakes. All five items in TASKS.md have passed local review. Live provider connectivity and physical-device testing are outside this verification.

### Signup AI independent review, 14 December

On a disposable local database, mobile Chromium completed the business-details, proposals and checklist screens in PT-PT and English with the mock provider. In both languages the manual choices were available immediately and all three generated choices rendered. Opening the second proposal showed the expected localized headline. Choosing it returned the owner to the checklist. The tested screens, including the loaded results, passed axe WCAG A/AA checks at 390 px.

After dropping the first generate response *after the server accepted it*, the original button recovered. A second submission reused the original request id and delivered the proposals with exactly one provider call in each language. Review findings on concurrent per-address admission and stale draft selection were sent to Claude.

Final independent run at 17:44 UTC: all 93 tests passed on a new disposable database, including concurrent quota admission, two-tab draft changes, tenant isolation, manual fallback, shared spend and preservation of the chosen design through local publication. Type checking and the diff check passed. The owner-facing disclosure identifies the excluded fields and distinguishes photo descriptions from photo files.
