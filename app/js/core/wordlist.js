// Kelime listesine erişim ve liste sürümü (hash; kelimeler + kategori adları).
// Kelime sayısı sabit varsayılmaz; her şey WORDS.length üzerinden hesaplanır.

import { WORDS } from '../words.js';
import { CATEGORIES, categoryName } from '../categories.js';
import { FNV_OFFSET, fnvU16, fnvU32, hex8 } from './prng.js';

/** Listedeki kelime sayısı. */
export const WORD_COUNT = WORDS.length;

/** Hash'e bir metni ekler: uzunluk (u16) + UTF-16 kod birimleri (her biri u16). */
function fnvText(h, text) {
  h = fnvU16(h, text.length & 0xffff);
  for (let i = 0; i < text.length; i++) h = fnvU16(h, text.charCodeAt(i));
  return h;
}

/**
 * Liste hash'i: FNV-1a 32 (yalnızca tamsayı aritmetiği). Hepsi büyük uçlu.
 * Girdi sırası:
 *   1. kelime sayısı (u32); sonra her kayıt için id (u32), kelime (uzunluk u16 + UTF-16 kod birimleri), kategoriId (u32);
 *   2. kategori sayısı (u32); sonra CATEGORIES sırasıyla her kategori için id (u32), ad (uzunluk u16 + UTF-16 kod birimleri).
 * Kategori adları da dahildir: casusa ipucu olarak gösterildikleri için, adı değişen bir kategori
 * eski sürümdeki telefonlarda "Uygulamayı güncelle" uyarısı çıkarmalıdır.
 */
function computeWordsVersion() {
  let h = FNV_OFFSET;
  h = fnvU32(h, WORDS.length);
  for (let i = 0; i < WORDS.length; i++) {
    const entry = WORDS[i];
    h = fnvU32(h, entry[0] >>> 0);
    h = fnvText(h, String(entry[1]));
    h = fnvU32(h, entry[2] >>> 0);
  }
  h = fnvU32(h, CATEGORIES.length);
  for (let i = 0; i < CATEGORIES.length; i++) {
    h = fnvU32(h, CATEGORIES[i].id >>> 0);
    h = fnvText(h, String(CATEGORIES[i].name));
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
