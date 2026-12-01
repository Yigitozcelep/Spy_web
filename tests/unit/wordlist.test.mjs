// core/wordlist.js: kelime erişimi ve liste sürümü (CONTRACT §5).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WORDS } from '../../app/js/words.js';
import { categoryName } from '../../app/js/categories.js';
import { WORD_COUNT, WORDS_VERSION, wordByIndex, wordsVersionHex } from '../../app/js/core/wordlist.js';
import { isU32 } from '../helpers/fixtures.mjs';

test('WORD_COUNT = WORDS.length', () => {
  assert.equal(WORD_COUNT, WORDS.length);
});

test('WORDS_VERSION bir uint32; wordsVersionHex 8 haneli hex ve aynı değer', () => {
  assert.ok(isU32(WORDS_VERSION), `uint32 olmalı: ${WORDS_VERSION}`);
  const hex = wordsVersionHex();
  assert.match(hex, /^[0-9a-fA-F]{8}$/);
  assert.equal(parseInt(hex, 16), WORDS_VERSION);
});

test('wordByIndex her sıra için { id, word, categoryId, category } döndürür', () => {
  for (let i = 0; i < WORD_COUNT; i++) {
    const [id, word, categoryId] = WORDS[i];
    assert.deepEqual(wordByIndex(i), { id, word, categoryId, category: categoryName(categoryId) });
  }
});

test('wordByIndex dönen nesneyi değiştirmek listeyi bozmaz', () => {
  const a = wordByIndex(0);
  a.word = 'DEĞİŞTİ';
  assert.equal(wordByIndex(0).word, WORDS[0][1]);
});

// --- Liste sürümü (hash) -----------------------------------------------------------
// Sözleşmedeki tanımın bağımsız bir uygulaması: FNV-1a 32, büyük uçlu;
//   kelime sayısı (u32); her kayıt: id (u32), kelime (uzunluk u16 + UTF-16 kod birimleri), kategoriId (u32);
//   kategori sayısı (u32); her kategori: id (u32), ad (uzunluk u16 + UTF-16 kod birimleri).
// Değerin kendisi hiçbir yerde sabitlenmez (liste büyüdükçe değişir); burada yalnızca tanım ve duyarlılık sınanır.
function referenceVersion(words, categories) {
  let h = 0x811c9dc5;
  const byte = (b) => {
    h = Math.imul(h ^ (b & 0xff), 0x01000193) >>> 0;
  };
  const u16 = (v) => {
    byte(v >>> 8);
    byte(v);
  };
  const u32 = (v) => {
    byte(v >>> 24);
    byte(v >>> 16);
    byte(v >>> 8);
    byte(v);
  };
  const text = (s) => {
    u16(s.length);
    for (let i = 0; i < s.length; i++) u16(s.charCodeAt(i));
  };
  u32(words.length);
  for (const [id, word, categoryId] of words) {
    u32(id);
    text(word);
    u32(categoryId);
  }
  u32(categories.length);
  for (const c of categories) {
    u32(c.id);
    text(c.name);
  }
  return h >>> 0;
}

test('WORDS_VERSION = kelimeler + kategori adları üzerinden FNV-1a 32 (bağımsız hesapla aynı)', async () => {
  const { CATEGORIES } = await import('../../app/js/categories.js');
  assert.equal(WORDS_VERSION, referenceVersion(WORDS, CATEGORIES));
});

test('sürüm; kelime, ID, kategori ataması, sıra, kelime sayısı ve KATEGORİ ADI değişince değişir', async () => {
  const { CATEGORIES } = await import('../../app/js/categories.js');
  const base = referenceVersion(WORDS, CATEGORIES);
  const words = () => WORDS.map((w) => [...w]);
  const cats = () => CATEGORIES.map((c) => ({ ...c }));
  const variants = {};

  let w = words();
  w[0][1] = `${w[0][1]}x`;
  variants['kelime değişti'] = referenceVersion(w, CATEGORIES);
  w = words();
  w[0][1] = w[0][1].toLocaleUpperCase('tr-TR') === w[0][1] ? w[0][1].toLocaleLowerCase('tr-TR') : w[0][1].toLocaleUpperCase('tr-TR');
  variants['harf büyüklüğü değişti'] = referenceVersion(w, CATEGORIES);
  w = words();
  w[1][2] = (w[1][2] % CATEGORIES.length) + 1;
  variants['kelimenin kategorisi değişti'] = referenceVersion(w, CATEGORIES);
  w = words();
  [w[0], w[1]] = [w[1], w[0]];
  variants['sıra değişti'] = referenceVersion(w, CATEGORIES);
  w = words();
  w.push([w.length + 1, 'Yeni kelime', 1]);
  variants['kelime eklendi'] = referenceVersion(w, CATEGORIES);
  variants['son kelime silindi'] = referenceVersion(words().slice(0, -1), CATEGORIES);

  let c = cats();
  c[2].name = `${c[2].name}!`;
  variants['kategori adı değişti'] = referenceVersion(WORDS, c);
  c = cats();
  c[c.length - 1].name = c[c.length - 1].name.replace(/.$/, 'X');
  variants['son kategorinin adı değişti'] = referenceVersion(WORDS, c);
  c = cats();
  c.push({ id: c.length + 1, group: 'Diğer', name: 'Yeni kategori', target: 10 });
  variants['kategori eklendi'] = referenceVersion(WORDS, c);
  c = cats();
  [c[0].name, c[1].name] = [c[1].name, c[0].name];
  variants['iki kategorinin adı yer değiştirdi'] = referenceVersion(WORDS, c);

  for (const [what, v] of Object.entries(variants)) assert.notEqual(v, base, `${what}: sürüm değişmeliydi`);
  assert.equal(new Set(Object.values(variants)).size, Object.keys(variants).length);
  // Hash'e girmeyen alanlar (hedef sayı, grup) sürümü değiştirmez: linkleri geçersiz kılmaz.
  c = cats();
  c[0].target += 5;
  assert.equal(referenceVersion(WORDS, c), base);
});

test('sürüm değeri kaynakta sabitlenmemiş: uygulama dosyalarında sabit bir sürüm sayısı geçmez', async () => {
  const { readFileSync } = await import('node:fs');
  const { walk, APP_DIR } = await import('../helpers/source.mjs');
  const hex = wordsVersionHex().toLowerCase();
  const dec = String(WORDS_VERSION);
  const hits = walk(APP_DIR)
    .filter((p) => /\.(js|html|webmanifest|css)$/.test(p))
    .filter((p) => {
      const text = readFileSync(p, 'utf8').toLowerCase();
      return text.includes(hex) || text.includes(dec);
    });
  assert.deepEqual(hits, [], 'WORDS_VERSION hesaplanmalı, elle yazılmamalı');
});
