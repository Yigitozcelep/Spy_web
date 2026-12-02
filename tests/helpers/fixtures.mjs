// Testlerde ortak kullanılan sabitler ve küçük yardımcılar.

import assert from 'node:assert/strict';
import { WORDS_VERSION } from '../../app/js/core/wordlist.js';

export const BASE_URL = 'https://yigitozcelep.github.io/Spy_web/index.html';
export const SHARE_TEXT = 'Bu link sadece sana özel, kimseyle paylaşma.';
export const TURKISH_NAMES = ['Çağrı', 'Işıl', 'Gülşen', 'İsmail'];
export const STORAGE_KEY = 'spy.v1';

/** 12 oyuncu × 12 karakter, Türkçe harfli, foldKey ile benzersiz: en büyük link. */
export const MAX_NAMES = Array.from({ length: 12 }, (_, i) => `Şükrüİğıçö${String(i + 1).padStart(2, '0')}`);

/** Sabit, geçerli bir GameConfig (wordsVersion güncel listeye ait). */
export function baseConfig(overrides = {}) {
  return {
    v: 1,
    sid: 0x9e3779b9,
    wordsVersion: WORDS_VERSION,
    deckSeed: [0x12345678, 0x9abcdef0],
    deckCycle: 0,
    deckStart: 0,
    gameSeed: [0x0badf00d, 0xcafebabe],
    names: ['Çağrı', 'Işıl', 'Gülşen', 'İsmail', 'Ahmet'],
    spyMode: 1,
    showCategory: true,
    // Sözleşme varsayılanı (§14.2): verilmezse sabit modda açık, Random modda kapalı.
    showSpyCount: (overrides.spyMode ?? 1) > 0,
    ...overrides,
  };
}

export function namesOf(n) {
  const pool = ['Ahmet', 'Ayşe', 'Çağrı', 'Işıl', 'Gülşen', 'İsmail', 'Ömer', 'Şule', 'Ümit', 'Zeynep', 'Barış', 'Defne'];
  return pool.slice(0, n);
}

export function maxConfig(overrides = {}) {
  return baseConfig({
    sid: 0xffffffff,
    deckSeed: [0xffffffff, 0xfffffffe],
    deckCycle: 255,
    gameSeed: [0xfedcba98, 0xffffffff],
    names: MAX_NAMES,
    spyMode: 11,
    showCategory: true,
    showSpyCount: true,
    ...overrides,
  });
}

export function isU32(x) {
  return Number.isInteger(x) && x >= 0 && x <= 0xffffffff;
}

/** fn() çağrısının (senkron ya da asenkron) fırlattığı hatayı döndürür; fırlatmazsa test başarısız olur. */
export async function captureError(fn, what = 'çağrı') {
  try {
    await fn();
  } catch (err) {
    return err;
  }
  assert.fail(`${what}: hata bekleniyordu ama fırlatılmadı`);
}

/** Fırlatırsa hatayı, fırlatmazsa undefined döndürür (throw / no-op belirsizliğinde kullanılır). */
export function tryCall(fn) {
  try {
    fn();
    return undefined;
  } catch (err) {
    return err;
  }
}

/** JSON gidiş-dönüşü ile derin kopya. */
export function clone(x) {
  return JSON.parse(JSON.stringify(x));
}
