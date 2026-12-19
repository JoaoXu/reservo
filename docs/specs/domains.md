# DOMAIN-01 · Buying a domain through Marca-me

18 December 2026 · Recommendation for the first 50–100 businesses. No supplier contracts, customer pricing or live purchases approved by this document.

## Decision

Test Openprovider first. Lead with .pt, then .com. Keep the existing subdomain available throughout. Separate connecting an existing domain from buying one. The business is the registrant and must be able to transfer out if it cancels Marca-me.

| Provider | Evidence | Decision |
| --- | --- | --- |
| Openprovider | [API and sandbox](https://developer.openprovider.com/get-started.html), [domain and DNS automation](https://developer.openprovider.com/), [membership](https://www.openprovider.com/membership-pricing) | Best fit if .pt requirements and account quotes pass the pilot. |
| PTisp | [Local reseller program](https://ptisp.pt/reseller/domains) offers API and quantity discounts. Qualifying hosting or 20 active domains for discount eligibility. | Local fallback. Confirm entry price, renewal price, test access and order status support before choosing. |
| OpenSRS | [Payment terms](https://opensrs.com/payment-terms) list a nonrefundable $95 activation credited for 12 months. Their [managed Storefront list](https://docs.storefront.opensrs.com/docs/available-tlds-in-storefront) includes .com but did not list .pt. [Registrar rules for .pt](https://support.opensrs.com/support/solutions/articles/201000063578) document a 72-hour verification step. | Direct API candidate if needed. Do not rely on Storefront for both extensions or assume its verification deadline applies to other providers. |
| OVHcloud | [Portuguese .pt pricing](https://www.ovhcloud.com/pt/domains/tld/pt/) showed €24.99 first year and €13.39 renewal before IVA. | Retail benchmark. Resale terms and wholesale quote unconfirmed. |

### Cost assumptions

Indicative one-year USD rates before taxes, funding, FX and processing fees from the provider's [PT](https://www.openprovider.com/domains/tlds/pt) and [COM](https://www.openprovider.com/domains/tlds/com) pricing data. Verify in the account immediately before purchase.

| Extension | Standard registration / renewal | Member registration / renewal |
| --- | --- | --- |
| .pt | $14.59 / $46.06 | $10.79 / $10.79 |
| .com | $12.17 / $12.17 | $11.17 / $11.17 |

[Basic S](https://www.openprovider.com/membership-pricing) advertised $4.99 introductory versus $49.99 standard per year before VAT, up to 100 operations. Budget at standard rates. One .pt renewal saves $35.27, so two cover a standard membership year. At ten .pt renewals the annual cost is $157.89 with membership versus $460.60 without. Ten first registrations alone save only $38. Check the balance, eligibility and remaining operations before quoting. Never silently switch to a higher tier or enable automatic funding. Do not commit retail prices based on a promotion.

## Sandbox findings

18 December 2026. Registration / renewal in the sandbox API came to €11.98 / €40.98 for .pt and €11.56 / €16.39 for .com. The latter differed from the sandbox panel (€10.70 / €15.17). Reconcile currency conversion, fees and production account rates before setting retail prices.

The [check guide](https://openprovider.help/books/api-integrations/page/2-domains-api-check-domain) lists numeric flags and the [price guide](https://openprovider.help/books/api-integrations/page/3-domains-api-how-to-retrieve-domain-price) uses booleans. In this read-only probe, an omitted availability flag or zero can pass only if both operation prices explicitly confirm standard rates. No sandbox result permits an order.

[Openprovider .pt requirements](https://openprovider.help/books/domains/page/pt) include tax identification matching the holder country. The registry may reuse an existing contact with the same identifier. Verify the holder before proceeding. New contacts can require email and identity checks within 14 days. REQ is pending until ACT. Test whether validation can finish before payment authorization. Block automated checkout if the authorization cannot cover the remaining verification period. Handle subsequent registry proof requests separately.

## Purchase and recovery

1. Owner-only dashboard. Authenticate and rate-limit searches. Show .pt and .com with first-year and renewal prices in EUR, including applicable charges. Treat availability as time-sensitive. An empty DNS response proves nothing. An unavailable name may belong to the owner, so offer a connection path. Exclude premium, restricted, ambiguous and unsupported names from automatic orders.
2. Collect only required registrant fields. Use [registry rules](https://www.pt.pt/fotos/editor2/regras_registo_2026.pdf) and the provider's current extension and customer requirements. Confirm registrant control, renewal choice and transfer rights. Account for identity and contact checks. Keep registration data out of analytics, URLs and logs.
3. Save a tenant-scoped immutable quote, consent and one outstanding order per canonical domain. Recheck full costs and availability before authorization and registration. Use [separate Stripe authorization and capture](https://docs.stripe.com/payments/place-a-hold-on-a-payment-method) on the platform account, independent of salon Connect and the monthly subscription. Verify signed events, mode, amount, order, currency and actual capture deadline. Decline/release if the hold cannot cover the verification window. A hold can temporarily affect the customer's available balance.
4. Register from the reseller balance with the business as holder. Persist provider references and poll pending orders. A timeout is unresolved. Reconcile against provider records before any retry. Capture only on confirmed registration of the correct name for the correct holder. Cancel the hold on confirmed failure. If registration succeeds but capture fails, preserve the domain, block duplicate purchases, alert operations and recover payment. This is a merchant risk. DNS delays after successful registration are support issues, not new purchases.
5. Provision DNS and HTTPS, verify the expected tenant and certificate at apex and www, then switch the primary address. Preserve existing DNS and email for externally owned domains. Require proof of control before attaching one. Existing [domain tools](../../src/domain/domains.ts) cover routing and primary selection. [Current infrastructure](../../deploy/aws/domains.tf) still needs manual configuration. Separate privileged infrastructure work from web requests. Test certificate quotas, custom host isolation, redirects, booking links, cookies and expiry handover.
6. Reconcile each paid registration or renewal separately with invoicing. Existing subscription verification in src/domain/fiscal.ts expects a matching subscription. Do not reuse it for one-off purchases. Confirm the invoicing workflow before charging. Store receipts and credits against the original order.
7. For opt-in annual renewals show the renewal date and price. Remind before the registrar cutoff, handle authentication, declines and expiring cards, and renew exactly once. Align provider auto-renew with actual consent and payment. Do not drop a domain because the website subscription ended. Provide transfer and DNS handover.

## First integration test

Use an [isolated sandbox account](https://cp.sandbox.openprovider.nl/) and [enable API access](https://support.openprovider.eu/hc/en-us/articles/360015453220-How-to-enable-API-access). Run `zsh -f scripts/check-openprovider.zsh` in Terminal and enter the sandbox email and password when prompted. The password stays hidden. The script exchanges it for an in-memory token using sandbox login. No credentials are saved. Never put secrets in arguments or chat. An optional first argument replaces the generated test label. The TypeScript probe still accepts a sandbox token via stdin without `--login`.

The probe takes one ASCII label and uses only sandbox [availability and price endpoints](https://developer.openprovider.com/data/swagger.json). It does not offer a retail quote or infer real-world availability. Confirm [create and renew operations](https://support.openprovider.eu/hc/en-us/articles/360023776313), registrant field requirements, asynchronous outcomes, sandbox coverage and production terms before enabling checkout. Test lost races, price changes, delayed verification, worker restarts, duplicate events, refund handling, cancellation and ownership transfer. Prove DNS and TLS on a controlled domain before any customer rollout.

## Owner search preview

Use the local Docker Compose database with an existing localhost demo. From the repository run `zsh -f scripts/check-openprovider.zsh --preview`. Enter only Openprovider sandbox credentials at the Terminal prompts. The launcher uses the local Compose database and port 3281 with no .env file or background worker. It holds a sandbox token in memory. Sign in at [local demo](http://localhost:3281/admin/login) as the demo owner using the [development instructions](../../README.md), then open **Definições → Domínios**. Stop with Ctrl+C. Restart to renew an expired token.

Check a synthetic label with or without .pt or .com. Both extensions should appear. Retry after an invalid label. Neither searches nor provider costs are saved as orders. Only a demo owner can search, with a limit of 10 valid searches per business per minute. Standard application startup never enables this preview. The CLI and dashboard share the same sandbox adapter. Never use these results to offer real sales.

## Verification before a paid pilot

Openprovider's [Identity Verification FAQ](https://openprovider.help/books/rcp/page/identity-verification-faq) describes a hosted customer flow. [Pricing](https://openprovider.help/books/rcp/page/identity-verification-pricing) varies by check. Confirm the .pt trigger, reporting and actual fee before activation. The public v1 schema lists email verification endpoints, which do not prove document submission or identity approval. Keep proof documents with the verification provider. Test a new contact and a reused contact, pending and rejected states, duplicates, and explicit release of an expired order before accepting payment. No provider membership or paid verification enabled by this work.

## Single sandbox registration rehearsal

Run `zsh -f scripts/check-openprovider.zsh --rehearse` with the same sandbox account on the same Mac. Use only sandbox credentials. The [isolated environment](https://openprovider.help/books/api-integrations/page/sandbox-testing-environment) may lack support for some extensions. The script queries .pt field requirements without submitting holder data for .pt. It checks .com requirements, generates a synthetic holder and name, compares two EUR quotes and requests one sandbox .com registration with renewal off. No Stripe requests, production endpoints, real identity documents or customer messages. The test does not authorize any commercial order.

A private directory at `~/.marcame/openprovider-sandbox` holds the generated label, sandbox holder reference, submission markers and returned order ID. Do not remove these or switch machines to retry. Once submitted, rerun the same command to reconcile by exact name and holder. Only a verified ACT record is active. REQ remains pending. Missing replies, rejected requests and mismatches require inspection in the sandbox before any further writes. An interrupted contact request may require manual recovery. Local markers are for this single operator experiment only. Production requires durable tenant-scoped orders, signed payment events and customer consent.

For new .pt holders, [verification](https://openprovider.help/books/domains/page/pt) can take longer than a [normal card authorization](https://docs.stripe.com/payments/place-a-hold-on-a-payment-method). Verify eligibility before accepting funds and compare the actual capture deadline against the provider window. Do not assume the provider's [hosted request flow](https://openprovider.help/books/rcp/page/sending-a-verification-request) runs automatically for every contact.
