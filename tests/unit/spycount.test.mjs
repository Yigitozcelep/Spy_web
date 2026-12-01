// Casus sayısı: sabit mod, Random mod, ağırlık tablosu ve 100.000 turluk dağılım (SPEC "Casus sayısı").

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_PLAYERS, MAX_PLAYERS, SPY_RATIO, spyWeights, computeRound } from '../../app/js/core/game.js';
import { baseConfig, namesOf } from '../helpers/fixtures.mjs';

/** Beklenen ağırlıklar: k = 1..n-1 için 2^(k-1) · 5^(n-1-k) — BigInt döngüleriyle. */
function expectedWeights(n) {
  const out = [];
  for (let k = 1; k <= n - 1; k++) {
    let w = 1n;
    for (let i = 0; i < k - 1; i++) w *= 2n;
    for (let i = 0; i < n - 1 - k; i++) w *= 5n;
    out.push(w);
  }
  return out;
}

function assertValidSpies(info, n, ctx) {
  assert.ok(Array.isArray(info.spies), `${ctx}: spies bir dizi olmalı`);
  assert.equal(info.spies.length, info.spyCount, `${ctx}: spies.length = spyCount`);
  for (let i = 0; i < info.spies.length; i++) {
    const s = info.spies[i];
    assert.ok(Number.isInteger(s) && s >= 0 && s < n, `${ctx}: geçersiz casus sırası ${s}`);
    if (i > 0) assert.ok(info.spies[i - 1] < s, `${ctx}: casuslar artan sırada ve farklı olmalı (${info.spies})`);
  }
}

describe('sabitler', () => {
  test('3–12 oyuncu; oran tek sabitten: 2/5', () => {
    assert.equal(MIN_PLAYERS, 3);
    assert.equal(MAX_PLAYERS, 12);
    assert.equal(SPY_RATIO.num, 2);
    assert.equal(SPY_RATIO.den, 5);
  });
});

describe('spyWeights', () => {
  test('n = 3..12 için 2^(k-1) · 5^(n-1-k)', () => {
    for (let n = 3; n <= 12; n++) {
      const got = Array.from(spyWeights(n));
      const want = expectedWeights(n);
      assert.equal(got.length, n - 1, `n=${n}: k = 1..n-1 için ${n - 1} ağırlık olmalı`);
      got.forEach((w, i) => {
        assert.ok(Number.isSafeInteger(w), `n=${n}, k=${i + 1}: tamsayı olmalı (${w})`);
        assert.equal(BigInt(w), want[i], `n=${n}, k=${i + 1}`);
      });
    }
  });

  test('6 oyuncu: 625, 250, 100, 40, 16 (≈ %61 / %24 / %10 / %4 / %1,5)', () => {
    assert.deepEqual(Array.from(spyWeights(6)), [625, 250, 100, 40, 16]);
  });

  test('ağırlıklar kesin azalır ve ardışık oran tam 2/5', () => {
    for (let n = 3; n <= 12; n++) {
      const w = Array.from(spyWeights(n));
      for (let i = 1; i < w.length; i++) {
        assert.ok(w[i] < w[i - 1], `n=${n}: azalan olmalı`);
        assert.equal(w[i] * 5, w[i - 1] * 2, `n=${n}: w[k+1]/w[k] = 2/5`);
      }
    }
  });
});

describe('sabit mod', () => {
  test('n = 3..12 ve k = 1..n-1 için casus sayısı tam k', () => {
    for (let n = 3; n <= 12; n++) {
      for (let k = 1; k <= n - 1; k++) {
        const config = baseConfig({ names: namesOf(n), spyMode: k, gameSeed: [n * 1000 + k, 0xabcdef01] });
        for (let r = 0; r < 60; r++) {
          const info = computeRound(config, r);
          assert.equal(info.spyCount, k, `n=${n}, k=${k}, tur ${r}`);
          assertValidSpies(info, n, `n=${n}, k=${k}, tur ${r}`);
        }
      }
    }
  });

  test('k = n-1 iken tam bir kişi casus değil ve bu kişi turdan tura değişir', () => {
    const n = 5;
    const config = baseConfig({ names: namesOf(n), spyMode: n - 1 });
    const innocents = new Set();
    for (let r = 0; r < 200; r++) {
      const { spies } = computeRound(config, r);
      const rest = [0, 1, 2, 3, 4].filter((i) => !spies.includes(i));
      assert.equal(rest.length, 1);
      innocents.add(rest[0]);
    }
    assert.equal(innocents.size, n);
  });
});

describe('Random mod', () => {
  test('n = 3..12: casus sayısı her zaman 1..n-1', () => {
    for (let n = 3; n <= 12; n++) {
      const config = baseConfig({ names: namesOf(n), spyMode: 0, gameSeed: [0x1000 + n, 0x2000 + n] });
      const seen = new Set();
      for (let r = 0; r < 3000; r++) {
        const info = computeRound(config, r);
        assert.ok(Number.isInteger(info.spyCount), `n=${n}, tur ${r}: tamsayı olmalı`);
        assert.ok(info.spyCount >= 1 && info.spyCount <= n - 1, `n=${n}, tur ${r}: spyCount=${info.spyCount}`);
        assertValidSpies(info, n, `n=${n}, tur ${r}`);
        seen.add(info.spyCount);
      }
      assert.ok(seen.has(1) && seen.has(2), `n=${n}: 1 ve 2 casuslu turlar görülmeli`);
    }
  });

  test('3 oyuncu: 1 casus ≈ %71,4, 2 casus ≈ %28,6', () => {
    const config = baseConfig({ names: namesOf(3), spyMode: 0 });
    const counts = [0, 0, 0];
    const total = 50000;
    for (let r = 0; r < total; r++) counts[computeRound(config, r).spyCount]++;
    assert.equal(counts[0], 0);
    assert.ok(Math.abs(counts[1] / total - 5 / 7) < 0.01, `1 casus: ${counts[1] / total}`);
    assert.ok(Math.abs(counts[2] / total - 2 / 7) < 0.01, `2 casus: ${counts[2] / total}`);
  });

  test('100.000 tur, 6 oyuncu: dağılım beklenen oranlara ±1 puan yakın ve kesin azalan', () => {
    const n = 6;
    const total = 100000;
    const config = baseConfig({ names: namesOf(n), spyMode: 0, gameSeed: [0x600dcafe, 0x5eed0006] });
    const byCount = new Array(n).fill(0); // byCount[k] = k casuslu tur sayısı
    const spyTimes = new Array(n).fill(0); // oyuncu başına casusluk
    const askTimes = new Array(n).fill(0); // oyuncu başına "ilk soran"
    let totalSpies = 0;
    for (let r = 0; r < total; r++) {
      const info = computeRound(config, r);
      if (!(info.spyCount >= 1 && info.spyCount <= n - 1)) assert.fail(`tur ${r}: spyCount=${info.spyCount}`);
      if (info.spies.length !== info.spyCount) assert.fail(`tur ${r}: spies.length ≠ spyCount`);
      byCount[info.spyCount]++;
      for (const s of info.spies) spyTimes[s]++;
      totalSpies += info.spies.length;
      askTimes[info.firstAsker]++;
    }

    const weights = Array.from(spyWeights(n));
    const sum = weights.reduce((a, b) => a + b, 0);
    assert.equal(sum, 1031);
    const report = [];
    for (let k = 1; k <= n - 1; k++) {
      const observed = byCount[k] / total;
      const expected = weights[k - 1] / sum; // ≈ 0,606 / 0,242 / 0,097 / 0,039 / 0,016
      report.push(`k=${k}: %${(observed * 100).toFixed(2)} (beklenen %${(expected * 100).toFixed(2)})`);
      assert.ok(Math.abs(observed - expected) <= 0.01, `k=${k}: gözlenen ${observed}, beklenen ${expected}`);
    }
    for (let k = 2; k <= n - 1; k++) {
      assert.ok(byCount[k] < byCount[k - 1], `dağılım kesin azalan olmalı: ${report.join(', ')}`);
    }
    assert.equal(byCount[0], 0);

    // Her oyuncu kabaca eşit sıklıkta casus olur.
    const meanSpy = totalSpies / n;
    for (let i = 0; i < n; i++) {
      assert.ok(Math.abs(spyTimes[i] - meanSpy) < meanSpy * 0.03, `oyuncu ${i}: ${spyTimes[i]} kez casus (ortalama ${meanSpy})`);
    }
    // "İlk soran" da kabaca düzgün dağılır.
    for (let i = 0; i < n; i++) {
      assert.ok(Math.abs(askTimes[i] - total / n) < (total / n) * 0.03, `oyuncu ${i}: ${askTimes[i]} kez ilk soran`);
    }
  });
});

describe('casus seçimi', () => {
  test('sabit modda her oyuncu kabaca eşit sıklıkta casus olur (n=6, k=1 ve k=2)', () => {
    for (const k of [1, 2]) {
      const n = 6;
      const total = 60000;
      const config = baseConfig({ names: namesOf(n), spyMode: k, gameSeed: [0x0bad5eed, 0x77 + k] });
      const times = new Array(n).fill(0);
      for (let r = 0; r < total; r++) for (const s of computeRound(config, r).spies) times[s]++;
      const mean = (total * k) / n;
      for (let i = 0; i < n; i++) {
        assert.ok(Math.abs(times[i] - mean) < mean * 0.04, `k=${k}, oyuncu ${i}: ${times[i]} (beklenen ≈ ${mean})`);
      }
    }
  });

  test('n=4, k=2: altı olası casus çiftinin hepsi kabaca eşit sıklıkta', () => {
    const config = baseConfig({ names: namesOf(4), spyMode: 2, gameSeed: [0x44, 0x22] });
    const pairs = new Map();
    const total = 30000;
    for (let r = 0; r < total; r++) {
      const key = computeRound(config, r).spies.join('-');
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
    assert.deepEqual([...pairs.keys()].sort(), ['0-1', '0-2', '0-3', '1-2', '1-3', '2-3']);
    for (const [key, count] of pairs) {
      assert.ok(Math.abs(count - total / 6) < (total / 6) * 0.06, `çift ${key}: ${count} (beklenen ≈ ${total / 6})`);
    }
  });

  test('aynı tohum aynı turu verir; farklı tur / tohum farklı sonuç verir', () => {
    const config = baseConfig({ names: namesOf(8), spyMode: 0 });
    for (let r = 0; r < 50; r++) assert.deepEqual(computeRound(config, r), computeRound({ ...config }, r));
    const sig = (cfg) => {
      let s = '';
      for (let r = 0; r < 100; r++) {
        const i = computeRound(cfg, r);
        s += `${i.spies.join('.')}/${i.firstAsker};`;
      }
      return s;
    };
    const base = sig(config);
    assert.notEqual(sig({ ...config, gameSeed: [config.gameSeed[0] ^ 1, config.gameSeed[1]] }), base);
    assert.notEqual(sig({ ...config, gameSeed: [config.gameSeed[0], config.gameSeed[1] ^ 1] }), base);
    // Casuslar ve ilk soran deste tohumundan / oturum kimliğinden bağımsızdır.
    assert.equal(sig({ ...config, deckSeed: [9, 9], deckStart: 1, deckCycle: 7, sid: 1 }), base);
  });
});
