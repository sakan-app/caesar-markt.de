import { json, rememberWebhookEvent } from "../../_shared/payments.js";
import { verifyProviderPayment } from "../verify-payment.js";
import { sendOrderReceipt } from "../../_shared/order-email.js";

function constantTimeEqual(left, right) {
 const a = new TextEncoder().encode(left);
 const b = new TextEncoder().encode(right);
 if (a.length !== b.length) return false;
 let difference = 0;
 for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
 return difference === 0;
}

async function verifyStripeSignature(rawBody, header, secret) {
 if (!secret || !header) return false;
 const parts = header.split(",").map(value => value.trim().split("="));
 const timestamp = parts.find(([key]) => key === "t")?.[1];
 const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
 if (!timestamp || !/^\d+$/.test(timestamp) || !signatures.length) return false;
 if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
 const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
 const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + rawBody));
 const expected = Array.from(new Uint8Array(signed)).map(byte => byte.toString(16).padStart(2, "0")).join("");
 return signatures.some(signature => constantTimeEqual(signature, expected));
}

export async function onRequestPost({ request, env }) {
 try {
  const rawBody = await request.text();
  if (rawBody.length > 1024 * 1024) return json({ error: "Webhook payload is too large." }, 413);
  const valid = await verifyStripeSignature(rawBody, request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET);
  if (!valid) return json({ error: "Invalid Stripe webhook signature." }, 400);
  let event;
  try { event = JSON.parse(rawBody); } catch { return json({ error: "Invalid Stripe webhook JSON." }, 400); }
  if (!event?.id || !event?.type) return json({ error: "Stripe webhook event metadata is missing." }, 400);
  if (!["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type)) return json({ received: true, ignored: true });
  const sessionId = event.data?.object?.id;
  if (!sessionId || event.data?.object?.object !== "checkout.session") return json({ error: "Stripe Checkout Session is missing." }, 400);
  if (await env.ORDER_KV?.get("webhook:stripe:" + event.id)) return json({ received: true, duplicate: true });
  const order = await verifyProviderPayment(env, "stripe", sessionId);
  if (!order.verified) return json({ error: "Stripe payment could not be verified." }, 400);
  const receiptEmail = await sendOrderReceipt(env, order);
  if (!["sent", "already_sent"].includes(receiptEmail.status)) return json({ error: "Receipt delivery is not confirmed; Stripe should retry this webhook." }, 503);
  await rememberWebhookEvent(env, "stripe", event.id, { orderId: sessionId, receiptStatus: receiptEmail.status });
  return json({ received: true, verified: true, receiptEmail });
 } catch (error) {
  return json({ error: error.message || "Stripe webhook processing failed." }, 500);
 }
}
