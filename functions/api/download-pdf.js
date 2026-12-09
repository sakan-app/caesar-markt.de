import { json, rateLimit } from "../_shared/payments.js";
import { verifyProviderPayment } from "./verify-payment.js";

export async function onRequestGet({ request, env }) {
 try {
  await rateLimit(request, env, "download", 120, 60);
  const url = new URL(request.url);
  const provider = String(url.searchParams.get("provider") || "").toLowerCase();
  const orderId = url.searchParams.get(provider === "stripe" ? "session_id" : "token");
  const bookId = Number(url.searchParams.get("book"));
  if (!Number.isInteger(bookId) || bookId < 1 || bookId > 30) return json({ error: "Invalid paid book selection." }, 400);
  const verified = await verifyProviderPayment(env, provider, orderId, false);
  if (!verified.bookIds.includes(bookId)) return json({ error: "This book is not included in the verified order." }, 403);
  if (!env.PDF_BUCKET) return json({ status: "pending_upload", ready:false, bookId, message: "Payment verified. This PDF is awaiting upload to private storage. Your order is confirmed; please contact info@digital-future.ai for delivery assistance." }, 404);
  const supportedLanguages = ["de","ar","en","fr","es","it","tr","uk","ru","pl"];
  const requestedLanguage = String(url.searchParams.get("lang") || "de").toLowerCase();
  const language = supportedLanguages.includes(requestedLanguage) ? requestedLanguage : "de";
  const object = bookId === 30
   ? await (async()=>{for(const key of ["books/dream-restaurant-"+language+".pdf","books/dream-restaurant-de.pdf","books/dream-restaurant.pdf"]){const found=await env.PDF_BUCKET.get(key);if(found)return found;}return null;})()
   : await env.PDF_BUCKET.get("books/" + bookId + ".pdf");
  if (url.searchParams.get("check") === "1") {
   if (!object) return json({ status:"pending_upload", ready:false, bookId, message:"PDF pending upload." }, 404);
   return json({ status:"ready", ready:true, bookId });
  }
  if (!object) return json({ status: "pending_upload", ready:false, bookId, message: "Payment verified. This PDF is awaiting upload to private storage. Your order is confirmed; please contact info@digital-future.ai for delivery assistance." }, 404);
  const headers = new Headers({
   "content-type": "application/pdf",
   "content-disposition": 'attachment; filename="caesar-markt-book-' + bookId + '.pdf"',
   "cache-control": "private, no-store, max-age=0",
   "x-content-type-options": "nosniff",
   "content-length": String(object.size)
  });
  if (object.httpEtag) headers.set("etag", object.httpEtag);
  return new Response(object.body, { status: 200, headers });
 } catch (error) {
  const message = error.message || "PDF delivery could not be authorized.";
  const status = /Too many requests/.test(message) ? 429 : /not been completed|not completed/.test(message) ? 402 : /binding is required/.test(message) ? 503 : 400;
  return json({ error: message }, status);
 }
}
