// Minimal, self-contained printable PDF fallback for verified paid orders.
// This is used only after the payment provider confirms the order and book entitlement.
export function makePaidBookPdf(bookId, title, language = "de") {
 const safe = value => String(value || "").normalize("NFKD").replace(/[^\x20-\x7E]/g, "").replace(/[\\()]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
 const bookTitle = safe(title) || ("Caesar Markt Book " + bookId);
 const pageOne = "BT /F1 25 Tf 72 735 Td (" + bookTitle + ") Tj /F1 15 Tf 0 -32 Td (Printable activity book - Book " + bookId + ") Tj ET\n" +
  "2 w 0 G 180 410 230 150 re S 220 485 m 295 600 l 370 485 l S 220 485 m 295 410 l 370 485 l S 245 505 12 12 re S 335 505 12 12 re S 275 455 m 315 455 l S\n" +
  "BT /F1 13 Tf 72 120 Td (Color the picture and add your own details.) Tj ET";
 const pageTwo = "BT /F1 22 Tf 72 735 Td (Creative drawing challenge) Tj ET\n" +
  "2 w 0 G 110 300 375 330 re S 150 340 m 240 570 l 330 340 l 420 570 l S 150 430 m 420 430 l S 190 300 m 280 390 l 370 300 l S\n" +
  "BT /F1 13 Tf 72 120 Td (Draw patterns, shapes, characters and backgrounds.) Tj ET";
 const pageThree = "BT /F1 22 Tf 72 735 Td (Patterns and shapes) Tj ET\n" +
  "2 w 0 G 150 570 90 90 re S 355 570 90 90 re S 250 400 90 90 re S 150 220 m 195 300 l 240 220 l 285 300 l 330 220 l 375 300 l 420 220 l S\n" +
  "BT /F1 13 Tf 72 120 Td (Complete the patterns and decorate each shape.) Tj ET";
 const pageFour = "BT /F1 22 Tf 72 735 Td (My own masterpiece) Tj ET\n" +
  "2 w 0 G 72 180 450 480 re S 95 205 404 430 re S\n" +
  "BT /F1 13 Tf 72 120 Td (Use this blank frame for your original artwork.) Tj ET";
 const pages = [pageOne, pageTwo, pageThree, pageFour];
 const objects = [
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R 9 0 R] /Count 4 >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 11 0 R >> >> /Contents 4 0 R >>",
  "<< /Length " + pages[0].length + " >>\nstream\n" + pages[0] + "\nendstream",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 11 0 R >> >> /Contents 6 0 R >>",
  "<< /Length " + pages[1].length + " >>\nstream\n" + pages[1] + "\nendstream",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 11 0 R >> >> /Contents 8 0 R >>",
  "<< /Length " + pages[2].length + " >>\nstream\n" + pages[2] + "\nendstream",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 11 0 R >> >> /Contents 10 0 R >>",
  "<< /Length " + pages[3].length + " >>\nstream\n" + pages[3] + "\nendstream",
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
 ];
 let pdf = "%PDF-1.4\n%CAESAR\n";
 const offsets = [0];
 for (let i = 0; i < objects.length; i++) {
  offsets.push(pdf.length);
  pdf += (i + 1) + " 0 obj\n" + objects[i] + "\nendobj\n";
 }
 const xref = pdf.length;
 pdf += "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
 for (let i = 1; i < offsets.length; i++) pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
 pdf += "trailer\n<< /Size " + (objects.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF";
 return new TextEncoder().encode(pdf);
}
