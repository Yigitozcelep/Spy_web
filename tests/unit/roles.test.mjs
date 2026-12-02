// Roller: casus olmayanların hepsi aynı kelimeyi görür; casuslar sadece kategoriyi (ya da hiçbir şeyi) görür.
// (SPEC "Roller", CONTRACT §2 RoleView / §6 roleFor)

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeRound, roleFor } from '../../app/js/core/game.js';
import { WORD_COUNT, wordByIndex } from '../../app/js/core/wordlist.js';
import { categoryName } from '../../app/js/categories.js';
import { baseConfig, namesOf } from '../helpers/fixtures.mjs';
import { makeTestRng, randomGame } from '../helpers/rand.mjs';

const ROLE_KEYS = ['category', 'firstAsker', 'firstAskerName', 'isSpy', 'spyCountShown', 'word'];
const ROUND_KEYS = ['category', 'categoryId', 'firstAsker', 'r', 'spies', 'spyCount', 'word', 'wordId', 'wordIndex'];

/** Bir turun tüm oyunculardaki görünümünü sözleşmeye göre denetler. */
function checkRound(config, r) {
  const n = config.names.length;
  const ctx = `n=${n}, spyMode=${config.spyMode}, showCategory=${config.showCategory}, showSpyCount=${config.showSpyCount}, tur ${r}`;
  const info = computeRound(config, r);

  assert.deepEqual(Object.keys(info).sort(), ROUND_KEYS, `${ctx}: RoundInfo alanları`);
  assert.equal(info.r, r, ctx);
  assert.ok(Number.isInteger(info.wordIndex) && info.wordIndex >= 0 && info.wordIndex < WORD_COUNT, `${ctx}: wordIndex`);
  const w = wordByIndex(info.wordIndex);
  assert.equal(info.wordId, w.id, ctx);
  assert.equal(info.word, w.word, ctx);
  assert.equal(info.categoryId, w.categoryId, ctx);
  assert.equal(info.category, categoryName(w.categoryId), ctx);
  assert.ok(typeof info.word === 'string' && info.word.length > 0, `${ctx}: kelime boş`);
  assert.ok(typeof info.category === 'string' && info.category.length > 0, `${ctx}: kategori adı boş`);
  assert.equal(info.spies.length, info.spyCount, ctx);
  assert.ok(info.spyCount >= 1 && info.spyCount <= n - 1, `${ctx}: spyCount=${info.spyCount}`);
  assert.ok(Number.isInteger(info.firstAsker) && info.firstAsker >= 0 && info.firstAsker < n, `${ctx}: firstAsker=${info.firstAsker}`);

  const views = config.names.map((_, me) => roleFor(config, r, me));
  const spySeats = [];
  views.forEach((view, me) => {
    const who = `${ctx}, oyuncu ${me}`;
    assert.deepEqual(Object.keys(view).sort(), ROLE_KEYS, `${who}: RoleView alanları`);
    assert.equal(typeof view.isSpy, 'boolean', who);
    if (view.isSpy) {
      spySeats.push(me);
      assert.equal(view.word, null, `${who}: casus kelimeyi görmemeli`);
      if (config.showCategory) assert.equal(view.category, info.category, `${who}: casus kategoriyi görmeli`);
      else assert.equal(view.category, null, `${who}: ayar kapalıyken casus kategoriyi görmemeli`);
    } else {
      assert.equal(view.word, info.word, `${who}: casus olmayan aynı kelimeyi görmeli`);
      assert.equal(view.category, info.category, `${who}: casus olmayan kategoriyi görmeli`);
    }
    // "Casus sayısı gösterilsin" açıksa o turun GERÇEK casus sayısı herkese gösterilir (Random modda da);
    // kapalıysa kimseye, hiçbir modda gösterilmez (§14.2).
    assert.equal(view.spyCountShown, config.showSpyCount ? info.spyCount : null, `${who}: spyCountShown`);
    // İlk soran herkes için aynı.
    assert.equal(view.firstAsker, info.firstAsker, `${who}: firstAsker`);
    assert.equal(view.firstAskerName, config.names[info.firstAsker], `${who}: firstAskerName`);
  });
  assert.deepEqual(spySeats, Array.from(info.spies), `${ctx}: isSpy olanlar = spies`);
  if (config.spyMode > 0) assert.equal(spySeats.length, config.spyMode, `${ctx}: sabit modda casus sayısı`);

  // Casus olmayanların hepsi aynı kelime + kategoriyi görür.
  const innocentViews = new Set(views.filter((v) => !v.isSpy).map((v) => `${v.word}|${v.category}`));
  assert.equal(innocentViews.size, 1, `${ctx}: casus olmayanlar farklı şeyler görüyor`);
  // Casusların görünümü birbirinin aynısıdır (birbirlerini bilmezler; görünümde başka casus bilgisi yok).
  const spyViews = new Set(views.filter((v) => v.isSpy).map((v) => JSON.stringify(v)));
  assert.equal(spyViews.size, 1, `${ctx}: casus görünümleri aynı olmalı`);
  return info;
}

describe('roleFor', () => {
  test('her oyuncu sayısı × her casus ayarı × kategori anahtarı × casus sayısı anahtarı: 30 tur', () => {
    for (let n = 3; n <= 12; n++) {
      for (let spyMode = 0; spyMode <= n - 1; spyMode++) {
        for (const showCategory of [true, false]) {
          for (const showSpyCount of [true, false]) {
            const config = baseConfig({ names: namesOf(n), spyMode, showCategory, showSpyCount, gameSeed: [n * 97 + spyMode, showCategory ? 1 : 2] });
            for (let r = 0; r < 30; r++) checkRound(config, r);
          }
        }
      }
    }
  });

  test('300 rastgele oyun (rastgele isimler, tohumlar, deste konumu)', () => {
    const rng = makeTestRng(0x201e5);
    for (let i = 0; i < 300; i++) {
      const { config } = randomGame(rng, { wordCount: WORD_COUNT });
      for (let k = 0; k < 12; k++) checkRound(config, rng.int(3 * WORD_COUNT + 50));
    }
  });

  test('uzun oyun: ilk 1200 turun tamamı tutarlı (deste yeniden karışırken de)', () => {
    const config = baseConfig({ names: namesOf(7), spyMode: 0, showCategory: true, deckStart: Math.floor(WORD_COUNT / 3) });
    for (let r = 0; r < 1200; r++) checkRound(config, r);
  });

  test('casus görünümünde kelime hiçbir alanda geçmez', () => {
    const config = baseConfig({ names: namesOf(6), spyMode: 2, showCategory: true });
    for (let r = 0; r < Math.min(WORD_COUNT, 300); r++) {
      const info = computeRound(config, r);
      for (const me of info.spies) {
        const view = roleFor(config, r, me);
        for (const [key, value] of Object.entries(view)) {
          if (key === 'category' || key === 'firstAskerName') continue; // kategori adı / oyuncu ismi kelimeyle çakışabilir
          assert.notEqual(value, info.word, `tur ${r}: casusun '${key}' alanında kelime var`);
        }
        assert.equal(view.word, null);
      }
    }
  });

  test('gösterim KAPALI: Random modda da sabit modda da spyCountShown her zaman null (sayı görünümden çıkarılamaz)', () => {
    for (const spyMode of [0, 1, 3, 7]) {
      const config = baseConfig({ names: namesOf(8), spyMode, showSpyCount: false });
      for (let r = 0; r < 300; r++) {
        for (let me = 0; me < 8; me++) {
          const view = roleFor(config, r, me);
          assert.strictEqual(view.spyCountShown, null, `spyMode=${spyMode}, tur ${r}, oyuncu ${me}`);
          // Görünümün başka hiçbir alanı da sayıyı taşımaz.
          assert.deepEqual(Object.keys(view).sort(), ROLE_KEYS);
        }
      }
    }
  });

  test('gösterim AÇIK + sabit mod: "Bu turda k casus var" — spyCountShown = k, casus olana da olmayana da', () => {
    const config = baseConfig({ names: namesOf(6), spyMode: 2, showSpyCount: true });
    for (let r = 0; r < 100; r++) {
      const shown = new Set(config.names.map((_, me) => roleFor(config, r, me).spyCountShown));
      assert.deepEqual([...shown], [2]);
    }
  });

  test('gösterim AÇIK + Random mod: herkes o turun GERÇEK casus sayısını görür; sayı turdan tura değişir', () => {
    const config = baseConfig({ names: namesOf(6), spyMode: 0, showSpyCount: true });
    const seen = new Set();
    for (let r = 0; r < 400; r++) {
      const info = computeRound(config, r);
      const views = config.names.map((_, me) => roleFor(config, r, me));
      for (const view of views) assert.strictEqual(view.spyCountShown, info.spyCount, `tur ${r}`);
      assert.equal(views.filter((v) => v.isSpy).length, info.spyCount, `tur ${r}: gösterilen sayı = gerçek casus sayısı`);
      assert.ok(Number.isInteger(info.spyCount) && info.spyCount >= 1 && info.spyCount <= 5);
      seen.add(info.spyCount);
    }
    assert.ok(seen.size >= 3, `Random modda sayı değişmeli, görülenler: ${[...seen]}`);
  });

  test('showSpyCount yalnızca gösterimi etkiler: kelime, casuslar ve ilk soran aynı kalır', () => {
    for (const spyMode of [0, 2]) {
      const on = baseConfig({ names: namesOf(7), spyMode, showSpyCount: true });
      const off = { ...on, showSpyCount: false };
      for (let r = 0; r < 200; r++) {
        assert.deepEqual(computeRound(on, r), computeRound(off, r), `spyMode=${spyMode}, tur ${r}`);
        for (let me = 0; me < 7; me++) {
          const a = roleFor(on, r, me);
          const b = roleFor(off, r, me);
          assert.deepEqual({ ...a, spyCountShown: null }, b);
        }
      }
    }
  });

  test('aynı (config, tur, oyuncu) her çağrıda aynı görünümü verir; dönen nesneyi değiştirmek sonrakini etkilemez', () => {
    const config = baseConfig({ names: namesOf(5), spyMode: 0 });
    const a = roleFor(config, 17, 3);
    const copy = JSON.parse(JSON.stringify(a));
    a.word = 'x';
    a.isSpy = !a.isSpy;
    const info = computeRound(config, 17);
    info.spies.push(99);
    info.spies.length = 0;
    assert.deepEqual(roleFor(config, 17, 3), copy);
    assert.ok(computeRound(config, 17).spies.length >= 1);
  });

  test('roleFor config nesnesini değiştirmez', () => {
    const config = baseConfig({ names: namesOf(5), spyMode: 0 });
    const before = JSON.stringify(config);
    Object.freeze(config);
    Object.freeze(config.names);
    Object.freeze(config.deckSeed);
    Object.freeze(config.gameSeed);
    for (let r = 0; r < 20; r++) for (let me = 0; me < 5; me++) roleFor(config, r, me);
    assert.equal(JSON.stringify(config), before);
  });

  test('turlar arasında kelime, casuslar ve ilk soran değişir', () => {
    const config = baseConfig({ names: namesOf(6), spyMode: 1 });
    const words = new Set();
    const spies = new Set();
    const askers = new Set();
    for (let r = 0; r < Math.min(WORD_COUNT, 60); r++) {
      const info = computeRound(config, r);
      words.add(info.word);
      spies.add(info.spies[0]);
      askers.add(info.firstAsker);
    }
    assert.equal(words.size, Math.min(WORD_COUNT, 60), 'aynı karışımda kelime tekrar etmemeli');
    assert.equal(spies.size, 6, 'herkes bir ara casus olmalı');
    assert.equal(askers.size, 6, 'herkes bir ara ilk soran olmalı');
  });
});
