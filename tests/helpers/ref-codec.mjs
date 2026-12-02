// Link ikili biçiminin (CONTRACT §7, v1) testler için bağımsız referans kodlayıcısı.
// Uygulamanın codec.js dosyasından bilerek bağımsızdır; yalnızca imza için codec.hmacTag kancası kullanılır.

import { bytesToB64url } from './b64url.mjs';

export const HEADER_SIZE = 30;
export const TAG_SIZE = 6;
export const OFS = Object.freeze({
  version: 0, sid: 1, wordsVersion: 5, deckSeed: 9, deckCycle: 17, deckStart: 18, gameSeed: 20, flags: 28, nMe: 29, names: 30,
});

const LATIN5 = new Map([[0x11e, 0xd0], [0x130, 0xdd], [0x15e, 0xde], [0x11f, 0xf0], [0x131, 0xfd], [0x15f, 0xfe]]);

/** İsmin ISO-8859-9 baytları (izinli olmayan karakterde hata). */
export function latin5Bytes(name) {
  const out = [];
  for (const ch of name) {
    const cp = ch.codePointAt(0);
    if (LATIN5.has(cp)) out.push(LATIN5.get(cp));
    else if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa1 && cp <= 0xff && ![0xd0, 0xdd, 0xde, 0xf0, 0xfd, 0xfe].includes(cp))) out.push(cp);
    else throw new Error(`latin5Bytes: izinsiz karakter U+${cp.toString(16)}`);
  }
  return out;
}

const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];

/**
 * İmzasız gövde baytları. `raw` ile alanlar bilerek bozulabilir:
 *   raw.version, raw.flags, raw.nMe  → ilgili baytı doğrudan yazar
 *   raw.nameBlobs: number[][]        → her isim için (uzunluk baytı dahil) ham baytlar
 *   raw.extra: number[]              → isimlerden sonra eklenecek artık baytlar
 */
export function refBody(config, me, raw = {}) {
  const n = config.names.length;
  const bytes = [
    raw.version ?? 1,
    ...u32(config.sid),
    ...u32(config.wordsVersion),
    ...u32(config.deckSeed[0]),
    ...u32(config.deckSeed[1]),
    config.deckCycle & 255,
    (config.deckStart >>> 8) & 255,
    config.deckStart & 255,
    ...u32(config.gameSeed[0]),
    ...u32(config.gameSeed[1]),
    // bayraklar: bit0-3 spyMode, bit4 showCategory, bit5 showSpyCount (v1.1), bit6-7 = 0
    raw.flags ?? ((config.spyMode & 15) | (config.showCategory ? 0x10 : 0) | (config.showSpyCount ? 0x20 : 0)),
    raw.nMe ?? (((n - 1) << 4) | (me & 15)),
  ];
  const blobs = raw.nameBlobs ?? config.names.map((name) => {
    const b = latin5Bytes(name);
    return [b.length, ...b];
  });
  for (const blob of blobs) bytes.push(...blob);
  if (raw.extra) bytes.push(...raw.extra);
  return Uint8Array.from(bytes);
}

/** Gövdeyi uygulamanın imza kancasıyla imzalayıp payload metni üretir. */
export async function signBody(body, hmacTag) {
  const tag = await hmacTag(body);
  const out = new Uint8Array(body.length + tag.length);
  out.set(body, 0);
  out.set(tag, body.length);
  return bytesToB64url(out);
}

/** İsim içeriği (uzunluk baytı olmayan) ofsetleri ve uzunluk baytı ofsetleri. */
export function nameOffsets(config) {
  const lengthOffsets = [];
  const contentOffsets = [];
  let ofs = HEADER_SIZE;
  for (const name of config.names) {
    lengthOffsets.push(ofs);
    for (let i = 1; i <= name.length; i++) contentOffsets.push(ofs + i);
    ofs += 1 + name.length;
  }
  return { lengthOffsets, contentOffsets, bodyEnd: ofs };
}
