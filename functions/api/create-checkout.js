import { BOOK_TITLES, PREMIUM_IDS, json, assertSameOrigin, readJson, normalizeCart, priceCart, parseEmail, encodeCart, money, paypalToken, rateLimit } from "../_shared/payments.js";
function formEncode(entries) {
 const form = new URLSearchParams();
 for (const [key, value] of entries) form.append(key, String(value));
 return form;
}
export async function onRequestPost({ request, env }) {
 try {
  assertSameOrigin(request);
  await rateLimit(request, env, "checkout", 8, 60);
  const body = await readJson(request);
  const method = String(body.method || "").toLowerCase();
  if (!["paypal", "stripe", "mastercard", "visa"].includes(method)) return json({ error: "Unsupported payment method." }, 400);
  if (body.digitalContentConsent !== true) return json({ error: "Explicit consent to immediate digital delivery is required." }, 400);
  if (!env.ORDER_KV) return json({ error: "ORDER_KV binding is required to record digital-content consent." }, 503);
  const consentVersion = "de-digital-content-consent-v1";
  const email = parseEmail(body.email);
  const cart = normalizeCart(body);
  const pricing = priceCart(cart);
  if (pricing.totalCents <= 0) return json({ error: "The selected order has no payable items." }, 400);
  const origin = new URL(request.url).origin;
  const cartMetadata = encodeCart(cart);
  const language = ["de","ar","en","fr","es","it","tr","uk","ru","pl"].includes(String(body.language || "").toLowerCase()) ? String(body.language).toLowerCase() : "de";
  const requestKey = String(body.idempotencyKey || request.headers.get("Idempotency-Key") || "").trim();
  const stableInput = method + "|" + email.toLowerCase() + "|" + cartMetadata + "|" + Math.floor(Date.now() / 600000);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(requestKey || stableInput));
  const idempotencyKey = Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,"0")).join("").slice(0,32);
  const consentKey = "checkout-consent:" + method + ":" + idempotencyKey;
  const expectedBookIds = cart.map(x=>x.id);
  let consentEvidence = await env.ORDER_KV.get(consentKey, "json");
  if (consentEvidence && (consentEvidence.email !== email || consentEvidence.locale !== language || JSON.stringify(consentEvidence.bookIds) !== JSON.stringify(expectedBookIds) || consentEvidence.version !== consentVersion || consentEvidence.consent !== true)) return json({ error: "This checkout idempotency key is already associated with a different order or consent." }, 409);
  if (!consentEvidence) {
   consentEvidence = { version: consentVersion, timestamp: new Date().toISOString(), consent: true, locale: language, email, bookIds: expectedBookIds };
   await env.ORDER_KV.put(consentKey, JSON.stringify(consentEvidence), { expirationTtl: 86400 });
  }
  const consentTimestamp = consentEvidence.timestamp;
  if (method === "paypal") {
   const { token, base } = await paypalToken(env);
   const itemLines = cart.filter(x => x.id !== 0).map(({id, quantity}) => ({
    name: BOOK_TITLES[id].slice(0, 127),
    sku: "book-" + id,
    quantity: String(quantity),
    category: "DIGITAL_GOODS",
    unit_amount: { currency_code: "EUR", value: id === 30 ? "8.99" : (PREMIUM_IDS.has(id) ? "7.99" : "3.99") }
   }));
   const regularCents = pricing.standard * 399 + pricing.premium * 799 + pricing.storybook * 899;
   const breakdown = { item_total: { currency_code: "EUR", value: money(regularCents) } };
   if (pricing.standardCents < pricing.standard * 399) breakdown.discount = { currency_code: "EUR", value: money(pricing.standard * 399 - pricing.standardCents) };
   const payload = {
    intent: "CAPTURE",
    purchase_units: [{
     custom_id: "caesar-markt.de|digital future|" + cart.map(x=>x.id).join(",") + "|" + language,
     invoice_id: "cm-consent-v1-" + String(Date.parse(consentTimestamp)) + "-" + idempotencyKey.slice(0,20),
     description: "Digital coloring books from caesar-markt.de",
     amount: { currency_code: "EUR", value: money(pricing.totalCents), breakdown },
     items: itemLines
    }],
    payer: { email_address: email },
    application_context: {
     brand_name: "digital future",
     user_action: "PAY_NOW",
     shipping_preference: "NO_SHIPPING",
     return_url: origin + "/?caesar_payment=return&provider=paypal",
     cancel_url: origin + "/?caesar_payment=cancel"
    }
   };
   const response = await fetch(base + "/v2/checkout/orders", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json", prefer: "return=representation", "PayPal-Request-Id": idempotencyKey },
    body: JSON.stringify(payload)
   });
   const data = await response.json().catch(()=>({}));
   if (!response.ok || !data.id) return json({ error: "PayPal could not create the order. Please try again later." }, 502);
   const approval = (data.links || []).find(x => x.rel === "approve" || x.rel === "payer-action");
   if (!approval?.href || !/^https:\/\//i.test(approval.href)) return json({ error: "PayPal did not return a secure approval URL." }, 502);
   await env.ORDER_KV.put("consent:paypal:" + data.id, JSON.stringify({ ...consentEvidence, orderId: data.id, provider: "paypal" }));
   return json({ orderId: data.id, approveUrl: approval.href });
  }
  if (!env.STRIPE_SECRET_KEY) return json({ error: "Stripe server credentials are not configured." }, 503);
  const entries = [
   ["mode", "payment"],
   ["payment_method_types[0]", "card"],
   ["customer_email", email],
   ["success_url", origin + "/?caesar_payment=return&provider=stripe&session_id={CHECKOUT_SESSION_ID}"],
   ["cancel_url", origin + "/?caesar_payment=cancel"],
   ["metadata[parent_entity]", "digital future"],
   ["metadata[store]", "caesar-markt.de"],
   ["metadata[book_ids]", cartMetadata],
   ["metadata[language]", language],
   ["metadata[digital_content_consent]", "true"],
   ["metadata[consent_version]", consentVersion],
   ["metadata[consent_timestamp]", consentTimestamp],
   ["metadata[consent_locale]", language]
  ];
  let lineIndex = 0;
  if (pricing.standardCents > 0) {
   const idx = lineIndex++;
   entries.push(
    ["line_items["+idx+"][price_data][currency]", "eur"],
    ["line_items["+idx+"][price_data][unit_amount]", pricing.standardCents],
    ["line_items["+idx+"][price_data][product_data][name]", "Standard coloring books — 5-for-3 bundle where applicable"],
    ["line_items["+idx+"][quantity]", "1"]
   );
  }
  for (const {id, quantity} of cart) {
   if (id === 0) continue;
   if (id === 30) {
    const idx = lineIndex++;
    entries.push(["line_items["+idx+"][price_data][currency]","eur"],["line_items["+idx+"][price_data][unit_amount]",899],["line_items["+idx+"][price_data][product_data][name]",BOOK_TITLES[id]],["line_items["+idx+"][price_data][product_data][metadata][book_id]",id],["line_items["+idx+"][quantity]",quantity]);
    continue;
   }
   if (!PREMIUM_IDS.has(id)) continue;
   const idx = lineIndex++;
   entries.push(
    ["line_items["+idx+"][price_data][currency]", "eur"],
    ["line_items["+idx+"][price_data][unit_amount]", 799],
    ["line_items["+idx+"][price_data][product_data][name]", BOOK_TITLES[id]],
    ["line_items["+idx+"][price_data][product_data][metadata][book_id]", id],
    ["line_items["+idx+"][quantity]", quantity]
   );
  }
  const session = await fetch("https://api.stripe.com/v1/checkout/sessions", {
   method: "POST",
   headers: { authorization: "Bearer " + env.STRIPE_SECRET_KEY, "content-type": "application/x-www-form-urlencoded", "Idempotency-Key": idempotencyKey },
   body: formEncode(entries)
  }).then(async response => {
   const data = await response.json().catch(()=>({}));
   if (!response.ok || !data.id || !data.url) throw new Error(data?.error?.message || "Stripe could not create the Checkout Session.");
   return data;
  });
  await env.ORDER_KV.put("consent:stripe:" + session.id, JSON.stringify({ ...consentEvidence, orderId: session.id, provider: "stripe" }));
  return json({ sessionId: session.id, url: session.url });
 } catch (error) {
  const message = error.message || "Checkout could not be created.";
  const status = /Too many requests/.test(message) ? 429 : /binding is required/.test(message) ? 503 : 400;
  return json({ error: message }, status);
 }
}
