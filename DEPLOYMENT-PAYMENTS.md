# Payment, private PDF delivery and Cloudflare setup

This repository contains the Pages Functions for server-side checkout, provider verification, signed webhooks and private R2 PDF delivery. A code commit does **not** configure Cloudflare resources, secrets, payment-provider dashboards or publish a deployment.

## Required Cloudflare Pages bindings

Create these bindings in the Pages project for **Production** (and Preview only if you intentionally test there):

| Binding | Type | Purpose |
| --- | --- | --- |
| `PDF_BUCKET` | Optional R2 bucket | Preferred private paid PDF objects; if absent or an object is missing, a valid fallback PDF is generated after server-side payment verification |
| `RATE_LIMIT_KV` | KV namespace | Basic per-IP request counters for checkout, verification and downloads |
| `ORDER_KV` | KV namespace | Consent evidence, webhook event markers and idempotent receipt-email status |

The code deliberately fails closed for checkout, payment verification and download requests when `RATE_LIMIT_KV` is missing. Webhooks fail closed when `ORDER_KV` is missing. `PDF_BUCKET` is optional for paid downloads: existing private objects are served when present, otherwise the paid endpoint generates a printable fallback PDF after independently verifying payment and the requested book entitlement.

### Secrets and variables

Set these as encrypted secrets or environment variables in Cloudflare Pages. Never commit their values.

- `STRIPE_SECRET_KEY` — Stripe server secret key
- `STRIPE_WEBHOOK_SECRET` — signing secret for the Stripe webhook endpoint
- `STRIPE_PUBLISHABLE_KEY` — publishable key (public; optional for hosted Checkout)
- `PAYPAL_CLIENT_ID` — PayPal REST app client ID
- `PAYPAL_CLIENT_SECRET` — PayPal REST app secret
- `PAYPAL_MODE` — `live` or `sandbox`
- `PAYPAL_WEBHOOK_ID` — webhook ID from the matching PayPal app/environment
- `RESEND_API_KEY` — Resend API key used to send purchase confirmations and receipts
- `ORDER_EMAIL_FROM` — optional override; default and required sole sender is `Caesar Markt <info@digital-future.ai>`; Reply-To and seller receipt/invoice contact are also `info@digital-future.ai`
- `GOOGLE_SITE_VERIFICATION` — Search Console HTML verification token, if using meta-tag verification
- `SELLER_VAT_ID` — optional; set only if a valid USt-IdNr. is actually issued
- `SELLER_TAX_NOTE` — optional approved tax wording; do not insert an unverified VAT rate or exemption

Keep Stripe and PayPal credentials in the same environment (test/sandbox or live) as their respective webhook configuration.


### Resend sender-domain and mailbox setup

Use **only** `info@digital-future.ai` for the seller's email contact, receipt/invoice contact, sender and Reply-To. The application defaults `ORDER_EMAIL_FROM` to `Caesar Markt <info@digital-future.ai>` and rejects a different sender address. The buyer's own address remains the message recipient.

In Resend, add and verify **`digital-future.ai`** (preferred) or **`caesar-markt.de`** as a sending domain. Publish the exact DNS records Resend generates for that domain, including its **DKIM** record(s) and **SPF** authorization. Check the existing DNS zone before editing SPF: keep a single SPF TXT policy and merge the Resend include/mechanism into the existing policy if one already exists; do not create competing SPF records. Wait until Resend reports the domain as verified, then send a test message and confirm delivery, sender display and Reply-To. Set Cloudflare Pages Production secret `RESEND_API_KEY`; set `ORDER_EMAIL_FROM` to `Caesar Markt <info@digital-future.ai>` or leave it unset to use the code default. Redeploy after changing Pages settings.

The mailbox client configuration is separate from Resend's API sending. For the `info@digital-future.ai` mailbox, retain the existing mail-client hosts: incoming IMAP over TLS at `imaps.udag.de` and outgoing SMTP over TLS at `smtps.udag.de`. Use the mailbox provider's current documented ports and authentication settings; credentials belong only in the mail client/provider vault, never in this repository or Cloudflare application variables. The application sends via the Resend HTTPS API and does not need SMTP/IMAP credentials.

## Uploading paid PDFs to R2

Keep the bucket private. Upload each finished, reviewed PDF using this exact object-key convention:

- `books/1.pdf` through `books/29.pdf` for paid catalog book IDs 1–29.
- Paid catalog ID `30` (Dream Restaurant) supports, in lookup order, `books/dream-restaurant-<lang>.pdf`, `books/30-<lang>.pdf`, `books/dream-restaurant-de.pdf`, `books/30.pdf`, and `books/dream-restaurant.pdf`. The language token is one of `de`, `ar`, `en`, `fr`, `es`, `it`, `tr`, `uk`, `ru`, or `pl`.
- Catalog IDs are zero-based in the storefront. The free starter book is ID `0`; unlike the paid-book route, `/api/free-download` also reads from this same private R2 bucket, trying `books/0-<lang>.pdf`, `books/0.pdf`, then `books/free.pdf`. Upload the reviewed free PDF to one of those keys if the free download is to work. It is not generated by the storefront.
- Premium IDs are `3, 6, 9, 12, 15, 18, 21, 27`; the other paid IDs (including ID `30`) use the standard/storybook price configured in code.

Only publish a paid object after verifying its title, page count, artwork rights, print quality and language. The download endpoint checks the provider payment directly and confirms that the requested ID is in the paid cart before reading R2 or generating any content. Existing private R2 objects are preferred. If the binding is absent, an object is missing, or R2 lookup fails, the endpoint generates a four-page printable activity PDF on demand and returns it as an attachment. This prevents a missing static object from leaving a verified buyer in a pending-upload state. The generated fallback is a generic activity edition bearing the purchased book title; it is not a substitute for the reviewed, product-specific original PDF, so upload the finished title-specific asset to R2 whenever available.

## Payment-provider webhook configuration

Register these HTTPS endpoints:

- Stripe: `https://caesar-markt.de/api/webhooks/stripe`
- PayPal: `https://caesar-markt.de/api/webhooks/paypal`

For Stripe, subscribe at minimum to `checkout.session.completed` and `checkout.session.async_payment_succeeded`, then copy the endpoint signing secret into `STRIPE_WEBHOOK_SECRET`.

For PayPal, subscribe to `CHECKOUT.ORDER.COMPLETED` and `PAYMENT.CAPTURE.COMPLETED`, then store the webhook's ID in `PAYPAL_WEBHOOK_ID`. PayPal signature verification is performed through PayPal's verification API.

Both webhook routes verify provider authenticity, independently re-check the completed order with the payment provider, and attempt the same idempotent Resend receipt used by browser-return verification. A webhook returns a retryable 5xx response unless Resend confirms the receipt or the order is already marked sent. Every PDF request independently re-verifies the payment with the provider; webhook receipt sending does not create download links.

## Security scope and limitations

- Checkout requests use provider idempotency keys. A stable fallback key is derived from the method, buyer email, cart and a ten-minute time bucket; callers should supply an `idempotencyKey` to make retries deterministic.
- The KV rate limiter is intentionally basic and approximate. Cloudflare KV is eventually consistent and read/modify/write is not atomic across concurrent requests. It is not a strict abuse-prevention or distributed-lock mechanism.
- The KV webhook replay marker also uses a read-then-write sequence and is not an atomic uniqueness constraint. For strict production-grade replay/idempotency guarantees under concurrency, move event/order claims to a Durable Object or D1 table with a unique key and transactional insert before enabling high-volume sales.
- The webhook handlers send purchase receipts through Resend, but do not implement a full order ledger, refunds, disputes, automated PDF fulfilment or reconciliation. `ORDER_KV` replay and receipt markers are eventually consistent and are not atomic; Resend's deterministic idempotency key reduces duplicate messages but does not replace a transactional order claim. Consent evidence is stored separately in `ORDER_KV`; no automatic deletion/retention workflow for that evidence is implemented. Add transactional order state, durable retry/alerting and a documented retention process before treating this as a complete commerce backend.
- The repository includes a Cloudflare Pages `_headers` file with HSTS, CSP (`frame-ancestors`), `X-Content-Type-Options: nosniff`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy` for static responses. The global `functions/_middleware.js` applies HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy` to Pages Function responses as well. The CSP currently permits the storefront's inline scripts/styles and Google Fonts; test the deployed storefront before tightening it.
- Set least-privilege access for R2 and KV, rotate secrets, and monitor provider dashboards and Cloudflare logs.

## Additional release gates (not provided by the payment code)

- The checkout now requires a separate, unchecked-by-default German digital-content consent checkbox. The client checks it before sending the request; `functions/api/create-checkout.js` independently rejects anything other than boolean `true`. A server-generated ISO timestamp, version, locale, buyer email and purchased book IDs are persisted in `ORDER_KV` without a KV TTL; Stripe also receives the consent flag/version/timestamp/locale in Checkout Session metadata. `functions/api/verify-payment.js` checks the provider evidence and KV record before confirming a paid order. The post-payment browser view displays the consent evidence.
- **Legal release gate:** the shared Resend receipt includes the order details and recorded digital-content consent timestamp/version, and is attempted from both verified payment webhooks and browser-return verification. It is only delivered if the production sender is configured and the provider accepts the email; webhook retries are requested on failed/unconfigured receipt delivery. The browser confirmation alone is not a durable-medium confirmation. Test actual receipt delivery and obtain German/EU consumer-law approval of the complete § 312f/§ 356 Abs. 5 BGB sequence before asserting that a withdrawal right has expired or enabling immediate fulfilment on that basis.
- The legal modal now contains store-specific German draft wording for digital-content withdrawal, privacy, digital product terms and operator details. It is not a legal opinion: the operator must verify actual Cloudflare/Stripe/PayPal account configuration, retention and deletion schedule, cross-border transfer safeguards, tax status, Gewerbe scope and all legal details with qualified advisers before publication.
- This code does not provide an order ledger, automatic PDF fulfilment, refunds/disputes processing or reconciliation. Establish documented operational handling and monitoring before accepting live orders.

## Go-live verification checklist

1. Confirm `RATE_LIMIT_KV`, `ORDER_KV` and provider secrets exist in the Production Pages environment. Bind `PDF_BUCKET` to the private R2 bucket if you want the reviewed original PDFs to take precedence over generated fallbacks.
2. Upload and independently open each reviewed paid PDF object in the private R2 bucket, including ID `30` using one of its supported keys. Verify fallback delivery for a missing object as well. The free starter book is generated separately by `/api/free-download`.
3. Configure both provider webhooks and verify their signatures with provider test events.
4. Test unpaid, cancelled, mismatched-cart, wrong-amount and already-captured PayPal cases.
5. Test each paid book download with an existing R2 object and with a missing object (generated fallback), a book not in the order, expired/invalid provider IDs and rate-limit responses.
6. Verify that no R2 public URL is exposed and that a direct download without a valid paid order is rejected.
7. Run real low-value transactions only after test-mode verification, then verify refunds and operational recovery procedures.

**Current repository state:** code routes are present, but this repository has not been given the R2 bucket, KV namespaces, production secrets, provider webhook IDs, or the paid PDF assets. No live payment, webhook delivery, production binding or deployment has been verified.


## Digital-content consent and legal release gate

The checkout requires an explicit, unchecked-by-default German digital-content consent checkbox. The client checks it before sending the request; the server independently rejects requests unless `digitalContentConsent === true`. A server-generated timestamp, wording version, locale, email and purchased book IDs are persisted in `ORDER_KV` without a KV TTL. Stripe also receives the consent flag, version, timestamp and locale in Checkout Session metadata. Payment verification checks the persisted record before confirming a paid order, and the post-payment browser view displays the consent evidence.

**Legal release gate:** the shared Resend receipt includes the order details and recorded digital-content consent timestamp/version, and is attempted from both verified payment webhooks and browser-return verification. It is only delivered if the production sender is configured and the provider accepts the email; webhook retries are requested on failed/unconfigured receipt delivery. The browser confirmation alone is not a durable-medium confirmation. Test actual receipt delivery and obtain German/EU consumer-law approval of the complete § 312f/§ 356 Abs. 5 BGB sequence before asserting that a withdrawal right has expired or enabling immediate fulfilment on that basis.

The privacy notice now describes Cloudflare Pages/Functions, R2/KV, Stripe/PayPal and conditional Resend receipt processing. The verified seller details in the notice include Akhmed Ismail Saied, digital future, Ehndorfer Str. 130, 24537 Neumünster, info@digital-future.ai, +49 1521 0933948 and Steuernummer 24/084/03381 (Finanzamt Neumünster). The personal tax identification number (IdNr.) is intentionally not exposed publicly because it is not a standard Impressum identifier and creates avoidable identity risk. No USt-IdNr. or VAT rate is assumed; optional `SELLER_VAT_ID`/`SELLER_TAX_NOTE` must only be set from verified tax advice. The registered Gewerbe wording supplied describes online trade in clothing, accessories, electronics and household goods, not explicitly digital PDF books; confirm scope with Stadt Neumünster and confirm VAT/Kleinunternehmer treatment with Finanzamt/tax adviser before launch. The repository does not automatically delete consent records from `ORDER_KV`; implement a documented retention/deletion schedule.

## Repository readiness helper

Run `npm run check:readiness` for static repository consistency checks. It validates storefront SEO asset references, the 31-entry server-side book catalog (free ID 0 and paid IDs 1–30), language/key conventions, API route files, security headers, and documented Cloudflare configuration names. It does **not** inspect Cloudflare Dashboard settings, reveal or validate secrets, verify R2 object contents, contact payment providers, or certify legal compliance. A reported consent gap is a release blocker, not a passing legal control. Run `npm test` before merging; this executes the storefront syntax/catalog check, this readiness helper, and the Wrangler Pages Functions build.


## Durable email purchase receipt

When payment verification succeeds, `functions/api/verify-payment.js` attempts to send a German order confirmation and purchase receipt through Resend using `functions/_shared/order-email.js`. Configure `RESEND_API_KEY`, `ORDER_EMAIL_FROM` (verified Resend sender), and `ORDER_KV` in the same production environment. The email includes seller contact/tax details, order reference, verification date, buyer email, purchased PDF titles/IDs, total amount/currency, and the recorded consent timestamp/version. Optional `SELLER_VAT_ID` and `SELLER_TAX_NOTE` are omitted/defaulted unless configured; never set an unverified VAT ID or VAT rate.

The receipt is attempted both from the browser-return verification path and from signed Stripe/PayPal webhooks, so webhook delivery can send it even if the buyer never returns to the storefront. Stripe events are verified with `STRIPE_WEBHOOK_SECRET`; PayPal events are verified through PayPal's webhook verification API using `PAYPAL_WEBHOOK_ID`. The webhook handlers re-fetch and validate the provider order, cart, consent evidence and server-calculated amount before sending. Configure both endpoints exactly as listed above. Failed/unconfigured email sends return a retryable webhook error. Test successful, failed, retried and duplicate webhook deliveries with provider sandbox/test events and Resend test-mode credentials. The shared KV sent marker plus deterministic Resend idempotency key reduces duplicate sends, but KV is eventually consistent and is not an atomic lock; use Durable Objects or D1 unique transactional claims for strict concurrency. This purchase receipt is not automatically a statutory tax invoice; confirm mandatory invoice content and VAT treatment with a tax adviser, and obtain legal review of the § 312f/§ 356 BGB durable-medium sequence.


## Webhook receipt verification and final launch sequence

The signed webhook endpoints are `/api/webhooks/stripe` and `/api/webhooks/paypal`. Both reuse `verifyProviderPayment` and `sendOrderReceipt`; neither changes checkout URLs, cart calculations, prices or R2 object-key conventions. Configure Stripe to send `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Configure PayPal to send `CHECKOUT.ORDER.COMPLETED` and `PAYMENT.CAPTURE.COMPLETED`. The webhook returns a retryable error if receipt delivery is not confirmed, and only then records the webhook event marker.

Before public paid sales:
1. In Cloudflare Pages project `caesar-markt-de`, Production settings, bind `RATE_LIMIT_KV` and `ORDER_KV` to the intended KV namespaces. Bind `PDF_BUCKET` to the private R2 bucket `caesar-markt-books` to serve reviewed original PDFs when present; paid fallback generation still works if this optional binding or an individual object is absent.
2. Add encrypted secrets `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`, and `RESEND_API_KEY`. Add variables `PAYPAL_MODE`, `ORDER_EMAIL_FROM`, and `GOOGLE_SITE_VERIFICATION` only with their verified values. Configure optional seller tax variables only after professional verification. Save and redeploy.
3. In the private `caesar-markt-books` R2 bucket, upload and verify the reviewed paid PDFs for IDs 1–30 using the unchanged lookup keys above. Confirm each object opens and matches the product/language. Missing paid objects receive a generated four-page fallback only after payment verification; the free ID 0 PDF is generated by its separate endpoint.
4. Register the Stripe and PayPal webhook URLs above in the matching sandbox first, then production. Send test events and confirm the buyer receives exactly one Resend receipt even when the browser is closed after payment. Verify failed email delivery is retried and that duplicate events do not send duplicate receipts.
5. Sandbox-test `https://caesar-markt.de`: consent required/unchecked by default, unpaid/cancelled/invalid/wrong-amount cases, successful Stripe and PayPal payments, webhook-only receipt delivery, duplicate/retried events, paid and free downloads, missing R2 objects, and unauthorized download attempts. Do not use real charges until sandbox tests pass.
6. Verify `https://caesar-markt.de/sitemap.xml` in Google Search Console, submit the sitemap, and confirm the `GOOGLE_SITE_VERIFICATION` token if HTML verification is selected.
7. Obtain written tax sign-off for VAT/invoice treatment and Gewerbe scope (digital PDF sales); obtain German consumer-law/privacy review, set the consent/order-data retention and deletion process, and confirm Resend delivery/contract confirmation wording. Do not open public paid sales until these gates are signed off.

The GitHub readiness checks validate repository content only. They cannot inspect Cloudflare Dashboard values, R2 object presence, live provider webhook delivery, Resend inbox delivery, Search Console ownership, or legal/tax approval.
