// Tüm oyuncuların linklerinden aynı isim listesi çıkar ve her turda "ilk soran" aynıdır; tur hash'i her telefonda aynıdır.
// + altın (golden) hash'ler: algoritma değişirse yakalanır (bkz. tests/helpers/golden.mjs).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { encodeLink, encodePayload, decodePayload, extractPayload } from '../../app/js/core/codec.js';
import { computeRound, roleFor, roundsHash, deckOrder, newGameConfig } from '../../app/js/core/game.js';
import { WORD_COUNT, WORDS_VERSION } from '../../app/js/core/wordlist.js';
import { createStore } from '../../app/js/core/store.js';
import { createFakeStorage } from '../helpers/fake-storage.mjs';
import { BASE_URL, SHARE_TEXT, MAX_NAMES, baseConfig, namesOf, isU32 } from '../helpers/fixtures.mjs';
import { makeTestRng, randomGame } from '../helpers/rand.mjs';
import { GOLDEN, GOLDEN_CONFIG, GOLDEN_CONFIG_FIXED, spyPartHash, askerHash, deckOrderHash } from '../helpers/golden.mjs';

/** Kurucunun configinden herkesin linkini üretir ve her linki "o oyuncunun telefonunda" çözer. */
async function distribute(config) {
  const phones = [];
  for (let i = 0; i < config.names.length; i++) {
    const link = await encodeLink(config, i, BASE_URL);
    // Oyuncu linki WhatsApp mesajı olarak alır.
    const decoded = await decodePayload(extractPayload(`${SHARE_TEXT}\n${link}`));
    phones.push({ link, ...decoded });
  }
  return phones;
}

describe('bir oyunun tüm linkleri', () => {
  test('her linkten aynı isim listesi ve aynı ayarlar çıkar; yalnızca `me` farklıdır', async () => {
    for (const config of [
      baseConfig(),
      baseConfig({ names: namesOf(3), spyMode: 0, showCategory: false }),
      baseConfig({ names: MAX_NAMES, spyMode: 11, deckCycle: 9, deckStart: WORD_COUNT - 1 }),
      baseConfig({ names: namesOf(6), spyMode: 0, showSpyCount: true }), // Random + sayı gösterilsin
      baseConfig({ names: namesOf(6), spyMode: 2, showSpyCount: false }), // sabit + sayı gizli
    ]) {
      const phones = await distribute(config);
      assert.equal(new Set(phones.map((p) => p.link)).size, config.names.length, 'her oyuncunun linki farklı olmalı');
      phones.forEach((phone, i) => {
        assert.equal(phone.me, i, 'link o oyuncuya bağlı');
        assert.strictEqual(phone.config.showSpyCount, config.showSpyCount, `oyuncu ${i}: "casus sayısı gösterilsin" ayarı`);
        assert.deepStrictEqual(phone.config.names, config.names, `oyuncu ${i}: isim listesi`);
        assert.deepStrictEqual(phone.config, config, `oyuncu ${i}: oyun tanımı`);
      });
      assert.deepEqual(phones.map((p) => p.me), config.names.map((_, i) => i));
    }
  });

  test('200 turda "ilk soran" bütün telefonlarda aynı; casus olmayanların kelimesi aynı', async () => {
    const config = baseConfig({ names: namesOf(7), spyMode: 0, showCategory: true });
    const phones = await distribute(config);
    for (let r = 0; r < 200; r++) {
      const truth = computeRound(config, r);
      // Her telefon YALNIZCA kendi çözdüğü config ile hesaplar.
      const views = phones.map((p) => roleFor(p.config, r, p.me));
      const askers = new Set(views.map((v) => v.firstAsker));
      const askerNames = new Set(views.map((v) => v.firstAskerName));
      assert.equal(askers.size, 1, `tur ${r}: ilk soran telefonlar arasında farklı`);
      assert.equal(askerNames.size, 1, `tur ${r}: ilk soranın ismi farklı`);
      assert.equal(views[0].firstAsker, truth.firstAsker);
      assert.equal(new Set(views.map((v) => v.spyCountShown)).size, 1, `tur ${r}: gösterilen casus sayısı herkeste aynı`);
      assert.equal(views[0].firstAskerName, config.names[truth.firstAsker]);
      assert.ok(truth.firstAsker >= 0 && truth.firstAsker < config.names.length);

      const spyPhones = phones.filter((_, i) => views[i].isSpy).map((p) => p.me);
      assert.deepEqual(spyPhones, truth.spies, `tur ${r}: casuslar`);
      const words = new Set(views.filter((v) => !v.isSpy).map((v) => v.word));
      assert.deepEqual([...words], [truth.word], `tur ${r}: casus olmayanların kelimesi`);
      for (const p of phones) assert.deepEqual(computeRound(p.config, r), truth, `tur ${r}: telefon ${p.me}`);
    }
  });

  test('roundsHash hangi oyuncunun linkinden hesaplanırsa hesaplansın aynı', async () => {
    const rng = makeTestRng(0x11a5);
    for (let i = 0; i < 20; i++) {
      const { config } = randomGame(rng, { wordCount: WORD_COUNT, wordsVersion: WORDS_VERSION });
      const phones = await distribute(config);
      const expected = roundsHash(config, 200);
      assert.match(expected, /^[0-9a-f]{8}$/);
      for (const p of phones) assert.equal(roundsHash(p.config, 200), expected, `oyun #${i}, telefon ${p.me}`);
    }
  });

  test('kurucunun store.createGame ile kurduğu oyun: linkler kurucunun configini taşır', async () => {
    const store = createStore(createFakeStorage());
    const game = store.createGame({ names: ['Çağrı', 'Işıl', 'Gülşen', 'İsmail', 'Ahmet'], me: 0, spyMode: 2, showCategory: true, mode: 'multi' });
    const phones = await distribute(game.config);
    for (const p of phones) {
      assert.deepStrictEqual(p.config, game.config);
      assert.equal(roundsHash(p.config, 100), roundsHash(game.config, 100));
    }
    for (let r = 0; r < 50; r++) {
      const hostView = roleFor(game.config, r, game.me);
      for (const p of phones) assert.equal(roleFor(p.config, r, p.me).firstAsker, hostView.firstAsker);
    }
  });

  test('farklı oyunların linkleri karışmaz: ilk soran dizisi ve hash farklı', async () => {
    const a = baseConfig({ names: namesOf(6) });
    const b = baseConfig({ names: namesOf(6), gameSeed: [a.gameSeed[0], a.gameSeed[1] + 1], sid: a.sid + 1 });
    assert.notEqual(roundsHash(a, 200), roundsHash(b, 200));
  });
});

describe('newGameConfig', () => {
  test('alanlar sözleşmeye uygun; sid ve oyun tohumu her oyunda yeni', () => {
    const deck = { seed: [0x0a0b0c0d, 0x01020304], cycle: 7, start: Math.min(5, WORD_COUNT - 1) };
    const seen = new Set();
    for (let i = 0; i < 50; i++) {
      const c = newGameConfig({ names: namesOf(5), spyMode: 2, showCategory: false, deck });
      assert.deepEqual(Object.keys(c).sort(), ['deckCycle', 'deckSeed', 'deckStart', 'gameSeed', 'names', 'showCategory', 'showSpyCount', 'sid', 'spyMode', 'v', 'wordsVersion']);
      assert.equal(c.showSpyCount, true, 'verilmezse varsayılan: sabit modda açık');
      assert.equal(c.v, 1);
      assert.ok(isU32(c.sid));
      assert.equal(c.wordsVersion, WORDS_VERSION);
      assert.deepEqual(c.deckSeed, deck.seed);
      assert.equal(c.deckCycle, 7);
      assert.equal(c.deckStart, deck.start);
      assert.ok(Array.isArray(c.gameSeed) && c.gameSeed.length === 2 && c.gameSeed.every(isU32));
      assert.deepEqual(c.names, namesOf(5));
      assert.equal(c.spyMode, 2);
      assert.equal(c.showCategory, false);
      seen.add(`${c.sid}:${c.gameSeed.join(':')}`);
    }
    assert.equal(seen.size, 50, 'sid / oyun tohumu crypto ile her seferinde yeni üretilmeli');
  });

  test('showSpyCount: verilmezse spyMode > 0 (sabit → açık, Random → kapalı); verilirse aynen', () => {
    const deck = { seed: [1, 2], cycle: 0, start: 0 };
    for (let k = 1; k <= 4; k++) assert.equal(newGameConfig({ names: namesOf(5), spyMode: k, showCategory: true, deck }).showSpyCount, true, `sabit ${k}`);
    assert.equal(newGameConfig({ names: namesOf(5), spyMode: 0, showCategory: true, deck }).showSpyCount, false, 'Random');
    for (const spyMode of [0, 2]) {
      for (const showSpyCount of [true, false]) {
        const c = newGameConfig({ names: namesOf(5), spyMode, showCategory: true, showSpyCount, deck });
        assert.strictEqual(c.showSpyCount, showSpyCount, `spyMode=${spyMode}, showSpyCount=${showSpyCount}`);
      }
    }
  });

  test('üretilen config doğrudan linke kodlanabilir', async () => {
    const c = newGameConfig({ names: MAX_NAMES, spyMode: 0, showCategory: true, deck: { seed: [1, 2], cycle: 0, start: 0 } });
    for (let me = 0; me < 12; me++) assert.deepStrictEqual(await decodePayload(await encodePayload(c, me)), { config: c, me });
  });
});

describe('roundsHash', () => {
  test('8 haneli küçük harf hex; deterministik', () => {
    const config = baseConfig();
    for (const count of [0, 1, 2, 50, 500]) {
      const h = roundsHash(config, count);
      assert.match(h, /^[0-9a-f]{8}$/, `count=${count}`);
      assert.equal(roundsHash(JSON.parse(JSON.stringify(config)), count), h);
    }
  });

  test('tur sayısı, oyun tohumu, deste tohumu, deste konumu, oyuncu sayısı ve casus ayarı hash i değiştirir', () => {
    const config = baseConfig({ names: namesOf(6), spyMode: 0 });
    const base = roundsHash(config, 300);
    const variants = {
      count: roundsHash(config, 301),
      gameSeedHi: roundsHash({ ...config, gameSeed: [config.gameSeed[0] ^ 1, config.gameSeed[1]] }, 300),
      gameSeedLo: roundsHash({ ...config, gameSeed: [config.gameSeed[0], config.gameSeed[1] ^ 1] }, 300),
      deckSeed: roundsHash({ ...config, deckSeed: [config.deckSeed[0], config.deckSeed[1] ^ 1] }, 300),
      deckStart: roundsHash({ ...config, deckStart: 1 }, 300),
      deckCycle: roundsHash({ ...config, deckCycle: 1 }, 300),
      players: roundsHash({ ...config, names: namesOf(7) }, 300),
      spyMode: roundsHash({ ...config, spyMode: 2 }, 300),
    };
    for (const [what, h] of Object.entries(variants)) assert.notEqual(h, base, `${what} değişince hash değişmeli`);
    assert.equal(new Set(Object.values(variants)).size, Object.keys(variants).length);
  });

  test('hash oturum kimliğinden, kelime listesi sürüm alanından, kategori anahtarından ve isimlerin yazımından bağımsız', () => {
    const config = baseConfig({ names: namesOf(5) });
    const base = roundsHash(config, 200);
    assert.equal(roundsHash({ ...config, sid: 1 }, 200), base);
    assert.equal(roundsHash({ ...config, showCategory: !config.showCategory }, 200), base);
    assert.equal(roundsHash({ ...config, showSpyCount: !config.showSpyCount }, 200), base);
    assert.equal(roundsHash({ ...config, names: ['a', 'b', 'c', 'd', 'e'] }, 200), base);
  });
});

describe('altın değerler (algoritma sabitliği)', () => {
  test('casus sayısı + casuslar — Random mod: 1.0 ile birebir aynı (kelime sayısından bağımsız)', () => {
    assert.equal(
      spyPartHash(computeRound, GOLDEN_CONFIG, GOLDEN.rounds),
      GOLDEN.spyHashRandom,
      'Casus sayısı / casus üretimi değişmiş: eski linkler artık başka roller verir (prng.js / game.js). ' +
        'Tur RNG sinin çekiliş sırası "casus sayısı, casuslar" olarak kalmalı.',
    );
  });

  test('casuslar — sabit 3 casus: 1.0 ile birebir aynı (kelime sayısından bağımsız)', () => {
    assert.equal(
      spyPartHash(computeRound, GOLDEN_CONFIG_FIXED, GOLDEN.rounds),
      GOLDEN.spyHashFixed,
      'Casus üretimi değişmiş (prng.js / game.js).',
    );
  });

  test('ilk soran dizisi — 1.1 şeması (casus ayarından bağımsız)', () => {
    assert.equal(
      askerHash(computeRound, GOLDEN_CONFIG, GOLDEN.rounds),
      GOLDEN.askerHash,
      '"İlk soran" üretimi değişmiş: telefonlar arası senkron kontrolü eski linklerle uyuşmaz (prng.js / game.js).',
    );
    assert.equal(askerHash(computeRound, GOLDEN_CONFIG_FIXED, GOLDEN.rounds), GOLDEN.askerHash, 'ilk soran casus modundan bağımsız olmalı');
  });

  test('deste karışımı — açık kelime sayılarıyla (WORD_COUNT a bağlı değil)', () => {
    for (const { cycle, wordCount, hash } of GOLDEN.deckHashes) {
      assert.equal(
        deckOrderHash(deckOrder, GOLDEN_CONFIG.deckSeed, cycle, wordCount),
        hash,
        `deckOrder(seed, ${cycle}, ${wordCount}) değişmiş: eski linkler artık başka kelimeler verir.`,
      );
    }
  });

  test('altın config bugünkü kelime listesiyle de geçerli (E2E karşılaştırmasında kullanılacak)', () => {
    assert.ok(GOLDEN_CONFIG.deckStart < WORD_COUNT, 'GOLDEN_CONFIG.deckStart kelime sayısından küçük olmalı');
    const h = roundsHash(GOLDEN_CONFIG, GOLDEN.rounds);
    assert.match(h, /^[0-9a-f]{8}$/);
    assert.equal(roundsHash({ ...GOLDEN_CONFIG, names: [...GOLDEN_CONFIG.names] }, GOLDEN.rounds), h);
  });

  test('elle doğrulanabilir küçük örnek: altın oyunun ilk turları ve 10 kartlık deste', () => {
    // GOLDEN.*Hash* ile aynı şeyi korur ama hata ayıklarken okunabilir.
    const spies = (config) => {
      const out = [];
      for (let r = 0; r < 5; r++) out.push(computeRound(config, r).spies.join('+'));
      return out;
    };
    assert.deepEqual(spies(GOLDEN_CONFIG), [...GOLDEN.firstSpiesRandom]);
    assert.deepEqual(spies(GOLDEN_CONFIG_FIXED), [...GOLDEN.firstSpiesFixed]);
    const askers = [];
    for (let r = 0; r < GOLDEN.firstAskers.length; r++) askers.push(computeRound(GOLDEN_CONFIG, r).firstAsker);
    assert.ok(GOLDEN.firstAskers.length >= 14, 'iki tam blokluk örnek sabitlenmiş olmalı');
    assert.deepEqual(askers, [...GOLDEN.firstAskers]);
    assert.deepEqual(Array.from(deckOrder(GOLDEN_CONFIG.deckSeed, 0, 10)), [...GOLDEN.deckOrder10]);
  });
});
