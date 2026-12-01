#!/usr/bin/env node
// Spy — uygulama ikonlarını üretir (app/icons/*.png).
// Geliştirme aracıdır; üretilen PNG'ler depoya commit edilir, CI bu betiği çalıştırmaz.
//
//   node tools/make-icons.mjs
//
// Satır içi bir SVG'yi Playwright'ın Chromium'uyla tam piksel boyutunda çizip ekran görüntüsü alır.
// (Playwright zaten dev bağımlılığı; ek paket gerekmez.) Sonra `npm run sw` çalıştırmayı unutma.

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { chromium } from 'playwright';

const OUT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'icons');

const NAVY = '#0A0F1E';
const EDGE = '#1E2A47';
const AMBER = '#FFB000';

// "Gizli ajan" simgesi: fötr şapka + güneş gözlüğü. 100×100 birimlik kutuda, merkezi (50, 44.5).
const GLYPH_CENTER = { x: 50, y: 44.5 };
const GLYPH = `
  <path fill="${AMBER}" d="M29 45 L31 24 C32 15 40 12 46 15 C48.5 16.2 51.5 16.2 54 15 C60 12 68 15 69 24 L71 45 Z"/>
  <rect fill="${NAVY}" x="26" y="32.5" width="48" height="5.5"/>
  <path fill="${AMBER}" d="M10 47 C10 41.5 30 40.5 50 40.5 C70 40.5 90 41.5 90 47 C90 52 70 54 50 54 C30 54 10 52 10 47 Z"/>
  <path fill="${AMBER}" d="M24 62 H47 V67 A11.5 9.5 0 0 1 24 67 Z"/>
  <path fill="${AMBER}" d="M53 62 H76 V67 A11.5 9.5 0 0 1 53 67 Z"/>
  <rect fill="${AMBER}" x="46" y="62" width="8" height="3.6"/>
  <rect fill="${AMBER}" x="18.5" y="62" width="6.5" height="3.6" rx="1.8"/>
  <rect fill="${AMBER}" x="75" y="62" width="6.5" height="3.6" rx="1.8"/>
`;

/**
 * @param {number} size         piksel
 * @param {object} o
 * @param {number} o.glyph      simgenin 100 birimlik kutusunun tuvale oranı (1 = tam genişlik)
 * @param {number} o.radius     zemin köşe yarıçapı oranı (0 = tam kare / kenara kadar dolu)
 * @param {boolean} o.border    ince kenar çizgisi (koyu zeminlerde ikon seçilsin diye)
 */
function iconSvg(size, { glyph, radius, border }) {
  const k = (size * glyph) / 100;
  const tx = size / 2 - GLYPH_CENTER.x * k;
  const ty = size / 2 - GLYPH_CENTER.y * k;
  const r = size * radius;
  const stroke = Math.max(1, size / 128);
  const edge = border
    ? `<rect x="${stroke / 2}" y="${stroke / 2}" width="${size - stroke}" height="${size - stroke}" rx="${r - stroke / 2}" fill="none" stroke="${EDGE}" stroke-width="${stroke}"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${r}" fill="${NAVY}"/>
  ${edge}
  <g transform="translate(${tx} ${ty}) scale(${k})">${GLYPH}</g>
</svg>`;
}

const ICONS = [
  // purpose "any": yuvarlak köşeli kare, köşeler saydam
  { file: 'icon-192.png', size: 192, glyph: 0.8, radius: 0.22, border: true },
  { file: 'icon-512.png', size: 512, glyph: 0.8, radius: 0.22, border: true },
  // purpose "maskable": kenara kadar dolu zemin; simge ortadaki %80'lik güvenli dairenin içinde
  { file: 'icon-maskable-192.png', size: 192, glyph: 0.7, radius: 0, border: false },
  { file: 'icon-maskable-512.png', size: 512, glyph: 0.7, radius: 0, border: false },
  // iOS köşeleri kendisi yuvarlar; saydamlık olmamalı
  { file: 'apple-touch-icon.png', size: 180, glyph: 0.78, radius: 0, border: false },
  { file: 'favicon.png', size: 64, glyph: 0.92, radius: 0.2, border: false },
];

/* ---- küçük PNG yardımcıları: tamamen opak görselleri alfa kanalsız (RGB) olarak yeniden yazar ---- */

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('PNG değil');
  let pos = 8;
  let ihdr = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') ihdr = data;
    else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const bitDepth = ihdr[8];
  const colorType = ihdr[9];
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2) || ihdr[12] !== 0) {
    throw new Error(`Beklenmeyen PNG biçimi (bit ${bitDepth}, renk tipi ${colorType})`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? pixels[y * stride + x - bpp] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? pixels[(y - 1) * stride + x - bpp] : 0;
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
      }
      pixels[y * stride + x] = v & 255;
    }
  }
  return { width, height, channels: bpp, pixels };
}

function crc32(buf) {
  let crc = -1;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodeRgbPng(width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filtre: yok
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit derinliği
  ihdr[9] = 2; // renk tipi: RGB (alfa yok)
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Tüm pikseller opaksa alfa kanalını atıp RGB PNG döndürür; değilse null. */
function toOpaqueRgbPng(png) {
  const { width, height, channels, pixels } = decodePng(png);
  if (channels === 3) return png;
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0, j = 0; i < pixels.length; i += 4, j += 3) {
    if (pixels[i + 3] !== 255) return null;
    rgb[j] = pixels[i];
    rgb[j + 1] = pixels[i + 1];
    rgb[j + 2] = pixels[i + 2];
  }
  return encodeRgbPng(width, height, rgb);
}

/* ---- üretim ---- */

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    for (const icon of ICONS) {
      const opaque = icon.radius === 0;
      const context = await browser.newContext({
        viewport: { width: icon.size, height: icon.size },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      await page.setContent(
        `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:transparent}svg{display:block}</style></head>` +
          `<body>${iconSvg(icon.size, icon)}</body></html>`,
      );
      let png = await page.screenshot({
        type: 'png',
        omitBackground: !opaque,
        clip: { x: 0, y: 0, width: icon.size, height: icon.size },
      });
      await context.close();
      if (opaque) {
        const rgb = toOpaqueRgbPng(png);
        if (!rgb) throw new Error(`${icon.file}: opak olması gerekirken saydam piksel var`);
        png = rgb;
      }
      const { width, height, channels } = decodePng(png);
      if (width !== icon.size || height !== icon.size) {
        throw new Error(`${icon.file}: boyut ${width}×${height}, beklenen ${icon.size}×${icon.size}`);
      }
      writeFileSync(path.join(OUT_DIR, icon.file), png);
      console.log(`${icon.file}  ${width}×${height}  ${channels === 3 ? 'RGB (opak)' : 'RGBA'}  ${png.length} bayt`);
    }
  } finally {
    await browser.close();
  }
  console.log('Tamam. Şimdi `npm run sw` çalıştır.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
