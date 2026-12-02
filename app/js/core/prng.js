// Tohumlu sözde rastgele sayı üreteci ve yardımcıları.
//
// DETERMİNİZM: Bu dosyadaki üretim kodu yalnızca tamsayı aritmetiği kullanır
// (Math.imul, >>> 0, | 0, uint32 üzerinde %, 2^53 altında tamsayı toplama). Böylece aynı tohum
// V8 (Android/Chrome) ve JavaScriptCore (iPhone/Safari) üzerinde birebir aynı diziyi üretir.
// Math.random, Math.pow, ondalıklı bölme/karşılaştırma YOKTUR.

/** Alan ayrımı sabitleri (sabit kalmalı; değişirse eski linkler başka turlar üretir). */
export const DECK_TAG = 0x4445434b; // 'DECK' — deste karışımı: makeRng(deckSeed[0], deckSeed[1], cycle, DECK_TAG)
export const ROUND_TAG = 0x524f554e; // 'ROUN' — tur çekilişi:   makeRng(gameSeed[0], gameSeed[1], r, ROUND_TAG)
export const ASKER_TAG = 0x41534b52; // 'ASKR' — ilk soran bloğu: makeRng(gameSeed[0], gameSeed[1], k, ASKER_TAG)

/** Isınma adımı sayısı (tohumdaki küçük farkların tüm duruma yayılması için). */
const WARMUP_STEPS = 20;

/**
 * sfc32 (Small Fast Chaotic, Chris Doty-Humphrey): 128 bit durum, 32 bit çıktı.
 * @returns {{ next(): number }} next() her çağrıda bir uint32 döndürür.
 */
export function sfc32(a, b, c, d) {
  a |= 0;
  b |= 0;
  c |= 0;
  d |= 0;
  return {
    next() {
      const t = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      c = (c + t) | 0;
      return t >>> 0;
    },
  };
}

/** Dört uint32 tohumdan sfc32 üretir ve WARMUP_STEPS adım ısıtır. */
export function makeRng(s0, s1, s2, s3) {
  const rng = sfc32(s0, s1, s2, s3);
  for (let i = 0; i < WARMUP_STEPS; i++) rng.next();
  return rng;
}

/**
 * 0..n-1 aralığında sapmasız tamsayı (n: 1..2^32-1).
 * Reddetme örneklemesi: 2^32 mod n kadar en küçük değer atılır; kalan aralık n'in tam katıdır.
 */
export function boundedInt(rng, n) {
  if (!Number.isInteger(n) || n < 1 || n > 0xffffffff) {
    throw new RangeError('boundedInt: n 1..2^32-1 aralığında bir tamsayı olmalı');
  }
  if (n === 1) return 0;
  const threshold = (-n >>> 0) % n; // = 2^32 mod n (uint32 üzerinde)
  for (;;) {
    const x = rng.next();
    if (x >= threshold) return x % n;
  }
}

/** Fisher–Yates karıştırma (sondan başa). Diziyi yerinde karıştırır ve döndürür. */
export function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = boundedInt(rng, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

// --- Gerçek rastgelelik (yalnızca tohum üretimi için) -----------------------

/** crypto.getRandomValues ile rastgele uint32. */
export function randomU32() {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') {
    throw new Error('crypto.getRandomValues bu ortamda yok; tohum üretilemiyor');
  }
  return c.getRandomValues(new Uint32Array(1))[0];
}

/** crypto.getRandomValues ile rastgele 64 bit tohum: [hi, lo] (iki uint32). */
export function randomSeed64() {
  return [randomU32(), randomU32()];
}

// --- FNV-1a 32 (liste sürümü ve tur hash'i için; tamsayı aritmetiği) ----------

export const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** Hash'e tek bayt ekler. */
export function fnvByte(h, byte) {
  return Math.imul(h ^ (byte & 0xff), FNV_PRIME) >>> 0;
}

/** Hash'e 16 bitlik değer ekler (büyük uçlu). */
export function fnvU16(h, v) {
  h = fnvByte(h, v >>> 8);
  return fnvByte(h, v);
}

/** Hash'e 32 bitlik değer ekler (büyük uçlu). */
export function fnvU32(h, v) {
  h = fnvByte(h, v >>> 24);
  h = fnvByte(h, v >>> 16);
  h = fnvByte(h, v >>> 8);
  return fnvByte(h, v);
}

const HEX_DIGITS = '0123456789abcdef';

/** uint32 → 8 haneli küçük harfli hex. */
export function hex8(u) {
  let out = '';
  for (let shift = 28; shift >= 0; shift -= 4) out += HEX_DIGITS[(u >>> shift) & 15];
  return out;
}
