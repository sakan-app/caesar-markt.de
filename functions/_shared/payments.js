const BOOK_TITLES = [
 "Mein freundliches Pferd & Giraffe — Gratis-Ausmalbuch",
 "Freunde auf vier Pfoten","Kleine Pfoten, große Träume","Bauernhofspaß",
 "Tierische Bauernhoffreunde","Erntezeit auf dem Bauernhof","Die mutige Weltraummission",
 "Retter der Sterne","Sternenkräfte der Freundschaft","Das gemütliche Katzen-Café",
 "Kuschelige Katzentage","Abenteuer kleiner Samtpfoten","Der zauberhafte Sternenball",
 "Das Regenbogenschloss","Freunde aus dem Märchenland","Safari durch die Wildnis",
 "Abenteuer unter dem Meer","Tiere des Zauberwaldes","Sanfte Giganten der Urzeit",
 "Das Geheimnis der Dino-Eier","Die grüne Dinosaurierinsel","Ein bunter Geburtstag",
 "Zauberhafte Feiertage","Die große Kinderparty","Die Reise durchs Alphabet",
 "Zahlen spielerisch entdecken","Formen und Farben entdecken","Zauberhafte Zahlenbilder",
 "Tiere nach Zahlen","Fantasiewelten nach Zahlen", "رستوران الأحلام — Dream Restaurant"
];
const PREMIUM_IDS = new Set([3,6,9,12,15,18,21,27]);
const json = (data, status = 200) => new Response(JSON.stringify(data), {
 status,
 headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, max-age=0", "x-content-type-options": "nosniff" }
});
function assertSameOrigin(request) {
 const url = new URL(request.url);
 const origin = request.headers.get("Origin");
 if (!["caesar-markt.de", "www.caesar-markt.de"].includes(url.hostname.toLowerCase())) throw new Error("This endpoint is available only on caesar-markt.de.");
 if (!origin) throw new Error("Missing request origin.");
 let parsed;
 try { parsed = new URL(origin); } catch { throw new Error("Invalid request origin."); }
 if (parsed.protocol !== "https:" || parsed.host.toLowerCase() !== url.host.toLowerCase()) throw new Error("Cross-origin requests are not allowed.");
}
async function readJson(request) {
 const length = Number(request.headers.get("content-length") || 0);
 if (length > 16000) throw new Error("Request body is too large.");
 if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) throw new Error("Content-Type must be application/json.");
 const raw = await request.text();
 if (raw.length > 16000) throw new Error("Request body is too large.");
 try { return JSON.parse(raw); } catch { throw new Error("Invalid JSON body."); }
}
function normalizeCart(body) {
 let input = body?.items;
 if (!Array.isArray(input) && Array.isArray(body?.bookIds)) input = body.bookIds.map(bookId => ({ bookId, quantity: 1 }));
 if (!Array.isArray(input) || input.length < 1 || input.length > 31) throw new Error("Select between 1 and 30 book titles.");
 const counts = new Map();
 for (const item of input) {
  const id = Number(item?.bookId ?? item?.bookIndex);
  const quantity = Number(item?.quantity ?? 1);
  if (!Number.isInteger(id) || id < 0 || id >= BOOK_TITLES.length) throw new Error("Invalid book selection.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) throw new Error("Each book quantity must be between 1 and 10.");
  counts.set(id, (counts.get(id) || 0) + quantity);
  if (counts.get(id) > 10) throw new Error("Each book quantity is limited to 10.");
 }
 const cart = [...counts.entries()].sort((a,b)=>a[0]-b[0]).map(([id,quantity])=>({id,quantity}));
 if (cart.reduce((sum,item)=>sum+item.quantity,0) > 100) throw new Error("Order quantity limit exceeded.");
 return cart;
}
function priceCart(cart) {
 let free = 0, standard = 0, premium = 0, storybook = 0;
 for (const {id, quantity} of cart) {
  if (id === 0) free += quantity;
  else if (id === 30) storybook += quantity;
  else if (PREMIUM_IDS.has(id)) premium += quantity;
  else standard += quantity;
 }
 const bundles = Math.floor(standard / 5);
 const remainder = standard % 5;
 const standardCents = bundles * 1197 + remainder * 399;
 const premiumCents = premium * 799;
 const storybookCents = storybook * 899;
 return { free, standard, premium, storybook, bundles, standardCents, premiumCents, storybookCents, totalCents: standardCents + premiumCents + storybookCents };
}
function parseEmail(value) {
 const email = String(value || "").trim();
 if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid buyer email address.");
 return email;
}
function encodeCart(cart) { return cart.map(({id,quantity}) => id + ":" + quantity).join(","); }
function decodeCart(value) {
 const raw = String(value || "");
 if (!raw || raw.length > 500) throw new Error("Payment record does not contain valid book metadata.");
 const items = raw.split(",").map(part => {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(part);
  if (!match) throw new Error("Payment record does not contain valid book metadata.");
  return { bookId: Number(match[1]), quantity: Number(match[2]) };
 });
 return normalizeCart({ items });
}
function money(cents) { return (cents / 100).toFixed(2); }
async function paypalToken(env) {
 if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET) throw new Error("PayPal server credentials are not configured.");
 const mode = String(env.PAYPAL_MODE || "live").toLowerCase() === "sandbox" ? "sandbox" : "live";
 const base = mode === "sandbox" ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com";
 const credentials = btoa(String(env.PAYPAL_CLIENT_ID) + ":" + String(env.PAYPAL_CLIENT_SECRET));
 const response = await fetch(base + "/v1/oauth2/token", {
  method: "POST",
  headers: { authorization: "Basic " + credentials, "content-type": "application/x-www-form-urlencoded" },
  body: "grant_type=client_credentials"
 });
 const data = await response.json().catch(()=>({}));
 if (!response.ok || !data.access_token) throw new Error("PayPal authentication failed. Check the server-side credentials and mode.");
 return { token: data.access_token, base, mode };
}
async function rateLimit(request, env, route, limit = 12, windowSeconds = 60) {
 if (!env.RATE_LIMIT_KV) throw new Error("RATE_LIMIT_KV binding is required before checkout and verification can be enabled.");
 const ip = String(request.headers.get("CF-Connecting-IP") || request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim().slice(0, 64);
 const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
 const key = "rl:" + route + ":" + bucket + ":" + ip;
 const current = Number(await env.RATE_LIMIT_KV.get(key) || 0);
 if (current >= limit) throw new Error("Too many requests. Please wait and try again.");
 await env.RATE_LIMIT_KV.put(key, String(current + 1), { expirationTtl: windowSeconds * 2 });
}
async function rememberWebhookEvent(env, provider, eventId, payload) {
 if (!env.ORDER_KV) throw new Error("ORDER_KV binding is required for webhook replay protection.");
 const key = "webhook:" + provider + ":" + eventId;
 if (await env.ORDER_KV.get(key)) return false;
 await env.ORDER_KV.put(key, JSON.stringify(payload), { expirationTtl: 60 * 60 * 24 * 90 });
 return true;
}
async function stripeRequest(env, path, options = {}) {
 if (!env.STRIPE_SECRET_KEY) throw new Error("Stripe server credentials are not configured.");
 const response = await fetch("https://api.stripe.com" + path, {
  ...options,
  headers: { authorization: "Bearer " + env.STRIPE_SECRET_KEY, ...(options.headers || {}) }
 });
 const data = await response.json().catch(()=>({}));
 if (!response.ok) throw new Error(data?.error?.message || "Stripe request failed.");
 return data;
}
export { BOOK_TITLES, PREMIUM_IDS, json, assertSameOrigin, readJson, normalizeCart, priceCart, parseEmail, encodeCart, decodeCart, money, paypalToken, stripeRequest, rateLimit, rememberWebhookEvent };
