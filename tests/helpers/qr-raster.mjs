// QR modül matrisini RGBA tampona çizer ve jsQR ile çözer (tarayıcısız "kamera").

import jsqrModule from 'jsqr';

const jsQR = typeof jsqrModule === 'function' ? jsqrModule : jsqrModule.default;

/**
 * @param qr     encodeQr çıktısı: { size, isDark(x, y) }
 * @param scale  modül başına piksel
 * @param margin sessiz bölge (modül)
 */
export function rasterizeQr(qr, { scale = 4, margin = 4 } = {}) {
  const side = (qr.size + margin * 2) * scale;
  const data = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let my = 0; my < qr.size; my++) {
    for (let mx = 0; mx < qr.size; mx++) {
      if (!qr.isDark(mx, my)) continue;
      const x0 = (mx + margin) * scale;
      const y0 = (my + margin) * scale;
      for (let dy = 0; dy < scale; dy++) {
        let p = ((y0 + dy) * side + x0) * 4;
        for (let dx = 0; dx < scale; dx++) {
          data[p] = 0;
          data[p + 1] = 0;
          data[p + 2] = 0;
          p += 4; // alfa 255 kalır
        }
      }
    }
  }
  return { data, width: side, height: side };
}

/** QR'ı çizip jsQR ile okur; çözülen metni (ya da null) döndürür. */
export function scanQr(qr, opts) {
  const img = rasterizeQr(qr, opts);
  const res = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
  return res ? res.data : null;
}

/** RGBA tamponu doğrudan jsQR'a verir (E2E'de canvas pikselleri için de kullanılabilir). */
export function scanRgba(data, width, height) {
  const res = jsQR(data, width, height);
  return res ? res.data : null;
}
