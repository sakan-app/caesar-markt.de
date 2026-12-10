const SUPPORTED_LANGUAGES = ["de","ar","en","fr","es","it","tr","uk","ru","pl"];

// Build a small, self-contained vector coloring booklet. No R2 object or upload is
// required, and the generated document is a real, printable PDF.
function makeFreeBookPdf(language) {
 const labels = {
  de:["Mein freundliches Pferd & Giraffe","Ein kleines Ausmalbuch","Male die Tiere und die Blumen aus!"],
  en:["My Friendly Horse & Giraffe","A Little Coloring Book","Color the animals and flowers!"],
  fr:["Mon gentil cheval et ma girafe","Un petit livre de coloriage","Colorie les animaux et les fleurs !"],
  es:["Mi caballo y jirafa amigables","Un pequeño libro para colorear","¡Colorea los animales y las flores!"],
  it:["Il mio cavallo e la giraffa","Un piccolo libro da colorare","Colora gli animali e i fiori!"],
  tr:["Sevimli Atım ve Zürafam","Küçük Boyama Kitabı","Hayvanları ve çiçekleri boya!"],
  pl:["Mój przyjazny koń i żyrafa","Mała kolorowanka","Pokoloruj zwierzęta i kwiaty!"],
  uk:["Мій добрий кінь і жирафа","Маленька розмальовка","Розфарбуй тварин і квіти!"],
  ru:["Моя добрая лошадка и жираф","Маленькая раскраска","Раскрась животных и цветы!"],
  ar:["حصاني اللطيف والزرافة","كتاب تلوين صغير","لوّن الحيوانات والزهور!"]
 };
 // PDF's built-in Helvetica fonts cover the Latin editions. Keep all PDF
 // drawing commands ASCII-safe; non-Latin editions use the English fallback.
 const text = ["de","en","fr","es","it","tr","pl"].includes(language) ? labels[language] : labels.en;
 const safe = value => String(value).normalize("NFKD").replace(/[^\x20-\x7E]/g,"").replace(/[\\()]/g," ").slice(0,100);
 const pages = [
  "BT /F1 24 Tf 72 735 Td ("+safe(text[0])+") Tj /F1 14 Tf 0 -30 Td ("+safe(text[1])+") Tj ET\n"+
  "2 w 0 G 260 390 100 130 re S 310 520 m 310 590 55 55 0 1 c S 260 500 m 210 560 l 260 560 l S 360 500 m 410 560 l 360 560 l S 275 390 m 250 320 l 280 320 l S 345 390 m 370 320 l 340 320 l S 260 455 m 215 420 l 190 445 l S 360 455 m 405 420 l 430 445 l S 290 535 8 8 re S 330 535 8 8 re S 300 510 m 320 510 l S\n"+
  "180 250 m 210 280 l 240 250 l 270 280 l 300 250 l 330 280 l 360 250 l S",
  "BT /F1 20 Tf 72 735 Td (A sunny flower meadow) Tj ET\n"+
  "2 w 0 G 300 420 55 95 re S 327 515 m 327 640 l S 327 470 m 270 520 235 480 270 450 c S 327 470 m 385 520 420 480 385 450 c S\n"+
  "327 640 m 300 665 300 695 327 705 c 354 695 354 665 327 640 c S 327 640 m 300 615 270 620 270 645 c 270 670 300 670 327 640 c S 327 640 m 354 615 384 620 384 645 c 384 670 354 670 327 640 c S\n"+
  "120 250 m 140 270 l 160 250 l 180 270 l 200 250 l S 400 250 m 420 270 l 440 250 l 460 270 l 480 250 l S",
  "BT /F1 20 Tf 72 735 Td (Draw your own friendly animal!) Tj ET\n"+
  "2 w 0 G 170 390 120 100 re S 230 490 m 230 565 80 80 0 1 c S 195 455 m 160 490 l 175 450 l S 265 455 m 300 490 l 285 450 l S 195 390 m 180 320 l 205 320 l S 265 390 m 280 320 l 255 320 l S 210 530 8 8 re S 250 530 8 8 re S 225 505 m 240 505 l S\n"+
  "BT /F1 12 Tf 72 120 Td ("+safe(text[2])+") Tj ET"
 ];
 const objects = [
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R] /Count 3 >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 9 0 R >> >> /Contents 4 0 R >>",
  "<< /Length "+pages[0].length+" >>\nstream\n"+pages[0]+"\nendstream",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 9 0 R >> >> /Contents 6 0 R >>",
  "<< /Length "+pages[1].length+" >>\nstream\n"+pages[1]+"\nendstream",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 9 0 R >> >> /Contents 8 0 R >>",
  "<< /Length "+pages[2].length+" >>\nstream\n"+pages[2]+"\nendstream",
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
 ];
 let pdf="%PDF-1.4\n%CAESAR\n", offsets=[0];
 for(let i=0;i<objects.length;i++){offsets.push(pdf.length);pdf+=(i+1)+" 0 obj\n"+objects[i]+"\nendobj\n";}
 const xref=pdf.length;pdf+="xref\n0 "+(objects.length+1)+"\n0000000000 65535 f \n";
 for(let i=1;i<offsets.length;i++)pdf+=String(offsets[i]).padStart(10,"0")+" 00000 n \n";
 pdf+="trailer\n<< /Size "+(objects.length+1)+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF";
 return new TextEncoder().encode(pdf);
}

export async function onRequestGet({ request }) {
 const url = new URL(request.url);
 const requestedLanguage = String(url.searchParams.get("lang") || "de").toLowerCase();
 const language = SUPPORTED_LANGUAGES.includes(requestedLanguage) ? requestedLanguage : "de";
 const pdf = makeFreeBookPdf(language);
 return new Response(pdf, { status: 200, headers: {
  "content-type": "application/pdf",
  "content-disposition": 'attachment; filename="mein-freundliches-pferd-und-giraffe-gratis-ausmalbuch.pdf"',
  "content-length": String(pdf.byteLength),
  "cache-control": "public, max-age=300",
  "x-content-type-options": "nosniff"
 }});
}
