# Marca-me product and engineering backlog

**Objective · 17 December 2026** — Help a Portuguese business publish, return, take a first booking and safely become a paying subscriber. Free onboarding and paid launch are separate.

**Next available** — Reconcile the first genuine subscription under FISC-01. No test-account request or fictitious sales. LEGAL-01 has staged delivery tracking. Formal notices still require approved wording, date and authorization to send. Owner confirms control of all five current email addresses. Recheck recipients before any notice.

## How to use this queue

- P0 critical production, security or integrity risk. P1 material customer or business problem. P2 meaningful improvement. P3 optional experiment. A release hold is not evidence of an incident.
- Use stable IDs. For a claim add `driver · branch or checkout · files · next action` to the item. A suggested owner is not an active claim. Unblock or hand off with a short reason and a link to evidence. Keep one current entry per ID.
- For delegated reviews, add one line on the item with `review ID · reviewer · state · base → candidate · next owner/action`. Use **prepared** before sending, **dispatched** after launch, **returned** with a result link, or **interrupted** with a recovery step. Check for an existing run before retrying. Returned feedback is not approval.
- Mark **Planned → Implemented locally → Tested locally → Independently reviewed → Deployed → Production verified** only as evidenced. Note active work or blocks separately. Skip inapplicable stages explicitly. A local check can close a docs task. A production fix stays open through live verification.
- Keep the latest few completions below. Move durable evidence to [PROGRESS.md](PROGRESS.md) or [REVIEW.md](REVIEW.md) and prune completed rows as newer ones land. Git preserves previous queues. Reopen the same ID for regressions.

## Live billing and manual issuance

**FISC-01 · P0 · Human issuance on live account · Astra**

Founder deleted both internal drafts. Owner must review, issue, send and report each real document. Monitor the first genuine payment and any linked refunds. See the [runbook](deploy/aws/BILLING.md). Founder setup email delivered. Reconcile notifications with Stripe and InvoiceXpress directly. Keep automatic issuance off. Do not contact provider support.

## Next work

**BILL-03 · Astra · Hosted sandbox recovery verified** — Expired trial, cancellation and replacement checked on 80ac525. See [results](PROGRESS.md). Live subscriber evidence still pending under BILL-01 and FISC-01.

OPS-01/R1 · Claude Code Fable Medium · returned · a175fc1 → 8e4449e · activity history label and reference fixed in 07d64f7.

FISC-01/R4 · Claude Code Fable Medium · returned · a9512db → local candidate · fixes in a175fc1. See REVIEW.md.
FISC-01/R3 · Claude Code Fable Medium · returned · aa28eab → a9512db · See REVIEW.md for provider checks and holds.
FISC-01/R1 + R2 and ACCESS-03 · Claude Code Fable Medium · returned · 8021f77 → aa28eab · [review and limits](REVIEW.md).

**BILL-01 · P1 · Hosted sandbox lifecycle passed · Astra**

BILL-01/R1 · Claude Code Fable Medium · returned · 782b2e6 → b599822 · [Manual access review and fixes](REVIEW.md).

[One continuous browser journey](PROGRESS.md) covered hosted consent, first €29 charge, renewal, decline, recovery and end-of-period cancellation. Live portal and real fiscal reconciliation require a genuine subscriber. Keep overdue access decisions manual and verify notice delivery before intervention. [Runbook](deploy/aws/BILLING.md).

**BILL-02 · Astra · 80ac525 deployed · live smoke verified** — New appointments pause on expired trials and ended plans. Existing bookings and owner recovery remain available. Pause and restoration tested locally. Recheck with the first genuine expiry or cancellation. [Evidence](REVIEW.md).

BILL-02/R3 · Claude Code Fable Medium · returned · c4dd933 → 383f7f7 · See [findings](REVIEW.md).

BILL-02/R2 · Claude Code Fable Medium · returned · c4dd933 → 0c6582c · See [findings](REVIEW.md).

BILL-02/R1 · Claude Code Fable Medium · returned · c4dd933 → 2711e33 · See [findings](REVIEW.md).

**LEGAL-01 · P1 · Engineering safeguards deployed, notice outstanding · Astra**

LEGAL-01/R9 · Astra · e5c3496 deployed, controls verified off. Awaiting owner's confirmation of 25 January 2027, §2.2 proposal and formal notices to the reviewed five businesses. Recheck audience and time remaining. No automatic cutover. [Runbook](docs/legal-access-review.md).

LEGAL-01/R10 · Claude Code Fable Medium · returned · 37e0e78 → initial diff · runner added.

LEGAL-01/R11 · Claude Code Fable Medium · returned · 37e0e78 → e5c3496 · [Operational limits](REVIEW.md).

LEGAL-01/R7 · Astra · 5a29093 · Six internal tests reviewed in production. Zero unresolved legacy records at verification. Recheck for changes before publication.

LEGAL-01/R8 · Claude Code Fable Medium · returned · 20eb193 → 5a29093 · [Review limits](REVIEW.md).

See [proposed wording and transition](docs/legal-access-review.md). Annex I address corrected with a new DPA version. Terms unchanged. Warning recovery in c61e22a. Notice controls staged in 53b2076, disabled. No notices or terms activation. [Review](REVIEW.md) resolved the six internal tests for this proposal. Five other businesses await notice.

LEGAL-01/R1 · Claude Code · returned · dc8ef10 → local candidate · assisted handoff and rollback fixes at 534f512.

LEGAL-01/R2 · Claude Code · returned · dc8ef10 → 534f512 · zero existing assisted sites or drafts at preflight. Uploads protected at c8732d9. [Release review](REVIEW.md).

LEGAL-01/R3 · Claude Code Fable Medium · returned · 76de636 → f9e4731 · [Findings and retest](REVIEW.md).

LEGAL-01/R4 · Claude Code Fable Medium · returned · 76de636 → 5b9a9f4 · [Findings and retest](REVIEW.md).

LEGAL-01/R5 · Claude Code Fable Medium · returned · a2c7d42 → 233591f · [Findings and retest](REVIEW.md).

LEGAL-01/R6 · Claude Code Fable Medium · returned · a2c7d42 → d2bc2b1 · [Findings and retest](REVIEW.md).

[Terms §2.2](src/legal/termos.pt.md) still describe link-only verification. Review the [draft](REVIEW.md#17-december-2026--google-production-branding) against signup and assisted onboarding, and the bilingual privacy notice against actual data use. Follow §10.1 notice timing, version the update and verify acceptance records. No silent replacement of accepted terms.

**PILOT-01 · P1 · Owner, staff and customer pilot tested locally · Astra**

PT desktop and phone signups with two employees each passed private address, selected employee, booking, move and cancellation checks. Local staff saw the appointment and assigned professional. The owner-only routes rejected staff access. Two worker passes produced one simulated email reminder. Manual PT reference entry for a mock payment and partial refund passed at both widths. See [evidence](PROGRESS.md). Real owner usability remains unobserved.

## Later, ordered by value

- **PILOT-02 · P3** — The stale reminder guard compares exact timestamps. Keep synthetic fixtures minute-aligned like application bookings. Verify precision before supporting external imports.

- **RECOVERY-01 · P3** — Graceful shutdown covered. Monitor delivery for interruptions from crashes or forced exit before adding durable retries. [Checks](REVIEW.md#access-01r3).
- **ACCESS-02 · P3** — Measure timing variability across password portfolio sizes and throttling locally before considering bounded changes to password work. [Review](REVIEW.md#access-01r2).
- **OPS-01 · P2 · Product limitation.** [Attendance](src/domain/bookings.ts) cannot be corrected once marked. Evaluate an audited, tenant-scoped correction with stale-write protection and consistent statistics, without implicit money movement.
- **DESIGN-01 · P2 · Opportunity.** Use pilot evidence to assess large service menus and mobile editing friction. Compare task success and output across realistic businesses before adding controls.
- **INVOICE-01 · P3 · Optional.** Evaluate per-salon provider connections only after demonstrated demand. Preserve manual use, separate issuers and tenant credentials. Managed issuance needs an explicit commercial decision.

## Recently completed

- **ACCESS-03** · aa28eab deployed. Initial email aliases expire independently of later saves. Browser expiry tested locally. Historical raw links remain compatible.

**ACCESS-01 · P1 · Deployed · public flows and delivery verified · Astra**

Google signup and sign-in, existing test dashboard and saved draft return exercised on production. Password reset completion and expiry boundaries tested locally.

- ACCESS-01/R3 · Claude Code · returned · f7653bb → c61f151 · [shutdown review](REVIEW.md#access-01r3). [Rollout evidence](REVIEW.md#production-c61f151).
- ACCESS-01/R2 · Claude Code · returned · c0b55b7 → f7653bb · [review](REVIEW.md#access-01r2). Graceful shutdown addressed in R3.
- ACCESS-01/R1 · Claude Code · returned · c0b55b7 → 7b6e552 · [review](REVIEW.md#access-01r1). Save and expiry defect fixed in f7653bb.

- **QA-01 · Tested locally** — Three creator scripts now use intercepted codes. [20 scenarios](PROGRESS.md). No production use.

- **HOME-01 · Production verified** — Salvia homepage at c0b55b7, ECS 40. [Release evidence](REVIEW.md#17-december-2026--production-c0b55b7).
- **ACCESS-00 · Production verified within recorded scope** — Google branding, chooser and password recovery delivery. See [recovery](REVIEW.md#17-december-2026--production-release-0dd5621) and [chooser](REVIEW.md#17-december-2026--access-00--dashboard-chooser-production-evidence). Full password change and authenticated chooser tested locally.
- **DESIGN-00 · Previous queue retired** — Family editor, history, guided signup and AI milestones have existing implementation and review records. See [original specification](AI_REDESIGN_PLAN.md) and search the logs before reopening.
