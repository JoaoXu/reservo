# Marca-me subscription rollout

Only the platform's Portuguese Article 53 subscriptions are covered. Salon Connect payments use their existing endpoint and are outside this workflow. No real documents or payments are needed for local tests.

## Live human review

The owner chose to use the live account without creating a test account. Do not contact support or fabricate sales. With `billing_enabled=true`, `billing_webhook_staging=false`, `billing_checkout_paused=false` and `billing_automatic_issuance=false`, eligible owners may subscribe. This selects **review**. Only a genuine qualifying paid Stripe invoice prepares a receipt. A free trial or a zero payment creates no fiscal document.

1. Reconcile Stripe payments and refunds against InvoiceXpress daily, including missed events. The founder email alert is best effort. Use the reference `marcame-<Stripe source ID>`. The founder account must complete setup before relying on /ops, which displays 20 exceptions per page. Use Next to review older items and reconcile with the full ledger.
2. In InvoiceXpress verify the buyer, seller, date, linked original, amount and exemption in date order. Stop on discrepancies or warnings. Do not change dates to bypass a warning. A person must issue and send each document and handle AT reporting manually. Verify delivery, reporting, numbering, M10, ATCUD and QR against the first genuine sale. Keep a reconciliation record.
3. Review drafts stay in database state review with manual_issue or manual_access. The worker rechecks after 30 minutes. It cannot finalize or email the document. An issued document matching the original becomes check_delivery. That flag does not attest delivery. After independently verifying that the exact document was sent, check the box on /ops and select Record delivery. This marks the row sent and adds a founder audit entry. It does not send an email, finalize a document or report it to AT. No undo is available in the dashboard. A refund waits for the original, then prepares a linked credit for the same human process. Stop and investigate any provider deletion or change. No automatic replacement.
4. To stop new checkout use billing_checkout_paused. Never roll back with an older Terraform definition that hardcodes issue. Roll forward with review, or restore ECS 44 and its staging configuration together and reconcile any genuine payments manually. Reconcile all open items before changing modes, including previous draft, issuing and issued rows that review mode will not take over.

## Before enabling automatic issuance

1. Confirm the effective VAT regime on the seller’s activity registration, the legal name, nine-digit NIF and address, and who will handle corrections and fiscal reporting. Check [CIVA article 57](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/civa_rep/Pages/iva57.aspx) and [InvoiceXpress exemption codes](https://invoicexpress.com/api-v2/documentation/appendix/). Confirm whether the business needs withholding or different treatment for any customer. The automation only handles Portuguese subscriptions paid on the day the invoice is finalized.
2. Use a separate InvoiceXpress development account and Stripe sandbox. Verify the developer account cannot issue legally effective documents before testing finalization. Use test identities only. Configure the correct seller, a dedicated document series and a zero-rate tax. Check the [V3 create contract](https://docs.invoicexpress.com/v3/invoices/createv3invoice) including proprietary_uid, client matching, tax and sequence. A draft alone cannot verify fiscal compliance.
3. Apply migrations 022–025 in order. Set BILLING_ENABLED, BILLING_VAT_MODE=pt_article_53 and STRIPE_BILLING_PORTAL_CONFIGURATION for the test runtime. Use a portal with payment updates, invoice history and period-end cancellation. Disable pauses, quantity changes and plan switching. Never enable a second automatic invoice generator on the same Stripe payments.
4. Configure the platform webhook at /hooks/stripe/billing for invoice.paid, refund.created and refund.updated. Use a distinct signing secret from the Connect webhook. Confirm delivery and replay in the Stripe dashboard. Enable regular worker runs. Refreshing a subscription also queues its latest paid invoice. Webhooks are necessary for refunds and older renewals.
5. Keep INVOICEXPRESS_MODE=off until configured. Set INVOICEXPRESS_SEQUENCE_ID (receipts), INVOICEXPRESS_CREDIT_SEQUENCE_ID (credit notes) and INVOICEXPRESS_ZERO_TAX_ID for the selected account. Store INVOICEXPRESS_API_KEY and STRIPE_BILLING_WEBHOOK_SECRET only in the environment’s secret store. Keep API URLs out of logs because InvoiceXpress uses a query credential. For development, start in draft mode and inspect the draft before testing issue mode in the isolated account.
6. Verify all prices, zero due today, first payment, renewal, declined payment, late settlement, duplicate events, partial and full refunds, cross-tenant mismatch, email timeout and recovery. Confirm PDF content, original document reference, exemption M10, ATCUD, QR code, number, buyer and seller identity, amount, email recipient and reporting. Match paid Stripe transactions against InvoiceXpress, including credit notes. Verify how Stripe labels its own payment documents to avoid duplicate fiscal invoices.
7. For release, use the live service’s own registered series, tax ID, portal and credentials. Terraform creates empty secrets only (see Empty billing secrets). Provide values outside Terraform. Verify them before enabling billing. Never copy test values to production. Review the current terms and privacy disclosures, including processing by InvoiceXpress.

## Empty billing secrets

`reservo/INVOICEXPRESS_API_KEY` and `reservo/STRIPE_BILLING_WEBHOOK_SECRET` are created without a version. Unlike the Stripe and Brevo secrets, they have no `unset` placeholder. If one was created outside Terraform, import it before applying.

- With `billing_enabled=false` and `billing_webhook_staging=false` (the defaults) neither secret, nor permission to read them, nor any billing variable reaches ECS. Empty secrets are safe in this state.
- With either set to `true` ECS reads both before starting the app. If either has no value, new tasks fail to start and the deployment rolls back. **Store both values before turning on either switch.** Terraform does not check this.
- The migrate task never receives these secrets.

Store the InvoiceXpress key from a private terminal with an active AWS session:

```bash
zsh -f scripts/store-invoicexpress.zsh
```

It stops if the secret already has any version, asks for the key at a hidden prompt, checks that the account has receipt series 6693998, credit note series 6694003 and tax 1225859, then sends the key to AWS through stdin. It does not replace keys, so a rotation is a separate, deliberate step. Storing the key does not enable billing or restart the service.

Store the signing secret of the platform webhook (not the Connect one) without putting it in the command arguments. This command does replace an existing value, so check the secret is empty first:

```bash
read -rs KEY && print -rn -- "$KEY" | /opt/homebrew/bin/aws secretsmanager put-secret-value \
  --region eu-west-1 --secret-id reservo/STRIPE_BILLING_WEBHOOK_SECRET \
  --secret-string file:///dev/stdin --query VersionStages; unset KEY
```

Confirm each has a current version without reading its value:

```bash
for s in INVOICEXPRESS_API_KEY STRIPE_BILLING_WEBHOOK_SECRET; do
  /opt/homebrew/bin/aws secretsmanager list-secret-version-ids --region eu-west-1 \
    --secret-id reservo/$s --query 'Versions[].VersionStages'
done
```

## Webhook staging

`billing_webhook_staging=true` lets production receive signed platform events before launch. The app gets both billing secrets and the three InvoiceXpress IDs, with `INVOICEXPRESS_MODE=off`, `BILLING_ENABLED=false` and `BILLING_CHECKOUT_PAUSED=true` fixed. Checkout, the portal, reminders and the fiscal worker stay off, and InvoiceXpress is never called. Terraform refuses it together with `billing_enabled`, or without valid IDs.

**Events are still recorded.** A paid Article 53 subscription invoice, or any successful refund on the platform account, adds a row to `fiscal_documents`. Nothing processes it during staging, and `/ops` does not list waiting rows. Enabling billing later processes them and can issue real documents.

1. Release the billing code and migrations 022–025 with both switches off.
2. In Stripe, create the live platform endpoint `https://app.marcame.pt/hooks/stripe/billing` for events on your own account (not connected accounts): `invoice.paid`, `refund.created` and `refund.updated`. It answers 404 until step 4.
3. Store both secrets and confirm their versions as described above. Never put the values in tfvars, command arguments, chat or logs.
4. Set `billing_webhook_staging=true`, `invoicexpress_sequence_id` (receipts), `invoicexpress_credit_sequence_id` (credit notes) and `invoicexpress_zero_tax_id` in the Terraform inputs. The IDs are not secret. The plan should change only the execution role's secrets policy, the two task definitions and the service. It must show secret ARNs, never values.
5. Apply, wait for the service to be stable, then send an unsigned request. Expect 400. A 404 means the signing secret is missing or is the same as the Connect one.

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' -X POST -d '{}' https://app.marcame.pt/hooks/stripe/billing
   ```

   This does not prove the signing secret is correct. Only a 200 on a signed delivery in Stripe does. Do not create a live charge or refund to get one.

ECS reads secrets when a task starts, so force a new deployment after changing a value.

To go live, review every row in `fiscal_documents` first, then set `billing_webhook_staging=false` and `billing_enabled=true` in the same apply, using the live human review procedure. To undo staging, disable the Stripe endpoint, then set the switch to `false`. Recorded rows remain. Do not use staging to pause live billing: it stops invoicing for existing subscriptions. Use `billing_checkout_paused` instead.

## Exceptions and rollback

`missing_profile` means an Article 53 invoice was paid but its billing identity was not found, so no receipt was created. Find out why, restore the identity, then resend `invoice.paid` from Stripe to queue it. Resending is harmless for documents already queued or issued. `check_delivery` means the document is final but its email is unconfirmed. Refunds of such a receipt still get their credit note. Any other receipt in review holds its credit note back.

Treat any `check_final_*` issue as a possible already-final document. Compare the stored provider ID and original reference in InvoiceXpress before any further action. Reconcile linked refunds separately. Never issue a replacement or auto-send a document with a mismatch. A rejected create response may have no trusted document ID saved. Locate that draft using the unique reference and verify its ownership before linking it. Confirm the full seller and buyer identity, tax treatment, totals, document number and ATCUD against the source before resolving a hold.

Review /ops for blocked documents. Search by the Stripe source ID and the InvoiceXpress reference prefixed with marcame-. Confirm the original recipient and document state before resending. If the provider accepted a request but the response was lost, reconcile the original document before intervening. Do not create a replacement by changing the unique reference. Late payments, foreign addresses, mismatched totals, missing payment links and inaccurate fiscal identities require review.

Use billing_checkout_paused=true (the Terraform default) to stop new checkout links while keeping billing_enabled=true. Existing Stripe Checkout links may still complete until expiry. Review them in Stripe if a full stop is needed. Keep the worker and webhook running for existing obligations. Disabling checkout does not cancel Stripe renewals. Turning off billing in Terraform also removes fiscal configuration, so first reconcile outstanding payments, arrange coverage for existing subscriptions and keep a record of unresolved documents. Do not drop the document ledger or roll back the database to undo a UI release.

## Read-only account check

With authorized API access, run `zsh -f scripts/check-invoicexpress.zsh` from the repository root in a private terminal. Paste the key only at the hidden prompt. No key is written to disk by the script. A failure can indicate an unfamiliar API response structure. Do not copy raw responses or request URLs into logs.

To check the key already stored in AWS, pipe it straight into the script:

```bash
/opt/homebrew/bin/aws secretsmanager get-secret-value --region eu-west-1 \
  --secret-id reservo/INVOICEXPRESS_API_KEY --query SecretString --output text |
  node scripts/check-invoicexpress.ts
```

The check reads the defaults for a new document, `GET /api/v3/invoice_receipts/new` and `GET /api/v3/credit_notes/new`. Neither creates anything. Both must offer one MARCAME series, the same zero-rate Isento tax (PT, ISE) and exemption M10, and the two series IDs must differ. Anything else fails without printing IDs. On success it prints:

| Output | Terraform input | Marca-me account |
| --- | --- | --- |
| `INVOICEXPRESS_SEQUENCE_ID` (receipts) | `invoicexpress_sequence_id` | 6693998 |
| `INVOICEXPRESS_CREDIT_SEQUENCE_ID` (credit notes) | `invoicexpress_credit_sequence_id` | 6694003 |
| `INVOICEXPRESS_ZERO_TAX_ID` | `invoicexpress_zero_tax_id` | 1225859 |

Do not take series IDs from `GET /api/v3/sequences`. It returns a different ID for MARCAME (6693996, used here earlier), which is wrong for creating documents. Replace it wherever it is still configured.

**Neither this check nor a calculation alone can verify finalization.** Correct IDs and totals do not prove that the series is registered for each document type, that a document can be finalized, or that it gets an ATCUD, QR code and M10 notice. Only finalizing a receipt and a credit note in an isolated account shows that (see "Before opening checkout").

Verify the seller, registration and IDs independently before using them. This diagnostic does not persist credentials or enable billing. Keep billing_automatic_issuance false. The default live mode is review.

### Recover a seller mismatch

A `seller_account` hold prevents a new create request. Keep checkout closed and stop issuance. Reconcile the original provider account and series, all prior attempts (including lost responses), and the unchanged `marcame-<source_id>` reference. If a document exists in **any** relevant account or the outcome is uncertain, stop here and reconcile manually. Never change the reference or move a document between sellers.

Only after confirming no document exists, verifying the corrected seller against the legal record, and checking the original amount, date and recipient, use one bound source ID with the worker stopped. Record the decision in the incident record. Require exactly one returned row. Preserve attempts. Recheck the queue before resuming the worker. Stripe replay alone will not clear this hold.

```sql
UPDATE fiscal_documents
SET state = 'waiting', issue = NULL, next_run = now()
WHERE source_id = $1 AND state = 'review' AND issue = 'seller_account'
  AND document_id IS NULL
RETURNING source_id, kind, attempts;
```

This does not recover a finalization, delivery or ambiguous create. Inspect the provider even for local drafts. A document finalized outside the worker can lack the finalization warning prefix.

### Provider warnings before finalization

For `earlier_draft`, `future_date` or `unknown_preflight`, keep issuance paused. Use the existing document ID. Inspect all earlier drafts in that series in sequence, verify the Lisbon issue date and reconcile with the original Stripe source. Never finalize test documents to clear a warning. The founder deleted the two internal drafts and a live read showed zero documents on 17 December. Resolve test drafts separately before processing genuine payments. Check the provider response for each document, including linked credits. Both warning flags must be explicitly false.

If the worker already attempted finalization, reconcile the provider status first, including any `check_final_*` hold. Only after manual confirmation that the original document is still a draft, both flags are false and all identity, amount and date checks pass, restore that one reviewed row to draft with its original document ID and reference, preserving attempt history. Do not requeue a batch. Resume in order and verify each outcome before processing the next. If already issued, reconcile it without creating or finalizing a replacement.

## Subscription access review

BILL-02. With billing enabled, expiry of an unsubscribed trial or confirmed end of a paid plan pauses new public and dashboard appointments. The site, dashboard and existing appointment links remain available. Direct owners to Plan to subscribe. A redirect or abandoned Checkout does not restore access. Check the refreshed subscription state or an approved trial extension. A first payment still processing on an expired trial leaves bookings paused.

Overdue subscriptions and cancellations associated with failed collection stay under manual review, even during a new checkout attempt. An incomplete first checkout expiring is distinct from a collection failure. Demo sites and active businesses without subscription records remain exempt. Check for legacy missing subscription records before importing previously paying accounts.

Use the subscriptions list in /ops and the individual business record. Each entry is a prompt for investigation. The last Stripe snapshot may be stale. Review upcoming appointments, outstanding refunds and the owner's ability to pay before changing access. Platform subscriptions are distinct from the salon's Connect payments.

- For an expired trial, check for a completed or pending Checkout and any agreed extension.
- For an ended plan, verify the paid period has elapsed and the business has no replacement subscription. Scheduled cancellation alone does not end access.
- For arrears, verify the same invoice remains unpaid, confirm email delivery with Brevo and wait at least 15 days from verified delivery before considering suspension. When delivery is uncertain, keep access and investigate.
- Existing manual suspension takes the dashboard, booking page and site offline. It prevents self-service recovery. Coordinate payment recovery and protect existing appointments before intervening. No automatic suspension or data deletion is part of this release.
