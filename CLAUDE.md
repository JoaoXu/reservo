# Marca-me engineering guide

@AGENTS.md

If the shared agreement was not loaded, read [AGENTS.md](AGENTS.md) before working. Follow its startup order. Astra leads delivery. Claude Code defaults to read-only review, hard problems and alternative designs. Check the assignment in [TASKS.md](TASKS.md). Return evidence, severity, trade-offs, untested paths and recommended action. Edit only when explicitly assigned implementation. Avoid reading historical plans by default.

## Develop and verify

- [README.md](README.md) covers local setup. Node 22.18+ runs erasable TypeScript directly with explicit `.ts` imports. PostgreSQL 14+ needs `btree_gist`. See `package.json` for current scripts and dependencies. Prefer existing tools.
- Run `npm run typecheck` and `npm test` before a code release. Tests wipe tables. Explicitly supply a fresh, disposable local PostgreSQL database via `DATABASE_URL` for each concurrent suite. Never inherit a development or production connection. Use mock providers. Demo reseeding resets data.
- Browser checks include `scripts/signup-shots.ts`, `scripts/editor-shots.ts` and `scripts/a11y.ts`. Check their prerequisites and targeting first. Capture verification scope, failures and omissions. Never report a mocked integration as live.

## Invariants

- One codebase. Business customisation is data, never tenant forks or owner-supplied executable markup. Use platform tokens for Marca-me and the site renderers for business pages. Read names and domains from config. Keep previous site schemas working.
- Use parameterised `sql`, tenant-scoped queries and composite foreign keys for tenant-owned data. Add cross-tenant tests. Validate server-side and enforce permissions on every operation. Use additive numbered migrations. Never edit applied migrations.
- Use escaping `html` templates and DOM `textContent`. Preserve strict CSP, nonce-based styles and validated links. Enforce media ownership and upload checks. Trust verified domains only, never forwarded host headers.
- Edit drafts through `src/domain/sites.ts` and existing version checks. Never bypass publication by writing published site fields directly. Keep AI server-side, bounded and optional. Validate generated content, preserve facts and require deliberate publication.
- Localise through `src/lib/i18n.ts`, `tb`, `tr` and staff vocabulary helpers as appropriate. Store UTC timestamps, convert through `src/lib/time.ts` and test Lisbon daylight saving changes. Money is integer cents.
- Separate salon Stripe Connect charges, Marca-me subscriptions and salon invoice records. Preserve direct charges, prompt payment methods and idempotent reconciliation. Use existing payment settlement and refund paths, including `applyRefundTotals`. Only actual owners may refund. Keep unrelated payment changes out of site work.

## References on demand

- [Architecture](docs/ARCHITECTURE.md), [business onboarding](docs/ONBOARDING.md), [salon invoicing](docs/salon-invoicing.md).
- [AWS operations](deploy/aws/README.md), [billing rollout](deploy/aws/BILLING.md), `deploy/aws/Makefile` and `.github/workflows/ci.yml`. CI and image publication do not establish deployment.
- [Older implementation notes](docs/history/engineering-notes-2026-12-17.md) retain detailed subsystem history. Check against current code before reuse.
