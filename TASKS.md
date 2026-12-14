# Marca-me work queue

Read PROGRESS.md and REVIEW.md first. AI_REDESIGN_PLAN.md holds the detailed specification. This queue tracks the local redesign. Claude implements one milestone at a time. Codex reviews the diff and customer experience independently. Avoid simultaneous edits to the same files.

- [x] Verify Studio, Aura, Linha, Sereno and Tipo. Each needs its own composition. Test one salon across all eight families, with and without photos.
- [x] Add draft history and stale-write protection. Verify undo and redo across theme changes.
- [x] Build the editor gallery with three recommendations and all eight choices. Preserve text, services and photos when switching. Test on a phone.
- [x] Integrate OpenAI server-side behind a default-off flag. Mock generation and section edits. Reject invented booking facts, foreign assets and stale changes.
- [x] Review the Marca-me homepage and creation flow against the working editor. Verify PT-PT and English, mobile booking, accessibility and old sites.

- [x] Extend AI proposals to signup drafts before a business exists. Verify immediate manual fallback, draft ownership, stale selections, shared spending limits and the chosen preview through publication.

At each milestone, update PROGRESS.md with checks and blockers. Mark complete only after verification. Keep work local. No secrets, real customer data, paid API calls, commits, pushes or deployment.
