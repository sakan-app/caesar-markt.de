import { json, rateLimit } from "../_shared/payments.js";

const SUPPORTED_LANGUAGES = ["de","ar","en","fr","es","it","tr","uk","ru","pl"];

export async function onRequestGet({ request, env }) {
 try {
  await rateLimit(request, env, "free-download", 120, 60);
  if (!env.PDF_BUCKET) {
   return json({
    status: "storage_unavailable",
    ready: false,
    error: "The private PDF storage binding PDF_BUCKET is not configured. Bind the R2 bucket caesar-markt-books as PDF_BUCKET in Cloudflare Pages."
   }, 503);
  }
  const url = new URL(request.url);
  const requestedLanguage = String(url.searchParams.get("lang") || "de").toLowerCase();
  const language = SUPPORTED_LANGUAGES.includes(requestedLanguage) ? requestedLanguage : "de";
  const keys = ["books/0-" + language + ".pdf", "books/0.pdf", "books/free.pdf"];
  let object = null;
  let resolvedKey = null;
  for (const key of keys) {
   object = await env.PDF_BUCKET.get(key);
   if (object) {
    resolvedKey = key;
    break;
   }
  }
  if (!object) {
   return json({
    status: "missing_pdf",
    ready: false,
    language,
    attemptedKeys: keys,
    error: "The free starter PDF is not present in the caesar-markt-books R2 bucket. Upload it using one of the listed object keys."
   }, 404);
  }
  const headers = new Headers({
   "content-type": "application/pdf",
   "content-disposition": 'attachment; filename="mein-freundliches-pferd-und-giraffe-gratis-ausmalbuch.pdf"',
   "cache-control": "private, no-store, max-age=0",
   "x-content-type-options": "nosniff"
  });
  if (object.size != null) headers.set("content-length", String(object.size));
  if (object.httpEtag) headers.set("etag", object.httpEtag);
  return new Response(object.body, { status: 200, headers });
 } catch (error) {
  const message = error.message || "The free PDF could not be delivered.";
  const status = /Too many requests/.test(message) ? 429 : /binding is required/.test(message) ? 503 : 500;
  return json({ status: "download_error", error: message }, status);
 }
}
