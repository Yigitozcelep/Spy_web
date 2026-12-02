// Oyun mantığı: deste sırası, tur hesabı (kelime, casuslar, ilk soran), roller, puanlar, kurulum denetimi.
//
// DETERMİNİZM: Tur üretimi (deckOrder, computeRound, roleFor, roundsHash) yalnızca tamsayı aritmetiği
// kullanır: Math.imul / >>> 0 / | 0 / uint32 üzerinde % / 2^53 altında tamsayı toplama-çarpma.
// Math.random, Math.pow, **, ondalıklı bölme/karşılaştırma, Date, Intl, localeCompare ve
// karşılaştırıcısız sort üretim kodunda YOKTUR. Her tur yalnızca (config, r) çiftinden hesaplanır;
// telefonlar birbiriyle konuşmadan aynı sonucu bulur.

import {
  makeRng,
  boundedInt,
  shuffleInPlace,
  randomU32,
  randomSeed64,
  DECK_TAG,
  ROUND_TAG,
  ASKER_TAG,
  FNV_OFFSET,
  fnvByte,
  fnvU32,
  hex8,
} from './prng.js';
import { WORD_COUNT, WORDS_VERSION, wordByIndex } from './wordlist.js';
import { sanitizeName, foldKey, trLower } from './tr.js';

export { DECK_TAG, ROUND_TAG, ASKER_TAG };

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 12;

/** Random modda P(k casus) ∝ (num/den)^(k-1). Oran SADECE buradan gelir. */
export const SPY_RATIO = { num: 2, den: 5 };

const U32_MAX = 0xffffffff;

function isU32(x) {
  return Number.isInteger(x) && x >= 0 && x <= U32_MAX;
}

// --- Casus sayısı ağırlıkları -------------------------------------------------

/** n oyuncu için ağırlık tablosu (önbellekli): { weights, total }. */
const weightCache = new Map();

function buildSpyWeights(n) {
  const { num, den } = SPY_RATIO;
  const weights = [];
  for (let k = 1; k <= n - 1; k++) {
    let w = 1;
    for (let i = 0; i < k - 1; i++) w *= num; // num^(k-1)
    for (let i = 0; i < n - 1 - k; i++) w *= den; // den^(n-1-k)
    if (!Number.isSafeInteger(w)) throw new RangeError('spyWeights: ağırlık tamsayı sınırını aşıyor');
    weights.push(w);
  }
  let total = 0;
  for (let i = 0; i < weights.length; i++) total += weights[i];
  if (!Number.isSafeInteger(total)) throw new RangeError('spyWeights: toplam tamsayı sınırını aşıyor');
  return { weights, total };
}

function spyWeightTable(n) {
  let table = weightCache.get(n);
  if (!table) {
    table = buildSpyWeights(n);
    weightCache.set(n, table);
  }
  return table;
}

/**
 * Random modda casus sayısı ağırlıkları: dönen dizinin [k-1]. öğesi k casusun ağırlığıdır (k = 1..n-1).
 * w_k = num^(k-1) · den^(n-1-k) — tamsayı çarpımıyla. 6 oyuncuda [625, 250, 100, 40, 16]
 * (≈ %61 / %24 / %10 / %4 / %1,5).
 */
export function spyWeights(n) {
  if (!Number.isInteger(n) || n < 2) return [];
  return spyWeightTable(n).weights.slice();
}

// --- Deste -------------------------------------------------------------------

const DECK_CACHE_MAX = 8;
const deckCache = new Map(); // anahtar -> sıra dizisi (dışarıya asla verilmez; kopyası verilir)
let lastDeck = null; // en son kullanılan karışım (her turda Map'e bakmamak için)

function cachedDeckOrder(hi, lo, cycle, count) {
  const hit = lastDeck;
  if (hit && hit.hi === hi && hit.lo === lo && hit.cycle === cycle && hit.count === count) return hit.order;

  const key = `${hi}:${lo}:${cycle}:${count}`;
  let order = deckCache.get(key);
  if (!order) {
    order = new Array(count);
    for (let i = 0; i < count; i++) order[i] = i;
    shuffleInPlace(order, makeRng(hi, lo, cycle, DECK_TAG));
    if (deckCache.size >= DECK_CACHE_MAX) deckCache.delete(deckCache.keys().next().value);
    deckCache.set(key, order);
  }
  lastDeck = { hi, lo, cycle, count, order };
  return order;
}

/**
 * Destenin `cycle`. karışımı: 0..wordCount-1 sayılarının bir permütasyonu (kelime sıraları).
 * Aynı (deckSeed, cycle, wordCount) her cihazda aynı diziyi verir. Dönen dizi kopyadır.
 */
export function deckOrder(deckSeed, cycle, wordCount = WORD_COUNT) {
  if (!Array.isArray(deckSeed) || deckSeed.length !== 2) throw new TypeError('deckOrder: deckSeed [hi, lo] olmalı');
  if (!Number.isInteger(wordCount) || wordCount < 0) throw new RangeError('deckOrder: geçersiz kelime sayısı');
  return cachedDeckOrder(deckSeed[0] >>> 0, deckSeed[1] >>> 0, cycle >>> 0, wordCount).slice();
}

// --- Tur hesabı --------------------------------------------------------------

function compareInt(a, b) {
  return a - b;
}

function checkRound(r) {
  if (!Number.isInteger(r) || r < 0) throw new RangeError(`Geçersiz tur numarası: ${r}`);
}

// --- İlk soran ----------------------------------------------------------------
// Turlar n'lik bloklara ayrılır (n = oyuncu sayısı). Her blok, oyuncu sıralarının bir permütasyonudur:
// blokta herkes tam bir kez ilk sorar. Bir bloğun ilk kişisi önceki bloğun son kişisiyle aynı çıkarsa
// bloğun ilk iki öğesi yer değiştirir; böylece ardışık iki turda ilk soran hiçbir zaman aynı olmaz.
// (n ≥ 3 iken son öğe bu değişimden etkilenmez; önceki bloğun son kişisi doğrudan karışımından okunur,
// özyineleme gerekmez.)

/** k. bloğun ham karışımı: Fisher–Yates([0..n-1], makeRng(hi, lo, k, ASKER_TAG)). */
function askerRaw(hi, lo, n, k) {
  const seats = new Array(n);
  for (let i = 0; i < n; i++) seats[i] = i;
  return shuffleInPlace(seats, makeRng(hi, lo, k, ASKER_TAG));
}

let lastAskerBlock = null; // en son hesaplanan blok (aynı bloğun turlarında yeniden karıştırmamak için)

/** k. bloğun ilk soran sırası (blok sınırı düzeltmesi uygulanmış). Dönen dizi değiştirilmemelidir. */
function askerPerm(hi, lo, n, k) {
  const hit = lastAskerBlock;
  if (hit && hit.hi === hi && hit.lo === lo && hit.n === n && hit.k === k) return hit.perm;

  const perm = askerRaw(hi, lo, n, k);
  if (k > 0 && perm[0] === askerRaw(hi, lo, n, k - 1)[n - 1]) {
    const tmp = perm[0];
    perm[0] = perm[1];
    perm[1] = tmp;
  }
  lastAskerBlock = { hi, lo, n, k, perm };
  return perm;
}

/**
 * r. turun (0 tabanlı) tüm bilgisi.
 * Tur RNG'sinin çekiliş sırası sabittir: (1) casus sayısı (yalnızca Random modda), (2) casuslar.
 * İlk soran tur RNG'sinden çekilmez; blok permütasyonundan gelir (bkz. yukarısı).
 * @returns RoundInfo { r, wordIndex, wordId, word, categoryId, category, spyCount, spies, firstAsker }
 */
export function computeRound(config, r) {
  checkRound(r);
  const n = config.names.length;
  if (n < 2) throw new RangeError('computeRound: en az 2 oyuncu gerekli');
  if (WORD_COUNT < 1) throw new RangeError('computeRound: kelime listesi boş');

  // Kelime: mutlak deste sırası P; karışım dolunca sıradaki karışıma (cycle) geçilir.
  const P = config.deckStart + r;
  const idx = P % WORD_COUNT;
  const wraps = (P - idx) / WORD_COUNT; // tam bölünür: tamsayı
  const cycle = (config.deckCycle + wraps) & 255;
  const wordIndex = cachedDeckOrder(config.deckSeed[0] >>> 0, config.deckSeed[1] >>> 0, cycle, WORD_COUNT)[idx];
  const w = wordByIndex(wordIndex);

  const rng = makeRng(config.gameSeed[0], config.gameSeed[1], r, ROUND_TAG);

  // (1) Casus sayısı
  let spyCount;
  if (config.spyMode === 0) {
    const { weights, total } = spyWeightTable(n);
    let x = boundedInt(rng, total);
    spyCount = 1;
    while (x >= weights[spyCount - 1]) {
      x -= weights[spyCount - 1];
      spyCount++;
    }
  } else {
    spyCount = config.spyMode;
    if (!Number.isInteger(spyCount) || spyCount < 1 || spyCount > n - 1) {
      throw new RangeError(`computeRound: geçersiz casus sayısı ${spyCount}`);
    }
  }

  // (2) Casuslar: oyuncu sıralarını karıştır, ilk spyCount tanesini al, artan sıraya diz.
  const seats = new Array(n);
  for (let i = 0; i < n; i++) seats[i] = i;
  shuffleInPlace(seats, rng);
  const spies = seats.slice(0, spyCount).sort(compareInt);

  // İlk soruyu soran: blok k = floor(r / n), blok içi sıra j = r % n.
  const j = r % n;
  const k = (r - j) / n; // tam bölünür: tamsayı
  const firstAsker = askerPerm(config.gameSeed[0] >>> 0, config.gameSeed[1] >>> 0, n, k)[j];

  return {
    r,
    wordIndex,
    wordId: w.id,
    word: w.word,
    categoryId: w.categoryId,
    category: w.category,
    spyCount,
    spies,
    firstAsker,
  };
}

/**
 * "Casus sayısı gösterilsin" ayarı. Alan yoksa (1.1 öncesi kayıt/nesne) eski davranış geçerlidir:
 * sabit modda açık, Random modda kapalı.
 */
function resolveShowSpyCount(config) {
  return typeof config.showSpyCount === 'boolean' ? config.showSpyCount : config.spyMode > 0;
}

/**
 * `me` sırasındaki oyuncunun r. turda gördüğü.
 * Casus kelimeyi görmez; kategoriyi yalnızca showCategory açıksa görür. Casuslar birbirini bilmez.
 * spyCountShown: showSpyCount açıksa o turun gerçek casus sayısı (sabit ve Random modda), kapalıysa null.
 * @returns RoleView { isSpy, word, category, spyCountShown, firstAsker, firstAskerName }
 */
export function roleFor(config, r, me) {
  const n = config.names.length;
  if (!Number.isInteger(me) || me < 0 || me >= n) throw new RangeError(`Geçersiz oyuncu sırası: ${me}`);
  const round = computeRound(config, r);
  const isSpy = round.spies.includes(me);
  return {
    isSpy,
    word: isSpy ? null : round.word,
    category: isSpy ? (config.showCategory ? round.category : null) : round.category,
    spyCountShown: resolveShowSpyCount(config) ? round.spyCount : null,
    firstAsker: round.firstAsker,
    firstAskerName: config.names[round.firstAsker],
  };
}

/**
 * İlk `count` turun (wordIndex, casuslar, ilk soran) FNV-1a 32 hash'i, 8 haneli hex.
 * Aynı config her motorda aynı değeri vermelidir (determinizm testi).
 * Tur başına girdi: wordIndex (u32), casus sayısı (1 bayt), casus sıraları (1'er bayt), ilk soran (1 bayt).
 */
export function roundsHash(config, count) {
  if (!Number.isInteger(count) || count < 0) throw new RangeError(`Geçersiz tur sayısı: ${count}`);
  let h = FNV_OFFSET;
  for (let r = 0; r < count; r++) {
    const round = computeRound(config, r);
    h = fnvU32(h, round.wordIndex);
    h = fnvByte(h, round.spies.length);
    for (let i = 0; i < round.spies.length; i++) h = fnvByte(h, round.spies[i]);
    h = fnvByte(h, round.firstAsker);
  }
  return hex8(h);
}

// --- Puanlar -----------------------------------------------------------------

/**
 * Skor tablosu. results: { tur: 'W' | 'L' | 'P' }.
 * 'W' (casus kazandı): o turun her casusu +1 puan. 'L': puan yok ama casusluk turu sayılır. 'P': hiçbir şeye sayılmaz.
 * Sıra: puan azalan, eşitlikte casusluk turu artan, sonra oyuncu sırası artan.
 * rank: 1'den başlar; eşit puanlılar aynı rank'i alır, sonraki rank atlar (1, 1, 3 …).
 * winner: en yüksek puanlı herkes (en yüksek puan 0 ise kazanan yok).
 * @returns ScoreRow[] { index, name, points, spyRounds, wins, rank, winner }
 */
export function computeScores(config, results) {
  const rows = config.names.map((name, index) => ({
    index,
    name,
    points: 0,
    spyRounds: 0,
    wins: 0,
    rank: 0,
    winner: false,
  }));

  for (const key of Object.keys(results || {})) {
    const r = Number(key);
    const code = results[key];
    if (!Number.isInteger(r) || r < 0 || String(r) !== key) continue;
    if (code !== 'W' && code !== 'L') continue; // 'P' ve tanınmayan değerler sayılmaz
    const { spies } = computeRound(config, r);
    for (const s of spies) {
      rows[s].spyRounds += 1;
      if (code === 'W') {
        rows[s].points += 1;
        rows[s].wins += 1;
      }
    }
  }

  rows.sort((a, b) => b.points - a.points || a.spyRounds - b.spyRounds || a.index - b.index);

  const top = rows.length > 0 ? rows[0].points : 0;
  for (let i = 0; i < rows.length; i++) {
    rows[i].rank = i > 0 && rows[i].points === rows[i - 1].points ? rows[i - 1].rank : i + 1;
    rows[i].winner = top > 0 && rows[i].points === top;
  }
  return rows;
}

// --- Kurulum -----------------------------------------------------------------

/**
 * Yeni oyun tanımı üretir. Oturum kimliği (sid) ve oyun tohumu crypto'dan gelir; deste bilgisi
 * çağırandan (store) alınır. İsimler sanitizeName'den geçirilir. Kurallara uygunluk denetimi
 * validateSetup'ın işidir (store.createGame çağırır); burada yalnızca deste alanları denetlenir.
 * @param {{ names: string[], spyMode: number, showCategory?: boolean, showSpyCount?: boolean,
 *           deck?: { seed: [number, number], cycle: number, start: number } }} opts
 *        showSpyCount verilmezse varsayılan `spyMode > 0` (sabit → açık, Random → kapalı).
 *        deck verilmezse yeni rastgele tohumla baştan başlayan bir deste kullanılır.
 * @returns GameConfig
 */
export function newGameConfig({ names, spyMode, showCategory, showSpyCount, deck } = {}) {
  const d = deck ?? { seed: randomSeed64(), cycle: 0, start: 0 };
  if (!Array.isArray(d.seed) || d.seed.length !== 2 || !isU32(d.seed[0]) || !isU32(d.seed[1])) {
    throw new TypeError('newGameConfig: deck.seed iki uint32 olmalı');
  }
  if (!Number.isInteger(d.cycle) || d.cycle < 0 || d.cycle > 255) {
    throw new RangeError('newGameConfig: deck.cycle 0..255 olmalı');
  }
  if (!Number.isInteger(d.start) || d.start < 0 || (d.start > 0 && d.start >= WORD_COUNT)) {
    throw new RangeError('newGameConfig: deck.start 0..WORD_COUNT-1 olmalı');
  }
  const mode = Number.isInteger(spyMode) ? spyMode : 0;
  return {
    v: 1,
    sid: randomU32(),
    wordsVersion: WORDS_VERSION,
    deckSeed: [d.seed[0], d.seed[1]],
    deckCycle: d.cycle,
    deckStart: d.start,
    gameSeed: randomSeed64(),
    names: Array.from(names ?? [], sanitizeName),
    spyMode: mode,
    showCategory: showCategory === undefined ? true : Boolean(showCategory),
    showSpyCount: showSpyCount === undefined ? mode > 0 : Boolean(showSpyCount),
  };
}

/**
 * Kurulum denetimi. İsimler sanitizeName'den geçirilmiş halleriyle değerlendirilir.
 * Hata kodları: 'players-min', 'players-max', 'name-empty', 'name-duplicate', 'spy-mode'.
 * İsim hatalarında ayrıca `index` (hatalı satırın sırası) bulunur.
 * @returns {{ ok: boolean, errors: { code: string, message: string, index?: number }[] }}
 */
export function validateSetup({ names, spyMode } = {}) {
  const errors = [];
  const list = Array.isArray(names) ? names.map(sanitizeName) : [];
  const n = list.length;

  if (n < MIN_PLAYERS) {
    errors.push({ code: 'players-min', message: `En az ${MIN_PLAYERS} oyuncu gerekli.` });
  } else if (n > MAX_PLAYERS) {
    errors.push({ code: 'players-max', message: `En fazla ${MAX_PLAYERS} oyuncu olabilir.` });
  }

  const seen = new Map(); // karşılaştırma anahtarı -> ilk görüldüğü sıra
  let emptyReported = false;
  let duplicateReported = false;
  for (let i = 0; i < n; i++) {
    const name = list[i];
    if (name === '') {
      if (!emptyReported) {
        errors.push({ code: 'name-empty', message: `${i + 1}. oyuncunun ismi boş. Her oyuncuya bir isim yaz.`, index: i });
        emptyReported = true;
      }
      continue;
    }
    // Yalnızca noktalama içeren isimlerde foldKey boş kalır; o zaman ismin kendisi anahtar olur.
    const key = foldKey(name) || `=${trLower(name)}`;
    if (seen.has(key)) {
      if (!duplicateReported) {
        errors.push({
          code: 'name-duplicate',
          message: `“${name}” ismi birden fazla kez yazılmış. Her oyuncunun ismi farklı olmalı.`,
          index: i,
        });
        duplicateReported = true;
      }
    } else {
      seen.set(key, i);
    }
  }

  // Oyuncu sayısı geçersizse üst sınır olarak izin verilen en büyük değer kullanılır.
  const maxSpies = (n >= MIN_PLAYERS && n <= MAX_PLAYERS ? n : MAX_PLAYERS) - 1;
  if (!Number.isInteger(spyMode) || spyMode < 0 || spyMode > maxSpies) {
    errors.push({ code: 'spy-mode', message: `Casus sayısı 1 ile ${maxSpies} arasında ya da Random olmalı.` });
  }

  return { ok: errors.length === 0, errors };
}
