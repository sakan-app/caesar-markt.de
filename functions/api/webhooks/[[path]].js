import { json, paypalToken, rememberWebhookEvent, stripeRequest } from "../../_shared/payments.js";
import { verifyProviderPayment } from "../verify-payment.js";

function hexToBytes(hex) {
 if (!/^[a-f0-9]{64}$/i.test(hex)) throw new Error("Invalid Stripe webhook signature.");
 return Uint8Array.from(hex.match(/.{2}/g), byte => parseInt(byte, 16));
}
async function verifyStripeSignature(raw, header, secret) {
 if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is not configured.");
 const parts = String(header || "").split(",").map(x=>x.split("="));
 const timestamp = parts.find(x=>x[0]==="t")?.[1];
 const signatures = parts.filter(x=>x[0]==="v1").map(x=>x[1]);
 if (!timestamp || !signatures.length || Math.abs(Date.now()/1000 - Number(timestamp)) > 300) throw new Error("Stripe webhook signature is missing or expired.");
 const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name:"HMAC", hash:"SHA-256" }, false, ["verify"]);
 const message = new TextEncoder().encode(timestamp + "." + raw);
 for (const signature of signatures) {
  try { if (await crypto.subtle.verify("HMAC", key, hexToBytes(signature), message)) return true; } catch {}
 }
 throw new Error("Stripe webhook signature verification failed.");
}
async function verifyPayPalSignature(request, raw, env) {
 if (!env.PAYPAL_WEBHOOK_ID) throw new Error("PAYPAL_WEBHOOK_ID is not configured.");
 const { token, base } = await paypalToken(env);
 const payload = {
  auth_algo: request.headers.get("paypal-auth-algo"),
  cert_url: request.headers.get("paypal-cert-url"),
  transmission_id: request.headers.get("paypal-transmission-id"),
  transmission_sig: request.headers.get("paypal-transmission-sig"),
  transmission_time: request.headers.get("paypal-transmission-time"),
  webhook_id: env.PAYPAL_WEBHOOK_ID,
  webhook_event: JSON.parse(raw)
 };
 if (Object.values(payload).some(x=>!x)) throw new Error("PayPal webhook signature headers are incomplete.");
 const response = await fetch(base + "/v1/notifications/verify-webhook-signature", {
  method:"POST",
  headers:{ authorization:"Bearer " + token, "content-type":"application/json" },
  body:JSON.stringify(payload)
 });
 const data = await response.json().catch(()=>({}));
 if (!response.ok || data.verification_status !== "SUCCESS") throw new Error("PayPal webhook signature verification failed.");
 return true;
}

export async function onRequestPost({ request, env }) {
 try {
  const raw = await request.text();
  if (raw.length > 256000) return json({ error:"Webhook payload too large." }, 413);
  const event = JSON.parse(raw);
  const path = new URL(request.url).pathname;
  if (path.endsWith("/stripe")) {
   await verifyStripeSignature(raw, request.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET);
   if (!event.id || !event.type) throw new Error("Stripe event identity is missing.");
   if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const sessionId = event.data?.object?.id;
    if (sessionId) {
     const verified = await stripeRequest(env, "/v1/checkout/sessions/" + encodeURIComponent(sessionId));
     if (verified.payment_status === "paid" && verified.status === "complete" && verified.metadata?.store === "caesar-markt.de" && verified.metadata?.parent_entity === "digital future") {
      await rememberWebhookEvent(env, "stripe", event.id, { type:event.type, sessionId, receivedAt:new Date().toISOString() });
     }
    }
   } else {
    await rememberWebhookEvent(env, "stripe", event.id, { type:event.type, receivedAt:new Date().toISOString() });
   }
   return json({ received:true });
  }
  if (path.endsWith("/paypal")) {
   await verifyPayPalSignature(request, raw, env);
   if (!event.id || !event.event_type) throw new Error("PayPal event identity is missing.");
   let orderId = event.resource?.id;
   if (event.event_type === "PAYMENT.CAPTURE.COMPLETED") orderId = event.resource?.supplementary_data?.related_ids?.order_id;
   if (["CHECKOUT.ORDER.COMPLETED","PAYMENT.CAPTURE.COMPLETED"].includes(event.event_type) && orderId) {
    await verifyProviderPayment(env, "paypal", orderId, false);
   }
   await rememberWebhookEvent(env, "paypal", event.id, { type:event.event_type, orderId:orderId || null, receivedAt:new Date().toISOString() });
   return json({ received:true });
  }
  return json({ error:"Unknown webhook provider." }, 404);
 } catch (error) {
  const message = error.message || "Webhook rejected.";
  const status = /binding is required|not configured/.test(message) ? 503 : /signature/.test(message) ? 400 : 400;
  return json({ received:false, error:message }, status);
 }
}
