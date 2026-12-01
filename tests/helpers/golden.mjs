// Altın (golden) değerler: algoritma yanlışlıkla değişirse yakalamak için sabitlenmiş hash'ler.
// Aynı sabitler E2E "motorlar arası determinizm" testinde (Node = Chromium/V8 = WebKit/JavaScriptCore) de kullanılır.
//
// TASARIM NOTU
// `roundsHash(config, count)` her turun (wordIndex, spies, firstAsker) üçlüsünü kapsar. wordIndex deste sırasından
// gelir ve deste `deckOrder(deckSeed, cycle, WORD_COUNT)` ile kurulduğu için KELİME SAYISINA bağlıdır: listeye bir
// kelime eklenince (ki bu serbest: "sadece sona ekleme") roundsHash değişir. Bu yüzden roundsHash sabitlenmez:
//   - Node ↔ tarayıcı karşılaştırmasında beklenen roundsHash test anında Node'da hesaplanır ve tarayıcıdakiyle
//     karşılaştırılır (aynı app/ dosyaları, dolayısıyla aynı WORD_COUNT).
// Sabitlenenler kelime sayısından BAĞIMSIZ iki parçadır:
//   1. GOLDEN.seedHash*  : sadece oyun tohumundan türeyen kısım — (spyCount, spies, firstAsker), tur 0..rounds-1.
//                          Random mod (ağırlıklı casus sayısı çekilişi) ve sabit mod ayrı ayrı sabitlenir.
//   2. GOLDEN.deckHashes : `deckOrder(seed, cycle, wordCount)` için AÇIKÇA verilen sabit wordCount değerleriyle
//                          (97 ve 1000) permütasyon hash'i — WORD_COUNT'a bakmaz.
// Aşağıdaki hash fonksiyonları kendi kendine yeten (kapanışsız) fonksiyonlardır; E2E'de
// `page.evaluate` içine `fn.toString()` ile gönderilip tarayıcıda da birebir aynı şekilde çalıştırılabilir.
//
// Bu değerler DEĞİŞİRSE: daha önce dağıtılmış linkler farklı roller üretir demektir (uyumsuzluk). Bilerek
// yapılmadıysa hata uygulamadadır (prng.js / game.js); testi "düzeltme".

/** Sabit, literal oyun tanımı (Random mod, 7 oyuncu). wordsVersion burada önemsizdir (tur üretimine girmez). */
export const GOLDEN_CONFIG = Object.freeze({
  v: 1,
  sid: 0x5eed1234,
  wordsVersion: 0,
  deckSeed: Object.freeze([0x243f6a88, 0x85a308d3]),
  deckCycle: 3,
  deckStart: 7,
  gameSeed: Object.freeze([0x13198a2e, 0x03707344]),
  names: Object.freeze(['Çağrı', 'Işıl', 'Gülşen', 'İsmail', 'Ahmet', 'Zeynep', 'Ömer']),
  spyMode: 0,
  showCategory: true,
});

/** Aynı oyunun sabit 3 casuslu hali. */
export const GOLDEN_CONFIG_FIXED = Object.freeze({ ...GOLDEN_CONFIG, spyMode: 3 });

export const GOLDEN = Object.freeze({
  rounds: 2000,
  /** gameSeedHash(computeRound, GOLDEN_CONFIG, 2000) */
  seedHashRandom: '6e2402ca',
  /** gameSeedHash(computeRound, GOLDEN_CONFIG_FIXED, 2000) */
  seedHashFixed: '7f219d10',
  /** deckOrderHash(deckOrder, GOLDEN_CONFIG.deckSeed, cycle, wordCount) */
  deckHashes: Object.freeze([
    Object.freeze({ cycle: 0, wordCount: 97, hash: '7371ab65' }),
    Object.freeze({ cycle: 0, wordCount: 1000, hash: '9ef9b649' }),
    Object.freeze({ cycle: 1, wordCount: 1000, hash: '2ed8bdbd' }),
    Object.freeze({ cycle: 255, wordCount: 1000, hash: 'c7b8e4bd' }),
  ]),
  /** Okunabilir küçük örnekler (hata ayıklarken hash'ten daha anlaşılır): tur 0..4 → "casuslar/ilkSoran". */
  firstRoundsRandom: Object.freeze(['4+5+6/5', '0+2/2', '2+5/0', '0+6/4', '0/3']),
  firstRoundsFixed: Object.freeze(['2+5+6/1', '1+3+4/5', '0+2+6/0', '2+5+6/5', '1+3+6/5']),
  /** deckOrder(GOLDEN_CONFIG.deckSeed, 0, 10) */
  deckOrder10: Object.freeze([2, 8, 4, 6, 9, 5, 7, 0, 1, 3]),
});

/**
 * Oyun tohumundan türeyen kısmın FNV-1a 32 hash'i (kelime sayısından bağımsız).
 * Kendi kendine yeter: dış değişken kullanmaz (tarayıcıya metin olarak gönderilebilir).
 */
export function gameSeedHash(computeRound, config, count) {
  let h = 0x811c9dc5;
  const mix = (v) => {
    h ^= v & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (let r = 0; r < count; r++) {
    const info = computeRound(config, r);
    mix(info.spyCount);
    for (let i = 0; i < info.spies.length; i++) mix(info.spies[i]);
    mix(0xff);
    mix(info.firstAsker);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** deckOrder(seed, cycle, wordCount) permütasyonunun FNV-1a 32 hash'i (eleman başına 2 bayt). Kendi kendine yeter. */
export function deckOrderHash(deckOrder, seed, cycle, wordCount) {
  let h = 0x811c9dc5;
  const mix = (v) => {
    h ^= v & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  const order = deckOrder(seed, cycle, wordCount);
  for (let i = 0; i < wordCount; i++) {
    mix(order[i] >>> 8);
    mix(order[i]);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
