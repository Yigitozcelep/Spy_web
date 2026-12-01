// Kurulum denetimi: 3–12 oyuncu, boş olmayan ve benzersiz isimler, casus sayısı (CONTRACT §6 validateSetup).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validateSetup, MIN_PLAYERS, MAX_PLAYERS } from '../../app/js/core/game.js';
import { namesOf, MAX_NAMES } from '../helpers/fixtures.mjs';

function assertOk(setup) {
  const res = validateSetup(setup);
  assert.equal(res.ok, true, `${JSON.stringify(setup)} geçerli olmalı: ${JSON.stringify(res.errors)}`);
  assert.deepEqual(res.errors, []);
}

function assertBad(setup, what) {
  const res = validateSetup(setup);
  assert.equal(res.ok, false, `${what}: geçersiz olmalı (${JSON.stringify(setup)})`);
  assert.ok(Array.isArray(res.errors) && res.errors.length >= 1, `${what}: en az bir hata`);
  for (const e of res.errors) {
    assert.equal(typeof e.code, 'string', `${what}: hata kodu`);
    assert.ok(e.code.length > 0);
    assert.equal(typeof e.message, 'string', `${what}: hata mesajı`);
    assert.ok(e.message.trim().length > 3, `${what}: mesaj boş`);
  }
  return res.errors;
}

describe('validateSetup', () => {
  test('3–12 oyuncu ve her geçerli casus ayarı kabul edilir', () => {
    assert.equal(MIN_PLAYERS, 3);
    assert.equal(MAX_PLAYERS, 12);
    for (let n = 3; n <= 12; n++) {
      for (let spyMode = 0; spyMode <= n - 1; spyMode++) assertOk({ names: namesOf(n), spyMode });
    }
    assertOk({ names: MAX_NAMES, spyMode: 11 });
    assertOk({ names: ['Çağrı', 'Işıl', 'Gülşen', 'İsmail'], spyMode: 0 });
  });

  test('oyuncu sayısı: 0, 1, 2 ve 13+ reddedilir', () => {
    for (const n of [0, 1, 2]) assertBad({ names: namesOf(n), spyMode: 1 }, `${n} oyuncu`);
    assertBad({ names: Array.from({ length: 13 }, (_, i) => `Oyuncu ${i + 1}`), spyMode: 1 }, '13 oyuncu');
    assertBad({ names: Array.from({ length: 20 }, (_, i) => `Oyuncu ${i + 1}`), spyMode: 0 }, '20 oyuncu');
  });

  test('boş isim (temizlendikten sonra) reddedilir', () => {
    assertBad({ names: ['Ali', '', 'Can'], spyMode: 1 }, 'boş isim');
    assertBad({ names: ['Ali', '   ', 'Can'], spyMode: 1 }, 'yalnızca boşluk');
    assertBad({ names: ['Ali', '😀🎉', 'Can'], spyMode: 1 }, 'yalnızca emoji');
    assertBad({ names: ['Ali', '中文', 'Can'], spyMode: 1 }, 'izinsiz karakterler');
  });

  test('aynı isim (harf büyüklüğü ve Türkçe karakter farkı gözetmeden) reddedilir', () => {
    assertBad({ names: ['Ali', 'Ali', 'Can'], spyMode: 1 }, 'aynı isim');
    assertBad({ names: ['Ali', 'ali', 'Can'], spyMode: 1 }, 'küçük harf');
    assertBad({ names: ['Ali', 'ALİ', 'Can'], spyMode: 1 }, 'ALİ');
    assertBad({ names: ['Ali', 'ALI', 'Can'], spyMode: 1 }, 'ALI');
    assertBad({ names: ['Işıl', 'ISIL', 'Can'], spyMode: 1 }, 'Işıl / ISIL');
    assertBad({ names: ['Çağrı', 'Cagri', 'Can'], spyMode: 1 }, 'Çağrı / Cagri');
    assertBad({ names: ['Ali', ' Ali ', 'Can'], spyMode: 1 }, 'boşluk farkı');
    assertBad({ names: ['Ali😀', 'Ali', 'Can'], spyMode: 1 }, 'emoji farkı');
    assertBad({ names: ['Ah\u00admet', 'Ahmet', 'Can'], spyMode: 1 }, 'görünmez yumuşak tire farkı');
    assertBad({ names: ['Ali', '\u00ad', 'Can'], spyMode: 1 }, 'yalnızca yumuşak tire (boş isim)');
    // 12 karakterden sonrası kesilince aynı kalan isimler
    assertBad({ names: ['Abdurrahmangazi', 'Abdurrahmangiller', 'Can'], spyMode: 1 }, 'kesilince aynı');
  });

  test('benzer ama farklı isimler kabul edilir', () => {
    assertOk({ names: ['Ali', 'Alican', 'Can'], spyMode: 1 });
    assertOk({ names: ['Ali', 'Ali 2', 'Ali 3'], spyMode: 2 });
    assertOk({ names: ['Su', 'Nur', 'Ece'], spyMode: 1 });
  });

  test('casus sayısı: 0 (Random) ya da 1..n-1; dışındakiler reddedilir', () => {
    assertBad({ names: namesOf(3), spyMode: 3 }, 'spyMode = n');
    assertBad({ names: namesOf(5), spyMode: 5 }, 'spyMode = n');
    assertBad({ names: namesOf(12), spyMode: 12 }, 'spyMode = 12');
    assertBad({ names: namesOf(5), spyMode: -1 }, 'negatif');
    assertBad({ names: namesOf(5), spyMode: 1.5 }, 'kesirli');
    assertBad({ names: namesOf(5), spyMode: '2' }, 'metin');
    assertBad({ names: namesOf(5), spyMode: undefined }, 'tanımsız');
    assertBad({ names: namesOf(5), spyMode: NaN }, 'NaN');
  });

  test('bozuk girdi hata fırlatmaz, geçersiz sayılır', () => {
    for (const setup of [{ names: null, spyMode: 1 }, { names: 'Ali,Veli,Can', spyMode: 1 }, { spyMode: 1 }, {}]) {
      let res;
      assert.doesNotThrow(() => {
        res = validateSetup(setup);
      }, JSON.stringify(setup));
      assert.equal(res.ok, false);
      assert.ok(res.errors.length >= 1);
    }
  });

  test('girdiyi değiştirmez', () => {
    const names = ['  Ali ', 'Veli😀', 'Can'];
    const copy = names.slice();
    validateSetup({ names, spyMode: 1 });
    assert.deepEqual(names, copy);
  });
});
