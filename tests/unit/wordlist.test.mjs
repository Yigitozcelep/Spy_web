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
