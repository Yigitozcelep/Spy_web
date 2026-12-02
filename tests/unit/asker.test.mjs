// "İlk soruyu soran" (sürüm 1.1, CONTRACT §14.1): ardışık turlarda asla aynı kişi olmaz; her n turluk blokta herkes
// tam bir kez sorar; her telefonda aynıdır. Böylece bir tur geride / ileride kalan telefon hemen fark edilir.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as prng from '../../app/js/core/prng.js';
import { computeRound, roleFor, roundsHash } from '../../app/js/core/game.js';
import { baseConfig, namesOf } from '../helpers/fixtures.mjs';
import { makeTestRng } from '../helpers/rand.mjs';
import { referenceFirstAsker } from '../helpers/golden.mjs';

const ROUNDS = 5040; // ≥ 5000 ve 3..12'nin çoğunun katı (tam bloklar)

/** n oyunculu, verilen tohumlu oyunun ilk `count` turunun ilk soranları. */
function askers(config, count) {
  const out = new Array(count);
  for (let r = 0; r < count; r++) out[r] = computeRound(config, r).firstAsker;
  return out;
}

describe('ilk soran: ardışık turlarda asla aynı kişi değil', () => {
  test('n = 3..12, çok sayıda tohum, 5000+ tur: firstAsker(r) ≠ firstAsker(r+1) — blok sınırları dahil', () => {
    const rng = makeTestRng(0xa5ce4);
    let boundariesChecked = 0;
    for (let n = 3; n <= 12; n++) {
      const seeds = [[0, 0], [0xffffffff, 0xffffffff], [1, 0], [0, 1]];
      for (let i = 0; i < 8; i++) seeds.push([rng.u32(), rng.u32()]);
      for (const gameSeed of seeds) {
        for (const spyMode of [0, 1]) {
          const config = baseConfig({ names: namesOf(n), spyMode, gameSeed });
          const list = askers(config, ROUNDS + 1);
          for (let r = 0; r < ROUNDS; r++) {
            if (list[r] === list[r + 1]) {
              const where = r % n === n - 1 ? 'blok sınırında' : 'blok içinde';
              assert.fail(`n=${n}, tohum ${gameSeed}, spyMode=${spyMode}: tur ${r} ve ${r + 1} ilk soranı aynı (${list[r]}) — ${where}`);
            }
            if (r % n === n - 1) boundariesChecked++;
          }
        }
      }
    }
    assert.ok(boundariesChecked > 50000, 'blok sınırları gerçekten denetlenmiş olmalı');
  });

  test('her n turluk blokta [k·n, k·n+n) herkes tam bir kez ilk sorar', () => {
    const rng = makeTestRng(0xb10c);
    for (let n = 3; n <= 12; n++) {
      for (let s = 0; s < 6; s++) {
        const config = baseConfig({ names: namesOf(n), spyMode: s % 2, gameSeed: [rng.u32(), rng.u32()] });
        const blocks = Math.ceil(ROUNDS / n);
        const list = askers(config, blocks * n);
        for (let k = 0; k < blocks; k++) {
          const block = list.slice(k * n, k * n + n);
          for (const a of block) assert.ok(Number.isInteger(a) && a >= 0 && a < n, `n=${n}: geçersiz ilk soran ${a}`);
          assert.equal(new Set(block).size, n, `n=${n}, blok ${k}: herkes tam bir kez sormalı, gelen ${block}`);
        }
      }
    }
  });

  test('bloklar birbirinin kopyası değil: sıra bloktan bloğa ve tohumdan tohuma değişir', () => {
    const n = 6;
    const config = baseConfig({ names: namesOf(n), gameSeed: [0x1234, 0x5678] });
    const list = askers(config, 600);
    const blocks = new Set();
    for (let k = 0; k < 100; k++) blocks.add(list.slice(k * n, k * n + n).join(''));
    assert.ok(blocks.size > 60, `100 blokta yalnızca ${blocks.size} farklı sıra`);
    // Her oyuncu bloğun her sırasına gelebilir (ilk sırada kabaca düzgün dağılım).
    const firstCounts = new Array(n).fill(0);
    const long = askers(config, n * 6000);
    for (let k = 0; k < 6000; k++) firstCounts[long[k * n]]++;
    for (let i = 0; i < n; i++) assert.ok(Math.abs(firstCounts[i] - 1000) < 150, `oyuncu ${i} blok başında ${firstCounts[i]} kez`);
    const other = askers({ ...config, gameSeed: [0x1234, 0x5679] }, 600);
    assert.notDeepEqual(other, list);
    assert.notDeepEqual(askers({ ...config, gameSeed: [0x1235, 0x5678] }, 600), list);
  });

  test('ilk soran yalnızca oyun tohumuna ve oyuncu SAYISINA bağlı: casus ayarı, deste, isimler etkilemez', () => {
    const base = baseConfig({ names: namesOf(7), spyMode: 0 });
    const want = askers(base, 700);
    assert.deepEqual(askers({ ...base, spyMode: 3 }, 700), want, 'casus modu');
    assert.deepEqual(askers({ ...base, showSpyCount: !base.showSpyCount, showCategory: false }, 700), want, 'gösterim ayarları');
    assert.deepEqual(askers({ ...base, deckSeed: [9, 9], deckStart: 5, deckCycle: 77, sid: 1 }, 700), want, 'deste / oturum');
    assert.deepEqual(askers({ ...base, names: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }, 700), want, 'isimler');
    assert.notDeepEqual(askers({ ...base, names: namesOf(8) }, 700), want, 'oyuncu sayısı değişince sıra değişir');
  });
});

describe('ilk soran: her telefonda aynı', () => {
  test('roleFor her oyuncu için aynı firstAsker / firstAskerName verir (n = 3..12)', () => {
    for (let n = 3; n <= 12; n++) {
      const config = baseConfig({ names: namesOf(n), spyMode: 0, gameSeed: [0xfeed + n, 0xbeef] });
      for (let r = 0; r < 300; r++) {
        const truth = computeRound(config, r).firstAsker;
        for (let me = 0; me < n; me++) {
          const view = roleFor(config, r, me);
          assert.equal(view.firstAsker, truth, `n=${n}, tur ${r}, oyuncu ${me}`);
          assert.equal(view.firstAskerName, config.names[truth]);
        }
      }
    }
  });

  test('bir tur geride / ileride kalan telefon her zaman FARKLI bir ilk soran görür (senkron kontrolü)', () => {
    const config = baseConfig({ names: namesOf(5), spyMode: 1 });
    for (let r = 1; r < 2000; r++) {
      const here = roleFor(config, r, 0).firstAsker;
      assert.notEqual(roleFor(config, r - 1, 3).firstAsker, here, `tur ${r}: bir tur gerideki telefon`);
      assert.notEqual(roleFor(config, r + 1, 2).firstAsker, here, `tur ${r}: bir tur ilerideki telefon`);
    }
  });

  test('aynı (config, tur) her çağrıda aynı sonucu verir; turlar sırasız hesaplansa da değişmez', () => {
    const config = baseConfig({ names: namesOf(9), gameSeed: [0x0f0f0f0f, 0xf0f0f0f0] });
    const forward = askers(config, 400);
    const rng = makeTestRng(3);
    for (let i = 0; i < 2000; i++) {
      const r = rng.int(400);
      assert.equal(computeRound(config, r).firstAsker, forward[r], `tur ${r} (rastgele sırayla)`);
    }
    // Çok ileri turlar da tutarlı (blok hesabı O(1), özyineleme yok).
    for (const r of [10 ** 6, 10 ** 6 + 1, 2 ** 31 - 2, 2 ** 31 - 1]) {
      const a = computeRound(config, r).firstAsker;
      assert.ok(a >= 0 && a < 9);
      assert.equal(computeRound(config, r).firstAsker, a);
    }
    assert.notEqual(computeRound(config, 10 ** 6).firstAsker, computeRound(config, 10 ** 6 + 1).firstAsker);
  });
});

describe('ilk soran: sözleşmedeki şemanın bağımsız uygulamasıyla aynı', () => {
  test('ASKER_TAG dışa aktarılmış ve diğer etiketlerden farklı', () => {
    assert.equal(typeof prng.ASKER_TAG, 'number', 'prng.js ASKER_TAG sabitini dışa aktarmalı');
    assert.ok(Number.isInteger(prng.ASKER_TAG) && prng.ASKER_TAG >= 0 && prng.ASKER_TAG <= 0xffffffff);
    assert.notEqual(prng.ASKER_TAG, prng.DECK_TAG);
    assert.notEqual(prng.ASKER_TAG, prng.ROUND_TAG);
  });

  test('raw(k) = shuffleInPlace([0..n-1], makeRng(gameSeed, k, ASKER_TAG)); raw(k)[0] = raw(k-1)[n-1] ise ilk iki öğe yer değiştirir', () => {
    const rng = makeTestRng(0x5c4e3e);
    let swaps = 0;
    for (let n = 3; n <= 12; n++) {
      for (let s = 0; s < 6; s++) {
        const config = baseConfig({ names: namesOf(n), spyMode: s % 2, gameSeed: [rng.u32(), rng.u32()] });
        for (let r = 0; r < 1200; r++) {
          assert.equal(computeRound(config, r).firstAsker, referenceFirstAsker(prng, config, r), `n=${n}, tohum ${config.gameSeed}, tur ${r}`);
        }
        // Takas kuralının gerçekten devreye girdiği bloklar da kapsanmış olmalı.
        for (let k = 1; k < 1200 / n; k++) {
          const raw = (block) => prng.shuffleInPlace(Array.from({ length: n }, (_, i) => i), prng.makeRng(config.gameSeed[0], config.gameSeed[1], block, prng.ASKER_TAG));
          const cur = raw(k);
          const prev = raw(k - 1);
          if (cur[0] === prev[n - 1]) {
            swaps++;
            assert.equal(computeRound(config, k * n).firstAsker, cur[1], `n=${n}, blok ${k}: takas sonrası ilk öğe`);
            assert.equal(computeRound(config, k * n + 1).firstAsker, cur[0], `n=${n}, blok ${k}: takas sonrası ikinci öğe`);
            // Son öğe değişmez (n ≥ 3): bir sonraki bloğun karşılaştırması ham diziyle yapılabilir.
            assert.equal(computeRound(config, k * n + n - 1).firstAsker, cur[n - 1]);
          } else {
            assert.equal(computeRound(config, k * n).firstAsker, cur[0]);
          }
        }
      }
    }
    assert.ok(swaps > 100, `takas kuralı yeterince sınanmalı (görülen: ${swaps})`);
  });

  test('roundsHash ilk soranı da kapsar ve biçimi aynıdır (8 haneli hex)', () => {
    const config = baseConfig({ names: namesOf(6) });
    assert.match(roundsHash(config, 500), /^[0-9a-f]{8}$/);
    // Oyuncu sayısı aynı, yalnızca oyun tohumu farklı: casuslar da ilk soran da değişir → hash değişir.
    assert.notEqual(roundsHash({ ...config, gameSeed: [config.gameSeed[0], config.gameSeed[1] ^ 2] }, 500), roundsHash(config, 500));
  });
});
