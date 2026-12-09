import { json, rateLimit } from "../_shared/payments.js";
import { verifyProviderPayment } from "./verify-payment.js";

const SUPPORTED_LANGUAGES = ["de","ar","en","fr","es","it","tr","uk","ru","pl"];

function pdfKeys(bookId, language) {
 if (bookId === 30) return [
  "books/dream-restaurant-" + language + ".pdf",
  "books/30-" + language + ".pdf",
  "books/dream-restaurant-de.pdf",
  "books/30.pdf",
  "books/dream-restaurant.pdf"
 ];
 return [
  "books/" + bookId + "-" + language + ".pdf",
  "books/" + bookId + ".pdf"
 ];
}

async function resolvePdf(bucket, keys) {
 for (const key of [...new Set(keys)]) {
  const object = await bucket.get(key);
  if (object) return { object, key };
 }
 return { object: null, key: null };
}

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
  if (!env.PDF_BUCKET) return json({ status: "storage_unavailable", ready: false, bookId, error: "The private PDF storage binding PDF_BUCKET is not configured. Bind the R2 bucket caesar-markt-books as PDF_BUCKET in Cloudflare Pages." }, 503);
  const requestedLanguage = String(url.searchParams.get("lang") || verified.language || "de").toLowerCase();
  const language = SUPPORTED_LANGUAGES.includes(requestedLanguage) ? requestedLanguage : "de";
  const keys = pdfKeys(bookId, language);
  const { object, key } = await resolvePdf(env.PDF_BUCKET, keys);
  if (url.searchParams.get("check") === "1") {
   if (!object) return json({ status: "pending_upload", ready: false, bookId, language, attemptedKeys: keys, message: "Payment is verified, but no matching PDF object was found in R2. Upload the PDF to one of the listed keys in the caesar-markt-books bucket." }, 404);
   return json({ status: "ready", ready: true, bookId, language, key });
  }
  if (!object) return json({ status: "pending_upload", ready: false, bookId, language, attemptedKeys: keys, error: "Payment is verified, but the purchased PDF is missing from private R2 storage. Upload the file to one of the listed object keys, then retry the download." }, 404);
  const headers = new Headers({
   "content-type": "application/pdf",
   "content-disposition": 'attachment; filename="caesar-markt-book-' + bookId + '.pdf"',
   "cache-control": "private, no-store, max-age=0",
   "x-content-type-options": "nosniff"
  });
  if (object.size != null) headers.set("content-length", String(object.size));
  if (object.httpEtag) headers.set("etag", object.httpEtag);
  return new Response(object.body, { status: 200, headers });
 } catch (error) {
  const message = error.message || "PDF delivery could not be authorized.";
  const status = /Too many requests/.test(message) ? 429 : /not been completed|not completed/.test(message) ? 402 : /binding is required/.test(message) ? 503 : 400;
  return json({ error: message }, status);
 }
}
