import fs from "node:fs";

const read = path => fs.readFileSync(path, "utf8");
const requiredFiles = [
  "index.html", "functions/_middleware.js", "functions/_shared/payments.js",
  "functions/api/create-checkout.js", "functions/api/verify-payment.js",
  "functions/api/webhooks/stripe.js", "functions/api/webhooks/paypal.js",
  "functions/api/download-pdf.js", "functions/api/free-download.js", "functions/_shared/paid-pdf.js",
  "robots.txt", "sitemap.xml", "llms.txt", "logo.svg", "og-image.svg",
  "DEPLOYMENT-PAYMENTS.md"
];
const missing = requiredFiles.filter(path => !fs.existsSync(path));
if (missing.length) throw new Error("Missing required repository files: " + missing.join(", "));

const html = read("index.html");
const payments = read("functions/_shared/payments.js");
const checkout = read("functions/api/create-checkout.js");
const verify = read("functions/api/verify-payment.js");
const stripeWebhook = read("functions/api/webhooks/stripe.js");
const paypalWebhook = read("functions/api/webhooks/paypal.js");
const freeDownload = read("functions/api/free-download.js");
const paidDownload = read("functions/api/download-pdf.js");
const paidPdfGenerator = read("functions/_shared/paid-pdf.js");
const middleware = read("functions/_middleware.js");
const robots = read("robots.txt");
const sitemap = read("sitemap.xml");
const llms = read("llms.txt");
const docs = read("DEPLOYMENT-PAYMENTS.md");

const checks = [
  ["canonical storefront URL", /<link rel="canonical" href="https:\/\/caesar-markt\.de\/">/.test(html)],
  ["Open Graph and Twitter metadata", /property="og:title"/.test(html) && /property="og:description"/.test(html) && /property="og:image"/.test(html) && /name="twitter:card"/.test(html)],
  ["logo and social image references", /logo\.svg/.test(html) && /https:\/\/caesar-markt\.de\/og-image\.svg/.test(html) && fs.existsSync("logo.svg") && fs.existsSync("og-image.svg")],
  ["robots sitemap reference", /Sitemap: https:\/\/caesar-markt\.de\/sitemap\.xml/.test(robots)],
  ["sitemap canonical URL", /<loc>https:\/\/caesar-markt\.de\/<\/loc>/.test(sitemap)],
  ["llms canonical and sitemap references", llms.includes("https://caesar-markt.de/") && llms.includes("https://caesar-markt.de/sitemap.xml")],
  ["baseline middleware headers", ["Strict-Transport-Security", "X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy"].every(header => middleware.includes(header))],
  ["server-side checkout and payment verification routes", fs.existsSync("functions/api/create-checkout.js") && fs.existsSync("functions/api/verify-payment.js")],
  ["Stripe and PayPal webhook routes exist", fs.existsSync("functions/api/webhooks/stripe.js") && fs.existsSync("functions/api/webhooks/paypal.js")],
  ["webhook handlers verify provider signatures", stripeWebhook.includes("Stripe-Signature") && stripeWebhook.includes("STRIPE_WEBHOOK_SECRET") && paypalWebhook.includes("verify-webhook-signature") && paypalWebhook.includes("PAYPAL_WEBHOOK_ID")],
  ["webhooks verify completed orders and send receipts", stripeWebhook.includes("verifyProviderPayment") && paypalWebhook.includes("verifyProviderPayment") && stripeWebhook.includes("sendOrderReceipt") && paypalWebhook.includes("sendOrderReceipt")],
  ["webhooks require confirmed receipt delivery before acknowledging event", stripeWebhook.includes("503") && paypalWebhook.includes("503") && stripeWebhook.includes("already_sent") && paypalWebhook.includes("already_sent")],
  ["paid and free download routes", fs.existsSync("functions/api/download-pdf.js") && fs.existsSync("functions/api/free-download.js")],
  ["free ID 0 is generated without an R2 dependency", freeDownload.includes("makeFreeBookPdf") && freeDownload.includes("new Response(pdf")],
  ["paid ID 30 key fallbacks", ["books/dream-restaurant-", "books/30-", "books/30.pdf", "books/dream-restaurant.pdf"].every(key => paidDownload.includes(key))],
  ["paid downloads verify payment and entitlement before storage access or generation", paidDownload.indexOf("verifyProviderPayment(env") < paidDownload.indexOf("resolvePdf(env.PDF_BUCKET") && paidDownload.indexOf("verified.bookIds.includes(bookId)") < paidDownload.indexOf("resolvePdf(env.PDF_BUCKET") && paidDownload.indexOf("verified.bookIds.includes(bookId)") < paidDownload.indexOf("makePaidBookPdf(bookId")],
  ["paid PDFs generate a valid fallback when R2 is missing", paidDownload.includes("makePaidBookPdf") && paidDownload.includes("ready_generated") && paidPdfGenerator.includes("%PDF-1.4") && paidPdfGenerator.includes("startxref")],
  ["existing private R2 PDFs are preferred", paidDownload.includes("if (object) return pdfResponse(object.body") && paidDownload.includes('status: object ? "ready" : "ready_generated"')],
  ["supported locale set is consistent", ["de","ar","en","fr","es","it","tr","uk","ru","pl"].every(locale => checkout.includes('"' + locale + '"') && freeDownload.includes('"' + locale + '"'))],
  ["Cloudflare bindings and provider variables documented", ["PDF_BUCKET","RATE_LIMIT_KV","ORDER_KV","STRIPE_SECRET_KEY","STRIPE_WEBHOOK_SECRET","PAYPAL_CLIENT_ID","PAYPAL_CLIENT_SECRET","PAYPAL_MODE","PAYPAL_WEBHOOK_ID"].every(name => docs.includes("`" + name + "`"))]
];
const catalog = payments.match(/const BOOK_TITLES = \[([\s\S]*?)\n\];/);
if (!catalog) throw new Error("Could not parse BOOK_TITLES in functions/_shared/payments.js");
const titleCount = [...catalog[1].matchAll(/"[^"]+"/g)].length;
checks.push(["catalog has free ID 0 plus paid IDs 1–30", titleCount === 31]);
const premiums = payments.match(/const PREMIUM_IDS = new Set\(\[([^\]]+)\]\)/);
const premiumIds = premiums ? premiums[1].split(",").map(value => Number(value.trim())) : [];
checks.push(["eight premium IDs are within paid catalog", premiumIds.length === 8 && premiumIds.every(id => Number.isInteger(id) && id >= 1 && id <= 30)]);
for (const [label, passed] of checks) console.log((passed ? "PASS " : "FAIL ") + label);
if (checks.some(([, passed]) => !passed)) process.exitCode = 1;

const consentText = "Ich stimme ausdrücklich zu, dass Sie vor Ablauf der Widerrufsfrist mit der Ausführung des Vertrags (Bereitstellung des digitalen PDF-Downloads) beginnen. Mir ist bekannt, dass ich durch diese Zustimmung mit Beginn der Ausführung des Vertrags mein Widerrufsrecht verliere.";
const consentChecks = [
  ["unchecked German consent checkbox is present", /id="cmDigitalContentConsent"[^>]*required/.test(html) && html.includes(consentText)],
  ["client blocks checkout without explicit consent", /consentEl\.checked!==true/.test(html) && /digitalContentConsent:true/.test(html)],
  ["server rejects missing or non-true consent", /body\.digitalContentConsent !== true/.test(checkout)],
  ["Stripe consent flag, version and timestamp are attached to metadata", /metadata\[digital_content_consent\]/.test(checkout) && /metadata\[consent_timestamp\]/.test(checkout)],
  ["Stripe and PayPal consent records are stored and verified", /consent:stripe:/.test(checkout) && /consent:paypal:/.test(checkout) && /consent:stripe:/.test(verify) && /consent:paypal:/.test(verify)],
  ["post-payment confirmation displays consent evidence", /consentRecord\.textContent/.test(html)]
];
for (const [label, passed] of consentChecks) console.log((passed ? "PASS " : "FAIL ") + label);
if (consentChecks.some(([, passed]) => !passed)) process.exitCode = 1;

const orderEmail = read("functions/_shared/order-email.js");
const emailChecks = [
  ["Resend helper is wired into verification and both signed webhooks", verify.includes("sendOrderReceipt(env, result)") && stripeWebhook.includes("sendOrderReceipt(env, order)") && paypalWebhook.includes("sendOrderReceipt(env, order)")],
  ["verified seller identity and contact appear in legal notice", html.includes("Akhmed Ismail Saied") && html.includes("digital future") && html.includes("Ehndorfer Str. 130") && html.includes("info@digital-future.ai") && html.includes("+49 1521 0933948")],
  ["business tax number and office are recorded without invented VAT ID", html.includes("24/084/03381") && html.includes("Finanzamt Neumünster") && !html.includes("54420817435") && !html.includes("DE123456789")],
  ["registered trade scope and digital PDF scope mismatch is disclosed", html.includes("digitale PDF-Bücher") && html.includes("gewerberechtlich erfasst")],
  ["Resend email helper is wired into successful payment verification", verify.includes('sendOrderReceipt(env, result)') && orderEmail.includes("https://api.resend.com/emails")],
  ["receipt includes order, products, quantities, amount, seller and consent evidence", ["order.orderId","order.bookIds","order.amountCents","consentTimestamp","consentVersion","SELLER.taxNumber","purchasedItems","Menge:"].every(value => orderEmail.includes(value)) && verify.includes("items: cart")],
  ["receipt delivery is guarded by configuration and idempotency", orderEmail.includes("RESEND_API_KEY") && orderEmail.includes("ORDER_EMAIL_FROM") && orderEmail.includes("DEFAULT_ORDER_EMAIL_FROM") && orderEmail.includes("info@digital-future.ai") && orderEmail.includes("reply_to: SELLER.email") && orderEmail.includes("receipt-email:") && orderEmail.includes("Idempotency-Key")],
  ["optional VAT overrides are supported without defaulting an ID or rate", orderEmail.includes("env.SELLER_VAT_ID") && orderEmail.includes("env.SELLER_TAX_NOTE") && docs.includes("`SELLER_VAT_ID`") && docs.includes("`SELLER_TAX_NOTE`")],
  ["Google Search Console verification variable is documented", docs.includes("`GOOGLE_SITE_VERIFICATION`")],
  ["receipt delivery requirements and non-atomic KV limitation are documented", docs.includes("`RESEND_API_KEY`") && docs.includes("`ORDER_EMAIL_FROM`") && docs.includes("info@digital-future.ai") && docs.includes("imaps.udag.de") && docs.includes("smtps.udag.de") && docs.includes("SPF") && docs.includes("DKIM") && docs.includes("not an atomic lock")],
  ["IdNr is not exposed in public legal notice or receipt", !html.includes("54420817435") && !orderEmail.includes("54420817435")],
  ["sole seller email is info@digital-future.ai across receipt and legal contact", orderEmail.includes('email: SELLER_EMAIL') && [...html.matchAll(/mailto:([^"'?]+)/g)].length > 0 && [...html.matchAll(/mailto:([^"'?]+)/g)].every(match => match[1] === "info@digital-future.ai") && !orderEmail.includes("mailto:")],
  ["receipt sender defaults to and enforces the sole seller address with Reply-To", orderEmail.includes('DEFAULT_ORDER_EMAIL_FROM = "Caesar Markt <info@digital-future.ai>"') && orderEmail.includes("reply_to: SELLER.email") && orderEmail.includes("ORDER_EMAIL_FROM must use info@digital-future.ai exclusively")],
  ["Resend DNS and existing mail-client setup are documented", docs.includes("digital-future.ai") && docs.includes("caesar-markt.de") && docs.includes("SPF") && docs.includes("DKIM") && docs.includes("imaps.udag.de") && docs.includes("smtps.udag.de")]
];
for (const [label, passed] of emailChecks) console.log((passed ? "PASS " : "FAIL ") + label);
if (emailChecks.some(([, passed]) => !passed)) process.exitCode = 1;
console.log("REVIEW GATE: production Resend configuration, live webhook registration, legal/tax review and Gewerbe scope confirmation remain external or incomplete.");
console.log("NOTE Cloudflare secrets, bindings, live webhooks, R2 object contents, retention policy implementation and legal approval cannot be verified by this repository-only check.");
