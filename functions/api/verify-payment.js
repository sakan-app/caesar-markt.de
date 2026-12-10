import { json, assertSameOrigin, readJson, decodeCart, priceCart, paypalToken, stripeRequest, rateLimit } from "../_shared/payments.js";
import { sendOrderReceipt } from "../_shared/order-email.js";

function paypalCartFromOrder(order) {
 const unit = order?.purchase_units?.[0];
 if (!unit || unit.custom_id?.startsWith("caesar-markt.de|digital future|") !== true) throw new Error("This PayPal order does not belong to caesar-markt.de.");
 const rawIds = unit.custom_id.split("|")[2].split(",").filter(Boolean).map(Number);
 if (!rawIds.length || rawIds.some(id=>!Number.isInteger(id)||id<0||id>30)) throw new Error("PayPal order book metadata is invalid.");
 const items = unit.items;
 if (!Array.isArray(items) || !items.length) throw new Error("PayPal order is missing its item details.");
 const counts = new Map();
 for (const item of items) {
  const match = /^book-(\d{1,2})$/.exec(String(item.sku || ""));
  if (!match) throw new Error("PayPal order contains an unknown book item.");
  const id = Number(match[1]), quantity = Number(item.quantity);
  if (!Number.isInteger(id)||id<1||id>30||!Number.isInteger(quantity)||quantity<1||quantity>10) throw new Error("PayPal order item details are invalid.");
  counts.set(id,(counts.get(id)||0)+quantity);
 }
 const cart = [...counts.entries()].sort((a,b)=>a[0]-b[0]).map(([id,quantity])=>({id,quantity}));
 if (rawIds.includes(0)) cart.unshift({ id: 0, quantity: 1 });
 const paidIds = rawIds.filter(id => id !== 0);
 if (paidIds.length !== cart.filter(x=>x.id !== 0).length || paidIds.some(id=>!counts.has(id))) throw new Error("PayPal order metadata does not match the purchased items.");
 return cart;
}

export async function verifyProviderPayment(env, provider, identifier, capturePaypal = false) {
 if (provider === "stripe") {
  const sessionId = String(identifier || "").trim();
  if (!/^cs_(test_|live_)?[A-Za-z0-9]+$/.test(sessionId)) throw new Error("Invalid Stripe session ID.");
  const session = await stripeRequest(env, "/v1/checkout/sessions/" + encodeURIComponent(sessionId));
  if (session.mode !== "payment" || session.payment_status !== "paid" || session.status !== "complete") throw new Error("Stripe payment has not been completed.");
  if (session.currency !== "eur" || session.metadata?.parent_entity !== "digital future" || session.metadata?.store !== "caesar-markt.de") throw new Error("Stripe session does not match this storefront.");
  const cart = decodeCart(session.metadata?.book_ids);
  const pricing = priceCart(cart);
  if (pricing.totalCents <= 0 || Number(session.amount_total) !== pricing.totalCents) throw new Error("Stripe amount does not match the server-calculated order.");
  if (session.metadata?.digital_content_consent !== "true" || session.metadata?.consent_version !== "de-digital-content-consent-v1" || !session.metadata?.consent_timestamp) throw new Error("Digital-content consent evidence is missing from this Stripe session.");
  const email = String(session.customer_details?.email || session.customer_email || "").trim();
  if (!email || email.length > 254) throw new Error("Stripe session has no valid buyer email.");
  const language = ["de","ar","en","fr","es","it","tr","uk","ru","pl"].includes(String(session.metadata?.language || "").toLowerCase()) ? String(session.metadata.language).toLowerCase() : "de";
  const consentEvidence = await env.ORDER_KV?.get("consent:stripe:" + sessionId, "json");
  if (consentEvidence && (!consentEvidence.consent || consentEvidence.version !== session.metadata.consent_version || consentEvidence.timestamp !== session.metadata.consent_timestamp)) throw new Error("The stored consent record for this Stripe session does not match provider metadata.");
  return { verified: true, provider, orderId: sessionId, bookIds: cart.map(x=>x.id), items: cart, email, language, amountCents: pricing.totalCents, currency: "EUR", createdAt: session.created ? new Date(session.created * 1000).toISOString() : new Date().toISOString(), consentConfirmed: true, consentVersion: session.metadata.consent_version, consentTimestamp: session.metadata.consent_timestamp };
 }
 if (provider === "paypal") {
  const orderId = String(identifier || "").trim();
  if (!/^[A-Z0-9-]{8,80}$/i.test(orderId)) throw new Error("Invalid PayPal order ID.");
  const { token, base } = await paypalToken(env);
  let capture = {};
  if (capturePaypal) {
   const captureResponse = await fetch(base + "/v2/checkout/orders/" + encodeURIComponent(orderId) + "/capture", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json", prefer: "return=representation" },
    body: "{}"
   });
   capture = await captureResponse.json().catch(()=>({}));
  }
  const lookup = await fetch(base + "/v2/checkout/orders/" + encodeURIComponent(orderId), { headers: { authorization: "Bearer " + token } });
  const lookedUpOrder = await lookup.json().catch(()=>({}));
  const order = lookup.ok ? lookedUpOrder : capture;
  if (order.status !== "COMPLETED") throw new Error("PayPal payment has not been completed.");
  const unitForConsent = lookedUpOrder.purchase_units?.[0] || capture.purchase_units?.[0];
  const invoiceMatch = /^cm-consent-v1-(\d{13})-[a-f0-9]{20}$/.exec(String(unitForConsent?.invoice_id || ""));
  if (!invoiceMatch) throw new Error("PayPal order is missing its digital-content consent metadata.");
  const consentEvidence = await env.ORDER_KV?.get("consent:paypal:" + orderId, "json");
  if (consentEvidence && (!consentEvidence.consent || consentEvidence.version !== "de-digital-content-consent-v1" || Date.parse(consentEvidence.timestamp) !== Number(invoiceMatch[1]) || consentEvidence.orderId !== orderId)) throw new Error("The stored consent record for this PayPal order does not match provider metadata.");
  const cart = paypalCartFromOrder(order);
  const pricing = priceCart(cart);
  const unit = order.purchase_units[0];
  const completedCapture = unit.payments?.captures?.find(x=>x.status==="COMPLETED");
  if (!completedCapture) throw new Error("PayPal capture is not completed.");
  const amount = completedCapture.amount;
  if (amount?.currency_code !== "EUR" || Math.round(Number(amount.value) * 100) !== pricing.totalCents) throw new Error("PayPal amount does not match the server-calculated order.");
  const email = String(order.payment_source?.paypal?.email_address || capture.payment_source?.paypal?.email_address || order.payer?.email_address || capture.payer?.email_address || "").trim();
  const language = ["de","ar","en","fr","es","it","tr","uk","ru","pl"].includes(String(unit.custom_id.split("|")[3] || "").toLowerCase()) ? String(unit.custom_id.split("|")[3]).toLowerCase() : "de";
  return { verified: true, provider, orderId, bookIds: cart.map(x=>x.id), items: cart, email, language, amountCents: pricing.totalCents, currency: "EUR", createdAt: new Date().toISOString(), consentConfirmed: true, consentVersion: "de-digital-content-consent-v1", consentTimestamp: new Date(Number(invoiceMatch[1])).toISOString() };
 }
 throw new Error("Unsupported payment provider.");
}

export async function onRequestPost({ request, env }) {
 try {
  assertSameOrigin(request);
  await rateLimit(request, env, "verify", 20, 60);
  const body = await readJson(request);
  const provider = String(body.provider || "").toLowerCase();
  const result = await verifyProviderPayment(env, provider, provider === "stripe" ? body.sessionId : body.orderId, provider === "paypal");
  try { result.receiptEmail = await sendOrderReceipt(env, result); }
  catch (emailError) { result.receiptEmail = { status: "failed" }; }
  return json(result);
 } catch (error) {
  const message = error.message || "Payment verification failed.";
  const status = /Too many requests/.test(message) ? 429 : /not been completed|not completed/.test(message) ? 402 : /binding is required/.test(message) ? 503 : 400;
  return json({ verified: false, error: message }, status);
 }
}
