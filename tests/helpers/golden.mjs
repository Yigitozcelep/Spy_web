// Altın (golden) değerler: algoritma yanlışlıkla değişirse yakalamak için sabitlenmiş hash'ler.
// Aynı sabitler E2E "motorlar arası determinizm" testinde (Node = Chromium/V8 = WebKit/JavaScriptCore) de kullanılır.
//
// TASARIM NOTU
// `roundsHash(config, count)` her turun (wordIndex, spies, firstAsker) üçlüsünü kapsar. wordIndex deste sırasından
// gelir ve deste `deckOrder(deckSeed, cycle, WORD_COUNT)` ile kurulduğu için KELİME SAYISINA bağlıdır: listeye bir
// kelime eklenince (ki bu serbest: "sadece sona ekleme") roundsHash değişir. Bu yüzden roundsHash sabitlenmez:
//   - Node ↔ tarayıcı karşılaştırmasında beklenen roundsHash test anında Node'da hesaplanır ve tarayıcıdakiyle
//     karşılaştırılır (aynı app/ dosyaları, dolayısıyla aynı WORD_COUNT).
// Sabitlenenler kelime sayısından BAĞIMSIZ üç parçadır:
//   1. GOLDEN.spyHash*   : tur RNG'sinden türeyen kısım — (spyCount, spies), tur 0..rounds-1.
//                          Random mod (ağırlıklı casus sayısı çekilişi) ve sabit mod ayrı ayrı sabitlenir.
//   2. GOLDEN.askerHash* : "ilk soran" dizisi, tur 0..rounds-1 (sürüm 1.1 şeması, bkz. CONTRACT §14.1).
//   3. GOLDEN.deckHashes : `deckOrder(seed, cycle, wordCount)` için AÇIKÇA verilen sabit wordCount değerleriyle
//                          (97 ve 1000) permütasyon hash'i — WORD_COUNT'a bakmaz.
//
// SÜRÜM 1.1 NOTU (neden iki ayrı sabit?)
// 1.0'da ilk soran tur RNG'sinden, casuslardan SONRA çekiliyordu ve tek bir birleşik hash sabitlenmişti
// (Random: 6e2402ca, sabit: 7f219d10). 1.1'de ilk soran tur RNG'sinden çıkarıldı (ardışık turlarda aynı kişi
// olmasın diye ayrı bir blok-permütasyon şemasına taşındı). Tur RNG'sinin çekiliş sırası artık yalnızca
// "casus sayısı, casuslar"dır ve bu kısım DEĞİŞMEMELİDİR. Bu yüzden:
//   - spyHash* değerleri 1.0 modülüyle (birleşik hash'i yukarıdaki eski sabitleri veren modülle) hesaplanıp
//     sabitlendi: 1.1 modülü aynı casusları üretmek zorunda.
//   - askerHash* değerleri 1.1 şeması için yeni sabitlerdir.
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
  showSpyCount: false,
});

/** Aynı oyunun sabit 3 casuslu hali. */
export const GOLDEN_CONFIG_FIXED = Object.freeze({ ...GOLDEN_CONFIG, spyMode: 3, showSpyCount: true });

export const GOLDEN = Object.freeze({
  rounds: 2000,
  /** spyPartHash(computeRound, GOLDEN_CONFIG, 2000) — 1.0 modülüyle hesaplandı, 1.1'de değişmemeli. */
  spyHashRandom: '59f3a9aa',
  /** spyPartHash(computeRound, GOLDEN_CONFIG_FIXED, 2000) — 1.0 modülüyle hesaplandı, 1.1'de değişmemeli. */
  spyHashFixed: '5d957e14',
  /** askerHash(computeRound, GOLDEN_CONFIG, 2000) — 1.1 şeması. İlk soran casus ayarından bağımsızdır: iki config aynı değeri verir. */
  askerHash: '07dc9d23',
  /** deckOrderHash(deckOrder, GOLDEN_CONFIG.deckSeed, cycle, wordCount) */
  deckHashes: Object.freeze([
    Object.freeze({ cycle: 0, wordCount: 97, hash: '7371ab65' }),
    Object.freeze({ cycle: 0, wordCount: 1000, hash: '9ef9b649' }),
    Object.freeze({ cycle: 1, wordCount: 1000, hash: '2ed8bdbd' }),
    Object.freeze({ cycle: 255, wordCount: 1000, hash: 'c7b8e4bd' }),
  ]),
  /** Okunabilir küçük örnekler (hata ayıklarken hash'ten daha anlaşılır): tur 0..4 casusları (1.0 ile aynı). */
  firstSpiesRandom: Object.freeze(['4+5+6', '0+2', '2+5', '0+6', '0']),
  firstSpiesFixed: Object.freeze(['2+5+6', '1+3+4', '0+2+6', '2+5+6', '1+3+6']),
  /** computeRound(GOLDEN_CONFIG, 0..13).firstAsker — iki tam blok (7 oyuncu), 1.1 şeması. */
  firstAskers: Object.freeze([6, 5, 3, 0, 1, 4, 2, 0, 2, 3, 6, 4, 5, 1]),
  /** deckOrder(GOLDEN_CONFIG.deckSeed, 0, 10) */
  deckOrder10: Object.freeze([2, 8, 4, 6, 9, 5, 7, 0, 1, 3]),
});

/**
 * Tur RNG'sinden türeyen kısmın (casus sayısı + casuslar) FNV-1a 32 hash'i (kelime sayısından bağımsız).
 * Kendi kendine yeter: dış değişken kullanmaz (tarayıcıya metin olarak gönderilebilir).
 */
export function spyPartHash(computeRound, config, count) {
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
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** "İlk soran" dizisinin FNV-1a 32 hash'i (kelime sayısından bağımsız). Kendi kendine yeter. */
export function askerHash(computeRound, config, count) {
  let h = 0x811c9dc5;
  for (let r = 0; r < count; r++) {
    h ^= computeRound(config, r).firstAsker & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * CONTRACT §14.1'deki "ilk soran" şemasının testler için bağımsız uygulaması.
 * prng: { makeRng, shuffleInPlace, ASKER_TAG } (uygulamanın prng.js modülü; şemanın kendisi burada yeniden yazılır).
 *   blok k = floor(r / n), sıra j = r % n
 *   raw(k)  = shuffleInPlace([0..n-1], makeRng(gameSeed[0], gameSeed[1], k, ASKER_TAG))
 *   perm(k) = raw(k); k > 0 ve raw(k)[0] === raw(k-1)[n-1] ise 0. ve 1. öğeler yer değiştirir
 *   firstAsker(r) = perm(k)[j]
 */
export function referenceFirstAsker(prng, config, r) {
  const n = config.names.length;
  const j = r % n;
  const k = (r - j) / n;
  const raw = (block) => {
    const seats = [];
    for (let i = 0; i < n; i++) seats.push(i);
    return prng.shuffleInPlace(seats, prng.makeRng(config.gameSeed[0], config.gameSeed[1], block, prng.ASKER_TAG));
  };
  const perm = raw(k);
  if (k > 0 && perm[0] === raw(k - 1)[n - 1]) {
    const t = perm[0];
    perm[0] = perm[1];
    perm[1] = t;
  }
  return perm[j];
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
