// Deste: her kelime bir karışımda tam bir kez; yeni oyun kalınan yerden devam eder; bitince yeniden karışır.
// (SPEC "Deste", CONTRACT §6 computeRound + §8 deste hafızası)

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { WORD_COUNT, WORDS_VERSION } from '../../app/js/core/wordlist.js';
import { deckOrder, computeRound } from '../../app/js/core/game.js';
import { createStore } from '../../app/js/core/store.js';
import { createFakeStorage } from '../helpers/fake-storage.mjs';
import { baseConfig, namesOf, STORAGE_KEY } from '../helpers/fixtures.mjs';
import { makeTestRng } from '../helpers/rand.mjs';

const N = WORD_COUNT;
const identity = (n) => Array.from({ length: n }, (_, i) => i);
const sortedCopy = (arr) => Array.from(arr).sort((a, b) => a - b);
const isPermutation = (arr, n) => arr.length === n && sortedCopy(arr).every((v, i) => v === i);
const wordIndexes = (config, from, count) => {
  const out = [];
  for (let r = from; r < from + count; r++) out.push(computeRound(config, r).wordIndex);
  return out;
};
const sameOrder = (a, b) => a.length === b.length && Array.from(a).every((v, i) => v === b[i]);

describe('deckOrder', () => {
  test('0..n-1 permütasyonu döndürür (çeşitli boylar)', () => {
    for (const n of [2, 3, 10, 97, 256, 1000, N]) {
      for (const cycle of [0, 1, 255]) {
        const order = deckOrder([0xdeadbeef, 0x01234567], cycle, n);
        assert.ok(isPermutation(order, n), `n=${n}, cycle=${cycle}: permütasyon değil`);
      }
    }
  });

  test('varsayılan wordCount = WORD_COUNT', () => {
    const a = Array.from(deckOrder([1, 2], 0));
    assert.equal(a.length, N);
    assert.deepEqual(a, Array.from(deckOrder([1, 2], 0, N)));
  });

  test('aynı tohum + karışım → aynı sıra (deterministik)', () => {
    const a = Array.from(deckOrder([0xaaaa5555, 0x12345678], 4, 1000));
    const b = Array.from(deckOrder([0xaaaa5555, 0x12345678], 4, 1000));
    assert.deepEqual(a, b);
  });

  test('gerçekten karıştırır (özdeşlik değil) ve farklı wordCount önbelleği karıştırmaz', () => {
    const big = Array.from(deckOrder([7, 7], 0, 1000));
    const small = Array.from(deckOrder([7, 7], 0, 97));
    const bigAgain = Array.from(deckOrder([7, 7], 0, 1000));
    assert.notDeepEqual(big, identity(1000));
    assert.ok(isPermutation(small, 97));
    assert.deepEqual(bigAgain, big);
  });

  test('farklı deste tohumları farklı sıra verir', () => {
    const rng = makeTestRng(2024);
    const seen = new Set();
    for (let i = 0; i < 50; i++) {
      seen.add(Array.from(deckOrder([rng.u32(), rng.u32()], 0, 1000)).join(','));
    }
    assert.equal(seen.size, 50);
    // Tohumun iki yarısı da, tek bitlik fark da sırayı değiştirir.
    const base = Array.from(deckOrder([100, 200], 0, 1000));
    assert.notDeepEqual(Array.from(deckOrder([101, 200], 0, 1000)), base);
    assert.notDeepEqual(Array.from(deckOrder([100, 201], 0, 1000)), base);
    assert.notDeepEqual(Array.from(deckOrder([200, 100], 0, 1000)), base);
  });

  test('farklı karışım numarası (cycle) farklı sıra verir', () => {
    const seen = new Set();
    for (let cycle = 0; cycle < 256; cycle++) seen.add(Array.from(deckOrder([5, 6], cycle, 200)).join(','));
    assert.equal(seen.size, 256);
  });

  test('her kelime her sıraya gelebilir (ilk sıra kabaca düzgün dağılır)', () => {
    const n = 10;
    const counts = new Array(n).fill(0);
    const rng = makeTestRng(77);
    const trials = 20000;
    for (let i = 0; i < trials; i++) counts[deckOrder([rng.u32(), rng.u32()], 0, n)[0]]++;
    for (let v = 0; v < n; v++) {
      assert.ok(Math.abs(counts[v] - trials / n) < trials * 0.02, `kelime ${v} ilk sırada ${counts[v]} kez (beklenen ≈ ${trials / n})`);
    }
  });
});

describe('computeRound: deste kullanımı', () => {
  test('tam bir karışımda (deckStart 0, tur 0..WORD_COUNT-1) her kelime tam bir kez', () => {
    const config = baseConfig({ deckStart: 0 });
    const used = wordIndexes(config, 0, N);
    assert.equal(new Set(used).size, N, 'tekrar eden kelime var');
    assert.ok(isPermutation(used, N));
    assert.ok(sameOrder(used, deckOrder(config.deckSeed, config.deckCycle)), 'tur sırası deckOrder ile aynı olmalı');
  });

  test('wordIndex / wordId / word / kategori birbiriyle tutarlı', async () => {
    const { wordByIndex } = await import('../../app/js/core/wordlist.js');
    const config = baseConfig({ deckStart: 0 });
    for (let r = 0; r < N; r++) {
      const info = computeRound(config, r);
      const w = wordByIndex(info.wordIndex);
      assert.equal(info.r, r);
      assert.equal(info.wordId, w.id);
      assert.equal(info.word, w.word);
      assert.equal(info.categoryId, w.categoryId);
      assert.equal(info.category, w.category);
    }
  });

  test('deckStart = s: ilk WORD_COUNT-s tur kalan kelimeler, sonra yeni ve eksiksiz bir karışım', () => {
    for (const s of [1, Math.floor(N / 2), N - 1]) {
      const config = baseConfig({ deckStart: s, deckCycle: 2 });
      const first = wordIndexes(config, 0, N - s);
      const order0 = Array.from(deckOrder(config.deckSeed, 2));
      assert.equal(new Set(first).size, N - s, `s=${s}: ilk bölümde tekrar var`);
      assert.deepEqual(first, order0.slice(s), `s=${s}: ilk bölüm destenin kalanı olmalı`);

      const second = wordIndexes(config, N - s, N);
      assert.ok(isPermutation(second, N), `s=${s}: sonraki karışım eksiksiz olmalı`);
      assert.deepEqual(second, Array.from(deckOrder(config.deckSeed, 3)), `s=${s}: sonraki karışım cycle+1 olmalı`);
      assert.notDeepEqual(second, order0, `s=${s}: yeni karışım öncekiyle aynı olmamalı`);

      // Bir sonraki karışıma da geçilir (cycle+2).
      const third = wordIndexes(config, 2 * N - s, N);
      assert.deepEqual(third, Array.from(deckOrder(config.deckSeed, 4)));
    }
  });

  test('karışım numarası 255ten sonra 0a sarar', () => {
    const config = baseConfig({ deckStart: N - 1, deckCycle: 255 });
    assert.equal(computeRound(config, 0).wordIndex, deckOrder(config.deckSeed, 255)[N - 1]);
    assert.deepEqual(wordIndexes(config, 1, N), Array.from(deckOrder(config.deckSeed, 0)));
  });

  test('kelime sırası oyun tohumundan, casus ayarından ve oyunculardan bağımsız', () => {
    const a = baseConfig({ deckStart: 3 });
    const b = baseConfig({ deckStart: 3, gameSeed: [1, 2], spyMode: 0, showCategory: false, names: namesOf(9), sid: 5 });
    assert.deepEqual(wordIndexes(a, 0, N), wordIndexes(b, 0, N));
  });
});

describe('store: deste hafızası', () => {
  const setup = (n = 4) => ({ names: namesOf(n), me: 0, spyMode: 1, showCategory: true, mode: 'multi' });
  /** Oyunu 0..count-1 turlarına sırayla ilerletir (maxRound = count-1). */
  const play = (store, count) => {
    for (let r = 0; r < count; r++) store.setRound(r);
  };

  test('ilk oyun destenin başından başlar', () => {
    const store = createStore(createFakeStorage());
    assert.deepEqual(store.getDeckInfo(), { pos: 0, total: N, cycle: 0 });
    const g = store.createGame(setup());
    assert.equal(g.config.deckStart, 0);
    assert.equal(g.config.deckCycle, 0);
    assert.equal(g.config.wordsVersion, WORDS_VERSION);
    assert.equal(g.maxRound, -1);
  });

  test('yeni oyun kalınan yerden devam eder (deckStart, maxRound+1 kadar ilerler)', () => {
    const store = createStore(createFakeStorage());
    const g1 = store.createGame(setup());
    const k = Math.min(5, N - 2);
    play(store, k); // maxRound = k-1 → k kelime kullanıldı
    const g2 = store.createGame(setup());
    assert.deepEqual(g2.config.deckSeed, g1.config.deckSeed, 'deste tohumu aynı kalmalı');
    assert.equal(g2.config.deckCycle, g1.config.deckCycle);
    assert.equal(g2.config.deckStart, k);
    // İkinci oyunun ilk kelimesi, birincinin hiç kullanmadığı sıradaki kelimedir.
    const used = new Set();
    for (let r = 0; r < k; r++) used.add(computeRound(g1.config, r).wordIndex);
    assert.ok(!used.has(computeRound(g2.config, 0).wordIndex));
    assert.equal(computeRound(g2.config, 0).wordIndex, computeRound(g1.config, k).wordIndex);
    // Yeni oyunun kendi kimliği ve oyun tohumu olur.
    assert.notEqual(g2.config.sid, g1.config.sid);
    assert.notDeepEqual(g2.config.gameSeed, g1.config.gameSeed);
  });

  test('geri gidilen turlar tüketimi azaltmaz (maxRound sayılır)', () => {
    const store = createStore(createFakeStorage());
    store.createGame(setup());
    play(store, 4); // maxRound 3
    const g = store.setRound(1);
    assert.equal(g.round, 1);
    assert.equal(g.maxRound, 3);
    assert.equal(store.createGame(setup()).config.deckStart, 4);
  });

  test('oyun ekranı hiç açılmamış oyun (maxRound = -1) kelime tüketmez', () => {
    const store = createStore(createFakeStorage());
    store.createGame(setup());
    const g2 = store.createGame(setup());
    assert.equal(g2.config.deckStart, 0);
  });

  test('finishGame ve kurucunun leaveGame çağrısı da desteyi ilerletir', () => {
    const store = createStore(createFakeStorage());
    store.createGame(setup());
    play(store, 3);
    store.finishGame();
    assert.deepEqual(store.getDeckInfo(), { pos: 3, total: N, cycle: 0 });
    store.createGame(setup());
    play(store, 2);
    store.leaveGame();
    assert.equal(store.getGame(), null);
    assert.deepEqual(store.getDeckInfo(), { pos: 5, total: N, cycle: 0 });
    assert.equal(store.createGame(setup()).config.deckStart, 5);
  });

  test('deste konumu sayfa yenilenince kaybolmaz', () => {
    const storage = createFakeStorage();
    const s1 = createStore(storage);
    const g1 = s1.createGame(setup());
    play(s1, 4);
    s1.finishGame();
    const s2 = createStore(storage);
    assert.deepEqual(s2.getDeckInfo(), { pos: 4, total: N, cycle: 0 });
    const g2 = s2.createGame(setup());
    assert.equal(g2.config.deckStart, 4);
    assert.deepEqual(g2.config.deckSeed, g1.config.deckSeed);
  });

  test('kelimeler bitince deste yeniden karışır (cycle artar, pos başa sarar)', () => {
    const store = createStore(createFakeStorage());
    // 1. oyun: destenin son 3 kelimesine kadar oyna.
    const g1 = store.createGame(setup());
    play(store, N - 3);
    store.finishGame();
    assert.deepEqual(store.getDeckInfo(), { pos: N - 3, total: N, cycle: 0 });

    // 2. oyun: 5 tur → 3 tur eski karışımın sonu, 2 tur yeni karışımın başı.
    const g2 = store.createGame(setup());
    assert.equal(g2.config.deckStart, N - 3);
    assert.equal(g2.config.deckCycle, 0);
    play(store, 5);
    const order0 = Array.from(deckOrder(g1.config.deckSeed, 0));
    const order1 = Array.from(deckOrder(g1.config.deckSeed, 1));
    assert.deepEqual(wordIndexes(g2.config, 0, 5), [...order0.slice(N - 3), order1[0], order1[1]]);
    // 1. oyun + 2. oyunun ilk 3 turu = her kelime tam bir kez.
    const firstCycle = [...wordIndexes(g1.config, 0, N - 3), ...wordIndexes(g2.config, 0, 3)];
    assert.ok(isPermutation(firstCycle, N), 'ilk karışımda her kelime tam bir kez kullanılmalı');
    store.finishGame();
    assert.deepEqual(store.getDeckInfo(), { pos: 2, total: N, cycle: 1 });

    // 3. oyun yeni karışımın 3. kelimesinden devam eder.
    const g3 = store.createGame(setup());
    assert.equal(g3.config.deckStart, 2);
    assert.equal(g3.config.deckCycle, 1);
    assert.deepEqual(g3.config.deckSeed, g1.config.deckSeed);
    assert.equal(computeRound(g3.config, 0).wordIndex, order1[2]);
    assert.notDeepEqual(order1, order0, 'yeni karışım farklı bir sıra olmalı');
  });

  test('deste tam bittiğinde (tam WORD_COUNT tur) pos 0, cycle 1 olur', () => {
    const store = createStore(createFakeStorage());
    store.createGame(setup());
    play(store, N);
    store.finishGame();
    assert.deepEqual(store.getDeckInfo(), { pos: 0, total: N, cycle: 1 });
    const g = store.createGame(setup());
    assert.equal(g.config.deckStart, 0);
    assert.equal(g.config.deckCycle, 1);
  });

  test('resetDeck: yeni tohum, pos 0, cycle 0', () => {
    const store = createStore(createFakeStorage());
    const g1 = store.createGame(setup());
    play(store, N - 1);
    store.finishGame();
    store.createGame(setup());
    play(store, 4); // karışım sınırını geçer → cycle 1
    store.finishGame();
    assert.deepEqual(store.getDeckInfo(), { pos: 3, total: N, cycle: 1 });

    store.resetDeck();
    assert.deepEqual(store.getDeckInfo(), { pos: 0, total: N, cycle: 0 });
    const g3 = store.createGame(setup());
    assert.equal(g3.config.deckStart, 0);
    assert.equal(g3.config.deckCycle, 0);
    assert.notDeepEqual(g3.config.deckSeed, g1.config.deckSeed, 'sıfırlanan deste yeni tohum almalı');
  });

  test('resetDeck sayfa yenilenince de geçerli', () => {
    const storage = createFakeStorage();
    const s1 = createStore(storage);
    s1.createGame(setup());
    play(s1, 6);
    s1.finishGame();
    s1.resetDeck();
    assert.deepEqual(createStore(storage).getDeckInfo(), { pos: 0, total: N, cycle: 0 });
  });

  test('farklı telefonların (farklı deste tohumlarının) sırası farklı', () => {
    const a = createStore(createFakeStorage()).createGame(setup()).config;
    const b = createStore(createFakeStorage()).createGame(setup()).config;
    assert.notDeepEqual(a.deckSeed, b.deckSeed);
    assert.notDeepEqual(Array.from(deckOrder(a.deckSeed, 0, 1000)), Array.from(deckOrder(b.deckSeed, 0, 1000)));
  });

  test('tek telefon modu da aynı desteyi kullanır', () => {
    const store = createStore(createFakeStorage());
    const g1 = store.createGame({ ...setup(), me: null, mode: 'single' });
    play(store, 3);
    store.finishGame();
    const g2 = store.createGame(setup());
    assert.equal(g2.config.deckStart, 3);
    assert.deepEqual(g2.config.deckSeed, g1.config.deckSeed);
  });

  test('linkle gelen oyun (oyuncu telefonu) desteye dokunmaz', async () => {
    const hostStore = createStore(createFakeStorage());
    const hostGame = hostStore.createGame(setup());
    const playerStore = createStore(createFakeStorage());
    const before = playerStore.getDeckInfo();
    const res = playerStore.importLink({ config: hostGame.config, me: 1 });
    assert.equal(res.status, 'ok');
    for (let r = 0; r < 5; r++) playerStore.setRound(r);
    playerStore.leaveGame();
    assert.equal(playerStore.getGame(), null);
    assert.deepEqual(playerStore.getDeckInfo(), before);
    assert.equal(playerStore.createGame(setup()).config.deckStart, 0);
  });

  test('kayıtlı deste başka bir kelime listesi sürümüne aitse sıfırlanır', (t) => {
    const storage = createFakeStorage();
    const s1 = createStore(storage);
    const g1 = s1.createGame(setup());
    play(s1, 5);
    s1.finishGame();
    assert.equal(s1.getDeckInfo().pos, 5);

    // Depodaki deste kaydını bul ({ seed, cycle, pos, wordsVersion }) ve sürümünü değiştir.
    const state = JSON.parse(storage.getItem(STORAGE_KEY));
    const findDeck = (node) => {
      if (!node || typeof node !== 'object') return null;
      if (!Array.isArray(node) && 'pos' in node && 'wordsVersion' in node && 'cycle' in node) return node;
      for (const v of Object.values(node)) {
        const hit = findDeck(v);
        if (hit) return hit;
      }
      return null;
    };
    const deck = findDeck(state);
    if (!deck) {
      t.skip('depoda { seed, cycle, pos, wordsVersion } biçiminde deste kaydı bulunamadı (iç biçim farklı)');
      return;
    }
    deck.wordsVersion = (deck.wordsVersion ^ 0x5a5a5a5a) >>> 0;
    storage.setItem(STORAGE_KEY, JSON.stringify(state));

    const s2 = createStore(storage);
    assert.deepEqual(s2.getDeckInfo(), { pos: 0, total: N, cycle: 0 });
    const g2 = s2.createGame(setup());
    assert.equal(g2.config.deckStart, 0);
    assert.equal(g2.config.deckCycle, 0);
    assert.equal(g2.config.wordsVersion, WORDS_VERSION);
    assert.ok(g1.config.wordsVersion === WORDS_VERSION);
  });
});
