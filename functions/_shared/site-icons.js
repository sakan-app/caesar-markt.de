const encoder = new TextEncoder();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concat(parts) {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

function chunk(type, data) {
  const name = encoder.encode(type);
  const body = concat([name, data]);
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, data.length);
  const tail = new Uint8Array(4);
  new DataView(tail.buffer).setUint32(0, crc32(body));
  return concat([header, body, tail]);
}

function roundedRect(x, y, left, top, right, bottom, radius) {
  const cx = Math.max(left + radius, Math.min(right - radius, x));
  const cy = Math.max(top + radius, Math.min(bottom - radius, y));
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
}

function circle(x, y, cx, cy, radius) {
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
}

function triangle(x, y, ax, ay, bx, by, cx, cy) {
  const sign = (px, py, x1, y1, x2, y2) => (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2);
  const d1 = sign(x, y, ax, ay, bx, by), d2 = sign(x, y, bx, by, cx, cy), d3 = sign(x, y, cx, cy, ax, ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

function pixel(x, y, size) {
  const u = x / size, v = y / size;
  const scale = size / 64;
  const px = u * 64, py = v * 64;
  const blue = [30, 64, 175, 255], cream = [255, 251, 235, 255], pale = [254, 243, 199, 255];
  let color = [30, 64, 175, 255];
  if (roundedRect(px, py, 0, 0, 64, 64, 15)) color = blue;
  if (roundedRect(px, py, 14, 14, 32, 50, 4)) color = cream;
  if (roundedRect(px, py, 32, 14, 50, 50, 4)) color = pale;
  if (circle(px, py, 24, 26, 4)) color = [225, 29, 72, 255];
  if (circle(px, py, 40, 24, 4)) color = [13, 148, 136, 255];
  if (triangle(px, py, 21, 38, 26, 32, 31, 37) ||
      triangle(px, py, 31, 37, 38, 29, 44, 38)) color = [201, 151, 44, 255];
  if (circle(px, py, 52, 14, 7)) color = [251, 191, 36, 255];
  return color;
}

export async function renderPng(size) {
  const rows = new Uint8Array(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    rows[row] = 0;
    for (let x = 0; x < size; x++) rows.set(pixel(x, y, size), row + 1 + x * 4);
  }
  const compressed = new Uint8Array(await new Response(
    new Blob([rows]).stream().pipeThrough(new CompressionStream("deflate"))
  ).arrayBuffer());
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, size); view.setUint32(4, size);
  ihdr[8] = 8; ihdr[9] = 6;
  return concat([
    new Uint8Array([137,80,78,71,13,10,26,10]),
    chunk("IHDR", ihdr), chunk("IDAT", compressed), chunk("IEND", new Uint8Array())
  ]);
}

export async function renderIco() {
  const images = await Promise.all([renderPng(16), renderPng(32)]);
  const header = new Uint8Array(6 + images.length * 16);
  const view = new DataView(header.buffer);
  view.setUint16(0, 0); view.setUint16(2, 1); view.setUint16(4, images.length);
  let offset = header.length;
  images.forEach((image, index) => {
    const p = 6 + index * 16;
    header[p] = index === 0 ? 16 : 32;
    header[p + 1] = index === 0 ? 16 : 32;
    view.setUint16(p + 4, 1); view.setUint16(p + 6, 32);
    view.setUint32(p + 8, image.length); view.setUint32(p + 12, offset);
    offset += image.length;
  });
  return concat([header, ...images]);
}

export function iconResponse(bytes, type) {
  return new Response(bytes, { headers: {
    "Content-Type": type,
    "Cache-Control": "public, max-age=86400, s-maxage=604800",
    "X-Content-Type-Options": "nosniff"
  }});
}
