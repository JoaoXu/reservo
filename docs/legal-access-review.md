# LEGAL-01 · Account access and version changes

17 December 2026 · Static review of c61f151. Internal release proposal. No notice has gone out and no effective text or acceptance has changed. Check wording and timing with the person responsible for legal review before publishing.

## Proposed §2.2

Portuguese controls under [§10.6](../src/legal/termos.pt.md). English is an explanatory translation.

[Founder preview](https://app.marcame.pt/ops/termos/proposta-2026-12-17) compares the full text against termos-2026-12-13. It cannot record acceptance and has no effective date.

**PT** Se criar o site por conta própria, confirme o email com o código de seis algarismos que enviamos por email ou use uma conta Google com email verificado. Se prepararmos o site consigo, confirme o email através da ligação de boas-vindas e ative o site no painel. Se o email continuar por confirmar, enviamos um aviso a partir do 10.º dia. A conta pode ser suspensa a partir do 14.º dia, mas só depois de decorridas 96 horas desde o envio do aviso e de terminado qualquer prazo adicional concedido.

**EN** When creating your own site, verify your address with the six-digit email code or a verified Google email. For assisted setup, follow the welcome link and activate your site in the dashboard. If your email remains unverified, we send a reminder from day 10. Suspension may follow from day 14, once 96 hours have elapsed after sending the warning and any additional extension has expired.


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

The risks above describe c61f151. The new implementation binds both routes to the offered versions, preserves later dated acceptances on rollback and shows the actual deadline in Lisbon time. At c61e22a the verification link and attempt are reserved together. Brevo acceptance and the suspension clock then commit together. Acceptance does not prove inbox delivery. Only HTTP 429 allows automatic retries, spaced by at least an hour with three attempts total.

For unresolved attempts older than ten minutes, check the founder dashboard and Brevo history for that business and time. Only after confirming no delivery, use the retry control available after an hour. Each request is logged and stale submissions are rejected. If delivery occurred or remains uncertain, leave the hold in place and investigate. Owner verification clears the hold. Do not manually backdate a warning or mark an unknown result accepted. Repeated preparation failures appear in application logs.

For new assisted businesses, the founder prepares the site. The owner activates it in the dashboard. The trial clock still starts at creation. Do not start assisted handoffs during the transition from an older image. Before reverting to a build without activation checks, count unaccepted assisted tenants and active assisted drafts. If any exist, retain the guard and roll forward with a fix. An older image would expose those sites. Never clear historical acceptance records automatically.

## Internal test records · LEGAL-01/R7

Only the founder report for this proposal distinguishes reviewed November draft fixtures from accounts needing investigation. The underlying notice eligibility rules remain unchanged. A reviewed test is neither a delivery nor an acceptance. No owner address is stored in the audit decision. Never apply this classification to unverified users or dormant businesses merely because they look inactive.

The latest `ops.terms_test_20261217` audit entry must match the current owner, email, tenant, status, draft version, tenant update timestamp and booking count. Verification, a Stripe connection, payments, a platform subscription, upcoming appointments or current notice history also prevent that label. A change such as automatic suspension can therefore bring a test record back for review. Investigate again before relying on it. The snapshot does not track unrelated customer or staff edits. Recheck actual control and use before publishing. To revoke a decision append a new entry under the same action with the operator and reason and no snapshot. Preserve the earlier entry.

## Staged notice controls · 53b2076

Keep both variables absent unless publishing and sending are explicitly approved. No version switch is automated. The founder preview shows non-demo businesses and outstanding evidence without exposing recipient addresses.

1. Review the text and audience, including accounts on earlier versions. Resolve multiple or missing owners, suspended sites, missing acceptance and legacy versions individually. Consult the current terms §9.1 for cancellation by email. Verify the configured contact inbox. The notice omits the business name for unverified recipients.
2. After approval, persist `terms_20261217_notice_date` in the protected AWS Terraform variables. Use the approved ISO date with at least 30 days plus two hours left for each claim and several extra days for delivery. Deploy with the reviewed image. Confirm only `TERMS_20261217_NOTICE_DATE` is set. Verify /termos/proposta-2026-12-17, /termos, both languages, the cancellation link and inbox. Freeze the date, text, contact and version. Changing a date can hide an earlier notice. Never edit it in place.
3. Keep the service dispatch switch absent. Scheduled jobs only reconcile. In deploy/aws run `bash run-task.sh node scripts/terms-batch.ts preview`. For this pilot only, expect five eligible records, one verified owner and two distinct email addresses. Recheck the actual audience against the owner's authorization. The digest binds the UTC day, date, proposal and individual notices. It is not approval. With explicit sending authorization, use `bash run-task.sh env TERMS_20261217_DISPATCH=approved node scripts/terms-batch.ts pilot DIGEST` replacing DIGEST with the reviewed value. Confirm the dashboard post and delivery in Brevo. Run preview again and require ready=true. Use the same command with remaining in place of pilot only for the approved, unchanged audience. If the digest changes, stop and review again. Never include contact addresses in command arguments. Delivery reconciliation can take at least five minutes. Pilot and remaining are separate runs. New businesses do not join the batch. Investigate any uncovered accounts before cutover. The older founder retry control requires dispatch to be enabled and is inactive in this rollout.
4. Only explicit rate limits retry automatically. Match Brevo delivery by reference and address, with checks for up to seven days. [Brevo event API](https://developers.brevo.com/reference/get-email-event-report). Acknowledgement alone is outstanding. Check the provider before any manual retry. A confirmed failure can be retried after one hour, or after seven days for accepted mail without delivery evidence. If the provider accepted a message without a recorded reference, retain the hold and reconcile manually. Do not retry an uncertain delivery. Founder retries require confirmation and are audited.
5. The proposed link and banner stop on the proposed Lisbon date. Before that date, recheck all evidence and either release the separately approved terms with an archive or explicitly communicate any postponement. Never use the countdown as approval. Keep evidence and notify affected owners before any rollback during an active campaign.

### Pilot stop conditions

The batch is intentionally limited to the five reviewed test businesses. Changing the number of verified owners, eligible businesses or distinct addresses stops the command. Do not edit an account to satisfy the check. Review the real changes before adjusting the pilot. A zero exit code only means the command ran. Check accepted counts, dashboard posts and actual delivery separately. Check the email provider configuration, date conflicts and remaining time if no submission is accepted. An existing accepted message can take six hours to be rechecked after an early miss. Recompute the digest after UTC midnight and compare the audience and proposal again. If delivery is uncertain, halt the batch. Do not reset the ledger.

## Release packet · internal only, no scheduled send

Before editing seller settings, preserve the actual rendered terms and Annex I for each accepted version in restricted storage, including the seller fields in use when accepted. Verify against the history of configuration changes. Do not infer missing history from today's settings. Confirm the registered identity. Prepare a distinct annex version for changed seller details, with the old version still retrievable. Never put personal addresses in Git. Review the annex transition separately. The following notice covers §2.2 only.

Use the same content in the dashboard and email, with working links to both complete texts and the cancellation route. Do not publish placeholders. Verify delivery for each channel and business before scheduling a common effective date at least 30 days after the later notice. Reconcile failed deliveries and new signups before cutover. No automatic acceptance.

### Português

**Alteração aos termos da Marca-me em [data]**

Vamos atualizar a secção 2.2 para explicar como se confirma o email. Se criar o site por conta própria, pode usar o código de seis algarismos recebido por email ou uma conta Google com email verificado. Se prepararmos o site consigo, use a ligação no email de boas-vindas e ative o site no painel.

Se já confirmou o email, não precisa de voltar a fazê-lo. Esta alteração não muda o preço do plano. Pode consultar os [termos atuais] e os [novos termos]. Se não concordar, pode [cancelar sem custos] antes de [data]. Se tiver dúvidas, escreva para [contacto].

### English

**Marca-me terms will change on [date]**

We’re updating section 2.2 to explain how email verification works. If you create your own site, you can use the six-digit code sent by email or a Google account with a verified email address. If we help prepare your site, use the link in your welcome email and activate your site in the dashboard.

If you’ve already verified your email, you won’t need to do it again. Your plan price stays the same. Read the [current terms] and [new terms]. If you disagree, you can [cancel at no cost] before [date]. For help, email [contact].

### Separate provider request · unsent

Podem disponibilizar uma conta de testes isolada da produção, sem comunicação à AT, efeitos fiscais ou envio de emails para destinatários reais? Precisamos de validar pela API uma fatura-recibo de 29 € com isenção M10, a respetiva numeração, ATCUD e código QR, duas notas de crédito associadas de 10 € e 19 € e, num segundo caso, um crédito integral. Podem confirmar as limitações do ambiente e eventuais custos antes de o ativarem?
