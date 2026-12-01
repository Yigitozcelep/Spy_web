// Kelime listesine erişim ve liste sürümü (hash).
// Kelime sayısı sabit varsayılmaz; her şey WORDS.length üzerinden hesaplanır.

import { WORDS } from '../words.js';
import { categoryName } from '../categories.js';
import { FNV_OFFSET, fnvU16, fnvU32, hex8 } from './prng.js';

/** Listedeki kelime sayısı. */
export const WORD_COUNT = WORDS.length;

/**
 * Liste hash'i: FNV-1a 32 (yalnızca tamsayı aritmetiği).
 * Girdi sırası: kelime sayısı (u32); sonra her kayıt için id (u32), kelime uzunluğu (u16),
 * kelimenin UTF-16 kod birimleri (her biri u16), kategoriId (u32). Hepsi büyük uçlu.
 */
function computeWordsVersion() {
  let h = FNV_OFFSET;
  h = fnvU32(h, WORDS.length);
  for (let i = 0; i < WORDS.length; i++) {
    const entry = WORDS[i];
    const word = String(entry[1]);
    h = fnvU32(h, entry[0] >>> 0);
    h = fnvU16(h, word.length & 0xffff);
    for (let j = 0; j < word.length; j++) h = fnvU16(h, word.charCodeAt(j));
    h = fnvU32(h, entry[2] >>> 0);
  }
  return h >>> 0;
}

/** Kelime listesinin sürümü (uint32). Linke yazılır; telefondaki liste farklıysa "Uygulamayı güncelle". */
export const WORDS_VERSION = computeWordsVersion();

/**
 * WORDS dizisindeki 0 tabanlı sıraya göre kelime kaydı.
 * @returns {{ id: number, word: string, categoryId: number, category: string }}
 */
export function wordByIndex(i) {
  if (!Number.isInteger(i) || i < 0 || i >= WORD_COUNT) {
    throw new RangeError(`wordByIndex: geçersiz sıra ${i} (0..${WORD_COUNT - 1})`);
  }
  const entry = WORDS[i];
  return { id: entry[0], word: entry[1], categoryId: entry[2], category: categoryName(entry[2]) };
}

/** Liste sürümü, 8 haneli hex olarak (ayarlar ekranındaki sürüm bilgisi için). */
export function wordsVersionHex() {
  return hex8(WORDS_VERSION);
}
