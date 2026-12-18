# LEGAL-01 · Account access and version changes

18 December 2026. New registrations use [termos-2026-12-18](../src/legal/termos.pt.md). Only §2.2 changed. Self-service uses a six-digit code or a verified Google email. Assisted setup uses a welcome link and owner activation. Check [signup](../src/web/signup.ts) and [the platform privacy page](../src/web/platform-privacy.ts) when changing these flows.

Existing acceptances of [termos-2026-12-13](../src/legal/termos-2026-12-13.pt.md) stay in effect. The previous edition is linked from /termos and available at /termos/2026-12-13. Both templates resolve current platform and contact placeholders. The archive is not a historical snapshot of seller configuration or the separate DPA annex. Legacy drafts still require owner acceptance. A stale form cannot accept a newer edition. Keep the DPA and terms version checks independent.

The January pilot was retired before publication or dispatch. The dormant controls and script were removed. The six internal review audit entries remain historical only. For future changes affecting existing agreements, check the applicable §10.1 notice process separately. Preserve prior text and do not overwrite acceptance records.

## Engineering follow-up

The risks above describe c61f151. The new implementation binds both routes to the offered versions, preserves later dated acceptances on rollback and shows the actual deadline in Lisbon time. At c61e22a the verification link and attempt are reserved together. Brevo acceptance and the suspension clock then commit together. Acceptance does not prove inbox delivery. Only HTTP 429 allows automatic retries, spaced by at least an hour with three attempts total.

For unresolved attempts older than ten minutes, check the founder dashboard and Brevo history for that business and time. Only after confirming no delivery, use the retry control available after an hour. Each request is logged and stale submissions are rejected. If delivery occurred or remains uncertain, leave the hold in place and investigate. Owner verification clears the hold. Do not manually backdate a warning or mark an unknown result accepted. Repeated preparation failures appear in application logs.

For new assisted businesses, the founder prepares the site. The owner activates it in the dashboard. The trial clock still starts at creation. Do not start assisted handoffs during the transition from an older image. Before reverting to a build without activation checks, count unaccepted assisted tenants and active assisted drafts. If any exist, retain the guard and roll forward with a fix. An older image would expose those sites. Never clear historical acceptance records automatically.
