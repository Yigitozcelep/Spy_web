// Determinizm: aynı tohumdan üretilen tüm turlar Node, Chromium (V8) ve WebKit (JavaScriptCore) üzerinde birebir aynı.
// Her proje kendi motorunda hesaplar ve Node'daki değerle + sabitlenmiş altın değerlerle karşılaştırır;
// iki proje de aynı Node değerine eşit olduğundan Chromium = WebKit = Node.

import { test, expect } from '@playwright/test';
import { computeRound, roundsHash, deckOrder } from '../../app/js/core/game.js';
import { WORD_COUNT, WORDS_VERSION } from '../../app/js/core/wordlist.js';
import { encodePayload } from '../../app/js/core/codec.js';
import { trUpper, trLower, foldKey } from '../../app/js/core/tr.js';
import { GOLDEN, GOLDEN_CONFIG, GOLDEN_CONFIG_FIXED, spyPartHash, askerHash, deckOrderHash } from '../helpers/golden.mjs';
import { trackErrors } from '../helpers/e2e.mjs';

const plain = (config) => JSON.parse(JSON.stringify(config));

const CONFIGS = {
  goldenRandom: plain(GOLDEN_CONFIG),
  goldenFixed: plain(GOLDEN_CONFIG_FIXED),
  twelvePlayers: {
    v: 1, sid: 0xffffffff, wordsVersion: 0, deckSeed: [0xffffffff, 0xfffffffe], deckCycle: 255, deckStart: 0,
    gameSeed: [0x80000000, 0x7fffffff],
    names: Array.from({ length: 12 }, (_, i) => `Oyuncu ${i + 1}`), spyMode: 0, showCategory: false, showSpyCount: true,
  },
  threePlayers: {
    v: 1, sid: 1, wordsVersion: 0, deckSeed: [0, 0], deckCycle: 0, deckStart: 5, gameSeed: [0, 0],
    names: ['Çağrı', 'Işıl', 'Gülşen'], spyMode: 1, showCategory: true, showSpyCount: false,
  },
};

test.describe('determinizm: Node = Chromium = WebKit', () => {
  test('tam bir deste turunun (WORD_COUNT tur) hash i ve her turu Node ile aynı', async ({ page, browserName }) => {
    const errors = trackErrors(page);
    await page.goto('./');

    const inBrowser = await page.evaluate(
      async ({ configs, fns }) => {
        const game = await import('./js/core/game.js');
        const wl = await import('./js/core/wordlist.js');
        const spyPartHash = new Function(`return (${fns.spyPartHash})`)();
        const askerHash = new Function(`return (${fns.askerHash})`)();
        const out = { wordCount: wl.WORD_COUNT, wordsVersion: wl.WORDS_VERSION, wordsVersionHex: wl.wordsVersionHex(), byConfig: {} };
        for (const [name, config] of Object.entries(configs)) {
          const count = wl.WORD_COUNT;
          const rounds = [];
          for (let r = 0; r < count; r++) {
            const i = game.computeRound(config, r);
            rounds.push([i.wordIndex, i.wordId, i.spyCount, i.spies.join('.'), i.firstAsker]);
          }
          out.byConfig[name] = {
            fullCycle: game.roundsHash(config, count),
            // Deste yeniden karışırken de (iki tam karışım + artan)
            threeCycles: game.roundsHash(config, 2 * count + 17),
            spyHash: spyPartHash(game.computeRound, config, 2000),
            askerHash: askerHash(game.computeRound, config, 2000),
            // Ardışık turlarda ilk soran hiç aynı mı? (motorun kendi hesabıyla)
            repeats: rounds.filter((x, i) => i > 0 && x[4] === rounds[i - 1][4]).length,
            rounds,
          };
        }
        return out;
      },
      { configs: CONFIGS, fns: { spyPartHash: spyPartHash.toString(), askerHash: askerHash.toString() } },
    );

    expect(inBrowser.wordCount, 'tarayıcıdaki kelime sayısı').toBe(WORD_COUNT);
    expect(inBrowser.wordsVersion, 'tarayıcıdaki kelime listesi sürümü').toBe(WORDS_VERSION);
    expect(parseInt(inBrowser.wordsVersionHex, 16)).toBe(WORDS_VERSION);

    for (const [name, config] of Object.entries(CONFIGS)) {
      const got = inBrowser.byConfig[name];
      const rounds = [];
      for (let r = 0; r < WORD_COUNT; r++) {
        const i = computeRound(config, r);
        rounds.push([i.wordIndex, i.wordId, i.spyCount, i.spies.join('.'), i.firstAsker]);
      }
      // Önce tur tur karşılaştır: fark varsa hangi turda olduğu görülür.
      expect(got.rounds, `${browserName} / ${name}: tur tur karşılaştırma`).toEqual(rounds);
      expect(got.fullCycle, `${browserName} / ${name}: roundsHash(config, WORD_COUNT)`).toBe(roundsHash(config, WORD_COUNT));
      expect(got.threeCycles, `${browserName} / ${name}: roundsHash(config, 2·WORD_COUNT+17)`).toBe(roundsHash(config, 2 * WORD_COUNT + 17));
      expect(got.spyHash, `${browserName} / ${name}: casus hash i`).toBe(spyPartHash(computeRound, config, 2000));
      expect(got.askerHash, `${browserName} / ${name}: ilk soran hash i`).toBe(askerHash(computeRound, config, 2000));
      expect(got.repeats, `${browserName} / ${name}: ardışık turlarda aynı ilk soran`).toBe(0);
      // Tam karışım: her kelime tam bir kez (deckStart 0 olanlarda).
      if (config.deckStart === 0) expect(new Set(got.rounds.map((x) => x[0])).size).toBe(WORD_COUNT);
    }

    // Sabitlenmiş altın değerler (kelime sayısından bağımsız): üç motor da aynı SABİTE eşit.
    expect(inBrowser.byConfig.goldenRandom.spyHash).toBe(GOLDEN.spyHashRandom);
    expect(inBrowser.byConfig.goldenFixed.spyHash).toBe(GOLDEN.spyHashFixed);
    expect(inBrowser.byConfig.goldenRandom.askerHash).toBe(GOLDEN.askerHash);
    expect(inBrowser.byConfig.goldenFixed.askerHash).toBe(GOLDEN.askerHash);
    expect(spyPartHash(computeRound, GOLDEN_CONFIG, GOLDEN.rounds)).toBe(GOLDEN.spyHashRandom);
    expect(askerHash(computeRound, GOLDEN_CONFIG, GOLDEN.rounds)).toBe(GOLDEN.askerHash);
    expect(errors).toEqual([]);
  });

  test('deste karışımı (altın hash ler) ve PRNG çıktıları tarayıcıda da aynı', async ({ page, browserName }) => {
    await page.goto('./');
    const got = await page.evaluate(
      async ({ seed, decks, fn }) => {
        const game = await import('./js/core/game.js');
        const prng = await import('./js/core/prng.js');
        const deckOrderHash = new Function(`return (${fn})`)();
        const rng = prng.makeRng(0x0badf00d, 0xcafebabe, 7, 0x12345678);
        const stream = [];
        for (let i = 0; i < 64; i++) stream.push(rng.next());
        const bounded = [];
        for (const n of [2, 3, 12, 1031, 0xc0000000, 0xffffffff]) bounded.push(prng.boundedInt(rng, n));
        return {
          decks: decks.map((d) => deckOrderHash(game.deckOrder, seed, d.cycle, d.wordCount)),
          first: Array.from(game.deckOrder(seed, 0, 10)),
          full: Array.from(game.deckOrder(seed, 3)),
          stream,
          bounded,
          weights: game.spyWeights(12),
        };
      },
      { seed: [...GOLDEN_CONFIG.deckSeed], decks: GOLDEN.deckHashes.map((d) => ({ ...d })), fn: deckOrderHash.toString() },
    );
    expect(got.decks, `${browserName}: deste hash leri`).toEqual(GOLDEN.deckHashes.map((d) => d.hash));
    expect(got.first).toEqual([...GOLDEN.deckOrder10]);
    expect(got.full).toEqual(Array.from(deckOrder([...GOLDEN_CONFIG.deckSeed], 3)));

    const prng = await import('../../app/js/core/prng.js');
    const game = await import('../../app/js/core/game.js');
    const rng = prng.makeRng(0x0badf00d, 0xcafebabe, 7, 0x12345678);
    const stream = [];
    for (let i = 0; i < 64; i++) stream.push(rng.next());
    const bounded = [];
    for (const n of [2, 3, 12, 1031, 0xc0000000, 0xffffffff]) bounded.push(prng.boundedInt(rng, n));
    expect(got.stream, `${browserName}: sfc32 dizisi`).toEqual(stream);
    expect(got.bounded, `${browserName}: boundedInt`).toEqual(bounded);
    expect(got.weights).toEqual(game.spyWeights(12));
  });

  test('link kodlaması motorlar arasında aynı (Web Crypto ve saf JS HMAC) ve Türkçe harf dönüşümü yerelden bağımsız', async ({ page, browserName }) => {
    await page.goto('./');
    const config = { ...CONFIGS.threePlayers, wordsVersion: WORDS_VERSION, names: ['Çağrı', 'Işıl', 'Gülşen', 'İsmail'] };
    const got = await page.evaluate(async (cfg) => {
      const codec = await import('./js/core/codec.js');
      const tr = await import('./js/core/tr.js');
      const payloads = [];
      for (let me = 0; me < cfg.names.length; me++) payloads.push(await codec.encodePayload(cfg, me));
      const bytes = new Uint8Array(200).map((_, i) => (i * 37 + 11) & 255);
      const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
      const decoded = await codec.decodePayload(payloads[3]);
      return {
        secure: window.isSecureContext,
        hasSubtle: !!(globalThis.crypto && crypto.subtle),
        payloads,
        tagSubtle: hex(await codec.hmacTag(bytes)),
        tagFallback: hex(await codec.hmacTag(bytes, { forceFallback: true })),
        decoded,
        locale: navigator.language,
        upper: [tr.trUpper('istanbul'), tr.trUpper('ılık'), tr.trUpper('sen casussun')],
        lower: [tr.trLower('IĞDIR'), tr.trLower('İZMİR')],
        fold: [tr.foldKey('İstanbul'), tr.foldKey('ISTANBUL'), tr.foldKey('Çağrı')],
      };
    }, config);

    const expected = [];
    for (let me = 0; me < config.names.length; me++) expected.push(await encodePayload(config, me));
    expect(got.payloads, `${browserName}: payload lar Node ile aynı`).toEqual(expected);
    expect(got.tagFallback).toBe(got.tagSubtle);
    const codec = await import('../../app/js/core/codec.js');
    const bytes = new Uint8Array(200).map((_, i) => (i * 37 + 11) & 255);
    expect(got.tagSubtle).toBe(Buffer.from(await codec.hmacTag(bytes)).toString('hex'));
    expect(got.decoded).toEqual({ config, me: 3 });
    // Tarayıcı yereli Türkçe olmasa da (varsayılan en-US) dönüşüm Türkçe kurallarıyla.
    expect(got.upper).toEqual(['İSTANBUL', 'ILIK', 'SEN CASUSSUN']);
    expect(got.upper).toEqual([trUpper('istanbul'), trUpper('ılık'), trUpper('sen casussun')]);
    expect(got.lower).toEqual(['ığdır', 'izmir']);
    expect(got.lower).toEqual([trLower('IĞDIR'), trLower('İZMİR')]);
    expect(got.fold).toEqual([foldKey('İstanbul'), foldKey('ISTANBUL'), foldKey('Çağrı')]);
  });
});
