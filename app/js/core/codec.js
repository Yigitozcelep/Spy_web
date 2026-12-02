// Kişiye özel link kodlaması: GameConfig + oyuncu sırası  <->  kompakt ikili veri + base64url + kısa HMAC imza.
//
// Link: `<baseUrl>#j=<payload>` — payload `#` kısmında durur, sunucuya hiç gitmez.
//
// İkili biçim v1 (büyük uçlu):
//   ofs  boy  alan
//   0    1    biçim sürümü = 1
//   1    4    sid
//   5    4    wordsVersion
//   9    8    deckSeed hi, lo
//   17   1    deckCycle
//   18   2    deckStart
//   20   8    gameSeed hi, lo
//   28   1    bayraklar: bit0-3 spyMode (0 = Random), bit4 showCategory, bit5 showSpyCount, bit6-7 = 0
//   29   1    ((n-1) << 4) | me
//   30   ...  her isim: 1 bayt uzunluk (1..12) + ISO-8859-9 baytları
//   son  6    imza: HMAC-SHA256(gömülü anahtar, önceki tüm baytlar) ilk 6 bayt
//
// En büyük boy: 30 + 12×13 + 6 = 192 bayt → 256 base64url karakter.
// DOM'a dokunmaz; Buffer / btoa / atob kullanmaz (ham bayt dizileriyle çalışır).

import { NAME_MAX, latin5ByteOf, latin5CharOf } from './tr.js';

const FORMAT_VERSION = 1;
const HEADER_SIZE = 30;
const TAG_SIZE = 6;
const MIN_NAMES = 3;
const MAX_NAMES = 12;
/** En küçük geçerli payload: başlık + 3 tek harfli isim + imza. */
const MIN_SIZE = HEADER_SIZE + MIN_NAMES * 2 + TAG_SIZE;
const U32_MAX = 0xffffffff;

/**
 * Uygulamaya gömülü HMAC anahtarı (32 bayt). Gizli değildir (kaynak kodu açıktır); amacı linkin
 * elle değiştirilmesini (örn. sıra numarası) yakalamaktır. Değişirse eski linkler geçersiz olur.
 */
const HMAC_KEY = hexToBytes('0c1b5715dd660a07eff82cbf9addd46716145fa569d6e737d7742857a99d51ff');

// --- Hata tipi -----------------------------------------------------------------

const MESSAGES = {
  empty: 'Link boş. Kurucunun gönderdiği linkin tamamını yapıştır.',
  format: 'Link bozuk ya da eksik kopyalanmış. Kurucudan linki yeniden iste.',
  version:
    'Bu link tanınmıyor: bozuk olabilir ya da uygulamanın başka bir sürümüyle oluşturulmuş. Uygulamayı güncelle, olmazsa kurucudan linki yeniden iste.',
  truncated: 'Link eksik kopyalanmış. Kurucudan linki yeniden iste.',
  signature: 'Link değiştirilmiş ya da bozulmuş, bu yüzden geçersiz. Kurucudan linki yeniden iste.',
};

/**
 * Link hatası. `code`: 'empty' | 'format' | 'version' | 'truncated' | 'signature'.
 * `message` Türkçedir ve kullanıcıya doğrudan gösterilebilir.
 */
export class LinkError extends Error {
  constructor(code, message) {
    super(message ?? MESSAGES[code] ?? MESSAGES.format);
    this.name = 'LinkError';
    this.code = code;
  }
}

// --- base64url (dolgusuz) ---------------------------------------------------------

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_VALUE = new Int16Array(128).fill(-1);
for (let i = 0; i < B64_ALPHABET.length; i++) B64_VALUE[B64_ALPHABET.charCodeAt(i)] = i;

const B64_ONLY = /^[A-Za-z0-9_-]+$/;

function bytesToBase64Url(bytes) {
  let out = '';
  const len = bytes.length;
  let i = 0;
  for (; i + 2 < len; i += 3) {
    const v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64_ALPHABET[v >>> 18] + B64_ALPHABET[(v >>> 12) & 63] + B64_ALPHABET[(v >>> 6) & 63] + B64_ALPHABET[v & 63];
  }
  if (len - i === 1) {
    const v = bytes[i];
    out += B64_ALPHABET[v >>> 2] + B64_ALPHABET[(v & 3) << 4];
  } else if (len - i === 2) {
    const v = (bytes[i] << 8) | bytes[i + 1];
    out += B64_ALPHABET[v >>> 10] + B64_ALPHABET[(v >>> 4) & 63] + B64_ALPHABET[(v & 15) << 2];
  }
  return out;
}

/**
 * base64url metni → { bytes, canonical }.
 * Geçersiz karakter → 'format'; imkânsız uzunluk (4k+1) → 'truncated'.
 * `canonical` false ise son karakterin kullanılmayan bitleri doludur: encodePayload böyle bir metin
 * üretmez; metin ya ortasından kesilmiştir ya da son karakteri değiştirilmiştir (çağıran karar verir).
 */
function base64UrlToBytes(text) {
  if (!B64_ONLY.test(text)) throw new LinkError('format');
  const len = text.length;
  const rem = len & 3;
  if (rem === 1) throw new LinkError('truncated'); // 6 bit tek başına bir bayt etmez: sondan kesilmiş
  const bytes = new Uint8Array((len >> 2) * 3 + (rem === 0 ? 0 : rem - 1));
  let canonical = true;
  let o = 0;
  let i = 0;
  for (; i + 3 < len; i += 4) {
    const v =
      (B64_VALUE[text.charCodeAt(i)] << 18) |
      (B64_VALUE[text.charCodeAt(i + 1)] << 12) |
      (B64_VALUE[text.charCodeAt(i + 2)] << 6) |
      B64_VALUE[text.charCodeAt(i + 3)];
    bytes[o++] = v >>> 16;
    bytes[o++] = (v >>> 8) & 255;
    bytes[o++] = v & 255;
  }
  if (rem === 2) {
    const v = (B64_VALUE[text.charCodeAt(i)] << 6) | B64_VALUE[text.charCodeAt(i + 1)];
    if (v & 15) canonical = false;
    bytes[o++] = v >>> 4;
  } else if (rem === 3) {
    const v =
      (B64_VALUE[text.charCodeAt(i)] << 12) | (B64_VALUE[text.charCodeAt(i + 1)] << 6) | B64_VALUE[text.charCodeAt(i + 2)];
    if (v & 3) canonical = false;
    bytes[o++] = v >>> 10;
    bytes[o++] = (v >>> 2) & 255;
  }
  return { bytes, canonical };
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

// --- SHA-256 / HMAC (saf JS yedeği) -------------------------------------------------
// crypto.subtle yalnızca güvenli bağlamda (https / localhost) vardır. http ile açılan yerel ağ
// adreslerinde yoktur; orada aynı sonucu veren bu yedek kullanılır.

const SHA_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Saf JS SHA-256. @param {Uint8Array} bytes @returns {Uint8Array} 32 bayt */
export function sha256(bytes) {
  const len = bytes.length;
  const paddedLen = ((len + 9 + 63) >>> 6) << 6;
  const data = new Uint8Array(paddedLen);
  data.set(bytes);
  data[len] = 0x80;
  // Bit uzunluğu (64 bit, büyük uçlu). len < 2^32 varsayılır.
  const bitsHi = len >>> 29;
  const bitsLo = (len << 3) >>> 0;
  data[paddedLen - 8] = bitsHi >>> 24;
  data[paddedLen - 7] = (bitsHi >>> 16) & 255;
  data[paddedLen - 6] = (bitsHi >>> 8) & 255;
  data[paddedLen - 5] = bitsHi & 255;
  data[paddedLen - 4] = bitsLo >>> 24;
  data[paddedLen - 3] = (bitsLo >>> 16) & 255;
  data[paddedLen - 2] = (bitsLo >>> 8) & 255;
  data[paddedLen - 1] = bitsLo & 255;

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Int32Array(64);

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      const p = off + i * 4;
      w[i] = (data[p] << 24) | (data[p + 1] << 16) | (data[p + 2] << 8) | data[p + 3];
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA_K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + h) | 0;
  }

  const out = new Uint8Array(32);
  const words = [h0, h1, h2, h3, h4, h5, h6, h7];
  for (let i = 0; i < 8; i++) {
    out[i * 4] = words[i] >>> 24;
    out[i * 4 + 1] = (words[i] >>> 16) & 255;
    out[i * 4 + 2] = (words[i] >>> 8) & 255;
    out[i * 4 + 3] = words[i] & 255;
  }
  return out;
}

function concatBytes(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/** Saf JS HMAC-SHA256 (RFC 2104). */
function hmacSha256Js(key, bytes) {
  const BLOCK = 64;
  const k = new Uint8Array(BLOCK);
  k.set(key.length > BLOCK ? sha256(key) : key);
  const ipad = new Uint8Array(BLOCK);
  const opad = new Uint8Array(BLOCK);
  for (let i = 0; i < BLOCK; i++) {
    ipad[i] = k[i] ^ 0x36;
    opad[i] = k[i] ^ 0x5c;
  }
  return sha256(concatBytes(opad, sha256(concatBytes(ipad, bytes))));
}

function getSubtle() {
  try {
    const c = globalThis.crypto;
    const subtle = c && c.subtle;
    return subtle && typeof subtle.importKey === 'function' && typeof subtle.sign === 'function' ? subtle : null;
  } catch {
    return null;
  }
}

/**
 * HMAC-SHA256. crypto.subtle varsa onu kullanır; yoksa, hata verirse ya da `forceFallback` ise saf JS yedeğini.
 * İki yol da aynı 32 baytı üretir.
 * @param {Uint8Array} key @param {Uint8Array} bytes @returns {Promise<Uint8Array>}
 */
export async function hmacSha256(key, bytes, { forceFallback = false } = {}) {
  const subtle = forceFallback ? null : getSubtle();
  if (subtle) {
    try {
      const cryptoKey = await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      return new Uint8Array(await subtle.sign('HMAC', cryptoKey, bytes));
    } catch {
      // Web Crypto beklenmedik şekilde başarısız olursa yedeğe düş.
    }
  }
  return hmacSha256Js(key, bytes);
}

/**
 * Link imzası: HMAC-SHA256(gömülü anahtar, bytes) ilk 6 bayt.
 * Test kancası: `{ forceFallback: true }` saf JS yolunu zorlar; sonuç Web Crypto ile aynı olmalıdır.
 * @param {Uint8Array} bytes @returns {Promise<Uint8Array>} 6 bayt
 */
export async function hmacTag(bytes, { forceFallback = false } = {}) {
  const data = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  const mac = await hmacSha256(HMAC_KEY, data, { forceFallback });
  return mac.slice(0, TAG_SIZE);
}

// --- Kodlama -----------------------------------------------------------------------

function isU32(x) {
  return Number.isInteger(x) && x >= 0 && x <= U32_MAX;
}

function isSeed(x) {
  return Array.isArray(x) && x.length === 2 && isU32(x[0]) && isU32(x[1]);
}

function intInRange(x, lo, hi) {
  return Number.isInteger(x) && x >= lo && x <= hi;
}

function writeU32(buf, ofs, v) {
  buf[ofs] = v >>> 24;
  buf[ofs + 1] = (v >>> 16) & 255;
  buf[ofs + 2] = (v >>> 8) & 255;
  buf[ofs + 3] = v & 255;
}

function readU32(buf, ofs) {
  return ((buf[ofs] << 24) | (buf[ofs + 1] << 16) | (buf[ofs + 2] << 8) | buf[ofs + 3]) >>> 0;
}

/** Kodlanamayan config için hata (programlama hatası / geçersiz kurulum; link hatası değil ama aynı tiple bildirilir). */
function encodeError(detail) {
  return new LinkError('format', `Bu oyun için link oluşturulamadı (${detail}).`);
}

/**
 * Config + oyuncu sırasını imzalı payload'a çevirir.
 * İsimler olduğu gibi kodlanır (1..12 izinli karakter); kodlanamayan config LinkError('format') fırlatır.
 * @returns {Promise<string>} dolgusuz base64url
 */
export async function encodePayload(config, me) {
  if (!config || typeof config !== 'object') throw encodeError('oyun tanımı yok');
  if (config.v !== FORMAT_VERSION) throw encodeError('biçim sürümü');
  if (!isU32(config.sid)) throw encodeError('oturum kimliği');
  if (!isU32(config.wordsVersion)) throw encodeError('kelime listesi sürümü');
  if (!isSeed(config.deckSeed)) throw encodeError('deste tohumu');
  if (!intInRange(config.deckCycle, 0, 255)) throw encodeError('deste karışımı');
  if (!intInRange(config.deckStart, 0, 0xffff)) throw encodeError('deste sırası');
  if (!isSeed(config.gameSeed)) throw encodeError('oyun tohumu');
  const names = config.names;
  if (!Array.isArray(names) || names.length < MIN_NAMES || names.length > MAX_NAMES) throw encodeError('oyuncu sayısı');
  const n = names.length;
  if (!intInRange(config.spyMode, 0, n - 1)) throw encodeError('casus sayısı');
  if (typeof config.showCategory !== 'boolean') throw encodeError('kategori ayarı');
  // showSpyCount alanı olmayan (1.1 öncesi) config için varsayılan: sabit modda açık, Random'da kapalı.
  const showSpyCount = config.showSpyCount === undefined ? config.spyMode > 0 : config.showSpyCount;
  if (typeof showSpyCount !== 'boolean') throw encodeError('casus sayısı gösterim ayarı');
  if (!intInRange(me, 0, n - 1)) throw encodeError('oyuncu sırası');

  let size = HEADER_SIZE;
  for (const name of names) {
    if (typeof name !== 'string' || name.length < 1 || name.length > NAME_MAX) throw encodeError('isim uzunluğu');
    size += 1 + name.length;
  }

  const body = new Uint8Array(size);
  body[0] = FORMAT_VERSION;
  writeU32(body, 1, config.sid);
  writeU32(body, 5, config.wordsVersion);
  writeU32(body, 9, config.deckSeed[0]);
  writeU32(body, 13, config.deckSeed[1]);
  body[17] = config.deckCycle;
  body[18] = config.deckStart >>> 8;
  body[19] = config.deckStart & 255;
  writeU32(body, 20, config.gameSeed[0]);
  writeU32(body, 24, config.gameSeed[1]);
  body[28] = config.spyMode | (config.showCategory ? 0x10 : 0) | (showSpyCount ? 0x20 : 0);
  body[29] = ((n - 1) << 4) | me;

  let ofs = HEADER_SIZE;
  for (const name of names) {
    body[ofs++] = name.length;
    for (let i = 0; i < name.length; i++) {
      const byte = latin5ByteOf(name[i]);
      if (byte < 0) throw encodeError('isimde izinsiz karakter');
      body[ofs++] = byte;
    }
  }

  const tag = await hmacTag(body);
  return bytesToBase64Url(concatBytes(body, tag));
}

/**
 * Payload'ı çözer ve imzasını doğrular. Tam link ya da içinde link geçen metin verilirse payload'ı kendisi ayıklar.
 * Denetim sırası: boş → 'empty'; base64url dışı karakter → 'format'; sürüm ≠ 1 → 'version';
 * çok kısa / isimler verinin sonunu aşıyor → 'truncated'; imza tutmuyor → 'signature';
 * alan aralıkları bozuk ya da artık bayt var → 'format'.
 * Tek istisna: sonuç 'truncated' olacakken sona '-' ya da '_' eklenince imza tutuyorsa link kabul edilir
 * (sohbet uygulamasının linkten düşürdüğü son karakter); tutmuyorsa hata yine 'truncated'tır.
 * @returns {Promise<{ config: object, me: number }>} Her hata LinkError'dır.
 */
export async function decodePayload(payload) {
  try {
    return await decodeChecked(payload);
  } catch (err) {
    if (err instanceof LinkError) throw err;
    throw new LinkError('format'); // beklenmeyen her şey de kullanıcıya anlaşılır bir hata olarak çıkar
  }
}

async function decodeChecked(payload) {
  if (typeof payload !== 'string') throw new LinkError('empty');
  let text = payload.trim();
  if (text === '') throw new LinkError('empty');
  if (!B64_ONLY.test(text)) {
    // Çağıran tüm linki / mesajı vermiş olabilir.
    const marked = findMarkedPayload(text);
    if (marked === null) throw new LinkError('format');
    text = marked;
  }

  try {
    return await decodeText(text);
  } catch (err) {
    if (!(err instanceof LinkError) || err.code !== 'truncated') throw err;
    // Bazı sohbet uygulamaları, ardından metin gelen bir URL'nin sonundaki '-' ya da '_' karakterini
    // linkin dışında bırakır. Tam bir karakter eksikse onu geri koyup dene; yalnızca imza tutarsa kabul et.
    for (const lost of TRAILING_CANDIDATES) {
      try {
        return await decodeText(text + lost);
      } catch {
        // tutmadı: sıradaki adayı dene
      }
    }
    throw err; // gerçekten eksik: ilk hatayı bildir
  }
}

/** URL sonunda linkleyicilerin düşürebildiği base64url karakterleri. */
const TRAILING_CANDIDATES = ['-', '_'];

/** Yalnızca base64url karakterlerinden oluşan metni çözer ve doğrular. */
async function decodeText(text) {
  const { bytes, canonical } = base64UrlToBytes(text);
  if (bytes.length < 1) throw new LinkError('truncated');
  if (bytes[0] !== FORMAT_VERSION) throw new LinkError('version');
  if (bytes.length < MIN_SIZE) throw new LinkError('truncated');

  // Yapı: isimler imzadan önce bitmeli.
  const bodyEnd = bytes.length - TAG_SIZE;
  const n = (bytes[29] >>> 4) + 1;
  const me = bytes[29] & 15;
  const nameSpans = [];
  let ofs = HEADER_SIZE;
  for (let i = 0; i < n; i++) {
    if (ofs >= bodyEnd) throw new LinkError('truncated');
    const len = bytes[ofs];
    const start = ofs + 1;
    if (start + len > bodyEnd) throw new LinkError('truncated');
    nameSpans.push([start, len]);
    ofs = start + len;
  }

  // İmza (sabit zamanlı olması gerekmez). Yapısı tam ama son karakterinin boş bitleri dolu olan metin
  // de değiştirilmiş sayılır (kesilmiş olsaydı yukarıda 'truncated' olarak yakalanırdı).
  if (!canonical) throw new LinkError('signature');
  const tag = await hmacTag(bytes.subarray(0, bodyEnd));
  for (let i = 0; i < TAG_SIZE; i++) {
    if (tag[i] !== bytes[bodyEnd + i]) throw new LinkError('signature');
  }

  // Alan aralıkları.
  if (ofs !== bodyEnd) throw new LinkError('format'); // artık bayt
  if (n < MIN_NAMES || n > MAX_NAMES) throw new LinkError('format');
  if (me >= n) throw new LinkError('format');
  const flags = bytes[28];
  if (flags & 0xc0) throw new LinkError('format'); // bit6-7 her zaman 0
  const spyMode = flags & 15;
  if (spyMode > n - 1) throw new LinkError('format');

  const names = [];
  for (const [start, len] of nameSpans) {
    if (len < 1 || len > NAME_MAX) throw new LinkError('format');
    let name = '';
    for (let i = 0; i < len; i++) {
      const ch = latin5CharOf(bytes[start + i]);
      if (ch === '') throw new LinkError('format');
      name += ch;
    }
    names.push(name);
  }

  return {
    config: {
      v: FORMAT_VERSION,
      sid: readU32(bytes, 1),
      wordsVersion: readU32(bytes, 5),
      deckSeed: [readU32(bytes, 9), readU32(bytes, 13)],
      deckCycle: bytes[17],
      deckStart: (bytes[18] << 8) | bytes[19],
      gameSeed: [readU32(bytes, 20), readU32(bytes, 24)],
      names,
      spyMode,
      showCategory: (flags & 0x10) !== 0,
      showSpyCount: (flags & 0x20) !== 0,
    },
    me,
  };
}

/** Kişiye özel tam link: `${baseUrl}#j=${payload}`. */
export async function encodeLink(config, me, baseUrl) {
  const payload = await encodePayload(config, me);
  return `${baseUrl}#j=${payload}`;
}

// --- Metinden payload ayıklama ---------------------------------------------------------

// `#j=<payload>`; bazı uygulamalar `#` ve `=` işaretlerini %23 / %3D olarak kodlar.
// Olası `?j=` / `&j=` biçimleri de kabul edilir.
const MARKED_PAYLOAD = /(?:[#?&]|%23|%3F|%26)j(?:=|%3D)([A-Za-z0-9_-]+)/i;

function findMarkedPayload(text) {
  const m = MARKED_PAYLOAD.exec(text);
  return m ? m[1] : null;
}

/**
 * Metinden payload'ı ayıklar. Kabul edilenler: tam URL; içinde URL geçen metin (WhatsApp mesajı:
 * "Bu link sadece sana özel… https://…#j=…"); `#` işareti %23 olarak kodlanmış URL; baştaki/sondaki
 * boşluk ve satır sonları; çıplak payload (isteğe bağlı `j=` / `#j=` önekiyle).
 * @returns {string | null} payload; bulunamazsa null. Geçerliliği decodePayload denetler.
 */
export function extractPayload(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const marked = findMarkedPayload(trimmed);
  if (marked !== null) return marked;
  const bare = trimmed.replace(/^j=/i, '');
  return B64_ONLY.test(bare) ? bare : null;
}

/**
 * Linklerin başına gelen adres: origin + pathname; pathname '/' ile bitiyorsa 'index.html' eklenir;
 * query ve hash atılır. Örn. https://kullanici.github.io/Spy_web/?x=1#j=… → https://kullanici.github.io/Spy_web/index.html
 */
export function baseUrlFor(loc = globalThis.location) {
  if (!loc) return '';
  let origin = loc.origin;
  if (!origin || origin === 'null') origin = `${loc.protocol ?? ''}//${loc.host ?? ''}`; // file:// vb.
  let path = loc.pathname || '/';
  if (path.endsWith('/')) path += 'index.html';
  return origin + path;
}
