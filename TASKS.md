# Marca-me product and engineering backlog

**Objective · 17 December 2026** — Help a Portuguese business publish, return, take a first booking and safely become a paying subscriber. Free onboarding and paid launch are separate.

**Next available** — Continue PILOT-01 on a multi-employee business. BILL-01 and LEGAL-01 can proceed independently. Paid launch remains blocked by FISC-01.

## How to use this queue

- P0 critical production, security or integrity risk. P1 material customer or business problem. P2 meaningful improvement. P3 optional experiment. A release hold is not evidence of an incident.
- Use stable IDs. For a claim add `driver · branch or checkout · files · next action` to the item. A suggested owner is not an active claim. Unblock or hand off with a short reason and a link to evidence. Keep one current entry per ID.
- For delegated reviews, add one line on the item with `review ID · reviewer · state · base → candidate · next owner/action`. Use **prepared** before sending, **dispatched** after launch, **returned** with a result link, or **interrupted** with a recovery step. Check for an existing run before retrying. Returned feedback is not approval.
- Mark **Planned → Implemented locally → Tested locally → Independently reviewed → Deployed → Production verified** only as evidenced. Note active work or blocks separately. Skip inapplicable stages explicitly. A local check can close a docs task. A production fix stays open through live verification.
- Keep the latest few completions below. Move durable evidence to [PROGRESS.md](PROGRESS.md) or [REVIEW.md](REVIEW.md) and prune completed rows as newer ones land. Git preserves previous queues. Reopen the same ID for regressions.

## Paid launch hold

**FISC-01 · P0 · Planned, blocked on issuer confirmation and isolated fiscal testing · Astra**

Keep issuance and paid checkout off. Reconcile legal seller name, registered address and effective VAT treatment without recording personal data. Prior checks cover a draft and calculations. Validate the current €29 B2B case, M10, numbering, QR, ATCUD, delivery/reporting and linked partial and full credits in an environment incapable of fiscal effects. Inspect staged records before enabling processing. Require reconciled evidence and rollback under the [billing runbook](deploy/aws/BILLING.md). Do not contact provider support on the owner's behalf. See [provider verification](REVIEW.md#2026-12-16--invoicexpress-provider-verification).

## Next work

**BILL-01 · P1 · Offline lifecycle tested, Stripe sandbox outstanding · Astra**

See [local checks](PROGRESS.md). Repeat with provider test mode and current price.

Prove the current single plan from publication to conversion and renewal. Exercise 30-day no-card trial, notices, expiry, extension, portal, decline, late payment, replay and refunds with Stripe test mode. Verify displayed totals, entitlements and exactly one outcome per event. Preserve legacy agreements. Earlier sandbox evidence used older prices. Live activation depends on FISC-01 and reconciliation of the staging queue. Check [Terraform switch behaviour](deploy/aws/billing.tf) before any rollout.

**LEGAL-01 · P1 · Planned, wording mismatch confirmed · Astra**

[Terms §2.2](src/legal/termos.pt.md) still describe link-only verification. Review the [draft](REVIEW.md#17-december-2026--google-production-branding) against signup and assisted onboarding, and the bilingual privacy notice against actual data use. Follow §10.1 notice timing, version the update and verify acceptance records. No silent replacement of accepted terms.

**PILOT-01 · P1 · Planned, evidence gap · Astra**

Two single-employee PT booking journeys passed locally. Next, follow an owner from discovery through publication, phone booking, reminder, reschedule and cancellation. Verify staff visibility and private locations. Check the owner's manual [salon invoice records](docs/salon-invoicing.md) and role separation with synthetic data. Record friction, completion and boundaries of device/provider coverage. Separate simulated results from observed owner feedback. No external outreach without authorisation.

## Later, ordered by value

- **RECOVERY-01 · P3** — Graceful shutdown covered. Monitor delivery for interruptions from crashes or forced exit before adding durable retries. [Checks](REVIEW.md#access-01r3).
- **ACCESS-02 · P3** — Measure timing variability across password portfolio sizes and throttling locally before considering bounded changes to password work. [Review](REVIEW.md#access-01r2).
- **OPS-01 · P2 · Product limitation.** [Attendance](src/domain/bookings.ts) cannot be corrected once marked. Evaluate an audited, tenant-scoped correction with stale-write protection and consistent statistics, without implicit money movement.
- **DESIGN-01 · P2 · Opportunity.** Use pilot evidence to assess large service menus and mobile editing friction. Compare task success and output across realistic businesses before adding controls.
- **INVOICE-01 · P3 · Optional.** Evaluate per-salon provider connections only after demonstrated demand. Preserve manual use, separate issuers and tenant credentials. Managed issuance needs an explicit commercial decision.

## Recently completed

**ACCESS-01 · P1 · Deployed · public flows and delivery verified · Astra**

Authenticated return verified locally. Next controlled live check should cover Google, existing dashboard and draft return without changing customer accounts.

- ACCESS-01/R3 · Claude Code · returned · f7653bb → c61f151 · [shutdown review](REVIEW.md#access-01r3). [Rollout evidence](REVIEW.md#production-c61f151).
- ACCESS-01/R2 · Claude Code · returned · c0b55b7 → f7653bb · [review](REVIEW.md#access-01r2). Graceful shutdown addressed in R3.
- ACCESS-01/R1 · Claude Code · returned · c0b55b7 → 7b6e552 · [review](REVIEW.md#access-01r1). Save and expiry defect fixed in f7653bb.

- **QA-01 · Tested locally** — Three creator scripts now use intercepted codes. [20 scenarios](PROGRESS.md). No production use.

- **HOME-01 · Production verified** — Salvia homepage at c0b55b7, ECS 40. [Release evidence](REVIEW.md#17-december-2026--production-c0b55b7).
- **ACCESS-00 · Production verified within recorded scope** — Google branding, chooser and password recovery delivery. See [recovery](REVIEW.md#17-december-2026--production-release-0dd5621) and [chooser](REVIEW.md#17-december-2026--access-00--dashboard-chooser-production-evidence). Full password change and authenticated chooser tested locally.
- **DESIGN-00 · Previous queue retired** — Family editor, history, guided signup and AI milestones have existing implementation and review records. See [original specification](AI_REDESIGN_PLAN.md) and search the logs before reopening.
