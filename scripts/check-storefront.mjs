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
  if (!data || !data.free || !Array.isArray(data.items) || data.items.length !== 29) {
    throw new Error("Locale " + locale + " must include 1 free and 29 paid book descriptions");
  }
  if (data.items.some(value => typeof value !== "string" || !value.trim())) {
    throw new Error("Locale " + locale + " contains an empty book description");
  }
}
console.log("Storefront JavaScript syntax and 300 localized book descriptions OK");
