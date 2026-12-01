// Türkçe büyük/küçük harf, karşılaştırma anahtarı ve isim temizleme (CONTRACT §3).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { NAME_MAX, trUpper, trLower, foldKey, sanitizeName, isNameCharAllowed } from '../../app/js/core/tr.js';
import { makeTestRng, isAllowedCodePoint, ALLOWED_CHARS, randomName } from '../helpers/rand.mjs';

describe('trUpper / trLower', () => {
  test("'istanbul' → 'İSTANBUL'", () => {
    assert.equal(trUpper('istanbul'), 'İSTANBUL');
  });

  test("'ılık' → 'ILIK'", () => {
    assert.equal(trUpper('ılık'), 'ILIK');
  });

  test("'IĞDIR' → 'ığdır'", () => {
    assert.equal(trLower('IĞDIR'), 'ığdır');
  });

  test("'İZMİR' → 'izmir' (birleşik nokta kalmaz)", () => {
    const out = trLower('İZMİR');
    assert.equal(out, 'izmir');
    assert.equal(out.length, 5);
  });

  test('diğer Türkçe harfler', () => {
    assert.equal(trUpper('çğıöşü'), 'ÇĞIÖŞÜ');
    assert.equal(trLower('ÇĞIÖŞÜ'), 'çğıöşü');
    assert.equal(trUpper('Diyarbakır'), 'DİYARBAKIR');
    assert.equal(trUpper('sen casussun'), 'SEN CASUSSUN');
    assert.equal(trUpper('ilk soruyu soran'), 'İLK SORUYU SORAN');
    assert.equal(trLower('ISPARTA'), 'ısparta');
  });

  test('gidiş-dönüş: i↔İ ve ı↔I karışmaz', () => {
    for (const w of ['istanbul', 'ılık', 'ışıl', 'iğne', 'çiğ köfte', 'kıyı', 'iıİI'.toLocaleLowerCase('tr-TR')]) {
      assert.equal(trLower(trUpper(w)), w, w);
    }
  });
});

describe('foldKey', () => {
  test('harf büyüklüğünü ve Türkçe karakter farkını gözetmez', () => {
    assert.equal(foldKey('İstanbul'), 'istanbul');
    assert.equal(foldKey('ISTANBUL'), 'istanbul');
    assert.equal(foldKey('istanbul'), 'istanbul');
    assert.equal(foldKey('ıstanbul'), 'istanbul');
    assert.equal(foldKey('Çağrı'), 'cagri');
    assert.equal(foldKey('CAGRI'), 'cagri');
    assert.equal(foldKey('Işıl'), foldKey('ISIL'));
    assert.equal(foldKey('Gülşen'), 'gulsen');
    assert.equal(foldKey('ÖĞÜŞÇI'), 'ogusci');
  });

  test('şapkalı harfler sadeleşir (âîû → aiu)', () => {
    assert.equal(foldKey('Kâğıt'), 'kagit');
    assert.equal(foldKey('millî'), 'milli');
    assert.equal(foldKey('sükûnet'), 'sukunet');
    assert.equal(foldKey('KÂĞIT'), 'kagit');
  });

  test('harf/rakam dışı her şey silinir', () => {
    assert.equal(foldKey('Eyfel Kulesi'), 'eyfelkulesi');
    assert.equal(foldKey('  A-b_c. 1! '), 'abc1');
    assert.equal(foldKey('Tom & Jerry'), 'tomjerry');
    assert.equal(foldKey("Fenerbahçe'li"), 'fenerbahceli');
    assert.equal(foldKey(''), '');
    assert.equal(foldKey(' -_!? '), '');
  });

  test('NFC: ayrışık yazım aynı anahtarı verir', () => {
    assert.equal(foldKey('I\u0307stanbul'), 'istanbul'); // I + birleşik nokta = İ
    assert.equal(foldKey('g\u0306'), 'g'); // g + breve = ğ
    assert.equal(foldKey('C\u0327ag\u0306rı'), 'cagri');
    assert.equal(foldKey('s\u0327'), foldKey('ş'));
  });
});

describe('isNameCharAllowed (ISO-8859-9 tek bayt kümesi)', () => {
  test('NAME_MAX = 12', () => {
    assert.equal(NAME_MAX, 12);
  });

  test('U+0000–U+024F aralığında sözleşmedeki kümeyle birebir aynı', () => {
    const wrong = [];
    for (let cp = 0; cp <= 0x24f; cp++) {
      const got = isNameCharAllowed(String.fromCharCode(cp));
      if (got !== isAllowedCodePoint(cp)) wrong.push(`U+${cp.toString(16).padStart(4, '0')} → ${got}`);
    }
    assert.deepEqual(wrong, []);
  });

  test('yumuşak tire (U+00AD) izinli değil: görünmez karakter isimleri ayırt edilemez yapardı', () => {
    assert.equal(isNameCharAllowed('\u00ad'), false);
    assert.equal(isAllowedCodePoint(0xad), false, 'test üreteci de U+00AD üretmemeli');
    assert.ok(!ALLOWED_CHARS.includes('\u00ad'));
    // Komşuları izinli kalır.
    assert.equal(isNameCharAllowed('\u00ac'), true);
    assert.equal(isNameCharAllowed('\u00ae'), true);
  });

  test('Türkçe harfler izinli; Ð Ý Þ ð ý þ, emoji, CJK, kontrol karakterleri değil', () => {
    for (const ch of 'ÇĞİÖŞÜçğıöşüâîûéñ') assert.equal(isNameCharAllowed(ch), true, ch);
    for (const ch of ['Ð', 'Ý', 'Þ', 'ð', 'ý', 'þ', '\u00a0', '\n', '\t', '\u007f', 'Ω', '中', '€', '’', '\u200b', '\u0307']) {
      assert.equal(isNameCharAllowed(ch), false, JSON.stringify(ch));
    }
    assert.equal(isNameCharAllowed('😀'), false);
    assert.equal(isNameCharAllowed('\ud83d'), false);
  });
});

describe('sanitizeName', () => {
  test('Türkçe isimler olduğu gibi kalır', () => {
    for (const name of ['Çağrı', 'Işıl', 'Gülşen', 'İsmail', 'Ömer Faruk', 'Ayşe-Nur', "O'Neil", 'Ali 2']) {
      assert.equal(sanitizeName(name), name);
    }
  });

  test('en çok 12 karakter', () => {
    assert.equal(sanitizeName('Abdurrahmangazi'), 'Abdurrahmang');
    assert.equal(sanitizeName('ÇĞİÖŞÜçğıöşüÇĞİ'), 'ÇĞİÖŞÜçğıöşü');
    assert.equal(sanitizeName('123456789012'), '123456789012');
    assert.equal(sanitizeName('1234567890123').length, 12);
  });

  test('emoji ve izinsiz karakterler atılır', () => {
    assert.equal(sanitizeName('Ali😀'), 'Ali');
    assert.equal(sanitizeName('😀Ay🎉şe👍'), 'Ayşe');
    assert.equal(sanitizeName('👨\u200d👩\u200d👧\u200d👦'), '');
    assert.equal(sanitizeName('Ωmega中文'), 'mega');
    assert.equal(sanitizeName('AÐBÝCÞ'), 'ABC');
    assert.equal(sanitizeName('Ali\u200b\u0000'), 'Ali');
    // Emoji atıldıktan sonra 12 karakter sınırı uygulanır (emoji yer kaplamaz).
    assert.equal(sanitizeName('😀😀😀😀😀😀123456789012'), '123456789012');
  });

  test('yumuşak tire (U+00AD) atılır: görünüşte aynı iki isim aynı metne iner', () => {
    assert.equal(sanitizeName('Ah\u00admet'), 'Ahmet');
    assert.equal(sanitizeName('\u00adAhmet\u00ad'), 'Ahmet');
    assert.equal(sanitizeName('\u00ad\u00ad\u00ad'), '');
    assert.equal(sanitizeName('Ali \u00ad Veli'), 'Ali Veli');
    assert.equal(sanitizeName('Ç\u00ada\u00adğ\u00adr\u00adı'), 'Çağrı');
    // Atıldıktan sonra 12 karakter sınırı uygulanır.
    assert.equal(sanitizeName('\u00ad12345\u00ad6789012'), '123456789012');
    assert.equal(foldKey(sanitizeName('Ah\u00admet')), foldKey('Ahmet'));
  });

  test('boşluklar teke iner, baş/son boşluk silinir', () => {
    assert.equal(sanitizeName('  Ali   Veli '), 'Ali Veli');
    assert.equal(sanitizeName('Ali  \t Veli'), 'Ali Veli');
    assert.equal(sanitizeName('   '), '');
    assert.equal(sanitizeName(''), '');
    // Atılan karakterin iki yanındaki boşluklar da çift boşluk bırakmaz.
    assert.equal(sanitizeName('Ali 😀 Veli'), 'Ali Veli');
  });

  test('12 karaktere kesince sonda boşluk kalmaz', () => {
    const out = sanitizeName('Abcdefghijk lmnop'); // 12. karakter boşluk
    assert.equal(out, out.trim());
    assert.equal(out, 'Abcdefghijk');
  });

  test('NFC uygulanır', () => {
    assert.equal(sanitizeName('I\u0307smail'), 'İsmail');
    assert.equal(sanitizeName('C\u0327ag\u0306rı'), 'Çağrı');
    assert.equal(sanitizeName('Gu\u0308ls\u0327en'), 'Gülşen');
  });

  test('özellikler: rastgele girdide sonuç her zaman geçerli ve idempotent', () => {
    const rng = makeTestRng(0x7e57);
    const junk = ['😀', '\u00ad', '\u00a0', '\t', '\n', ' ', ' ', ' ', 'Ð', 'þ', '中', '\u0307', '\u0327', '\u200d', '€', 'Ω'];
    for (let i = 0; i < 2000; i++) {
      const len = rng.int(30);
      let raw = '';
      for (let j = 0; j < len; j++) raw += rng.int(4) === 0 ? rng.pick(junk) : rng.pick(ALLOWED_CHARS);
      const out = sanitizeName(raw);
      const ctx = `girdi ${JSON.stringify(raw)} → ${JSON.stringify(out)}`;
      assert.equal(typeof out, 'string', ctx);
      assert.ok(out.length <= NAME_MAX, `en çok 12 karakter: ${ctx}`);
      assert.equal(out, out.trim(), `kırpılmış olmalı: ${ctx}`);
      assert.ok(!out.includes('  '), `çift boşluk olmamalı: ${ctx}`);
      for (const ch of out) assert.ok(isNameCharAllowed(ch), `izinsiz karakter ${JSON.stringify(ch)}: ${ctx}`);
      assert.equal(sanitizeName(out), out, `idempotent olmalı: ${ctx}`);
    }
  });

  test('test üretecinin isimleri sanitizeName için sabit noktadır', () => {
    const rng = makeTestRng(42);
    for (let i = 0; i < 2000; i++) {
      const name = randomName(rng);
      assert.equal(sanitizeName(name), name, JSON.stringify(name));
    }
  });
});
