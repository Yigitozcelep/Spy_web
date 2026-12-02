// prng.js: sfc32, ısınma, sapmasız sınırlı sayı, Fisher–Yates — ve game.js'in çekiliş sırası (CONTRACT §4, §6).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as prng from '../../app/js/core/prng.js';
import * as game from '../../app/js/core/game.js';
import { WORD_COUNT } from '../../app/js/core/wordlist.js';
import { baseConfig, namesOf, isU32 } from '../helpers/fixtures.mjs';
import { makeTestRng } from '../helpers/rand.mjs';

const { sfc32, makeRng, boundedInt, shuffleInPlace, randomU32, randomSeed64 } = prng;
const DECK_TAG = prng.DECK_TAG ?? game.DECK_TAG;
const ROUND_TAG = prng.ROUND_TAG ?? game.ROUND_TAG;

/** sfc32'nin BigInt ile yazılmış bağımsız referansı (32 bit taşmalar açıkça maskelenir). */
function sfc32Ref(a, b, c, d) {
  const M = 0xffffffffn;
  let A = BigInt(a >>> 0);
  let B = BigInt(b >>> 0);
  let C = BigInt(c >>> 0);
  let D = BigInt(d >>> 0);
  return {
    next() {
      const t = (A + B + D) & M;
      D = (D + 1n) & M;
      A = B ^ (B >> 9n);
      B = (C + ((C << 3n) & M)) & M;
      C = (((C << 21n) & M) | (C >> 11n)) & M;
      C = (C + t) & M;
      return Number(t);
    },
  };
}

describe('sfc32 / makeRng', () => {
  test('sfc32 çıktıları uint32 ve BigInt referansıyla birebir aynı', () => {
    const t = makeTestRng(0x5fc);
    const seeds = [[0, 0, 0, 0], [1, 2, 3, 4], [0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff], [0x80000000, 0x7fffffff, 0, 1]];
    for (let i = 0; i < 30; i++) seeds.push([t.u32(), t.u32(), t.u32(), t.u32()]);
    for (const seed of seeds) {
      const a = sfc32(...seed);
      const b = sfc32Ref(...seed);
      for (let i = 0; i < 300; i++) {
        const x = a.next();
        assert.ok(isU32(x), `uint32 olmalı: ${x}`);
        assert.equal(x, b.next(), `tohum ${seed}, adım ${i}`);
      }
    }
  });

  test('makeRng = sfc32 + 20 adım ısınma', () => {
    const seed = [0x0badf00d, 0xcafebabe, 7, 0x12345678];
    const warm = makeRng(...seed);
    const ref = sfc32Ref(...seed);
    for (let i = 0; i < 20; i++) ref.next();
    for (let i = 0; i < 100; i++) assert.equal(warm.next(), ref.next(), `adım ${i}`);
  });

  test('aynı tohum aynı diziyi, farklı tohum (dört alanın her biri) farklı diziyi verir', () => {
    const take = (rng, k = 8) => Array.from({ length: k }, () => rng.next()).join(',');
    const base = take(makeRng(1, 2, 3, 4));
    assert.equal(take(makeRng(1, 2, 3, 4)), base);
    for (const seed of [[2, 2, 3, 4], [1, 3, 3, 4], [1, 2, 4, 4], [1, 2, 3, 5]]) assert.notEqual(take(makeRng(...seed)), base, `${seed}`);
  });

  test('alan ayrımı: deste ve tur etiketleri farklı sabitler', (t) => {
    if (DECK_TAG === undefined || ROUND_TAG === undefined) {
      t.skip('DECK_TAG / ROUND_TAG dışa aktarılmamış');
      return;
    }
    assert.ok(isU32(DECK_TAG) && isU32(ROUND_TAG));
    assert.notEqual(DECK_TAG, ROUND_TAG);
  });
});

describe('boundedInt', () => {
  test('her zaman 0..n-1 aralığında tamsayı; n = 1 → 0', () => {
    const rng = makeRng(9, 8, 7, 6);
    for (const n of [1, 2, 3, 5, 7, 12, 100, 1000, 1031, 65536, 0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff]) {
      for (let i = 0; i < 400; i++) {
        const x = boundedInt(rng, n);
        assert.ok(Number.isInteger(x) && x >= 0 && x < n, `n=${n}: ${x}`);
      }
    }
    assert.equal(boundedInt(rng, 1), 0);
  });

  test('küçük n için her değer çıkar ve dağılım düzgün', () => {
    const rng = makeRng(0x1111, 0x2222, 0x3333, 0x4444);
    for (const n of [2, 3, 6, 12]) {
      const counts = new Array(n).fill(0);
      const total = 60000;
      for (let i = 0; i < total; i++) counts[boundedInt(rng, n)]++;
      for (let v = 0; v < n; v++) {
        assert.ok(Math.abs(counts[v] - total / n) < (total / n) * 0.06, `n=${n}, değer ${v}: ${counts[v]}`);
      }
    }
  });

  test('sapmasız: n = 3·2^30 için mod almanın yanlılığı yok (reddetme örneklemesi)', () => {
    // Düz `x % n` kullanılsaydı 2^30'dan küçük sonuçların oranı 1/3 yerine 1/2 olurdu;
    // ondalıklı çarpım kullanılsaydı kalan sınıfları (mod 3) düzgün dağılmazdı.
    const n = 0xc0000000;
    const rng = makeRng(0xaaaa, 0xbbbb, 0xcccc, 0xdddd);
    const total = 30000;
    let low = 0;
    const residues = [0, 0, 0];
    for (let i = 0; i < total; i++) {
      const x = boundedInt(rng, n);
      if (x < 0x40000000) low++;
      residues[x % 3]++;
    }
    assert.ok(Math.abs(low / total - 1 / 3) < 0.02, `2^30 altı oranı ${low / total} (beklenen ≈ 0,333; yanlı olsaydı 0,5)`);
    for (const c of residues) assert.ok(Math.abs(c / total - 1 / 3) < 0.02, `kalan sınıfı oranı ${c / total}`);
  });

  test('sahte üreteçle: sonuç yalnızca rng.next() değerlerinden türetilir ve deterministiktir', () => {
    const fake = (values) => {
      let i = 0;
      return { next: () => values[i++ % values.length] >>> 0, used: () => i };
    };
    for (const n of [2, 5, 6, 1000]) {
      const values = [0x12345678, 0x9abcdef0, 0x0fedcba9, 0x87654321, 0xffffffff, 0, 1, 2];
      const a = fake(values);
      const b = fake(values);
      for (let i = 0; i < 6; i++) assert.equal(boundedInt(a, n), boundedInt(b, n));
      assert.ok(a.used() >= 6);
    }
  });
});

describe('shuffleInPlace', () => {
  test('diziyi yerinde karıştırır ve aynı diziyi döndürür; elemanlar korunur', () => {
    const arr = Array.from({ length: 50 }, (_, i) => i);
    const out = shuffleInPlace(arr, makeRng(1, 2, 3, 4));
    assert.equal(out, arr);
    assert.deepEqual([...arr].sort((a, b) => a - b), Array.from({ length: 50 }, (_, i) => i));
    assert.notDeepEqual(arr, Array.from({ length: 50 }, (_, i) => i));
    assert.deepEqual(shuffleInPlace([], makeRng(1, 2, 3, 4)), []);
    assert.deepEqual(shuffleInPlace(['x'], makeRng(1, 2, 3, 4)), ['x']);
  });

  test('Fisher–Yates (sondan başa): i = n-1..1 için j = boundedInt(rng, i+1), takas', () => {
    for (const n of [2, 3, 7, 12, 100]) {
      const seed = [n, 0x51ed, 0xabc, 0x777];
      const got = shuffleInPlace(Array.from({ length: n }, (_, i) => i), makeRng(...seed));
      const rng = makeRng(...seed);
      const want = Array.from({ length: n }, (_, i) => i);
      for (let i = n - 1; i > 0; i--) {
        const j = boundedInt(rng, i + 1);
        [want[i], want[j]] = [want[j], want[i]];
      }
      assert.deepEqual(got, want, `n=${n}`);
    }
  });

  test('3 elemanın altı sıralaması da kabaca eşit sıklıkta', () => {
    const rng = makeRng(0xfeed, 0xbeef, 1, 2);
    const counts = new Map();
    const total = 30000;
    for (let i = 0; i < total; i++) {
      const key = shuffleInPlace([0, 1, 2], rng).join('');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    assert.equal(counts.size, 6);
    for (const [key, c] of counts) assert.ok(Math.abs(c - total / 6) < (total / 6) * 0.07, `${key}: ${c}`);
  });
});

describe('rastgele tohumlar (crypto)', () => {
  test('randomU32 uint32 döndürür ve tekrar etmez', () => {
    const seen = new Set();
    for (let i = 0; i < 200; i++) {
      const x = randomU32();
      assert.ok(isU32(x));
      seen.add(x);
    }
    assert.ok(seen.size >= 199);
  });

  test('randomSeed64 [u32, u32] döndürür', () => {
    const seen = new Set();
    for (let i = 0; i < 100; i++) {
      const s = randomSeed64();
      assert.ok(Array.isArray(s) && s.length === 2 && s.every(isU32));
      seen.add(s.join(':'));
    }
    assert.equal(seen.size, 100);
  });
});

describe('game.js çekiliş sırası sözleşmedeki gibi', () => {
  test('deckOrder = shuffleInPlace([0..n-1], makeRng(deckSeed[0], deckSeed[1], cycle, DECK_TAG))', (t) => {
    if (DECK_TAG === undefined) {
      t.skip('DECK_TAG dışa aktarılmamış');
      return;
    }
    for (const [seed, cycle, n] of [[[1, 2], 0, 10], [[0xdeadbeef, 0x01234567], 3, 1000], [[0xffffffff, 0], 255, 97], [[5, 6], 1, WORD_COUNT]]) {
      const want = shuffleInPlace(Array.from({ length: n }, (_, i) => i), makeRng(seed[0], seed[1], cycle, DECK_TAG));
      assert.deepEqual(Array.from(game.deckOrder(seed, cycle, n)), want, `tohum ${seed}, cycle ${cycle}, n ${n}`);
    }
  });

  test('sabit mod: makeRng(gameSeed[0], gameSeed[1], r, ROUND_TAG) → casuslar (karıştır, ilk k, artan sırala)', (t) => {
    if (ROUND_TAG === undefined) {
      t.skip('ROUND_TAG dışa aktarılmamış');
      return;
    }
    for (let n = 3; n <= 12; n++) {
      for (const k of [1, Math.max(1, n >> 1), n - 1]) {
        const config = baseConfig({ names: namesOf(n), spyMode: k, gameSeed: [0x1234 + n, 0xabcd + k] });
        for (let r = 0; r < 50; r++) {
          const rng = makeRng(config.gameSeed[0], config.gameSeed[1], r, ROUND_TAG);
          const seats = shuffleInPlace(Array.from({ length: n }, (_, i) => i), rng);
          const spies = seats.slice(0, k).sort((a, b) => a - b);
          const info = game.computeRound(config, r);
          assert.deepEqual(info.spies, spies, `n=${n}, k=${k}, tur ${r}: casuslar`);
        }
      }
    }
  });

  test('Random mod: önce casus sayısı çekilir (ağırlıklı), sonra casuslar', (t) => {
    if (ROUND_TAG === undefined) {
      t.skip('ROUND_TAG dışa aktarılmamış');
      return;
    }
    // Casus sayısı çekilişinin ayrıntısı (kümülatif tablo) sözleşmede yok; burada yalnızca sıra denetlenir:
    // ilk çekilişten SONRA kalan üreteç durumu casusları açıklamalı.
    const n = 6;
    const config = baseConfig({ names: namesOf(n), spyMode: 0 });
    const total = game.spyWeights(n).reduce((a, b) => a + b, 0);
    for (let r = 0; r < 300; r++) {
      const info = game.computeRound(config, r);
      const rng = makeRng(config.gameSeed[0], config.gameSeed[1], r, ROUND_TAG);
      boundedInt(rng, total); // (1) casus sayısı için tek sapmasız çekiliş
      const seats = shuffleInPlace(Array.from({ length: n }, (_, i) => i), rng);
      const spies = seats.slice(0, info.spyCount).sort((a, b) => a - b);
      assert.deepEqual(info.spies, spies, `tur ${r}: casuslar`);
    }
  });

  test('ilk soran tur RNG sinden ÇEKİLMEZ: ayrı etiketle (ASKER_TAG) blok permütasyonundan gelir', (t) => {
    const ASKER_TAG = prng.ASKER_TAG ?? game.ASKER_TAG;
    if (ASKER_TAG === undefined || ROUND_TAG === undefined || DECK_TAG === undefined) {
      t.skip('ASKER_TAG / ROUND_TAG / DECK_TAG dışa aktarılmamış');
      return;
    }
    assert.ok(isU32(ASKER_TAG));
    assert.notEqual(ASKER_TAG, ROUND_TAG);
    assert.notEqual(ASKER_TAG, DECK_TAG);
    // 1.0 şeması (casuslardan sonra boundedInt(rng, n)) artık geçerli değil: uzun bir dizide en az bir fark olmalı.
    const n = 6;
    const config = baseConfig({ names: namesOf(n), spyMode: 1 });
    let differs = 0;
    for (let r = 0; r < 200; r++) {
      const rng = makeRng(config.gameSeed[0], config.gameSeed[1], r, ROUND_TAG);
      shuffleInPlace(Array.from({ length: n }, (_, i) => i), rng);
      if (boundedInt(rng, n) !== game.computeRound(config, r).firstAsker) differs++;
    }
    assert.ok(differs > 100, `ilk soran hâlâ tur RNG sinden çekiliyor gibi (200 turda yalnızca ${differs} fark)`);
  });
});
