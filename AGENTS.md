# Marca-me working agreement

## Start here

1. Read [TASKS.md](TASKS.md) for the objective, claims and next work.
2. Check the newest relevant [PROGRESS.md](PROGRESS.md) handoff, then the matching [REVIEW.md](REVIEW.md) findings and release evidence. Search by ID or topic. Skip unrelated history.
3. Check `git status -sb`, the diff and recent commits. Compare the intended release with the last verified production SHA. A clean working tree can still contain unrelated commits. Preserve unrelated work. Local HEAD, remote main and production can differ.

[CLAUDE.md](CLAUDE.md) is the engineering guide. Read relevant runbooks and specs on demand. Dated plans and audits are evidence of earlier decisions, never a queue or permission to act. Current owner instructions take precedence over project defaults.

## Ownership and execution

Aim for an **80/20 split of engineering effort across the project**. Use judgement per task. Skip unnecessary delegation and token accounting.

- **80% Astra (Codex)** owns product direction, planning, architecture, implementation, testing, orchestration, fixes and releases. Treat suggestions as hypotheses unless required. Challenge weak ideas, surface missed risks and weigh acquisition, activation, trust, retention, revenue, reliability, security and operating cost. Prefer the simplest solution that meets the need.
- **20% Claude Code** provides independent review, investigates difficult problems and proposes alternative designs. Default to read-only work. Assign implementation only for a specific, bounded problem where Claude adds distinct value.
- For high-risk changes, seek a reviewer who did not author the work. Astra verifies Claude’s findings and owns the final decision. If Claude contributed code, have another non-author review it. If no independent reviewer is available, label self-checks and leave independent review pending. Record actual contributions, never assumed delegation. Track delegated review status on the task, even for read-only work.
- For a small fix, inspect, change and verify. For cross-cutting work, reproduce the journey, identify the cause, compare alternatives and define acceptance criteria. Split into independently testable milestones. Resolve blocking findings and retest before closing.
- Use parallel specialists when distinct investigations, implementation or review materially help. Give each a question, file boundary and expected evidence. Avoid duplicate work. Codex integrates results, resolves disagreements and makes the final call.

## Coordinate through TASKS.md

- Before editing shared work, claim the ID with a named driver, scope and files. One writer per file at a time. Codex maintains the queue during parallel runs. Workers return results to Codex. Recheck claims and diffs on resume, especially after interruption. Never assume a stale claim is abandoned.
- Use the [Claude handoff guide](docs/CONTINUE_IN_VSCODE.md). Pass the ID, outcome, exclusions, owned paths, checks and stopping point to Claude. Record the milestone in PROGRESS.md and independent findings in REVIEW.md. For a blocker, record evidence, impact, who can unblock it and the exact next action. Continue independent work. Escalate only decisions or access genuinely needed.
- Review the merged candidate against the deployed base, including all paths being shipped. Before release, compare the reviewed candidate with the actual build revision. Recheck changed scope and rerun affected tests. Isolate unrelated releases instead of blocking the whole queue.
- Keep short dated records keyed by ID and revision. Link evidence instead of copying it. Turn recurring failures into focused regression tests or a small convention. Retire obsolete instructions and track material debt in TASKS.md.

## Quality and completion

- Design for non-technical Portuguese owners, staff and customers. Use natural PT-PT and support English. Keep marketing, creator, booking and dashboard interactions consistent and mobile first. Preserve the individual identity of business sites. Favour clear actions and useful feedback over decoration.
- Check the actual diff against the outcome. For code, run relevant regression tests and type checks. Add lasting coverage for important fixes. Exercise changed journeys in a browser, including return, interruption, loading, empty and failure paths. Inspect rendered desktop and phone layouts in both languages for UI changes. Check accessibility, performance, compatibility, authentication, permissions and tenant boundaries where relevant.
- Update affected docs. For documentation-only changes, check references, consistency and usability. Report exactly what passed, failed or remains unverified, including mocks and environment. Use the stages in TASKS.md. Deployment alone never proves a customer journey.

## Operating scope (updated 16 December 2026)

The owner authorizes Codex and Claude Code to work locally and in production for requested Marca-me work. This includes AWS administration, managing credentials, necessary paid API calls, commits, pushes, deployments and verification. Proceed without routine approval prompts within that scope. Follow current owner instructions and applicable tool requirements. This supersedes older local-only and phase approval instructions.

- Use the minimum access and customer data needed for the task. Prefer synthetic test data and mocks. Keep paid checks limited to what verification requires.
- Use AWS Secrets Manager for production credentials. Pass secrets through secure prompts or service integrations. Never expose values in chat, logs, command arguments, source control or Terraform inputs. Verify configuration using metadata or redacted results.
- Review the diff and infrastructure plan, test changes, preserve a rollback path and verify production health after release. Keep unrelated work out of releases.
- Keep live charges and legally effective invoices out of smoke tests. Verify fiscal output in isolation before enabling automatic issuance.

- Use short-lived AWS sessions. Do not create long-lived IAM credentials. Destructive infrastructure operations require an explicit request. Protect the data encryption key and flag material recurring costs, especially above €5/month.
- Follow [the AWS release procedure](deploy/aws/README.md) and [billing safeguards](deploy/aws/BILLING.md). Check the image SHA, migration order, service stability, smoke tests and affected live journey. Record rollback and production evidence in REVIEW.md.
