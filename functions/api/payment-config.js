import { json, assertSameOrigin } from "../_shared/payments.js";
export async function onRequestGet({ request, env }) {
 try {
  assertSameOrigin(request);
  const mode = String(env.PAYPAL_MODE || "live").toLowerCase() === "sandbox" ? "sandbox" : "live";
  return json({
   paypalClientId: env.PAYPAL_CLIENT_ID || "",
   stripePublishableKey: env.STRIPE_PUBLISHABLE_KEY || "",
   paypalMode: mode,
   parentEntity: "digital future",
   storeName: "caesar-markt.de"
  });
 } catch (error) {
  return json({ error: error.message || "Configuration unavailable." }, 400);
 }
}
