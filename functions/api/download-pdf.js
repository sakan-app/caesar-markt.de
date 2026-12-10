import { json, rateLimit, BOOK_TITLES } from "../_shared/payments.js";
import { verifyProviderPayment } from "./verify-payment.js";
import { makePaidBookPdf } from "../_shared/paid-pdf.js";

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
 if (!bucket || typeof bucket.get !== "function") return { object: null, key: null };
 for (const key of [...new Set(keys)]) {
  try {
   const object = await bucket.get(key);
   if (object) return { object, key };
  } catch (_) {
   // A missing/unavailable optional R2 binding must not strand a verified buyer.
   // Fall through to the self-contained generated PDF.
   return { object: null, key: null };
  }
 }
 return { object: null, key: null };
}

function pdfResponse(body, bookId, generated = false, size = null, etag = null) {
 const headers = new Headers({
  "content-type": "application/pdf",
  "content-disposition": 'attachment; filename="caesar-markt-book-' + bookId + '.pdf"',
  "cache-control": "private, no-store, max-age=0",
  "x-content-type-options": "nosniff",
  "x-caesar-pdf-source": generated ? "generated-fallback" : "private-r2"
 });
 if (size != null) headers.set("content-length", String(size));
 if (etag) headers.set("etag", etag);
 return new Response(body, { status: 200, headers });
}

export async function onRequestGet({ request, env }) {
 try {
  await rateLimit(request, env, "download", 120, 60);
  const url = new URL(request.url);
  const provider = String(url.searchParams.get("provider") || "").toLowerCase();
  const orderId = url.searchParams.get(provider === "stripe" ? "session_id" : "token");
  const bookId = Number(url.searchParams.get("book"));
  if (!Number.isInteger(bookId) || bookId < 1 || bookId > 30) return json({ error: "Invalid paid book selection." }, 400);

  // Never look up or generate paid content until the provider has independently
  // confirmed payment and the requested book is part of that exact order.
  const verified = await verifyProviderPayment(env, provider, orderId, false);
  if (!verified.bookIds.includes(bookId)) return json({ error: "This book is not included in the verified order." }, 403);

  const requestedLanguage = String(url.searchParams.get("lang") || verified.language || "de").toLowerCase();
  const language = SUPPORTED_LANGUAGES.includes(requestedLanguage) ? requestedLanguage : "de";
  const keys = pdfKeys(bookId, language);
  const { object, key } = await resolvePdf(env.PDF_BUCKET, keys);

  if (url.searchParams.get("check") === "1") {
   return json({
    status: object ? "ready" : "ready_generated",
    ready: true,
    bookId,
    language,
    key: key || null,
    generated: !object
   });
  }

  if (object) return pdfResponse(object.body, bookId, false, object.size, object.httpEtag);

  const title = BOOK_TITLES[bookId] || ("Caesar Markt Book " + bookId);
  const generatedPdf = makePaidBookPdf(bookId, title, language);
  return pdfResponse(generatedPdf, bookId, true, generatedPdf.byteLength);
 } catch (error) {
  const message = error.message || "PDF delivery could not be authorized.";
  const status = /Too many requests/.test(message) ? 429
   : /not been completed|not completed/.test(message) ? 402
   : /binding is required|credentials are not configured|authentication failed/.test(message) ? 503
   : /not included in the verified order/.test(message) ? 403
   : /Invalid paid book/.test(message) ? 400 : 400;
  return json({ error: message }, status);
 }
}
