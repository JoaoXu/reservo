# LEGAL-01 · Account access and version changes

17 December 2026 · Static review of c61f151. Internal release proposal. No notice has gone out and no effective text or acceptance has changed. Check wording and timing with the person responsible for legal review before publishing.

## Proposed §2.2

Portuguese controls under [§10.6](../src/legal/termos.pt.md). English is an explanatory translation.

**PT** No registo autónomo, o responsável confirma o endereço de email com um código de seis algarismos enviado por email ou através de uma conta Google compatível com endereço confirmado. No registo assistido, o responsável confirma o endereço através da ligação enviada no email de boas-vindas. Se o endereço continuar por confirmar, enviamos um aviso ao fim de 10 dias e suspendemos a conta ao fim de 14 dias a contar da criação da conta, salvo se concedermos um prazo adicional.

**EN** When signing up independently, the owner verifies their email address with a six-digit code sent by email or an eligible Google account with a verified address. With assisted signup, the owner verifies their address using the link in the welcome email. If the address remains unverified, we send a reminder after 10 days and suspend the account after 14 days from account creation, unless we grant extra time.

## Platform privacy additions

In [platform privacy](../src/web/platform-privacy.ts), replace the opening verification sentence, supplement the sign-in explanation and clarify expiry. Retain the existing descriptions of hashing, scopes and providers. The salon customer notice is separate.

**PT** Se criar o site por conta própria, confirme o email com um código ou com uma conta Google compatível. Se tiver ajuda da nossa equipa no registo, use a ligação no email de boas-vindas. Usamos o email confirmado para encontrar os seus negócios e rascunhos. Se mudar de método de acesso ou pedir para recuperar a palavra-passe, o navegador pode guardar o email no separador atual para preencher a página seguinte. Só o reutilizamos durante 30 segundos. Os códigos expiram ao fim de 10 minutos. Guardar o rascunho renova o prazo de sete dias para o retomar. Uma ligação já enviada mantém a validade original.

**EN** When creating a site yourself, verify your email with a code or an eligible Google account. If our team helps you sign up, use the link in your welcome email. We use the verified email to find your businesses and drafts. When you switch sign-in methods or request password recovery, your browser may store your email in the current tab to fill in the next page. We only reuse it within 30 seconds. Codes expire after 10 minutes. Saving a draft renews the seven-day window to resume it. A link already sent keeps its original expiry.

## Evidence and risks

- [Signup](../src/web/signup.ts) and [provisioning](../src/domain/provision.ts) distinguish self-service proof from assisted creation. [Google](../src/web/google.ts) requests openid and email and requires a verified Gmail address or hosted-domain claim. Keep the email fallback. [Draft and verification jobs](../src/domain/signup.ts) exclude file imports from day 10/14 enforcement. [Operations](../src/domain/ops.ts) can extend verification after reinstatement.
- [Same-tab transfer](../public/js/access.js) checks a 30-second validity window. The storage item can remain until a matching script runs or the tab closes. Avoid promising deletion after 30 seconds.
- A delayed verification job can warn that four days remain and suspend the account on the same run. The warning timestamp is set before dispatch. Test delayed and failed sends before relying on that message. Decide how to handle missed notices without silently changing suspension policy.
- [Dashboard form](../src/web/admin/layout.ts) posts CSRF alone. [Acceptance](../src/web/admin/auth.ts) records whichever versions are current on the responding server. Signup likewise checks boxes and uses server versions. A tab opened before a version switch could accept unseen text. First bind both forms to the versions displayed, reject missing or stale pairs, redisplay current documents with unchecked boxes and prevent older instances from downgrading an acceptance. Complete this compatibility rollout before switching versions.

## Staging and acceptance checks

1. Preserve the current Portuguese text and [version identifiers](../src/domain/legal.ts). Publish a separately versioned preview with a summary and proposed effective date. Keep the current documents, public acceptance forms and DPA versions unchanged. Preview alone must never record acceptance.
2. Follow §10.1. Give affected businesses at least 30 days' advance notice by email and in the dashboard. Include both texts, effective date and how to cancel without cost before the change. Track both channels by tenant and version, retry failures, include new businesses joining during the notice period and hold activation where notice remains unresolved. The current dashboard banner appears after a version mismatch and cannot serve as advance notice. No exception assumed.
3. At the approved cutover update only the terms text, version and date together. Preserve prior evidence and the DPA date. Reverting application code must preserve the effective document and recorded acceptances. Check owner acceptance and audit records against the actual version displayed.
4. Extend [integration coverage](../test/integration.test.ts) in disposable Postgres. Test code expiry, Google eligibility and fallback, assisted verification, grace, suspended and file accounts, delayed warnings, and one notification per business under retries. Verify no acceptance before activation, stale tabs across both routes and mixed server versions. Check owner-only submission, staff, impersonation, CSRF, tenant isolation, concurrent duplicate POSTs, exactly one terms audit and unchanged DPA timestamp. Exercise PT/EN on desktop and phone, including interrupted signup and a returning owner. Keep all messages intercepted.

## Engineering follow-up

The risks above describe c61f151. The new implementation binds both routes to the offered versions, preserves later dated acceptances on rollback and shows the actual deadline in Lisbon time. Verification warnings are still claimed before delivery. A failed delivery needs investigation, and an ambiguous response must not be blindly replayed.

For new assisted businesses, the founder prepares the site. The owner activates it in the dashboard. The trial clock still starts at creation. Do not start assisted handoffs during the transition from an older image. Before reverting to a build without activation checks, count unaccepted assisted tenants and active assisted drafts. If any exist, retain the guard and roll forward with a fix. An older image would expose those sites. Never clear historical acceptance records automatically.
