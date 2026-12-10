import fs from "node:fs";

const html = fs.readFileSync("index.html", "utf8");
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (scripts.length !== 1) throw new Error("Expected one inline storefront script, found " + scripts.length);
new Function(scripts[0][1]);

const match = html.match(/const bookDescriptions=(\{[\s\S]*?\});\s*function bookDescriptionFor/);
if (!match) throw new Error("Book description locale data is missing");
const descriptions = JSON.parse(match[1]);
const locales = ["de", "ar", "en", "fr", "es", "it", "tr", "uk", "ru", "pl"];
for (const locale of locales) {
  const data = descriptions[locale];
  if (!data || !data.free || !Array.isArray(data.items) || data.items.length !== 30) {
    throw new Error("Locale " + locale + " must include 1 free and 30 paid book descriptions");
  }
  if (data.items.some(value => typeof value !== "string" || !value.trim())) {
    throw new Error("Locale " + locale + " contains an empty book description");
  }
}
console.log("Storefront JavaScript syntax and 310 localized book descriptions OK");

const storefront = html.match(/const bookTitlesEn=\[([\s\S]*?)\];/);
if (!storefront) throw new Error("English book title catalog is missing");
const englishTitles = [...storefront[1].matchAll(/'((?:[^'\\\\]|\\\\.)*)'/g)].map(match => match[1]);
if (englishTitles.length !== 30 || englishTitles.some(title => !title.trim())) {
  throw new Error("English catalog must include 30 non-empty titles plus the separately localized storybook");
}
if (!html.includes("lang==='en'?(bookTitlesEn[i]") || !html.includes("bookTitleFor(index)") || !html.includes("host.dataset.renderedCount=String(filtered.length)") || !html.includes("host.dataset.catalogTotal=String(books.length)")) {
  throw new Error("Catalog rendering must use localized titles and expose rendered/total counts");
}
if (!html.includes("localStorage.setItem('caesar-markt-language',lang)") || !html.includes("new URLSearchParams(location.search).get('lang')") || !html.includes("setLanguage(preferredLanguage")) {
  throw new Error("Language selection must persist and restore URL/local preference without hard-coded German reset");
}
if (!html.includes("Holiday offer: buy 5 standard books") || !html.includes("document.documentElement.lang=lang==='en'?'en-GB':lang")) {
  throw new Error("English page metadata/banner localization is incomplete");
}
console.log("English catalog titles, persistent language state and 31-book rendering guards OK");

const bookCatalog = html.match(/const books=\[([\s\S]*?)\];\s*const freeBook/);
if (!bookCatalog || (bookCatalog[1].match(/\['/g) || []).length !== 31) {
  throw new Error("Storefront catalog must contain exactly 31 book records (free ID 0 and paid IDs 1–30)");
}
const heroTargets = html.match(/const heroBookTargets=\[([^\]]+)\]/);
const heroSlides = html.match(/const slides=\[([\s\S]*?)\];\s*const heroBookTargets/);
if (!heroTargets || !heroSlides || heroTargets[1].split(",").length !== 20 || (heroSlides[1].match(/\['/g) || []).length !== 20) {
  throw new Error("Hero carousel must contain 20 slides and 20 corresponding catalog targets");
}
if (!html.includes('<option value="en">🇬🇧 English</option>')) {
  throw new Error("English language selector option is missing");
}
console.log("31 catalog records and 20 hero slide targets verified");
