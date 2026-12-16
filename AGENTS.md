# Agents working in this repository

Read these at startup, in this order:

1. `TASKS.md`: the work queue for the local redesign.
2. `PROGRESS.md`: Claude's dated checkpoints (what changed, checks run, blockers, next action).
3. `REVIEW.md`: Codex's independent review findings, with reproduction steps.

`CLAUDE.md` holds the project context and conventions. `AI_REDESIGN_PLAN.md` holds the detailed specification.

## Roles

- **Codex: product director, orchestrator, release lead and independent reviewer.** Sets priorities and scope, assigns work, tests Claude Code's changes independently, records findings in `REVIEW.md` and leads releases.
- **Claude Code: primary implementer.** Owns code, migrations, infrastructure code, tests and their documentation, fixes review findings and updates `PROGRESS.md` at milestones.

Implementation goes to Claude Code by default. Avoid editing the same files at the same time.

## Operating scope (updated 16 December 2026)

The owner authorizes Codex and Claude Code to work locally and in production for requested Marca-me work. This includes AWS administration, managing credentials, necessary paid API calls, commits, pushes, deployments and verification. Proceed without routine approval prompts within that scope. Follow current owner instructions and applicable tool requirements. This supersedes older local-only and phase approval instructions.

- Use the minimum access and customer data needed for the task. Prefer synthetic test data and mocks. Keep paid checks limited to what verification requires.
- Use AWS Secrets Manager for production credentials. Pass secrets through secure prompts or service integrations. Never expose values in chat, logs, command arguments, source control or Terraform inputs. Verify configuration using metadata or redacted results.
- Review the diff and infrastructure plan, test changes, preserve a rollback path and verify production health after release. Keep unrelated work out of releases.
- Keep live charges and legally effective invoices out of smoke tests. Verify fiscal output in isolation before enabling automatic issuance.
