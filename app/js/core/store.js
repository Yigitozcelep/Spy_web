// Kalıcı durum: `localStorage` içinde `spy.v1` anahtarı altında tek JSON.
//
// - localStorage yoksa, erişimi hata veriyorsa (özel sekme, kota) ya da içindeki veri bozuksa bellek içi
//   durumla çalışılır; hiçbir çağrı bu yüzden hata fırlatmaz.
// - Her değişiklik anında yazılır. Her çağrıdan önce depodaki metin yeniden okunur; böylece aynı sitenin
//   başka bir sekmesinde yapılan değişiklik (örn. linkle açılan ikinci sekme) ezilmez.
// - Dışarı verilen her nesne kopyadır.
//
// Telefon kilidi: telefon bir oyunda bir oyuncuya bağlanınca (linkle ya da çok telefonlu oyunu kurarak)
// `locks` listesine { sid, me, name } yazılır. Bu kayıt oyundan çıkınca, oyun bitince ya da yerine başka
// oyun yüklenince SİLİNMEZ; aynı oyunun başka bir oyuncusunun linki bu telefonda hiçbir yoldan açılamaz.
//
// Deste hafızası yalnızca bu telefonda KURULAN oyunlar içindir: { seed, cycle, pos, wordsVersion }.
// Yeni oyun `pos`tan başlar; biten/bırakılan/yerine yenisi kurulan host oyunu desteyi `maxRound + 1`
// kelime ilerletir; kelimeler bitince sıradaki karışıma (cycle) geçilir.

import { WORD_COUNT, WORDS_VERSION } from './wordlist.js';
import { computeScores, newGameConfig, validateSetup, MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { NAME_MAX, sanitizeName } from './tr.js';
import { randomSeed64 } from './prng.js';

export const STORAGE_KEY = 'spy.v1';

const STATE_VERSION = 1;
const RECENT_NAMES_MAX = 12;
/** Saklanan telefon kilidi sayısı (en yeniler kalır). */
const LOCKS_MAX = 32;
const DEFAULT_SETTINGS = { spyMode: 1, showCategory: true, showSpyCount: true };
const RESULT_CODES = ['W', 'L', 'P'];
const U32_MAX = 0xffffffff;

// --- Küçük yardımcılar ---------------------------------------------------------------

function clone(value) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

function isObject(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

function isU32(x) {
  return Number.isInteger(x) && x >= 0 && x <= U32_MAX;
}

function isSeed(x) {
  return Array.isArray(x) && x.length === 2 && isU32(x[0]) && isU32(x[1]);
}

function intInRange(x, lo, hi) {
  return Number.isInteger(x) && x >= lo && x <= hi;
}

/** 'tur numarası' / 'oyuncu sırası' anahtarı: kanonik yazılmış, negatif olmayan tamsayı. */
function indexKey(key) {
  const i = Number(key);
  return Number.isInteger(i) && i >= 0 && String(i) === key ? i : -1;
}

// --- Depodan okunan verinin onarımı -----------------------------------------------------
// Bozuk ya da eski biçimli alanlar varsayılanla değiştirilir; hiçbiri hata fırlatmaz.

function emptyState() {
  return {
    v: STATE_VERSION,
    recentNames: [],
    lastSettings: { ...DEFAULT_SETTINGS },
    deck: null, // ilk ihtiyaçta (createGame / resetDeck) üretilir
    game: null,
    lastResult: null,
    locks: [], // telefon kilitleri: { sid, me, name }, eskiden yeniye
  };
}

/** Kayıtlı telefon kilitleri: geçersiz kayıtlar atılır, aynı oyun için en yeni kayıt kalır, en çok LOCKS_MAX. */
function normalizeLocks(x) {
  const locks = [];
  if (!Array.isArray(x)) return locks;
  for (const entry of x) {
    if (!isObject(entry) || !isU32(entry.sid) || !intInRange(entry.me, 0, MAX_PLAYERS - 1)) continue;
    const name = typeof entry.name === 'string' ? entry.name : '';
    const old = locks.findIndex((l) => l.sid === entry.sid);
    if (old >= 0) locks.splice(old, 1);
    locks.push({ sid: entry.sid, me: entry.me, name });
  }
  return locks.slice(-LOCKS_MAX);
}

function normalizeNames(x, min, max) {
  if (!Array.isArray(x) || x.length < min || x.length > max) return null;
  for (const name of x) {
    if (typeof name !== 'string' || name.length < 1 || name.length > NAME_MAX) return null;
  }
  return x.slice();
}

function normalizeConfig(c) {
  if (!isObject(c) || c.v !== 1) return null;
  if (!isU32(c.sid) || !isU32(c.wordsVersion) || !isSeed(c.deckSeed) || !isSeed(c.gameSeed)) return null;
  if (!intInRange(c.deckCycle, 0, 255) || !intInRange(c.deckStart, 0, 0xffff)) return null;
  const names = normalizeNames(c.names, MIN_PLAYERS, MAX_PLAYERS);
  if (!names) return null;
  if (!intInRange(c.spyMode, 0, names.length - 1) || typeof c.showCategory !== 'boolean') return null;
  return {
    v: 1,
    sid: c.sid,
    wordsVersion: c.wordsVersion,
    deckSeed: [c.deckSeed[0], c.deckSeed[1]],
    deckCycle: c.deckCycle,
    deckStart: c.deckStart,
    gameSeed: [c.gameSeed[0], c.gameSeed[1]],
    names,
    spyMode: c.spyMode,
    showCategory: c.showCategory,
    // 1.1 öncesi kayıtlarda alan yoktur: eski davranış (sabit modda açık, Random'da kapalı).
    showSpyCount: typeof c.showSpyCount === 'boolean' ? c.showSpyCount : c.spyMode > 0,
  };
}

function normalizeGame(g) {
  if (!isObject(g)) return null;
  const config = normalizeConfig(g.config);
  if (!config) return null;
  const n = config.names.length;
  if (g.mode !== 'multi' && g.mode !== 'single') return null;
  if (g.role !== 'host' && g.role !== 'player') return null;
  if (g.mode === 'single' && g.role !== 'host') return null;
  const me = g.mode === 'single' ? null : g.me;
  if (g.mode === 'multi' && !intInRange(me, 0, n - 1)) return null;

  const round = Number.isInteger(g.round) && g.round >= 0 ? g.round : 0;
  const maxRound = Number.isInteger(g.maxRound) && g.maxRound >= -1 ? g.maxRound : -1;

  const results = {};
  if (isObject(g.results)) {
    for (const key of Object.keys(g.results)) {
      if (indexKey(key) >= 0 && RESULT_CODES.includes(g.results[key])) results[key] = g.results[key];
    }
  }

  const dist = {};
  if (isObject(g.dist)) {
    for (const key of Object.keys(g.dist)) {
      const i = indexKey(key);
      const d = g.dist[key];
      if (i >= 0 && i < n && isObject(d)) dist[key] = { sent: d.sent === true, scanned: d.scanned === true };
    }
  }

  const seen = {};
  if (isObject(g.seen)) {
    for (const key of Object.keys(g.seen)) {
      if (indexKey(key) < 0 || !Array.isArray(g.seen[key])) continue;
      const list = [];
      for (const p of g.seen[key]) {
        if (intInRange(p, 0, n - 1) && !list.includes(p)) list.push(p);
      }
      seen[key] = list;
    }
  }

  return {
    config,
    mode: g.mode,
    role: g.role,
    me,
    round,
    maxRound,
    results,
    dist,
    seen,
    createdAt: Number.isFinite(g.createdAt) ? g.createdAt : 0,
  };
}

function normalizeResult(res) {
  if (!isObject(res)) return null;
  if (res.mode !== 'multi' && res.mode !== 'single') return null;
  const names = normalizeNames(res.names, 1, MAX_PLAYERS);
  if (!names || !Array.isArray(res.rows) || res.rows.length !== names.length) return null;
  const rows = [];
  for (const row of res.rows) {
    if (!isObject(row) || !intInRange(row.index, 0, names.length - 1) || typeof row.name !== 'string') return null;
    if (!isU32(row.points) || !isU32(row.spyRounds) || !isU32(row.wins) || !isU32(row.rank)) return null;
    rows.push({
      index: row.index,
      name: row.name,
      points: row.points,
      spyRounds: row.spyRounds,
      wins: row.wins,
      rank: row.rank,
      winner: row.winner === true,
    });
  }
  return {
    finishedAt: Number.isFinite(res.finishedAt) ? res.finishedAt : 0,
    mode: res.mode,
    names,
    rounds: isU32(res.rounds) ? res.rounds : 0,
    rows,
  };
}

function normalizeDeck(d) {
  if (!isObject(d) || !isSeed(d.seed)) return null;
  // Kelime listesi değiştiyse eski deste geçersizdir: sıfırlanır (ilk ihtiyaçta yenisi üretilir).
  if (d.wordsVersion !== WORDS_VERSION) return null;
  if (!intInRange(d.cycle, 0, 255) || !intInRange(d.pos, 0, WORD_COUNT - 1)) return null;
  return { seed: [d.seed[0], d.seed[1]], cycle: d.cycle, pos: d.pos, wordsVersion: d.wordsVersion };
}

function normalizeState(raw) {
  const state = emptyState();
  if (!isObject(raw)) return state;

  if (Array.isArray(raw.recentNames)) {
    for (const name of raw.recentNames) {
      const clean = sanitizeName(name);
      if (clean !== '' && state.recentNames.length < RECENT_NAMES_MAX) state.recentNames.push(clean);
    }
  }
  if (isObject(raw.lastSettings)) {
    const s = raw.lastSettings;
    if (intInRange(s.spyMode, 0, MAX_PLAYERS - 1)) state.lastSettings.spyMode = s.spyMode;
    if (typeof s.showCategory === 'boolean') state.lastSettings.showCategory = s.showCategory;
    // 1.1 öncesi kayıtlarda alan yoktur: varsayılan kural (spyMode > 0).
    state.lastSettings.showSpyCount =
      typeof s.showSpyCount === 'boolean' ? s.showSpyCount : state.lastSettings.spyMode > 0;
  }
  state.deck = normalizeDeck(raw.deck);
  state.game = normalizeGame(raw.game);
  state.lastResult = normalizeResult(raw.lastResult);
  state.locks = normalizeLocks(raw.locks);
  // Eski sürümden kalan (kilit listesi olmayan) kayıt: telefondaki oyunun bağı kilit olarak korunur.
  const g = state.game;
  if (g && g.mode === 'multi' && !state.locks.some((l) => l.sid === g.config.sid)) {
    state.locks.push({ sid: g.config.sid, me: g.me, name: g.config.names[g.me] });
    state.locks = state.locks.slice(-LOCKS_MAX);
  }
  return state;
}

/** Depodaki metni duruma çevirir; bozuk JSON ya da beklenmeyen içerik → boş durum. */
function parseState(text) {
  if (typeof text !== 'string' || text === '') return emptyState();
  try {
    return normalizeState(JSON.parse(text));
  } catch {
    return emptyState();
  }
}

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null; // bazı tarayıcı kiplerinde erişimin kendisi hata fırlatır
  } catch {
    return null;
  }
}

// --- Depo --------------------------------------------------------------------------------

/**
 * Durum deposu oluşturur.
 * @param {{ getItem(key: string): string | null, setItem(key: string, value: string): void,
 *           removeItem?(key: string): void } | null} [storage]
 *        Verilmezse `globalThis.localStorage`; o da yoksa yalnızca bellek. Testlerde sahte depo verilebilir.
 */
export function createStore(storage) {
  const backend = storage === undefined ? defaultStorage() : storage;

  let state = emptyState();
  /** Depoyla en son eşitlenen ham metin (okunan ya da başarıyla yazılan). undefined = henüz okunmadı. */
  let syncedText;
  /** Son yazma başarısız olduysa bellekteki durum esastır; depodan yeniden okunmaz. */
  let unsynced = false;

  /** Depodaki metin değiştiyse durumu yeniden yükler. Okunamıyorsa bellekteki durumla devam eder. */
  function sync() {
    if (!backend || unsynced) return;
    let text;
    try {
      text = backend.getItem(STORAGE_KEY);
    } catch {
      return;
    }
    if (text === undefined) text = null;
    if (text === syncedText) return;
    state = parseState(text);
    syncedText = text;
  }

  /** Durumu hemen yazar. Yazılamıyorsa (kota, özel sekme) bellekte tutmaya devam eder. */
  function persist() {
    if (!backend) return;
    try {
      const text = JSON.stringify(state);
      backend.setItem(STORAGE_KEY, text);
      syncedText = text;
      unsynced = false;
    } catch {
      unsynced = true;
    }
  }

  function requireGame() {
    if (!state.game) throw new Error('Aktif oyun yok.');
    return state.game;
  }

  function requireHost() {
    const game = requireGame();
    if (game.role !== 'host') throw new Error('Bu işlemi yalnızca oyunu kuran telefon yapabilir.');
    return game;
  }

  function checkRound(r) {
    if (!Number.isInteger(r) || r < 0) throw new RangeError(`Geçersiz tur numarası: ${r}`);
  }

  function checkPlayer(game, playerIndex) {
    if (!intInRange(playerIndex, 0, game.config.names.length - 1)) {
      throw new RangeError(`Geçersiz oyuncu sırası: ${playerIndex}`);
    }
  }

  /** Bu telefonun `sid` oyunundaki kalıcı bağı ({ sid, me, name }) ya da null. */
  function findLock(sid) {
    for (let i = state.locks.length - 1; i >= 0; i--) {
      if (state.locks[i].sid === sid) return state.locks[i];
    }
    return null;
  }

  /** Telefonu `config` oyununda `me` sırasındaki oyuncuya bağlar. Kayıt en yeni olarak sona yazılır. */
  function bindPhone(config, me) {
    state.locks = state.locks.filter((l) => l.sid !== config.sid);
    state.locks.push({ sid: config.sid, me, name: config.names[me] });
    if (state.locks.length > LOCKS_MAX) state.locks = state.locks.slice(-LOCKS_MAX);
  }

  function ensureDeck() {
    if (!state.deck) state.deck = { seed: randomSeed64(), cycle: 0, pos: 0, wordsVersion: WORDS_VERSION };
    return state.deck;
  }

  /**
   * Mevcut oyun bu telefonda kurulmuşsa (host) kullandığı kelimeleri desteden düşer:
   * pos += maxRound + 1; pos kelime sayısını aştıkça sıradaki karışıma geçilir.
   * Oyun başka bir desteden çekilmişse (araya "Desteyi sıfırla" ya da liste güncellemesi girmişse) dokunmaz.
   */
  function consumeHostGame() {
    const game = state.game;
    const deck = state.deck;
    if (!game || game.role !== 'host' || !deck) return;
    const c = game.config;
    if (c.wordsVersion !== deck.wordsVersion || c.deckSeed[0] !== deck.seed[0] || c.deckSeed[1] !== deck.seed[1]) return;
    let pos = deck.pos + game.maxRound + 1;
    let cycle = deck.cycle;
    while (pos >= WORD_COUNT) {
      pos -= WORD_COUNT;
      cycle = (cycle + 1) & 255;
    }
    deck.pos = pos;
    deck.cycle = cycle;
  }

  function countPlayedRounds(results) {
    let count = 0;
    for (const key of Object.keys(results)) {
      if (results[key] === 'W' || results[key] === 'L') count++;
    }
    return count;
  }

  return {
    /** Son kurulan oyunun isimleri (kurulum ekranını doldurmak için), en çok 12. */
    getRecentNames() {
      sync();
      return state.recentNames.slice();
    },

    /** Son kullanılan ayarlar; hiç oyun kurulmadıysa { spyMode: 1, showCategory: true, showSpyCount: true }. */
    getLastSettings() {
      sync();
      return { ...state.lastSettings };
    },

    /** Deste durumu: pos = bu karışımda kullanılmış kelime sayısı, total = kelime sayısı, cycle = kaçıncı karışım. */
    getDeckInfo() {
      sync();
      const deck = state.deck;
      return { pos: deck ? deck.pos : 0, total: WORD_COUNT, cycle: deck ? deck.cycle : 0 };
    },

    /** "Desteyi sıfırla": yeni rastgele tohum, pos 0, cycle 0. Süren oyun kendi destesiyle devam eder; telefon kilitleri kalır. */
    resetDeck() {
      sync();
      state.deck = { seed: randomSeed64(), cycle: 0, pos: 0, wordsVersion: WORDS_VERSION };
      persist();
      return { pos: 0, total: WORD_COUNT, cycle: 0 };
    },

    /**
     * Bu telefonda yeni oyun kurar (role 'host'). İsimler sanitize edilir; kurulum geçersizse
     * Türkçe mesajlı Error fırlatır (`err.code`, `err.errors` validateSetup çıktısıdır).
     * mode 'multi' ise `me` kurucunun oyuncu sırasıdır; 'single' modda me = null.
     * showSpyCount verilmezse varsayılan `spyMode > 0` (sabit → açık, Random → kapalı).
     */
    createGame({ names, me = null, spyMode, showCategory = true, showSpyCount, mode = 'multi' } = {}) {
      sync();
      if (mode !== 'multi' && mode !== 'single') throw new Error(`Geçersiz oyun modu: ${mode}`);
      const cleanNames = Array.isArray(names) ? names.map(sanitizeName) : [];
      const check = validateSetup({ names: cleanNames, spyMode });
      if (!check.ok) {
        const err = new Error(check.errors[0].message);
        err.code = check.errors[0].code;
        err.errors = check.errors;
        throw err;
      }
      if (mode === 'multi' && !intInRange(me, 0, cleanNames.length - 1)) {
        const err = new Error('“Ben hangisiyim?” seçimi yapılmamış.');
        err.code = 'me';
        throw err;
      }

      // Önce varsa eski host oyununun kelimeleri düşülür; yeni oyun kalınan yerden başlar.
      consumeHostGame();
      const deck = ensureDeck();
      const config = newGameConfig({
        names: cleanNames,
        spyMode,
        showCategory: Boolean(showCategory),
        showSpyCount: showSpyCount == null ? undefined : Boolean(showSpyCount), // verilmezse: spyMode > 0
        deck: { seed: deck.seed, cycle: deck.cycle, start: deck.pos },
      });

      const hostIndex = mode === 'multi' ? me : null;
      const dist = {};
      if (mode === 'multi') {
        for (let i = 0; i < cleanNames.length; i++) {
          if (i !== hostIndex) dist[i] = { sent: false, scanned: false };
        }
      }

      state.game = {
        config,
        mode,
        role: 'host',
        me: hostIndex,
        round: 0,
        maxRound: -1,
        results: {},
        dist,
        seen: {},
        createdAt: Date.now(),
      };
      if (mode === 'multi') bindPhone(config, hostIndex); // kurucunun telefonu kurucunun ismine bağlanır
      state.recentNames = cleanNames.slice(0, RECENT_NAMES_MAX);
      state.lastSettings = { spyMode: config.spyMode, showCategory: config.showCategory, showSpyCount: config.showSpyCount };
      persist();
      return clone(state.game);
    },

    /** Telefondaki oyun (kopya) ya da null. */
    getGame() {
      sync();
      return clone(state.game);
    },

    /**
     * Linkten gelen oyunu telefona bağlar (telefon kilidi).
     * Sıra: kelime listesi uyuşmuyor → 'update-required'; bu oyunda başka oyuncuya bağlı → 'locked';
     * aynı oyun + aynı oyuncu yüklü → 'same'; telefonda başka oyun var ve onay yok → 'confirm-new'; yoksa 'ok'
     * (oyundan çıkmış aynı oyuncunun yeniden katılması da 'ok'tur; tur 0'dan başlar).
     * @param {{ config: object, me: number }} decoded decodePayload çıktısı
     * @returns {{ status: 'ok', game } | { status: 'same', game }
     *   | { status: 'locked', lockedName, attemptedName }
     *   | { status: 'confirm-new', currentGame, incoming } | { status: 'update-required' }}
     */
    importLink(decoded, { confirmNew = false } = {}) {
      sync();
      const config = normalizeConfig(decoded && decoded.config);
      const me = decoded ? decoded.me : undefined;
      if (!config || !intInRange(me, 0, config.names.length - 1)) {
        throw new TypeError('importLink: decodePayload çıktısı bekleniyor');
      }

      // Bu linkin kelime listesi bu telefondakiyle aynı değil: turlar farklı çıkar, oynanamaz.
      if (config.wordsVersion !== WORDS_VERSION) return { status: 'update-required' };

      const attemptedName = config.names[me];

      // Kalıcı telefon kilidi: bu telefon bu oyunda (sid) daha önce başka bir oyuncuya bağlandıysa link
      // REDDEDİLİR. Oyundan çıkılmış, oyun bitmiş ya da telefona başka bir oyun yüklenmiş olsa da geçerlidir
      // ve "yeni oyun" onayından önce gelir.
      const lock = findLock(config.sid);
      if (lock && lock.me !== me) return { status: 'locked', lockedName: lock.name, attemptedName };

      const current = state.game;
      if (current && current.config.sid === config.sid) {
        // Aynı oyun zaten yüklü: aynı oyuncuysa mevcut durum korunur.
        if (current.me === me) return { status: 'same', game: clone(current) };
        // (Kilit kaydı olmayan durum: tek telefon modunda kurulmuş oyun.)
        const lockedName = current.me === null ? '' : current.config.names[current.me];
        return { status: 'locked', lockedName, attemptedName };
      }

      if (current && !confirmNew) {
        return { status: 'confirm-new', currentGame: clone(current), incoming: { config: clone(config), me } };
      }

      // Telefonda kurulmuş bir oyun varsa kullandığı kelimeler desteden düşülür; linkle gelen oyun desteye dokunmaz.
      consumeHostGame();
      state.game = {
        config,
        mode: 'multi',
        role: 'player',
        me,
        round: 0,
        maxRound: -1,
        results: {},
        dist: {},
        seen: {},
        createdAt: Date.now(),
      };
      bindPhone(config, me);
      persist();
      return { status: 'ok', game: clone(state.game) };
    },

    /** Gösterilen turu değiştirir (r ≥ 0) ve ulaşılan en ileri turu günceller. */
    setRound(r) {
      sync();
      const game = requireGame();
      checkRound(r);
      game.round = r;
      if (r > game.maxRound) game.maxRound = r;
      persist();
      return clone(game);
    },

    /** Tur sonucunu kaydeder: 'W' casus kazandı, 'L' casus kaybetti, 'P' pas. Yalnızca host. */
    setResult(r, code) {
      sync();
      const game = requireHost();
      checkRound(r);
      if (!RESULT_CODES.includes(code)) throw new RangeError(`Geçersiz tur sonucu: ${code}`);
      game.results[r] = code;
      if (r > game.maxRound) game.maxRound = r; // sonucu girilen turun kelimesi kullanılmıştır
      persist();
      return clone(game);
    },

    /** Dağıtım işaretleri: patch = { sent?, scanned? }. Yalnızca host + multi. */
    setDist(playerIndex, patch) {
      sync();
      const game = requireHost();
      if (game.mode !== 'multi') throw new Error('Dağıtım yalnızca "Herkes kendi telefonunda" modunda vardır.');
      checkPlayer(game, playerIndex);
      const entry = game.dist[playerIndex] ?? { sent: false, scanned: false };
      if (patch && patch.sent !== undefined) entry.sent = Boolean(patch.sent);
      if (patch && patch.scanned !== undefined) entry.scanned = Boolean(patch.scanned);
      game.dist[playerIndex] = entry;
      persist();
      return clone(game);
    },

    /** Tek telefon modu: oyuncu r. turda rolüne baktı (ismi o tur için kilitlenir). */
    markSeen(r, playerIndex) {
      sync();
      const game = requireGame();
      if (game.mode !== 'single') throw new Error('Bu işlem yalnızca "Tek telefon" modunda yapılır.');
      checkRound(r);
      checkPlayer(game, playerIndex);
      const list = game.seen[r] ?? [];
      if (!list.includes(playerIndex)) list.push(playerIndex);
      game.seen[r] = list;
      if (r > game.maxRound) game.maxRound = r; // rolüne bakılan turun kelimesi kullanılmıştır
      persist();
      return clone(game);
    },

    /**
     * Oyunu bitirir (yalnızca host): skor tablosunu hesaplar, lastResult'a yazar, oyunu kapatır,
     * desteyi ilerletir. @returns GameResult { finishedAt, mode, names, rounds, rows }
     */
    finishGame() {
      sync();
      const game = requireHost();
      const result = {
        finishedAt: Date.now(),
        mode: game.mode,
        names: game.config.names.slice(),
        rounds: countPlayedRounds(game.results),
        rows: computeScores(game.config, game.results),
      };
      consumeHostGame();
      state.lastResult = result;
      state.game = null;
      persist();
      return clone(result);
    },

    /**
     * Mevcut oyunu siler ("Oyundan çık"). Host ise kullanılan kelimeler desteden düşülür. Oyun yoksa bir şey yapmaz.
     * Telefon kilidi kalır: aynı oyuna yalnızca aynı oyuncunun linkiyle dönülebilir.
     */
    leaveGame() {
      sync();
      if (!state.game) return;
      consumeHostGame();
      state.game = null;
      persist();
    },

    /** Bu telefonda bitirilen son oyunun sonucu (kopya) ya da null. */
    getLastResult() {
      sync();
      return clone(state.lastResult);
    },
  };
}
