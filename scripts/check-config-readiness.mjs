import fs from "node:fs";

const read = path => fs.readFileSync(path, "utf8");
const requiredFiles = [
  "index.html", "functions/_middleware.js", "functions/_shared/payments.js",
  "functions/api/create-checkout.js", "functions/api/verify-payment.js",
  "functions/api/download-pdf.js", "functions/api/free-download.js",
  "robots.txt", "sitemap.xml", "llms.txt", "logo.svg", "og-image.svg",
  "DEPLOYMENT-PAYMENTS.md"
];
const missing = requiredFiles.filter(path => !fs.existsSync(path));
if (missing.length) throw new Error("Missing required repository files: " + missing.join(", "));

const html = read("index.html");
const payments = read("functions/_shared/payments.js");
const checkout = read("functions/api/create-checkout.js");
const verify = read("functions/api/verify-payment.js");
const freeDownload = read("functions/api/free-download.js");
const paidDownload = read("functions/api/download-pdf.js");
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
  ["paid and free download routes", fs.existsSync("functions/api/download-pdf.js") && fs.existsSync("functions/api/free-download.js")],
  ["free ID 0 uses private R2 key fallbacks", ['"books/0-" + language + ".pdf"', '"books/0.pdf"', '"books/free.pdf"'].every(key => freeDownload.includes(key))],
  ["paid ID 30 key fallbacks", ["books/dream-restaurant-", "books/30-", "books/30.pdf", "books/dream-restaurant.pdf"].every(key => paidDownload.includes(key))],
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
console.log("BLOCKER durable-medium contract confirmation (for example, an email containing the contract and consent evidence) is not implemented.");
console.log("NOTE Cloudflare secrets, bindings, live webhooks, R2 object contents, retention policy implementation and legal approval cannot be verified by this repository-only check.");
