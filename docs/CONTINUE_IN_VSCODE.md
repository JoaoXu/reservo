# Continuing Marca-me work with Claude Code

Open the repository root in VS Code. [CLAUDE.md](../CLAUDE.md) imports [AGENTS.md](../AGENTS.md). If a session missed the import, read the agreement explicitly. The [queue](../TASKS.md) and Git state carry context across sessions, including after a quota reset. A new CLI invocation does not continue an open VS Code conversation automatically.

## Direct delegation

Use Claude Code on PATH when available. Otherwise check the installed Anthropic VS Code extension for its bundled native CLI. Verify the selected binary with `--version` and `--help`. Paths and model availability vary. On this Mac the extension supplied the CLI even though `claude` was absent from PATH.

An example intake check from the repository root, using the installed CLI's path in `CLAUDE_BIN`, is

```sh
"$CLAUDE_BIN" -p --model fable --effort medium --tools Read -- \
  'Read TASKS.md. Identify the next independent review, its scope and the evidence required. Do not edit or claim it.'
```

This example starts a separate read-only session and consumes model usage. Keep reviews read-only. Only grant editing tools for an explicitly scoped implementation assignment. Use the owner's current model preference. Check actual run output, errors, changed paths and tests. Do not assume a running editor, available quota or accepted workspace settings. Never change trust or permissions to work around a refusal.

## Handoff example

> ACCESS-01 · Claude Code · independent review only. Review the supplied b70b8e2 diff and tests against TASKS.md. Focus on tenant isolation, password matching and draft expiry. Return findings with severity, file references, reproduction steps and gaps. No edits or deployment. Astra owns fixes and verification.

If access or quota fails, save the actual state and next command in [PROGRESS.md](../PROGRESS.md), with the claim and blocker in TASKS.md. Recheck the branch, diff and any ongoing process before resuming or reassigning. A prepared handoff is not a dispatched task. The original pre-AWS setup note is available in Git at `2cdd670:docs/CONTINUE_IN_VSCODE.md`.
