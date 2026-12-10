import { BOOK_TITLES, money } from "./payments.js";

const CONSENT_VERSION = "de-digital-content-consent-v1";
const SELLER_EMAIL = "info@digital-future.ai";
const DEFAULT_ORDER_EMAIL_FROM = "Caesar Markt <info@digital-future.ai>";
const SELLER = {
 name: "Akhmed Ismail Saied",
 tradeName: "digital future",
 address: "Ehndorfer Str. 130, 24537 Neumünster, Deutschland",
 email: SELLER_EMAIL,
 phone: "+49 1521 0933948",
 taxOffice: "Finanzamt Neumünster",
 taxNumber: "24/084/03381"
};

function escapeHtml(value) {
 return String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
}

export async function sendOrderReceipt(env, order) {
 if (!env.RESEND_API_KEY) return { status: "not_configured", reason: "RESEND_API_KEY missing" };
 if (!env.ORDER_KV) return { status: "not_configured", reason: "ORDER_KV binding missing" };
 const sender = String(env.ORDER_EMAIL_FROM || DEFAULT_ORDER_EMAIL_FROM).trim();
 const senderMatch = /^(?:Caesar Markt <(info@digital-future\.ai)>|(info@digital-future\.ai))$/i.exec(sender);
 if (!senderMatch) return { status: "not_configured", reason: "ORDER_EMAIL_FROM must use info@digital-future.ai exclusively" };
 const email = String(order.email || "").trim();
 if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { status: "skipped", reason: "invalid buyer email" };
 if (!order.orderId || !Array.isArray(order.bookIds) || !order.bookIds.length || !Number.isInteger(order.amountCents)) return { status: "skipped", reason: "incomplete order details" };

 const key = "receipt-email:" + order.provider + ":" + order.orderId;
 const prior = await env.ORDER_KV.get(key, "json");
 if (prior?.status === "sent") return { status: "already_sent", sentAt: prior.sentAt };
 const createdAt = order.createdAt || new Date().toISOString();
 const consentTimestamp = order.consentTimestamp;
 const version = order.consentVersion || CONSENT_VERSION;
 const purchasedItems = Array.isArray(order.items) && order.items.length ? order.items : order.bookIds.map(id => ({ id, quantity: 1 }));
 const lines = purchasedItems.map(({ id, quantity }) => {
  const title = BOOK_TITLES[id] || ("Book " + id);
  const safeQuantity = Number.isInteger(quantity) && quantity > 0 ? quantity : 1;
  return { id, title, quantity: safeQuantity };
 });
 const itemsText = lines.map(item => item.title + " (ID " + item.id + ") — Menge: " + item.quantity).join("\n");
 const itemsHtml = lines.map(item => "<li>" + escapeHtml(item.title) + " (ID " + item.id + ") — Menge: " + item.quantity + "</li>").join("");
 const taxNote = String(env.SELLER_TAX_NOTE || "Es wurde keine Umsatzsteuer-Identifikationsnummer angegeben. Die umsatzsteuerliche Behandlung richtet sich nach dem tatsächlichen steuerlichen Status des Verkäufers.").trim();
 const vatId = String(env.SELLER_VAT_ID || "").trim();
 const subject = "Bestellbestätigung und Kaufbeleg – " + order.orderId;
 const textBody = [
  "Bestellbestätigung / Kaufbeleg – caesar-markt.de",
  "Bestellreferenz: " + order.orderId,
  "Bestelldatum (UTC): " + createdAt,
  "Käufer-E-Mail: " + email,
  "Gekaufte digitale PDF-Produkte:",
  itemsText,
  "Gesamtbetrag: " + money(order.amountCents) + " " + (order.currency || "EUR"),
  "Zahlungsstatus: bezahlt und serverseitig verifiziert",
  "",
  "Nachweis digitale Inhalte: ausdrückliche Zustimmung zum Beginn vor Ablauf der Widerrufsfrist und Kenntnisbestätigung erfasst.",
  "§ 356 Abs. 5 BGB – Zustimmungszeitpunkt: " + String(consentTimestamp || "nicht verfügbar"),
  "Versionskennung: " + version,
  "",
  "Verkäufer: " + SELLER.name + " (" + SELLER.tradeName + ")",
  SELLER.address,
  "E-Mail: " + SELLER.email,
  "Telefon: " + SELLER.phone,
  SELLER.taxOffice + " – Steuernummer: " + SELLER.taxNumber,
  ...(vatId ? ["USt-IdNr.: " + vatId] : []),
  taxNote,
  "",
  "Widerruf: Verbraucher haben grundsätzlich ein 14-tägiges Widerrufsrecht. Bei digitalen Inhalten ohne körperlichen Datenträger erlischt es vorzeitig nur, wenn der Verbraucher ausdrücklich dem Beginn vor Fristablauf zugestimmt, seine Kenntnis vom Verlust des Widerrufsrechts bestätigt hat, der Unternehmer mit der Ausführung begonnen und die Vertragsbestätigung auf dauerhaftem Datenträger bereitgestellt hat (§ 356 Abs. 5 i. V. m. § 312f BGB). Dieser Beleg dokumentiert die Bestellung und Zustimmung, ist aber keine Erklärung, dass alle Voraussetzungen im Einzelfall erfüllt sind.\n" +
  "Muster-Widerrufsformular: An Akhmed Ismail Saied, digital future, Ehndorfer Str. 130, 24537 Neumünster, E-Mail: info@digital-future.ai. Hiermit widerrufe ich den Vertrag über folgende digitale Inhalte: ______. Bestellt am: ______. Name: ______. Anschrift: ______. Datum: ______.\n" +
  "Digitale Bereitstellung: geschützter PDF-Download nach erfolgreicher Zahlungsprüfung und Verfügbarkeit der Datei. Gesetzliche Mängelrechte für digitale Produkte (§§ 327 ff. BGB) bleiben unberührt.\n" +
  "Dieser Kaufbeleg dokumentiert Bestelldaten und Zustimmung. Ob das Widerrufsrecht erloschen ist, hängt von der tatsächlichen Erfüllung sämtlicher gesetzlicher Voraussetzungen ab."
 ].join("\n");
 const htmlBody = "<h1>Bestellbestätigung und Kaufbeleg</h1><p><strong>Bestellreferenz:</strong> " + escapeHtml(order.orderId) + "<br><strong>Bestelldatum (UTC):</strong> " + escapeHtml(createdAt) + "<br><strong>Käufer-E-Mail:</strong> " + escapeHtml(email) + "</p><h2>Gekaufte digitale PDF-Produkte</h2><ul>" + itemsHtml + "</ul><p><strong>Gesamtbetrag:</strong> " + escapeHtml(money(order.amountCents) + " " + (order.currency || "EUR")) + "<br><strong>Zahlungsstatus:</strong> bezahlt und serverseitig verifiziert</p><h2>Nachweis digitale Inhalte</h2><p>Die ausdrückliche Zustimmung zum Beginn vor Ablauf der Widerrufsfrist und die Kenntnisbestätigung wurden erfasst (§ 356 Abs. 5 BGB).<br>Zeitstempel: " + escapeHtml(consentTimestamp || "nicht verfügbar") + "<br>Version: " + escapeHtml(version) + "</p><h2>Verkäufer</h2><p>" + escapeHtml(SELLER.name) + " (" + escapeHtml(SELLER.tradeName) + ")<br>" + escapeHtml(SELLER.address) + "<br>" + escapeHtml(SELLER.email) + "<br>" + escapeHtml(SELLER.phone) + "<br>" + escapeHtml(SELLER.taxOffice + " – Steuernummer: " + SELLER.taxNumber) + (vatId ? "<br>USt-IdNr.: " + escapeHtml(vatId) : "") + "<br>" + escapeHtml(taxNote) + "</p><h2>Widerrufsbelehrung für digitale Inhalte</h2><p>Verbrauchern steht grundsätzlich ein 14-tägiges Widerrufsrecht zu. Bei digitalen Inhalten ohne körperlichen Datenträger erlischt es vorzeitig nur, wenn der Verbraucher ausdrücklich dem Beginn vor Fristablauf zugestimmt, seine Kenntnis vom Verlust des Widerrufsrechts bestätigt hat, der Unternehmer mit der Ausführung begonnen und die Vertragsbestätigung auf dauerhaftem Datenträger bereitgestellt hat (§ 356 Abs. 5 i. V. m. § 312f BGB). Dieser Beleg dokumentiert die Bestellung und Zustimmung, erklärt aber nicht, dass alle Voraussetzungen im Einzelfall erfüllt sind.</p><p><strong>Muster-Widerrufsformular:</strong> An Akhmed Ismail Saied, digital future, Ehndorfer Str. 130, 24537 Neumünster, E-Mail: info@digital-future.ai. Hiermit widerrufe ich den Vertrag über folgende digitale Inhalte: ______. Bestellt am: ______. Name: ______. Anschrift: ______. Datum: ______.</p><p>Die Bereitstellung erfolgt durch geschützten PDF-Download nach erfolgreicher Zahlungsprüfung und Verfügbarkeit der Datei. Gesetzliche Mängelrechte für digitale Produkte (§§ 327 ff. BGB) bleiben unberührt.</p><p>Dieser Kaufbeleg dokumentiert Bestelldaten und Zustimmung. Ob das Widerrufsrecht erloschen ist, hängt von der tatsächlichen Erfüllung sämtlicher gesetzlicher Voraussetzungen ab.</p>";

 const idempotency = "caesar-receipt-" + await digestHex(order.provider + ":" + order.orderId);
 const response = await fetch("https://api.resend.com/emails", {
  method: "POST",
  headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json", "Idempotency-Key": idempotency },
  body: JSON.stringify({ from: sender, reply_to: SELLER.email, to: [email], subject, text: textBody, html: htmlBody })
 });
 const result = await response.json().catch(() => ({}));
 if (!response.ok || !result.id) {
  await env.ORDER_KV.put(key, JSON.stringify({ status: "failed", attemptedAt: new Date().toISOString(), error: String(result.message || "Resend delivery failed").slice(0, 300) }), { expirationTtl: 60 * 60 * 24 * 30 });
  return { status: "failed" };
 }
 const sentAt = new Date().toISOString();
 await env.ORDER_KV.put(key, JSON.stringify({ status: "sent", sentAt, providerMessageId: result.id, orderId: order.orderId, recipient: email }), { expirationTtl: 60 * 60 * 24 * 365 * 7 });
 return { status: "sent", sentAt };
}

async function digestHex(value) {
 const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
 return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, "0")).join("");
}
