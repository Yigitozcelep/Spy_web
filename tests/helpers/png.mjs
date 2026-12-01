// Bağımlılıksız küçük PNG çözücü (yalnızca Playwright ekran görüntüleri için: 8 bit, RGB/RGBA/gri, taramasız).
// QR'ın "kameradan görünen" halini (gerçek ekran pikselleri) jsQR'a vermek için kullanılır.

import { inflateSync } from 'node:zlib';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** @returns {{ width: number, height: number, data: Uint8ClampedArray }} RGBA */
export function decodePng(buffer) {
  const buf = Buffer.from(buffer);
  for (let i = 0; i < 8; i++) if (buf[i] !== SIGNATURE[i]) throw new Error('PNG değil');
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette = null;
  let transparency = null;
  const idat = [];
  while (pos < buf.length) {
    const length = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8];
      colorType = body[9];
      interlace = body[12];
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') transparency = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    pos += 12 + length;
  }
  if (bitDepth !== 8 || interlace !== 0) throw new Error(`Desteklenmeyen PNG (bit ${bitDepth}, tarama ${interlace})`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`Desteklenmeyen PNG renk tipi ${colorType}`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = new Uint8Array(stride * height);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = pixels.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[x - channels] : 0;
      const b = prev[x];
      const c = x >= channels ? prev[x - channels] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) throw new Error(`Bilinmeyen PNG süzgeci ${filter}`);
      out[x] = v & 255;
    }
    prev = out;
  }
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, p = 0; i < width * height; i++, p += 4) {
    const s = i * channels;
    if (colorType === 6) {
      data[p] = pixels[s]; data[p + 1] = pixels[s + 1]; data[p + 2] = pixels[s + 2]; data[p + 3] = pixels[s + 3];
    } else if (colorType === 2) {
      data[p] = pixels[s]; data[p + 1] = pixels[s + 1]; data[p + 2] = pixels[s + 2]; data[p + 3] = 255;
    } else if (colorType === 0) {
      data[p] = data[p + 1] = data[p + 2] = pixels[s]; data[p + 3] = 255;
    } else if (colorType === 4) {
      data[p] = data[p + 1] = data[p + 2] = pixels[s]; data[p + 3] = pixels[s + 1];
    } else {
      const idx = pixels[s];
      data[p] = palette[idx * 3]; data[p + 1] = palette[idx * 3 + 1]; data[p + 2] = palette[idx * 3 + 2];
      data[p + 3] = transparency && idx < transparency.length ? transparency[idx] : 255;
    }
  }
  return { width, height, data };
}
