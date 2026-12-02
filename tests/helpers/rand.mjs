// Testler için seed'li rastgele üreteç (uygulamanın PRNG'sinden bilerek bağımsız).
// Bir test başarısız olursa aynı tohumla birebir yeniden üretilebilir.

import { foldKey } from '../../app/js/core/tr.js';

export function makeTestRng(seed = 1) {
  let a = seed >>> 0;
  const u32 = () => {
    // mulberry32
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  const int = (n) => u32() % n; // 0..n-1 (testte küçük sapma önemsiz)
  return {
    u32,
    int,
    range: (lo, hi) => lo + int(hi - lo + 1), // lo..hi dahil
    bool: () => (u32() & 1) === 1,
    pick: (arr) => arr[int(arr.length)],
  };
}

// İzinli isim karakterleri (CONTRACT §3): U+0020–U+007E, U+00A1–U+00FF (Ð Ý Þ ð ý þ hariç) + Ğ İ Ş ğ ı ş.
// U+00AD (yumuşak tire) de izinli DEĞİL: görünmez olduğu için iki isim aynı görünüp farklı sayılabilirdi.
const EXCLUDED_LATIN1 = new Set([0xad, 0xd0, 0xdd, 0xde, 0xf0, 0xfd, 0xfe]);
export const TURKISH_EXTRA = ['Ğ', 'İ', 'Ş', 'ğ', 'ı', 'ş'];

export function isAllowedCodePoint(cp) {
  if (cp >= 0x20 && cp <= 0x7e) return true;
  if (cp >= 0xa1 && cp <= 0xff) return !EXCLUDED_LATIN1.has(cp);
  return cp === 0x11e || cp === 0x130 || cp === 0x15e || cp === 0x11f || cp === 0x131 || cp === 0x15f;
}

export const ALLOWED_CHARS = (() => {
  const out = [];
  for (let cp = 0x20; cp <= 0xff; cp++) if (isAllowedCodePoint(cp)) out.push(String.fromCharCode(cp));
  return out.concat(TURKISH_EXTRA);
})();

const LETTERS = [...'abcçdefgğhıijklmnoöprsştuüvyzABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZqwxQWXâîûéñß'];
const NON_SPACE = ALLOWED_CHARS.filter((c) => c !== ' ');

/** sanitizeName'in sabit noktası olan (kırpılmış, tek boşluklu, 1..12 karakter) rastgele isim. */
export function randomName(rng, { maxLen = 12 } = {}) {
  const len = rng.range(1, maxLen);
  const chars = [];
  for (let i = 0; i < len; i++) {
    const roll = rng.int(10);
    const prev = chars[i - 1];
    if (roll === 0 && i > 0 && i < len - 1 && prev !== ' ') chars.push(' ');
    else if (roll <= 2) chars.push(rng.pick(NON_SPACE));
    else chars.push(rng.pick(LETTERS));
  }
  // En az bir harf olsun ki foldKey boş çıkmasın (validateSetup ile uyumlu isimler).
  if (foldKey(chars.join('')) === '') chars[0] = rng.pick(LETTERS);
  return chars.join('');
}

/** foldKey ile benzersiz n isim. */
export function randomNames(rng, n, opts) {
  const names = [];
  const seen = new Set();
  let guard = 0;
  while (names.length < n) {
    if (++guard > 10000) throw new Error('randomNames: benzersiz isim üretilemedi');
    const name = randomName(rng, opts);
    const key = foldKey(name);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}

/**
 * Rastgele geçerli GameConfig + me.
 * opts.wordCount: deckStart üst sınırı; opts.wordsVersion verilirse o kullanılır, yoksa rastgele uint32.
 */
export function randomGame(rng, { wordCount = 30, wordsVersion, n, spyMode, showCategory, showSpyCount } = {}) {
  const count = n ?? rng.range(3, 12);
  const names = randomNames(rng, count);
  const config = {
    v: 1,
    sid: rng.u32(),
    wordsVersion: wordsVersion ?? rng.u32(),
    deckSeed: [rng.u32(), rng.u32()],
    deckCycle: rng.int(256),
    deckStart: rng.int(wordCount),
    gameSeed: [rng.u32(), rng.u32()],
    names,
    spyMode: spyMode ?? rng.int(count), // 0 = Random, 1..n-1 sabit
    showCategory: showCategory ?? rng.bool(),
    showSpyCount: showSpyCount ?? rng.bool(), // casus modundan bağımsız: dört birleşim de üretilir
  };
  return { config, me: rng.int(count) };
}
