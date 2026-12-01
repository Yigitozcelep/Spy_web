// QR: üretilen kod jsQR ile çözülünce aynı metni verir; en büyük link sürüm 12'yi geçmez (SPEC "QR", CONTRACT §9).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { encodeQr, qrToSvg } from '../../app/js/core/qr.js';
import { encodeLink, extractPayload, decodePayload } from '../../app/js/core/codec.js';
import { WORD_COUNT } from '../../app/js/core/wordlist.js';
import { rasterizeQr, scanQr, scanRgba } from '../helpers/qr-raster.mjs';
import { BASE_URL, MAX_NAMES, baseConfig, maxConfig, namesOf } from '../helpers/fixtures.mjs';
import { makeTestRng, randomGame } from '../helpers/rand.mjs';

function assertQrShape(qr, ctx = '') {
  assert.ok(Number.isInteger(qr.version) && qr.version >= 1 && qr.version <= 40, `${ctx} sürüm 1..40 olmalı: ${qr.version}`);
  assert.equal(qr.size, 17 + 4 * qr.version, `${ctx} size = 17 + 4·sürüm`);
  assert.equal(typeof qr.isDark, 'function');
  // Sol üst bulucu desen: 7×7 dış çerçeve koyu, (1,1) açık, merkez koyu.
  assert.equal(qr.isDark(0, 0), true, `${ctx} (0,0) koyu olmalı`);
  assert.equal(qr.isDark(6, 0), true);
  assert.equal(qr.isDark(1, 1), false);
  assert.equal(qr.isDark(3, 3), true);
  assert.equal(qr.isDark(7, 7), false, `${ctx} ayırıcı açık olmalı`);
  for (const [x, y] of [[0, 0], [qr.size - 1, 0], [0, qr.size - 1], [qr.size - 1, qr.size - 1]]) {
    assert.equal(typeof qr.isDark(x, y), 'boolean', `${ctx} isDark boolean döndürmeli`);
  }
}

describe('encodeQr + jsQR', () => {
  test('tipik link (5 oyuncu): çözülen metin linkin aynısı', async () => {
    const config = baseConfig();
    for (let me = 0; me < config.names.length; me++) {
      const link = await encodeLink(config, me, BASE_URL);
      const qr = encodeQr(link);
      assertQrShape(qr, `me=${me}`);
      assert.equal(scanQr(qr), link);
      assert.ok(qr.version <= 12);
      // Kamera linki okur → uygulama payload'ı çözer: uçtan uca aynı oyuncu.
      const decoded = await decodePayload(extractPayload(scanQr(qr)));
      assert.equal(decoded.me, me);
      assert.deepStrictEqual(decoded.config, config);
    }
  });

  test('en büyük link (12 oyuncu × 12 karakter, 308 karakter): sürüm ≤ 12 ve doğru çözülür', async () => {
    const config = maxConfig({ deckStart: Math.max(0, WORD_COUNT - 1) });
    for (const me of [0, 5, 11]) {
      const link = await encodeLink(config, me, BASE_URL);
      assert.equal(link.length, 308);
      const qr = encodeQr(link);
      assertQrShape(qr, 'en büyük link');
      assert.ok(qr.version <= 12, `QR sürümü ${qr.version} (en çok 12 olmalı)`);
      assert.equal(scanQr(qr), link);
      // Varsayılan ayar (ECC L) ile açıkça ECC L aynı sürümü verir.
      assert.ok(encodeQr(link, { ecc: 'L', boostEcc: false }).version <= 12);
    }
  });

  test('en büyük linkin her oyuncusu için QR okunur (12 link)', async () => {
    const config = maxConfig({ names: MAX_NAMES });
    for (let me = 0; me < 12; me++) {
      const link = await encodeLink(config, me, BASE_URL);
      const qr = encodeQr(link);
      assert.ok(qr.version <= 12);
      assert.equal(scanQr(qr, { scale: 3 }), link, `oyuncu ${me}`);
    }
  });

  test('Türkçe metin (UTF-8 bayt modu)', () => {
    for (const text of [
      'Çağrı, Işıl, Gülşen, İsmail',
      'Bu link sadece sana özel, kimseyle paylaşma.',
      'ŞÜKRÜ ığdır’da çöğüş öğütüyor — İSTANBUL ılık',
      'pijamalı hasta yağız şoföre çabucak güvendi',
    ]) {
      const qr = encodeQr(text);
      assertQrShape(qr, text);
      assert.equal(scanQr(qr), text);
    }
  });

  test('60 rastgele oyunun linkleri (farklı boylar → farklı sürümler ve maskeler)', async () => {
    const rng = makeTestRng(0x9a);
    const versions = new Set();
    for (let i = 0; i < 60; i++) {
      const { config, me } = randomGame(rng, { wordCount: WORD_COUNT });
      const link = await encodeLink(config, me, BASE_URL);
      const qr = encodeQr(link);
      versions.add(qr.version);
      assert.ok(qr.version <= 12, `oyun #${i}: sürüm ${qr.version}`);
      assert.equal(scanQr(qr), link, `oyun #${i} (sürüm ${qr.version})`);
    }
    assert.ok(versions.size >= 3, `farklı sürümler denenmeli: ${[...versions]}`);
  });

  test('çeşitli boylarda metinler: sürüm sınırlarında da doğru (1..400 bayt)', () => {
    const rng = makeTestRng(0x77);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    // ECC L bayt kapasiteleri: v1=17, v2=32, v3=53, v4=78, v5=106, v6=134, v7=154, v8=192, v9=230, v10=271, v11=321, v12=367
    const caps = [17, 32, 53, 78, 106, 134, 154, 192, 230, 271, 321, 367];
    const lengths = new Set([1, 2, 400]);
    for (const c of caps) [c - 1, c, c + 1].forEach((l) => lengths.add(l));
    for (const len of [...lengths].sort((a, b) => a - b)) {
      let text = '';
      for (let i = 0; i < len; i++) text += alphabet[rng.int(64)];
      const qr = encodeQr(text, { ecc: 'L', boostEcc: false });
      const minVersion = caps.findIndex((c) => len <= c) + 1;
      if (minVersion > 0) assert.equal(qr.version, minVersion, `${len} bayt en küçük sürümde olmalı`);
      assert.equal(scanQr(qr), text, `${len} bayt (sürüm ${qr.version})`);
    }
  });

  test('boostEcc sürümü büyütmez; diğer ECC seviyeleri de okunur', async () => {
    const link = await encodeLink(baseConfig({ names: namesOf(8) }), 3, BASE_URL);
    const plain = encodeQr(link, { ecc: 'L', boostEcc: false });
    const boosted = encodeQr(link, { ecc: 'L', boostEcc: true });
    assert.equal(boosted.version, plain.version);
    assert.equal(encodeQr(link).version, plain.version, 'varsayılan: ECC L + boost');
    for (const ecc of ['L', 'M', 'Q', 'H']) {
      const qr = encodeQr(link, { ecc, boostEcc: false });
      assert.ok(qr.version >= plain.version);
      assert.equal(scanQr(qr), link, `ECC ${ecc}`);
    }
  });

  test('aynı metin aynı matrisi verir (deterministik)', async () => {
    const link = await encodeLink(baseConfig(), 1, BASE_URL);
    const a = rasterizeQr(encodeQr(link), { scale: 1, margin: 0 });
    const b = rasterizeQr(encodeQr(link), { scale: 1, margin: 0 });
    assert.deepEqual(a, b);
  });

  test('sessiz bölge 4 modül ve küçük ölçekte de okunur (telefon ekranı benzetimi)', async () => {
    const link = await encodeLink(maxConfig(), 11, BASE_URL);
    const qr = encodeQr(link);
    for (const scale of [2, 3, 5, 8]) assert.equal(scanQr(qr, { scale, margin: 4 }), link, `ölçek ${scale}`);
  });
});

describe('qrToSvg', () => {
  test('ölçeklenebilir SVG: viewBox, crispEdges, beyaz zemin', async () => {
    const link = await encodeLink(baseConfig(), 2, BASE_URL);
    const qr = encodeQr(link);
    const svg = qrToSvg(qr);
    assert.equal(typeof svg, 'string');
    assert.match(svg, /^<svg[\s>]/);
    assert.match(svg, /<\/svg>\s*$/);
    assert.match(svg, /shape-rendering="crispEdges"/);
    const dim = qr.size + 8;
    assert.match(svg, new RegExp(`viewBox="0 0 ${dim} ${dim}"`), 'varsayılan kenar boşluğu 4 modül');
    const dim2 = qr.size + 4;
    assert.match(qrToSvg(qr, { margin: 2 }), new RegExp(`viewBox="0 0 ${dim2} ${dim2}"`));
    assert.doesNotMatch(svg, /<script|href=|<image/i, 'SVG içinde betik / dış kaynak olmamalı');
    assert.doesNotMatch(svg, new RegExp(extractPayload(link)), 'link metni SVG içine yazılmamalı');
  });

  test('SVG çizimi matrisle aynı: yoldan piksel üretilip jsQR ile okunur', async (t) => {
    const link = await encodeLink(maxConfig(), 7, BASE_URL);
    const qr = encodeQr(link);
    const margin = 4;
    const svg = qrToSvg(qr, { margin });
    const dim = qr.size + margin * 2;
    // Yalnızca "M x y h w v 1 h -w z" biçimli dikdörtgen yolları destekler; başka bir çizim biçimi varsa atla.
    const paths = [...svg.matchAll(/<path[^>]*\sd="([^"]*)"/g)].map((m) => m[1]);
    const rectRe = /M(-?\d+)[ ,](-?\d+)h(\d+)v(\d+)h-(\d+)z/g;
    const d = paths.join('');
    if (paths.length === 0 || d.replace(rectRe, '').trim() !== '') {
      t.skip('SVG yolu beklenen basit dikdörtgen biçiminde değil; piksel karşılaştırması E2E testinde yapılır');
      return;
    }
    const scale = 4;
    const side = dim * scale;
    const data = new Uint8ClampedArray(side * side * 4).fill(255);
    const dark = new Set();
    for (const m of d.matchAll(rectRe)) {
      const [x, y, w, h] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) dark.add(yy * dim + xx);
    }
    for (const cell of dark) {
      const cx = cell % dim;
      const cy = (cell - cx) / dim;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const p = ((cy * scale + dy) * side + cx * scale + dx) * 4;
          data[p] = data[p + 1] = data[p + 2] = 0;
        }
      }
    }
    // Koyu hücreler matrisle birebir aynı olmalı.
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        assert.equal(dark.has((y + margin) * dim + x + margin), qr.isDark(x, y), `modül (${x},${y})`);
      }
    }
    assert.equal(dark.size, [...Array(qr.size * qr.size).keys()].filter((i) => qr.isDark(i % qr.size, Math.floor(i / qr.size))).length);
    assert.equal(scanRgba(data, side, side), link);
  });
});
