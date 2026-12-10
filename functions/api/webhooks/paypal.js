import { json, paypalToken, rememberWebhookEvent } from "../../_shared/payments.js";
import { verifyProviderPayment } from "../verify-payment.js";
import { sendOrderReceipt } from "../../_shared/order-email.js";

async function verifyPayPalWebhook(env, request, event) {
 if (!env.PAYPAL_WEBHOOK_ID) throw new Error("PayPal webhook ID is not configured.");
 const { token, base } = await paypalToken(env);
 const response = await fetch(base + "/v1/notifications/verify-webhook-signature", {
  method: "POST",
  headers: { authorization: "Bearer " + token, "content-type": "application/json" },
  body: JSON.stringify({
   auth_algo: request.headers.get("PAYPAL-AUTH-ALGO"),
   cert_url: request.headers.get("PAYPAL-CERT-URL"),
   transmission_id: request.headers.get("PAYPAL-TRANSMISSION-ID"),
   transmission_sig: request.headers.get("PAYPAL-TRANSMISSION-SIG"),
   transmission_time: request.headers.get("PAYPAL-TRANSMISSION-TIME"),
   webhook_id: env.PAYPAL_WEBHOOK_ID,
   webhook_event: event
  })
 });
 const result = await response.json().catch(() => ({}));
 if (!response.ok || result.verification_status !== "SUCCESS") throw new Error("PayPal webhook signature verification failed.");
}

function relatedOrderId(event) {
 const resource = event.resource || {};
 if (event.event_type === "CHECKOUT.ORDER.COMPLETED") return resource.id;
 if (event.event_type === "PAYMENT.CAPTURE.COMPLETED") return resource.supplementary_data?.related_ids?.order_id;
 return null;
}

export async function onRequestPost({ request, env }) {
 try {
  const rawBody = await request.text();
  if (rawBody.length > 1024 * 1024) return json({ error: "Webhook payload is too large." }, 413);
  let event;
  try { event = JSON.parse(rawBody); } catch { return json({ error: "Invalid PayPal webhook JSON." }, 400); }
  if (!event?.id || !event?.event_type) return json({ error: "PayPal webhook event metadata is missing." }, 400);
  await verifyPayPalWebhook(env, request, event);
  if (!["CHECKOUT.ORDER.COMPLETED", "PAYMENT.CAPTURE.COMPLETED"].includes(event.event_type)) return json({ received: true, ignored: true });
  const orderId = relatedOrderId(event);
  if (!orderId) return json({ error: "PayPal order reference is missing from the completed event." }, 400);
  if (await env.ORDER_KV?.get("webhook:paypal:" + event.id)) return json({ received: true, duplicate: true });
  const order = await verifyProviderPayment(env, "paypal", orderId, false);
  if (!order.verified) return json({ error: "PayPal payment could not be verified." }, 400);
  const receiptEmail = await sendOrderReceipt(env, order);
  if (!["sent", "already_sent"].includes(receiptEmail.status)) return json({ error: "Receipt delivery is not confirmed; PayPal should retry this webhook." }, 503);
  await rememberWebhookEvent(env, "paypal", event.id, { orderId, receiptStatus: receiptEmail.status });
  return json({ received: true, verified: true, receiptEmail });
 } catch (error) {
  return json({ error: error.message || "PayPal webhook processing failed." }, 500);
 }
}
