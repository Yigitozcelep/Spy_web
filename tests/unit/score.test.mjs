// Puan: "Casus kazandı" o turun casuslarına +1; "Kaybetti" ve "Pas" kimseye puan vermez. Sayfa yenilenince veri kaybolmaz.
// (SPEC "Puan", CONTRACT §2 puan kuralı, §6 computeScores, §8 store)

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeScores, computeRound } from '../../app/js/core/game.js';
import { createStore } from '../../app/js/core/store.js';
import { createFakeStorage } from '../helpers/fake-storage.mjs';
import { baseConfig, namesOf, STORAGE_KEY, tryCall } from '../helpers/fixtures.mjs';
import { makeTestRng, randomGame } from '../helpers/rand.mjs';
import { WORD_COUNT, WORDS_VERSION } from '../../app/js/core/wordlist.js';

const ROW_KEYS = ['index', 'name', 'points', 'rank', 'spyRounds', 'winner', 'wins'];

/** Sözleşmedeki puan kuralının bağımsız hesabı: oyuncu sırasına göre { points, spyRounds, wins }. */
function tally(config, results) {
  const stats = config.names.map(() => ({ points: 0, spyRounds: 0, wins: 0 }));
  for (const [r, code] of Object.entries(results)) {
    if (code !== 'W' && code !== 'L') continue;
    for (const s of computeRound(config, Number(r)).spies) {
      stats[s].spyRounds++;
      if (code === 'W') {
        stats[s].points++;
        stats[s].wins++;
      }
    }
  }
  return stats;
}

/** computeScores çıktısını sözleşmeye göre eksiksiz denetler. */
function checkScores(config, results, ctx = '') {
  const rows = computeScores(config, results);
  const n = config.names.length;
  assert.ok(Array.isArray(rows), `${ctx}: dizi olmalı`);
  assert.equal(rows.length, n, `${ctx}: her oyuncu için bir satır`);
  const stats = tally(config, results);
  const seen = new Set();
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), ROW_KEYS, `${ctx}: ScoreRow alanları`);
    assert.ok(Number.isInteger(row.index) && row.index >= 0 && row.index < n, `${ctx}: index`);
    assert.ok(!seen.has(row.index), `${ctx}: oyuncu ${row.index} iki kez`);
    seen.add(row.index);
    assert.equal(row.name, config.names[row.index], `${ctx}: isim`);
    assert.equal(row.points, stats[row.index].points, `${ctx}: ${row.name} puan`);
    assert.equal(row.spyRounds, stats[row.index].spyRounds, `${ctx}: ${row.name} casus olduğu tur`);
    assert.equal(row.wins, stats[row.index].wins, `${ctx}: ${row.name} kazanma`);
    assert.equal(row.points, row.wins, `${ctx}: points = wins`);
    assert.ok(row.wins <= row.spyRounds, `${ctx}: wins ≤ spyRounds`);
  }
  // Sıralama: puan azalan, eşitlikte spyRounds artan, sonra index artan.
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1];
    const b = rows[i];
    const ordered =
      a.points > b.points ||
      (a.points === b.points && (a.spyRounds < b.spyRounds || (a.spyRounds === b.spyRounds && a.index < b.index)));
    assert.ok(ordered, `${ctx}: sıralama bozuk (${JSON.stringify(a)} → ${JSON.stringify(b)})`);
  }
  // rank: 1'den başlar, eşit puanlılar aynı rank; düşük puan daha büyük rank ("1,1,3" ya da "1,1,2" ikisi de olur).
  assert.equal(rows[0].rank, 1, `${ctx}: ilk satırın rank'i 1`);
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].points === rows[i - 1].points) assert.equal(rows[i].rank, rows[i - 1].rank, `${ctx}: eşit puan aynı rank`);
    else {
      assert.ok(rows[i].rank > rows[i - 1].rank, `${ctx}: düşük puanın rank'i büyük olmalı`);
      assert.ok(rows[i].rank === i + 1 || rows[i].rank === rows[i - 1].rank + 1, `${ctx}: rank ${rows[i].rank} (satır ${i})`);
    }
  }
  // winner: en yüksek puanlı ve puanı > 0 olan herkes.
  const top = Math.max(...rows.map((r) => r.points));
  for (const row of rows) assert.equal(row.winner, top > 0 && row.points === top, `${ctx}: ${row.name} winner`);
  return rows;
}

describe('computeScores', () => {
  test("'W' tam olarak o turun casuslarına +1 verir, başka kimseye vermez", () => {
    for (const spyMode of [1, 2, 3, 0]) {
      const config = baseConfig({ names: namesOf(6), spyMode });
      for (let r = 0; r < 40; r++) {
        const { spies } = computeRound(config, r);
        const rows = checkScores(config, { [r]: 'W' }, `spyMode=${spyMode}, tur ${r}`);
        for (const row of rows) {
          const isSpy = spies.includes(row.index);
          assert.equal(row.points, isSpy ? 1 : 0, `spyMode=${spyMode}, tur ${r}: ${row.name}`);
          assert.equal(row.wins, isSpy ? 1 : 0);
          assert.equal(row.spyRounds, isSpy ? 1 : 0);
          assert.equal(row.winner, isSpy);
          assert.equal(row.rank, isSpy ? 1 : row.rank);
        }
        assert.equal(rows.filter((x) => x.points === 1).length, spies.length);
      }
    }
  });

  test("'L' kimseye puan vermez ama casusluk turu sayılır; kazanan yoktur", () => {
    const config = baseConfig({ names: namesOf(5), spyMode: 2 });
    for (let r = 0; r < 30; r++) {
      const { spies } = computeRound(config, r);
      const rows = checkScores(config, { [r]: 'L' }, `tur ${r}`);
      for (const row of rows) {
        assert.equal(row.points, 0);
        assert.equal(row.wins, 0);
        assert.equal(row.spyRounds, spies.includes(row.index) ? 1 : 0);
        assert.equal(row.winner, false, 'kimse puan almadıysa kazanan yok');
        assert.equal(row.rank, 1, 'herkes eşit: rank 1');
      }
    }
  });

  test("'P' (pas) hiçbir şeye sayılmaz", () => {
    const config = baseConfig({ names: namesOf(5), spyMode: 2 });
    const results = {};
    for (let r = 0; r < 30; r++) results[r] = 'P';
    const rows = checkScores(config, results);
    for (const row of rows) {
      assert.deepEqual(
        { points: row.points, wins: row.wins, spyRounds: row.spyRounds, winner: row.winner, rank: row.rank },
        { points: 0, wins: 0, spyRounds: 0, winner: false, rank: 1 },
      );
    }
    // Hiç puan yokken sıra oyuncu sırasıdır.
    assert.deepEqual(rows.map((r) => r.index), [0, 1, 2, 3, 4]);
  });

  test('sonuç yokken: herkes 0 puan, kazanan yok, oyuncu sırasıyla', () => {
    const config = baseConfig();
    for (const results of [{}, undefined, null]) {
      const rows = computeScores(config, results ?? {});
      assert.deepEqual(rows.map((r) => r.index), [0, 1, 2, 3, 4]);
      assert.ok(rows.every((r) => r.points === 0 && r.spyRounds === 0 && r.wins === 0 && r.winner === false && r.rank === 1));
    }
  });

  test('karışık sonuçlar (W/L/P, atlanmış turlar): toplamlar, sıralama, rank ve kazanan sözleşmeye uygun', () => {
    const rng = makeTestRng(0x5c02e);
    for (let i = 0; i < 200; i++) {
      const { config } = randomGame(rng, { wordCount: WORD_COUNT });
      const results = {};
      const rounds = rng.range(0, 40);
      for (let r = 0; r < rounds; r++) {
        const roll = rng.int(10);
        if (roll < 4) results[r] = 'W';
        else if (roll < 7) results[r] = 'L';
        else if (roll < 9) results[r] = 'P';
        // roll 9: sonuç girilmemiş tur
      }
      checkScores(config, results, `oyun #${i}`);
    }
  });

  test('toplam puan = W turlarındaki casus sayılarının toplamı', () => {
    const config = baseConfig({ names: namesOf(8), spyMode: 0 });
    const results = {};
    let expected = 0;
    let spyRounds = 0;
    for (let r = 0; r < 120; r++) {
      const code = ['W', 'L', 'P'][r % 3];
      results[r] = code;
      const k = computeRound(config, r).spyCount;
      if (code === 'W') expected += k;
      if (code !== 'P') spyRounds += k;
    }
    const rows = checkScores(config, results);
    assert.equal(rows.reduce((a, r) => a + r.points, 0), expected);
    assert.equal(rows.reduce((a, r) => a + r.spyRounds, 0), spyRounds);
  });

  test('eşitlik: aynı puanda az casusluk yapan önde; birden çok kazanan olabilir', () => {
    // 3 oyuncu, 1 casus: her oyuncuya ayrı turlarda sonuç yaz.
    const config = baseConfig({ names: namesOf(3), spyMode: 1 });
    const roundsOf = [[], [], []];
    for (let r = 0; roundsOf.some((l) => l.length < 3); r++) roundsOf[computeRound(config, r).spies[0]].push(r);
    // Oyuncu 0: 1 W + 1 L (1 puan, 2 casusluk) — Oyuncu 1: 1 W (1 puan, 1 casusluk) — Oyuncu 2: 1 L (0 puan)
    const results = {
      [roundsOf[0][0]]: 'W',
      [roundsOf[0][1]]: 'L',
      [roundsOf[1][0]]: 'W',
      [roundsOf[2][0]]: 'L',
      [roundsOf[2][1]]: 'P',
    };
    const rows = checkScores(config, results);
    assert.deepEqual(rows.map((r) => r.index), [1, 0, 2]);
    assert.deepEqual(rows.map((r) => r.points), [1, 1, 0]);
    assert.deepEqual(rows.map((r) => r.spyRounds), [1, 2, 1]);
    assert.deepEqual(rows.map((r) => r.winner), [true, true, false]);
    assert.equal(rows[0].rank, 1);
    assert.equal(rows[1].rank, 1);
    assert.ok(rows[2].rank > 1);
  });

  test('sonuç anahtarları metin de olabilir (JSON dan geri okunan depo)', () => {
    const config = baseConfig({ names: namesOf(4), spyMode: 1 });
    const results = { 0: 'W', 1: 'L', 2: 'W', 5: 'W' };
    const viaJson = JSON.parse(JSON.stringify(results));
    assert.deepEqual(computeScores(config, viaJson), computeScores(config, results));
    checkScores(config, viaJson);
  });

  test('computeScores girdileri değiştirmez ve her çağrıda yeni nesneler döndürür', () => {
    const config = baseConfig();
    const results = { 0: 'W', 1: 'L' };
    const before = JSON.stringify({ config, results });
    const a = computeScores(config, results);
    a[0].points = 99;
    a.pop();
    const b = computeScores(config, results);
    assert.equal(b.length, 5);
    assert.ok(b.every((r) => r.points <= 1));
    assert.equal(JSON.stringify({ config, results }), before);
  });
});

describe('store: sonuçlar ve kalıcılık', () => {
  const multi = (extra = {}) => ({ names: namesOf(5), me: 1, spyMode: 2, showCategory: true, mode: 'multi', ...extra });
  const single = (extra = {}) => ({ names: namesOf(4), me: null, spyMode: 1, showCategory: false, mode: 'single', ...extra });

  test('tek anahtar (spy.v1) altında tek JSON; her değişiklik anında yazılır', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    store.createGame(multi());
    assert.deepEqual(storage.keys(), [STORAGE_KEY]);
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY));
    assert.ok(parsed && typeof parsed === 'object' && !Array.isArray(parsed));

    let last = storage.getItem(STORAGE_KEY);
    const changed = (what) => {
      const now = storage.getItem(STORAGE_KEY);
      assert.notEqual(now, last, `${what} sonrası depo anında güncellenmeli`);
      assert.doesNotThrow(() => JSON.parse(now));
      last = now;
    };
    store.setRound(0);
    changed('setRound(0)');
    store.setResult(0, 'W');
    changed('setResult');
    store.setRound(1);
    changed('setRound(1)');
    store.setDist(0, { sent: true });
    changed('setDist');
    store.finishGame();
    changed('finishGame');
    assert.deepEqual(storage.keys(), [STORAGE_KEY]);
  });

  test('yenileme: tur, sonuçlar, dağıtım işaretleri ve oyunun tamamı kaybolmaz (multi, kurucu)', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    const created = store.createGame(multi());
    assert.equal(created.role, 'host');
    assert.equal(created.mode, 'multi');
    assert.equal(created.me, 1);
    assert.equal(created.round, 0);
    assert.equal(created.maxRound, -1);
    assert.deepEqual(created.results, {});
    assert.equal(typeof created.createdAt, 'number');

    store.setDist(0, { sent: true });
    store.setDist(2, { scanned: true });
    store.setDist(3, { sent: true });
    store.setDist(3, { scanned: true });
    store.setRound(0);
    store.setResult(0, 'W');
    store.setRound(1);
    store.setResult(1, 'L');
    store.setRound(2);
    store.setResult(2, 'P');
    store.setRound(3);
    const g = store.setRound(2); // geri dön
    assert.equal(g.round, 2);
    assert.equal(g.maxRound, 3);
    assert.deepEqual(g.results, { 0: 'W', 1: 'L', 2: 'P' });
    assert.deepEqual(g.dist[0], { sent: true, scanned: false });
    assert.deepEqual(g.dist[2], { sent: false, scanned: true });
    assert.deepEqual(g.dist[3], { sent: true, scanned: true });
    assert.deepStrictEqual(g.config, created.config);

    // "Sayfa yenilendi": aynı depo üzerinde yeni store.
    const reloaded = createStore(storage);
    const again = reloaded.getGame();
    assert.deepStrictEqual(again, g);
    assert.deepStrictEqual(again, store.getGame());
    // Yenilemeden sonra da devam edilebilir.
    reloaded.setResult(3, 'W');
    assert.deepEqual(createStore(storage).getGame().results, { 0: 'W', 1: 'L', 2: 'P', 3: 'W' });
  });

  test('sonuç değiştirilebilir (yanlış basıldıysa) ve son değer kalır', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    store.createGame(multi());
    store.setRound(0);
    store.setResult(0, 'W');
    store.setResult(0, 'L');
    assert.deepEqual(createStore(storage).getGame().results, { 0: 'L' });
  });

  test('yenileme: tek telefon modunda kimin baktığı (seen) kaybolmaz', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    const created = store.createGame(single());
    assert.equal(created.mode, 'single');
    assert.equal(created.role, 'host');
    assert.equal(created.me, null);
    store.setRound(0);
    store.markSeen(0, 2);
    store.markSeen(0, 0);
    store.markSeen(0, 2); // ikinci kez işaretlemek tekrar eklemez
    store.setResult(0, 'W');
    store.setRound(1);
    const g = store.markSeen(1, 3);
    assert.deepEqual([...g.seen[0]].sort(), [0, 2]);
    assert.deepEqual(g.seen[1], [3]);

    const again = createStore(storage).getGame();
    assert.deepStrictEqual(again, g);
    assert.deepEqual([...again.seen[0]].sort(), [0, 2]);
    assert.deepEqual(again.results, { 0: 'W' });
    assert.equal(again.round, 1);
  });

  test('finishGame: tabloyu döndürür, lastResult a yazar, oyunu kapatır', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    const game = store.createGame(multi());
    const results = { 0: 'W', 1: 'L', 2: 'P', 3: 'W', 4: 'W' };
    for (const [r, code] of Object.entries(results)) {
      store.setRound(Number(r));
      store.setResult(Number(r), code);
    }
    store.setRound(5); // sonucu girilmemiş tur
    assert.equal(store.getLastResult(), null);

    const t0 = Date.now();
    const result = store.finishGame();
    assert.deepEqual(Object.keys(result).sort(), ['finishedAt', 'mode', 'names', 'rounds', 'rows']);
    assert.equal(result.mode, 'multi');
    assert.deepEqual(result.names, game.config.names);
    assert.equal(result.rounds, 4, "rounds = sonucu 'W'/'L' olan tur sayısı (pas ve boş turlar sayılmaz)");
    assert.ok(Number.isFinite(result.finishedAt) && Math.abs(result.finishedAt - t0) < 60_000, 'finishedAt şimdiki zaman (ms)');
    assert.deepStrictEqual(result.rows, computeScores(game.config, results));
    checkScores(game.config, results);
    // 'W' turlarının casusları puan almış olmalı.
    const points = new Array(5).fill(0);
    for (const r of [0, 3, 4]) for (const s of computeRound(game.config, r).spies) points[s]++;
    for (const row of result.rows) assert.equal(row.points, points[row.index]);

    assert.equal(store.getGame(), null, 'oyun kapanmalı');
    assert.deepStrictEqual(store.getLastResult(), result);
    // Yenilemeden sonra da "Son oyunun sonucu" durur.
    const reloaded = createStore(storage);
    assert.equal(reloaded.getGame(), null);
    assert.deepStrictEqual(reloaded.getLastResult(), result);
    // Dönen sonuç kopyadır.
    result.rows[0].points = 999;
    result.names.push('x');
    assert.notEqual(store.getLastResult().rows[0].points, 999);
    assert.equal(store.getLastResult().names.length, 5);
  });

  test('finishGame tek telefon modunda da çalışır; yeni oyun kurulunca son sonuç durur', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    const game = store.createGame(single());
    store.setRound(0);
    store.setResult(0, 'W');
    const result = store.finishGame();
    assert.equal(result.mode, 'single');
    assert.equal(result.rounds, 1);
    assert.deepStrictEqual(result.rows, computeScores(game.config, { 0: 'W' }));
    store.createGame(multi());
    assert.deepStrictEqual(store.getLastResult(), result);
    assert.deepStrictEqual(createStore(storage).getLastResult(), result);
  });

  test('hiç tur oynanmadan biten oyun: herkes 0, kazanan yok', () => {
    const store = createStore(createFakeStorage());
    store.createGame(multi());
    const result = store.finishGame();
    assert.equal(result.rounds, 0);
    assert.ok(result.rows.every((r) => r.points === 0 && r.winner === false));
  });

  test('yalnızca kurucu sonuç girebilir / oyunu bitirebilir (oyuncu telefonu yapamaz)', () => {
    const host = createStore(createFakeStorage());
    const game = host.createGame(multi());
    const storage = createFakeStorage();
    const player = createStore(storage);
    assert.equal(player.importLink({ config: game.config, me: 3 }).status, 'ok');
    player.setRound(0);
    const before = player.getGame();

    tryCall(() => player.setResult(0, 'W')); // fırlatabilir ya da yok sayabilir; her iki durumda da etkisi olmamalı
    assert.deepEqual(player.getGame().results, {}, 'oyuncu telefonu sonuç kaydedememeli');
    tryCall(() => player.finishGame());
    assert.deepStrictEqual(player.getGame(), before, 'oyuncu telefonu oyunu bitirememeli');
    assert.equal(player.getLastResult(), null, 'oyuncu telefonunda skor tablosu oluşmamalı');
    assert.deepStrictEqual(createStore(storage).getGame(), before);
    assert.equal(createStore(storage).getLastResult(), null);
  });

  test('geçersiz sonuç kodu kaydedilmez', () => {
    const store = createStore(createFakeStorage());
    store.createGame(multi());
    store.setRound(0);
    for (const bad of ['X', 'w', '', null, undefined, 1]) tryCall(() => store.setResult(0, bad));
    assert.deepEqual(store.getGame().results, {});
    tryCall(() => store.setResult(-1, 'W'));
    tryCall(() => store.setResult(1.5, 'W'));
    assert.deepEqual(store.getGame().results, {});
  });

  test('oyun yokken finishGame / setResult hata verir ya da etkisizdir; depo bozulmaz', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    tryCall(() => store.finishGame());
    tryCall(() => store.setResult(0, 'W'));
    tryCall(() => store.setRound(1));
    assert.equal(store.getGame(), null);
    assert.equal(store.getLastResult(), null);
    assert.doesNotThrow(() => store.leaveGame());
  });

  test('kelime listesi sürümü eski olan kayıtlı oyun yine döner (UI "Uygulamayı güncelle" der)', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    store.createGame(multi());
    store.setRound(0);
    store.setResult(0, 'W');
    // Depodaki oyunun wordsVersion alanını değiştir (uygulama güncellenmiş gibi).
    const state = JSON.parse(storage.getItem(STORAGE_KEY));
    const patch = (node) => {
      if (!node || typeof node !== 'object') return 0;
      let count = 0;
      if (!Array.isArray(node) && 'names' in node && 'gameSeed' in node && 'wordsVersion' in node) {
        node.wordsVersion = (node.wordsVersion ^ 0x0f0f0f0f) >>> 0;
        count++;
      }
      for (const v of Object.values(node)) count += patch(v);
      return count;
    };
    assert.ok(patch(state) >= 1, 'depoda oyun configi bulunamadı');
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    const g = createStore(storage).getGame();
    assert.ok(g, 'oyun kaybolmamalı');
    assert.notEqual(g.config.wordsVersion, WORDS_VERSION);
    assert.deepEqual(g.results, { 0: 'W' });
  });
});
