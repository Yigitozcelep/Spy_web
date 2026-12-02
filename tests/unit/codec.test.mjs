// Link kodlaması: gidiş-dönüş, ikili biçim, imza, bozuk/kısaltılmış linkler, payload ayıklama (CONTRACT §7).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import * as codec from '../../app/js/core/codec.js';
import { WORD_COUNT, WORDS_VERSION } from '../../app/js/core/wordlist.js';
import { makeTestRng, randomGame, ALLOWED_CHARS } from '../helpers/rand.mjs';
import { baseConfig, maxConfig, namesOf, BASE_URL, SHARE_TEXT, TURKISH_NAMES, MAX_NAMES, captureError } from '../helpers/fixtures.mjs';
import { b64urlToBytes, bytesToB64url, mutatePayload, B64URL_RE } from '../helpers/b64url.mjs';
import { refBody, signBody, nameOffsets, HEADER_SIZE, TAG_SIZE, OFS } from '../helpers/ref-codec.mjs';

const { LinkError, encodePayload, decodePayload, encodeLink, extractPayload, baseUrlFor } = codec;
const LINK_CODES = ['empty', 'format', 'version', 'truncated', 'signature'];

/** decodePayload(payload) LinkError ile reddedilmeli; codes verilirse kod onlardan biri olmalı. */
async function assertRejected(payload, codes, what = '') {
  const label = `${what} payload=${JSON.stringify(typeof payload === 'string' && payload.length > 60 ? payload.slice(0, 60) + '…' : payload)}`;
  const err = await captureError(() => decodePayload(payload), label);
  assert.ok(
    err instanceof LinkError,
    `${label}: LinkError bekleniyordu, gelen ${err?.constructor?.name}: ${err?.message}`,
  );
  assert.ok(err instanceof Error);
  assert.ok(LINK_CODES.includes(err.code), `${label}: bilinmeyen hata kodu ${err.code}`);
  assert.equal(typeof err.message, 'string');
  assert.ok(err.message.trim().length > 0, `${label}: hata mesajı boş`);
  if (codes) {
    const list = Array.isArray(codes) ? codes : [codes];
    assert.ok(list.includes(err.code), `${label}: beklenen kod ${list.join('|')}, gelen '${err.code}'`);
  }
  return err;
}

describe('gidiş-dönüş', () => {
  test('1000 rastgele oyunda decode(encode(x)) birebir x', async () => {
    const rng = makeTestRng(0xc0dec);
    for (let i = 0; i < 1000; i++) {
      const { config, me } = randomGame(rng, {
        wordCount: WORD_COUNT,
        wordsVersion: i % 3 === 0 ? WORDS_VERSION : undefined,
      });
      const payload = await encodePayload(config, me);
      const ctx = `oyun #${i} ${JSON.stringify({ config, me })}`;
      assert.match(payload, B64URL_RE, `${ctx}: payload dolgusuz base64url olmalı`);
      const bodySize = HEADER_SIZE + config.names.reduce((a, s) => a + 1 + s.length, 0);
      assert.equal(payload.length, Math.ceil(((bodySize + TAG_SIZE) * 4) / 3), `${ctx}: payload boyu`);
      const decoded = await decodePayload(payload);
      assert.deepStrictEqual(decoded, { config, me }, ctx);
    }
  });

  test('Türkçe isimler bozulmaz: Çağrı, Işıl, Gülşen, İsmail', async () => {
    const config = baseConfig({ names: TURKISH_NAMES });
    for (let me = 0; me < TURKISH_NAMES.length; me++) {
      const decoded = await decodePayload(await encodePayload(config, me));
      assert.deepStrictEqual(decoded.config.names, ['Çağrı', 'Işıl', 'Gülşen', 'İsmail']);
      assert.equal(decoded.me, me);
      assert.deepStrictEqual(decoded.config, config);
    }
  });

  test('izinli her karakter isimde taşınabilir (ISO-8859-9 kümesinin tamamı)', async () => {
    const chars = ALLOWED_CHARS.filter((c) => c !== ' ');
    const names = [];
    for (let i = 0; i < chars.length; i += 12) names.push(chars.slice(i, i + 12).join(''));
    names.push('a b', 'İ ı Ş ş Ğ ğ');
    for (let i = 0; i < names.length; i += 12) {
      let group = names.slice(i, i + 12);
      while (group.length < 3) group = group.concat(`x${group.length}`);
      const config = baseConfig({ names: group, spyMode: 0 });
      const decoded = await decodePayload(await encodePayload(config, 0));
      assert.deepStrictEqual(decoded.config.names, group);
    }
  });

  test('uç değerler: en büyük tohumlar, deckCycle 255, 12 oyuncu, me 11, spyMode 11', async () => {
    const config = maxConfig({ deckStart: Math.max(0, WORD_COUNT - 1), wordsVersion: 0xffffffff });
    assert.deepStrictEqual(await decodePayload(await encodePayload(config, 11)), { config, me: 11 });
    const zeros = baseConfig({ sid: 0, wordsVersion: 0, deckSeed: [0, 0], gameSeed: [0, 0], names: ['a', 'b', 'c'], spyMode: 0, showCategory: false, showSpyCount: false });
    assert.deepStrictEqual(await decodePayload(await encodePayload(zeros, 0)), { config: zeros, me: 0 });
  });

  test('aynı girdi aynı payloadı verir; farklı me farklı payload', async () => {
    const config = baseConfig();
    const a = await encodePayload(config, 1);
    const b = await encodePayload(JSON.parse(JSON.stringify(config)), 1);
    assert.equal(a, b);
    const all = new Set();
    for (let me = 0; me < config.names.length; me++) all.add(await encodePayload(config, me));
    assert.equal(all.size, config.names.length);
  });

  test('geçersiz girdi sessizce kodlanmaz (emoji, yumuşak tire, 13 karakter, 2 oyuncu, aralık dışı me)', async () => {
    await assert.rejects(() => encodePayload(baseConfig({ names: ['Ali😀', 'Veli', 'Can'] }), 0));
    await assert.rejects(() => encodePayload(baseConfig({ names: ['Ah\u00admet', 'Veli', 'Can'] }), 0), 'U+00AD içeren isim kodlanmamalı');
    await assert.rejects(() => encodePayload(baseConfig({ names: ['Ali', 'Veli', '\u00ad'] }), 2));
    await assert.rejects(() => encodePayload(baseConfig({ names: ['Abdurrahmanga', 'Veli', 'Can'] }), 0));
    await assert.rejects(() => encodePayload(baseConfig({ names: ['Ali', 'Veli'] }), 0));
    await assert.rejects(() => encodePayload(baseConfig(), 5));
    await assert.rejects(() => encodePayload(baseConfig(), -1));
  });
});

describe('ikili biçim v1', () => {
  test('bayt düzeni sözleşmedeki tabloyla birebir aynı', async () => {
    const config = baseConfig({
      sid: 0x01020304,
      wordsVersion: 0xa1b2c3d4,
      deckSeed: [0x11223344, 0x55667788],
      deckCycle: 0x9a,
      deckStart: Math.min(WORD_COUNT - 1, 0x0102),
      gameSeed: [0xdeadbeef, 0x0badf00d],
      names: ['Çağrı', 'Işıl', 'Gülşen', 'İsmail', 'Ab c'],
      spyMode: 3,
      showCategory: true,
      showSpyCount: false,
    });
    const me = 2;
    const bytes = b64urlToBytes(await encodePayload(config, me));
    const body = refBody(config, me);
    assert.equal(bytes.length, body.length + TAG_SIZE);
    assert.deepEqual(Array.from(bytes.subarray(0, body.length)), Array.from(body));

    // Elle doğrulama (referans kodlayıcıdan da bağımsız).
    assert.equal(bytes[0], 1, 'biçim sürümü');
    assert.deepEqual(Array.from(bytes.subarray(1, 5)), [1, 2, 3, 4], 'sid (büyük uçlu)');
    assert.deepEqual(Array.from(bytes.subarray(5, 9)), [0xa1, 0xb2, 0xc3, 0xd4], 'wordsVersion');
    assert.deepEqual(Array.from(bytes.subarray(9, 17)), [0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88], 'deckSeed hi, lo');
    assert.equal(bytes[17], 0x9a, 'deckCycle');
    assert.equal((bytes[18] << 8) | bytes[19], config.deckStart, 'deckStart');
    assert.deepEqual(Array.from(bytes.subarray(20, 28)), [0xde, 0xad, 0xbe, 0xef, 0x0b, 0xad, 0xf0, 0x0d], 'gameSeed hi, lo');
    assert.equal(bytes[28], 0x13, 'bayraklar: spyMode 3 + showCategory (showSpyCount kapalı)');
    assert.equal(bytes[29], (4 << 4) | 2, '((n-1) << 4) | me');
    // 'Çağrı' ISO-8859-9: Ç=C7 a=61 ğ=F0 r=72 ı=FD
    assert.deepEqual(Array.from(bytes.subarray(30, 36)), [5, 0xc7, 0x61, 0xf0, 0x72, 0xfd]);
    // 'Işıl': I=49 ş=FE ı=FD l=6C
    assert.deepEqual(Array.from(bytes.subarray(36, 41)), [4, 0x49, 0xfe, 0xfd, 0x6c]);
    // 'İsmail': İ=DD
    assert.equal(bytes[48], 6);
    assert.equal(bytes[49], 0xdd);
  });

  test('bayrak baytı: bit0-3 spyMode, bit4 showCategory, bit5 showSpyCount, bit6-7 = 0', async () => {
    const flagsOf = async (overrides) => b64urlToBytes(await encodePayload(baseConfig(overrides), 0))[28];
    assert.equal(await flagsOf({ spyMode: 0, showCategory: false, showSpyCount: false }), 0x00);
    assert.equal(await flagsOf({ spyMode: 0, showCategory: false, showSpyCount: true }), 0x20, 'Random + sayı gösterilsin');
    assert.equal(await flagsOf({ spyMode: 0, showCategory: true, showSpyCount: false }), 0x10);
    assert.equal(await flagsOf({ spyMode: 3, showCategory: true, showSpyCount: true }), 0x33);
    assert.equal(await flagsOf({ spyMode: 4, showCategory: false, showSpyCount: true }), 0x24);
    assert.equal(await flagsOf({ spyMode: 2, showCategory: true, showSpyCount: false }), 0x12, 'sabit + sayı gizli');
    // Her birleşimde üst iki bit boş.
    for (const spyMode of [0, 1, 4]) {
      for (const showCategory of [true, false]) {
        for (const showSpyCount of [true, false]) {
          assert.equal((await flagsOf({ spyMode, showCategory, showSpyCount })) & 0xc0, 0);
        }
      }
    }
  });

  test('showSpyCount gidiş-dönüşte korunur (dört birleşim: sabit/Random × açık/kapalı); linkin boyu değişmez', async () => {
    const lengths = new Set();
    for (const spyMode of [0, 2]) {
      for (const showSpyCount of [true, false]) {
        const config = baseConfig({ spyMode, showSpyCount });
        for (let me = 0; me < config.names.length; me++) {
          const payload = await encodePayload(config, me);
          lengths.add(payload.length);
          const decoded = await decodePayload(payload);
          assert.strictEqual(decoded.config.showSpyCount, showSpyCount, `spyMode=${spyMode}`);
          assert.deepStrictEqual(decoded, { config, me });
        }
      }
    }
    assert.equal(lengths.size, 1, 'bayrak mevcut bayta sığar: payload boyu aynı');
    // Yalnızca bu ayarı farklı iki oyunun linkleri farklıdır (ayar imzanın kapsamındadır).
    const on = await encodePayload(baseConfig({ showSpyCount: true }), 1);
    const off = await encodePayload(baseConfig({ showSpyCount: false }), 1);
    assert.notEqual(on, off);
    // Linkte bit5 elle çevrilirse imza tutmaz.
    await assertRejected(mutatePayload(off, (b) => { b[28] ^= 0x20; }), 'signature', 'showSpyCount biti çevrilmiş');
  });

  test('imza = hmacTag(önceki tüm baytlar) ilk 6 bayt', async () => {
    const config = baseConfig();
    const bytes = b64urlToBytes(await encodePayload(config, 3));
    const body = bytes.subarray(0, bytes.length - TAG_SIZE);
    const tag = await codec.hmacTag(body);
    assert.equal(tag.length, 6);
    assert.deepEqual(Array.from(bytes.subarray(bytes.length - TAG_SIZE)), Array.from(tag));
    // Referans kodlayıcı + imza kancası = uygulamanın ürettiği payload.
    assert.equal(await signBody(refBody(config, 3), codec.hmacTag), await encodePayload(config, 3));
  });

  test('en büyük link: 12 oyuncu × 12 karakter → 192 bayt, 256 karakter payload, link ≤ 308 karakter', async () => {
    assert.equal(MAX_NAMES.length, 12);
    for (const name of MAX_NAMES) assert.equal(name.length, 12);
    assert.ok(MAX_NAMES.some((n) => /[ŞİğıçöüĞ]/.test(n)), 'Türkçe harf içermeli');
    const config = maxConfig({ deckStart: Math.max(0, WORD_COUNT - 1) });
    let longest = 0;
    for (let me = 0; me < 12; me++) {
      const link = await encodeLink(config, me, BASE_URL);
      const payload = extractPayload(link);
      assert.equal(b64urlToBytes(payload).length, 192);
      assert.equal(payload.length, 256);
      assert.ok(link.length <= 308, `link ${link.length} karakter (en çok 308)`);
      longest = Math.max(longest, link.length);
      assert.deepStrictEqual(await decodePayload(payload), { config, me });
    }
    assert.equal(longest, BASE_URL.length + 3 + 256);
  });
});

describe('imza: elle değiştirilen link reddedilir', () => {
  test('payload içinde sıra numarası (me) değiştirilirse → signature', async () => {
    const rng = makeTestRng(0x51);
    for (let i = 0; i < 40; i++) {
      const { config, me } = randomGame(rng, { wordCount: WORD_COUNT });
      const payload = await encodePayload(config, me);
      for (let other = 0; other < config.names.length; other++) {
        if (other === me) continue;
        const forged = mutatePayload(payload, (b) => {
          b[OFS.nMe] = (b[OFS.nMe] & 0xf0) | other; // bayt 29'un düşük dört biti = me
        });
        assert.notEqual(forged, payload);
        const err = await assertRejected(forged, 'signature', `me ${me}→${other}`);
        assert.equal(err.code, 'signature');
      }
    }
  });

  test('5 oyunculu örnek: Ahmet kendi linkini başka oyuncuya çeviremez', async () => {
    const config = baseConfig();
    const mine = await encodePayload(config, 4);
    for (let other = 0; other < 4; other++) {
      const forged = mutatePayload(mine, (b) => {
        b[29] = (b[29] & 0xf0) | other;
      });
      await assertRejected(forged, 'signature');
      // Gerçek link ise elbette farklıdır ve geçerlidir.
      const real = await encodePayload(config, other);
      assert.notEqual(forged, real);
      assert.equal((await decodePayload(real)).me, other);
    }
  });

  test('herhangi bir tek bayt değişirse reddedilir (her konum, üç farklı bozma)', async () => {
    for (const config of [baseConfig(), baseConfig({ names: namesOf(3), spyMode: 0, showCategory: false }), maxConfig()]) {
      const me = 1;
      const payload = await encodePayload(config, me);
      const size = b64urlToBytes(payload).length;
      const { lengthOffsets, bodyEnd } = nameOffsets(config);
      assert.equal(bodyEnd + TAG_SIZE, size);
      const structural = new Set([OFS.version, OFS.nMe, ...lengthOffsets]);
      for (let pos = 0; pos < size; pos++) {
        for (const mask of [0x01, 0x80, 0xff]) {
          const forged = mutatePayload(payload, (b) => {
            b[pos] ^= mask;
          });
          // Yapıyı bozmayan her değişiklik (başlık alanları, isim harfleri, imzanın kendisi) tam olarak 'signature' vermeli;
          // sürüm / oyuncu sayısı / isim uzunluğu baytlarında 'version' / 'truncated' / 'format' da olabilir.
          await assertRejected(forged, structural.has(pos) ? undefined : 'signature', `bayt ${pos} ^ 0x${mask.toString(16)}`);
        }
      }
    }
  });

  test('her tek bit değişikliği reddedilir', async () => {
    const payload = await encodePayload(baseConfig({ names: namesOf(4) }), 2);
    const size = b64urlToBytes(payload).length;
    for (let pos = 0; pos < size; pos++) {
      for (let bit = 0; bit < 8; bit++) {
        await assertRejected(mutatePayload(payload, (b) => { b[pos] ^= 1 << bit; }), undefined, `bayt ${pos} bit ${bit}`);
      }
    }
  });

  test('payload metninde herhangi bir karakter değişirse reddedilir', async () => {
    const payload = await encodePayload(baseConfig(), 0);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const rng = makeTestRng(9);
    for (let pos = 0; pos < payload.length; pos++) {
      for (let k = 0; k < 3; k++) {
        let ch = rng.pick([...alphabet]);
        while (ch === payload[pos]) ch = rng.pick([...alphabet]);
        await assertRejected(payload.slice(0, pos) + ch + payload.slice(pos + 1), undefined, `karakter ${pos}`);
      }
    }
  });

  test('iki ismin yeri değiştirilirse / isim harfi değiştirilirse → signature', async () => {
    const config = baseConfig({ names: ['Ali', 'Can', 'Efe', 'Nur'] });
    const payload = await encodePayload(config, 0);
    const swapped = mutatePayload(payload, (b) => {
      // 'Ali' (30..33) ↔ 'Can' (34..37): aynı uzunlukta iki isim bloğu
      for (let i = 0; i < 4; i++) [b[30 + i], b[34 + i]] = [b[34 + i], b[30 + i]];
    });
    await assertRejected(swapped, 'signature');
    await assertRejected(mutatePayload(payload, (b) => { b[31] = 0x56; }), 'signature'); // Ali → Vli
  });

  test('başka bir oyunun imzası bu oyunun gövdesine yapıştırılamaz', async () => {
    const a = b64urlToBytes(await encodePayload(baseConfig(), 0));
    const b = b64urlToBytes(await encodePayload(baseConfig({ sid: 123456 }), 0));
    assert.equal(a.length, b.length);
    const mixed = Uint8Array.from(a);
    mixed.set(b.subarray(b.length - TAG_SIZE), a.length - TAG_SIZE);
    await assertRejected(bytesToB64url(mixed), 'signature');
  });
});

describe('bozuk ve kısaltılmış linkler', () => {
  test("boş → 'empty'", async () => {
    await assertRejected('', 'empty');
  });

  test('yalnızca boşluk → LinkError', async () => {
    await assertRejected('   ', ['empty', 'format']);
    await assertRejected('\n', ['empty', 'format']);
  });

  test('metin olmayan girdi de LinkError verir (başka istisna sızmaz)', async () => {
    for (const bad of [null, undefined, 42, {}, [], true]) await assertRejected(bad);
  });

  test("base64url dışı karakter → 'format'", async () => {
    const payload = await encodePayload(baseConfig(), 0);
    await assertRejected(`${payload.slice(0, 20)}*${payload.slice(21)}`, 'format');
    await assertRejected(`${payload.slice(0, 20)}ğ${payload.slice(21)}`, 'format');
    await assertRejected(`${payload.slice(0, 20)} ${payload.slice(21)}`, 'format');
    await assertRejected('!!!', 'format');
    await assertRejected('merhaba dünya', 'format');
    await assertRejected(`${payload}==`, 'format');
  });

  test('örnek payloadın her ön eki (karakter karakter kısaltma) reddedilir — tek istisna: sondaki tek "-" / "_" eksikse', async () => {
    // Bazı sohbet uygulamaları linkin sonundaki '-' ya da '_' karakterini linkin dışında bırakır; decodePayload
    // bu TEK karakteri geri koyup imza tutarsa kabul eder. Başka hiçbir kısaltma kabul edilmez.
    const samples = [[baseConfig(), 2], [maxConfig(), 11], [baseConfig({ names: ['a', 'b', 'c'] }), 0]];
    const rng = makeTestRng(0x7a11);
    for (let i = 0; i < 12; i++) {
      const g = randomGame(rng, { wordCount: WORD_COUNT });
      samples.push([g.config, g.me]);
    }
    for (const [config, me] of samples) {
      const payload = await encodePayload(config, me);
      await assertRejected(payload.slice(0, 0), 'empty');
      for (let len = 1; len < payload.length; len++) {
        const prefix = payload.slice(0, len);
        if (prefix + '-' === payload || prefix + '_' === payload) {
          assert.deepStrictEqual(await decodePayload(prefix), { config, me }, 'sondaki tek "-" / "_" eksikken aynı oyun çözülmeli');
          continue;
        }
        await assertRejected(prefix, ['truncated', 'signature', 'format'], `ön ek ${len}/${payload.length}`);
      }
      // Baştan kısaltma da reddedilir.
      for (let cut = 1; cut < payload.length; cut++) await assertRejected(payload.slice(cut), undefined, `baştan ${cut} karakter eksik`);
    }
  });

  test('sondaki tek "-" ya da "_" düşmüş link aynı oyunu verir; 2+ karakter eksikse → truncated', async () => {
    // İmzanın son baytına göre payload'ın son karakteri değişir: '-' ve '_' ile biten örnekleri ara.
    const found = { '-': [], _: [] };
    const base = baseConfig();
    for (let sid = 1; sid < 5000 && (found['-'].length < 3 || found._.length < 3); sid++) {
      const config = { ...base, sid, names: sid % 2 ? base.names : ['Çağrı', 'Işıl', 'Gül'] };
      const me = sid % config.names.length;
      const payload = await encodePayload(config, me);
      const last = payload[payload.length - 1];
      if ((last === '-' || last === '_') && found[last].length < 3) found[last].push({ payload, config, me });
    }
    assert.equal(found['-'].length, 3, "'-' ile biten örnek payload bulunamadı");
    assert.equal(found._.length, 3, "'_' ile biten örnek payload bulunamadı");
    for (const { payload, config, me } of [...found['-'], ...found._]) {
      const last = payload[payload.length - 1];
      const ctx = `son karakter '${last}'`;
      assert.deepStrictEqual(await decodePayload(payload), { config, me }, ctx);
      // Tam bir karakter eksik: geri konup imza tuttuğu için kabul edilir.
      assert.deepStrictEqual(await decodePayload(payload.slice(0, -1)), { config, me }, `${ctx}: son karakter düşmüş`);
      // WhatsApp mesajının içinden çıkarılmış hali de (extractPayload) aynı sonucu verir.
      const text = `${SHARE_TEXT}\n${BASE_URL}#j=${payload.slice(0, -1)}`;
      assert.deepStrictEqual(await decodePayload(extractPayload(text)), { config, me }, `${ctx}: mesaj içinden`);
      // İki ve daha fazla karakter eksikse kabul edilmez.
      for (const cut of [2, 3, 4, 5, 8]) {
        const err = await assertRejected(payload.slice(0, -cut), ['truncated', 'signature', 'format'], `${ctx}: ${cut} karakter eksik`);
        if (cut === 2) assert.equal(err.code, 'truncated', `${ctx}: 2 karakter eksikken 'truncated' beklenir`);
      }
      // Yanlış karakterle tamamlanmış ya da fazladan karakter eklenmiş hali reddedilir.
      await assertRejected(payload.slice(0, -1) + (last === '-' ? '_' : '-'), undefined, `${ctx}: yanlış son karakter`);
      await assertRejected(payload + '-', undefined, `${ctx}: fazladan '-'`);
      await assertRejected(payload + '_', undefined, `${ctx}: fazladan '_'`);
      // Sondaki karakter düşmüşken ayrıca bir bayt değiştirilmişse imza tutmaz.
      const forged = mutatePayload(payload, (b) => { b[29] ^= 1; }).slice(0, -1);
      await assertRejected(forged, undefined, `${ctx}: son karakter düşmüş + sıra numarası değişmiş`);
    }
  });

  test('"-" / "_" ile bitmeyen payloadın son karakteri düşerse reddedilir (tamamlama yalnızca imza tutarsa)', async () => {
    const rng = makeTestRng(0xd4a5);
    let checked = 0;
    for (let i = 0; i < 400 && checked < 60; i++) {
      const { config, me } = randomGame(rng, { wordCount: WORD_COUNT });
      const payload = await encodePayload(config, me);
      const last = payload[payload.length - 1];
      if (last === '-' || last === '_') continue;
      checked++;
      await assertRejected(payload.slice(0, -1), ['truncated', 'signature', 'format'], `son karakter '${last}' düşmüş`);
    }
    assert.ok(checked >= 30);
  });

  test('bayt düzeyinde her kısaltma reddedilir; başlık + imzaya yetmeyen boy → truncated', async () => {
    const payload = await encodePayload(baseConfig(), 2);
    const bytes = b64urlToBytes(payload);
    for (let len = 1; len < bytes.length; len++) {
      const cut = bytesToB64url(bytes.subarray(0, len));
      // Tek izinli durum: kesilmiş metne '-' / '_' eklenince asıl payload çıkıyorsa (bayt sınırında olmaz ama emniyet).
      if (cut + '-' === payload || cut + '_' === payload) continue;
      const codes = len < HEADER_SIZE + TAG_SIZE ? 'truncated' : ['truncated', 'signature'];
      await assertRejected(cut, codes, `${len}/${bytes.length} bayt`);
    }
  });

  test('sona eklenen veri reddedilir', async () => {
    const payload = await encodePayload(baseConfig(), 0);
    await assertRejected(`${payload}A`);
    await assertRejected(`${payload}AAAA`);
    await assertRejected(payload + payload);
    await assertRejected(mutatePayload(payload, (b) => Uint8Array.from([...b, 0])));
  });

  test("yanlış biçim sürümü → 'version' (imza eski ya da yeniden atılmış olsa da)", async () => {
    const config = baseConfig();
    const payload = await encodePayload(config, 1);
    for (const v of [0, 2, 3, 255]) {
      await assertRejected(mutatePayload(payload, (b) => { b[0] = v; }), 'version', `sürüm ${v}, eski imza`);
      await assertRejected(await signBody(refBody(config, 1, { version: v }), codec.hmacTag), 'version', `sürüm ${v}, geçerli imza`);
    }
  });

  test('rastgele çöp metinler ve rastgele baytlar LinkError ile reddedilir', async () => {
    const rng = makeTestRng(0x6a12);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    for (let i = 0; i < 600; i++) {
      const len = rng.range(1, 300);
      let s = '';
      for (let j = 0; j < len; j++) s += alphabet[rng.int(64)];
      await assertRejected(s, undefined, `rastgele base64url #${i}`);
    }
    // Sürüm baytı doğru (1) olan rastgele baytlar: imza tutmamalı.
    for (let i = 0; i < 600; i++) {
      const len = rng.range(1, 200);
      const bytes = new Uint8Array(len);
      for (let j = 0; j < len; j++) bytes[j] = rng.int(256);
      bytes[0] = 1;
      await assertRejected(bytesToB64url(bytes), ['truncated', 'signature', 'format'], `rastgele bayt #${i}`);
    }
    for (const junk of ['AAAA', 'A', 'AQ', 'undefined', 'null', 'j=', '#j=', 'https://example.com/', '😀😀😀', 'a'.repeat(5000), '\u0000\u0001', '%%%']) {
      await assertRejected(junk, undefined, 'çöp');
    }
  });

  test("geçerli imzalı ama alanları bozuk payload → 'format'", async () => {
    const sign = (body) => signBody(body, codec.hmacTag);
    const config = baseConfig(); // 5 oyuncu
    const name = (s) => [s.length, ...Buffer.from(s, 'latin1')];
    // Önce referans kodlayıcının kendisi doğru mu?
    assert.deepStrictEqual(await decodePayload(await sign(refBody(config, 2))), { config, me: 2 });

    // 2 oyuncu (n < 3)
    await assertRejected(await sign(refBody(config, 0, { nMe: (1 << 4) | 0, nameBlobs: [name('Ali'), name('Can')] })), 'format', 'n=2');
    // me ≥ n
    await assertRejected(await sign(refBody(config, 0, { nMe: (4 << 4) | 5 })), 'format', 'me=5, n=5');
    await assertRejected(await sign(refBody(config, 0, { nMe: (4 << 4) | 15 })), 'format', 'me=15, n=5');
    // spyMode > n-1
    await assertRejected(await sign(refBody(config, 0, { flags: 5 | 0x10 })), 'format', 'spyMode=5, n=5');
    await assertRejected(await sign(refBody(config, 0, { flags: 15 })), 'format', 'spyMode=15, n=5');
    // Ayrılmış bayrak bitleri (bit6-7) dolu: geçerli imzayla bile kabul edilmez.
    for (const reserved of [0x40, 0x80, 0xc0]) {
      for (const lower of [0x11, 0x31, 0x00, 0x20]) {
        await assertRejected(await sign(refBody(config, 0, { flags: lower | reserved })), 'format', `bayrak baytı 0x${(lower | reserved).toString(16)}`);
      }
    }
    // bit5 tek başına geçerlidir (showSpyCount).
    assert.strictEqual((await decodePayload(await sign(refBody(config, 0, { flags: 0x31 })))).config.showSpyCount, true);
    assert.strictEqual((await decodePayload(await sign(refBody(config, 0, { flags: 0x11 })))).config.showSpyCount, false);
    // isim uzunluğu 0 ve 13
    const five = ['Ali', 'Can', 'Efe', 'Nur', 'Su'].map(name);
    await assertRejected(await sign(refBody(config, 0, { nameBlobs: [[0], ...five.slice(1)] })), 'format', 'isim boyu 0');
    await assertRejected(await sign(refBody(config, 0, { nameBlobs: [name('Abdurrahmanga'), ...five.slice(1)] })), 'format', 'isim boyu 13');
    // artık bayt
    await assertRejected(await sign(refBody(config, 0, { extra: [0] })), 'format', 'artık bayt');
    await assertRejected(await sign(refBody(config, 0, { extra: [3, 0x41, 0x42, 0x43] })), 'format', 'artık isim');
    // İsimde yumuşak tire baytı (0xAD): geçerli imzayla bile kabul edilmez.
    await assertRejected(await sign(refBody(config, 0, { nameBlobs: [[5, 0x41, 0x68, 0xad, 0x6d, 0x65], ...five.slice(1)] })), 'format', 'isimde 0xAD');
    await assertRejected(await sign(refBody(config, 0, { nameBlobs: [[1, 0xad], ...five.slice(1)] })), 'format', 'yalnızca 0xAD');
    // 13 oyuncu kodlanamaz (n-1 dört bite sığar: en çok 16) — 13..16 de reddedilmeli
    const many = Array.from({ length: 13 }, (_, i) => name(`P${i}`));
    await assertRejected(await sign(refBody(config, 0, { nMe: (12 << 4) | 0, nameBlobs: many })), 'format', 'n=13');
  });

  test("geçerli imzalı ama isimleri verinin sonunu aşan payload → 'truncated'", async () => {
    const config = baseConfig();
    const name = (s) => [s.length, ...Buffer.from(s, 'latin1')];
    // Başlık 5 oyuncu diyor ama 3 isim var.
    const body = refBody(config, 0, { nameBlobs: [name('Ali'), name('Can'), name('Efe')] });
    await assertRejected(await signBody(body, codec.hmacTag), 'truncated');
    // Son ismin uzunluk baytı kalan veriden büyük.
    const body2 = refBody(config, 0, { nameBlobs: [name('Ali'), name('Can'), name('Efe'), name('Nur'), [9, 0x41]] });
    await assertRejected(await signBody(body2, codec.hmacTag), 'truncated');
  });

  test('LinkError: Error alt sınıfı, code ve Türkçe mesaj taşır', async () => {
    const err = await assertRejected('', 'empty');
    assert.ok(err instanceof Error);
    assert.equal(Object.getPrototypeOf(LinkError.prototype), Error.prototype);
    const messages = new Set();
    messages.add(err.message);
    messages.add((await assertRejected('!!!', 'format')).message);
    const payload = await encodePayload(baseConfig(), 0);
    messages.add((await assertRejected(mutatePayload(payload, (b) => { b[0] = 9; }), 'version')).message);
    messages.add((await assertRejected(mutatePayload(payload, (b) => { b[10] ^= 1; }), 'signature')).message);
    for (const m of messages) assert.match(m, /[a-zçğıöşü]/i);
  });
});

describe('encodeLink / extractPayload / baseUrlFor', () => {
  test('link = `${baseUrl}#j=${payload}`; payload yalnızca # kısmında', async () => {
    const config = baseConfig();
    const payload = await encodePayload(config, 3);
    const link = await encodeLink(config, 3, BASE_URL);
    assert.equal(link, `${BASE_URL}#j=${payload}`);
    const url = new URL(link);
    assert.equal(url.hash, `#j=${payload}`);
    assert.equal(url.search, '');
    assert.equal(url.origin + url.pathname, BASE_URL);
    assert.equal(BASE_URL.length + '#j='.length, 52);
  });

  test('extractPayload: tam URL', async () => {
    const config = baseConfig();
    const payload = await encodePayload(config, 1);
    assert.equal(extractPayload(`${BASE_URL}#j=${payload}`), payload);
    assert.equal(extractPayload(`http://192.168.1.20:4173/index.html#j=${payload}`), payload);
    assert.equal(extractPayload(`http://127.0.0.1:4173/#j=${payload}`), payload);
    assert.equal(extractPayload(`  ${BASE_URL}#j=${payload}\n`), payload);
  });

  test('extractPayload: içinde URL geçen WhatsApp mesajı', async () => {
    const payload = await encodePayload(maxConfig(), 7);
    const link = `${BASE_URL}#j=${payload}`;
    assert.equal(extractPayload(`${SHARE_TEXT}\n${link}`), payload);
    assert.equal(extractPayload(`${SHARE_TEXT} ${link}`), payload);
    assert.equal(extractPayload(`${SHARE_TEXT}\n${link}\n`), payload);
    assert.equal(extractPayload(`Selam! ${link} buna bas, kimseye gösterme 🙂`), payload);
    assert.equal(extractPayload(`[14:02, 01.12.2026] Ahmet: ${SHARE_TEXT}\n\n${link}\n\nGörüşürüz`), payload);
  });

  test('extractPayload: çıplak payload', async () => {
    const payload = await encodePayload(baseConfig(), 0);
    assert.equal(extractPayload(payload), payload);
    assert.equal(extractPayload(`  ${payload} \n`), payload);
  });

  test('extractPayload çıktısı decodePayload ile çözülür', async () => {
    const config = baseConfig();
    const link = await encodeLink(config, 4, BASE_URL);
    assert.deepStrictEqual(await decodePayload(extractPayload(`${SHARE_TEXT}\n${link}`)), { config, me: 4 });
  });

  test('extractPayload: çöp girdi → null', () => {
    for (const junk of ['', '   ', '\n\n', 'merhaba dünya!', 'https://example.com/index.html', 'https://example.com/#x=abc', 'Bu link sadece sana özel, kimseyle paylaşma.', '😀', null, undefined, 42, {}]) {
      assert.equal(extractPayload(junk), null, JSON.stringify(junk));
    }
  });

  test('baseUrlFor: origin + pathname; "/" ile bitiyorsa index.html eklenir; query ve hash atılır', () => {
    assert.equal(baseUrlFor(new URL('https://yigitozcelep.github.io/Spy_web/')), BASE_URL);
    assert.equal(baseUrlFor(new URL('https://yigitozcelep.github.io/Spy_web/index.html')), BASE_URL);
    assert.equal(baseUrlFor(new URL('https://yigitozcelep.github.io/Spy_web/?utm=1#j=abc')), BASE_URL);
    assert.equal(baseUrlFor(new URL('https://yigitozcelep.github.io/Spy_web/index.html?x=1#j=abc')), BASE_URL);
    assert.equal(baseUrlFor(new URL('http://127.0.0.1:4173/')), 'http://127.0.0.1:4173/index.html');
    assert.equal(baseUrlFor(new URL('http://192.168.1.5:4173/index.html#j=zzz')), 'http://192.168.1.5:4173/index.html');
    // location benzeri düz nesne
    assert.equal(
      baseUrlFor({ origin: 'https://ornek.netlify.app', pathname: '/', search: '?a=b', hash: '#j=x', href: 'https://ornek.netlify.app/?a=b#j=x' }),
      'https://ornek.netlify.app/index.html',
    );
  });
});

describe('HMAC: Web Crypto ve saf JS yedeği', () => {
  test('hmacTag kancası var; iki yol aynı 6 baytı verir', async () => {
    assert.equal(typeof codec.hmacTag, 'function', 'codec.hmacTag(bytes, { forceFallback }) test kancası dışa aktarılmalı');
    assert.ok(globalThis.crypto?.subtle, 'bu test Web Crypto olan bir Node gerektirir (Node 20+)');
    const rng = makeTestRng(0x4a4d);
    const lengths = [0, 1, 2, 30, 31, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 186, 192, 255, 256, 1000];
    for (let i = 0; i < 300; i++) lengths.push(rng.int(260));
    for (const len of lengths) {
      const bytes = new Uint8Array(len);
      for (let j = 0; j < len; j++) bytes[j] = rng.int(256);
      const a = await codec.hmacTag(bytes);
      const b = await codec.hmacTag(bytes, { forceFallback: true });
      assert.equal(a.length, 6, `boy ${len}`);
      assert.deepEqual(Array.from(b), Array.from(a), `boy ${len}: yedek ve Web Crypto farklı`);
    }
  });

  test('Web Crypto yokken (http ile yerel ağ) aynı linkler üretilir ve çözülür', async () => {
    const config = maxConfig();
    const withSubtle = await encodePayload(config, 5);
    const cryptoObj = globalThis.crypto;
    let hidden = false;
    try {
      Object.defineProperty(cryptoObj, 'subtle', { value: undefined, configurable: true });
      hidden = cryptoObj.subtle === undefined;
    } catch {
      hidden = false;
    }
    try {
      if (!hidden) return; // bu Node sürümünde gizlenemiyorsa üstteki test yeterli
      const without = await encodePayload(config, 5);
      assert.equal(without, withSubtle, 'yedek HMAC ile üretilen link aynı olmalı');
      assert.deepStrictEqual(await decodePayload(withSubtle), { config, me: 5 });
      await assertRejected(mutatePayload(withSubtle, (b) => { b[29] ^= 1; }), 'signature');
    } finally {
      delete cryptoObj.subtle;
    }
    assert.ok(globalThis.crypto.subtle, 'crypto.subtle geri gelmeli');
  });

  test('saf JS SHA-256 / HMAC-SHA256 node:crypto ile aynı sonucu verir (dışa aktarılmışsa)', async (t) => {
    if (typeof codec.sha256 !== 'function' && typeof codec.hmacSha256 !== 'function') {
      t.skip('codec.sha256 / codec.hmacSha256 dışa aktarılmamış');
      return;
    }
    const rng = makeTestRng(0x5ba2);
    const lengths = [0, 1, 54, 55, 56, 63, 64, 65, 119, 120, 128, 300];
    for (let i = 0; i < 100; i++) lengths.push(rng.int(400));
    for (const len of lengths) {
      const msg = new Uint8Array(len);
      for (let j = 0; j < len; j++) msg[j] = rng.int(256);
      if (typeof codec.sha256 === 'function') {
        const want = createHash('sha256').update(msg).digest('hex');
        assert.equal(Buffer.from(codec.sha256(msg)).toString('hex'), want, `sha256, boy ${len}`);
      }
      if (typeof codec.hmacSha256 === 'function') {
        const key = new Uint8Array(rng.pick([1, 16, 32, 64, 65, 100]));
        for (let j = 0; j < key.length; j++) key[j] = rng.int(256);
        const want = createHmac('sha256', key).update(msg).digest('hex');
        const fallback = await codec.hmacSha256(key, msg, { forceFallback: true });
        const subtle = await codec.hmacSha256(key, msg);
        assert.equal(Buffer.from(fallback).toString('hex'), want, `hmac yedek, boy ${len}, anahtar ${key.length}`);
        assert.equal(Buffer.from(subtle).toString('hex'), want, `hmac Web Crypto, boy ${len}, anahtar ${key.length}`);
      }
    }
  });
});
