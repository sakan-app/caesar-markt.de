import { json, assertSameOrigin } from "../_shared/payments.js";
export async function onRequestGet({ request, env }) {
 try {
  const host = new URL(request.url).hostname.toLowerCase();
  if (!["caesar-markt.de", "www.caesar-markt.de"].includes(host)) throw new Error("This endpoint is available only on caesar-markt.de.");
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
