// Kelime listesi denetimleri (SPEC "Kelime listesi").
// NOT: app/js/words.js geçici 30 kelimelik listeyken "900–1100 kayıt", "her kategoride en az 10 kelime" ve
// (fixture yokken) "ID anlık görüntüsü" testlerinin başarısız olması BEKLENİR; asıl liste gelince geçmeleri gerekir.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WORDS } from '../../app/js/words.js';
import { CATEGORIES, CATEGORY_GROUPS, categoryName } from '../../app/js/categories.js';
import { foldKey } from '../../app/js/core/tr.js';

const SNAPSHOT_URL = new URL('../fixtures/words-snapshot.json', import.meta.url);

const LEVEL_EXAMPLES = [
  'Uzay üssü', 'Mars', 'Atom', 'Pizza', 'Çekiç', 'Ofis', 'Eyfel Kulesi', 'Gözlük', 'Kol', 'Usain Bolt',
  'Dambıl', 'Paris', 'İstanbul', 'Diyarbakır', 'Lise', 'Üniversite', 'Uçak',
];

const tokensOf = (word) => String(word).split(/\s+/).map(foldKey).filter((t) => t !== '');
const show = (list, max = 15) => list.slice(0, max).join('; ') + (list.length > max ? ` … (+${list.length - max})` : '');

describe('kelime listesi: biçim', () => {
  test('her kayıt [id, kelime, kategoriId] biçiminde', () => {
    assert.ok(Array.isArray(WORDS), 'WORDS bir dizi olmalı');
    assert.ok(WORDS.length > 0, 'WORDS boş');
    const bad = [];
    WORDS.forEach((e, i) => {
      const ok =
        Array.isArray(e) && e.length === 3 && Number.isInteger(e[0]) && typeof e[1] === 'string' && Number.isInteger(e[2]);
      if (!ok) bad.push(`#${i}: ${JSON.stringify(e)}`);
    });
    assert.deepEqual(bad, [], `bozuk kayıtlar: ${show(bad)}`);
  });

  test("ID'ler benzersiz ve 1..N sıralı", () => {
    const ids = WORDS.map((e) => e[0]);
    assert.equal(new Set(ids).size, ids.length, "ID'ler benzersiz olmalı");
    const bad = [];
    ids.forEach((id, i) => {
      if (id !== i + 1) bad.push(`sıra ${i}: beklenen ${i + 1}, bulunan ${id}`);
    });
    assert.deepEqual(bad, [], `ID sırası bozuk: ${show(bad)}`);
  });

  test('boş kayıt, baş/son boşluk, çift boşluk, kontrol karakteri yok; metin NFC', () => {
    const bad = [];
    for (const [id, word] of WORDS) {
      const problems = [];
      if (word.trim() === '') problems.push('boş');
      if (word !== word.trim()) problems.push('baş/son boşluk');
      if (/\s\s/.test(word)) problems.push('çift boşluk');
      if (/[^\S ]/.test(word)) problems.push('boşluk dışı beyaz karakter (sekme, satır sonu, bölünmez boşluk)');
      if (/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/.test(word)) problems.push('kontrol/görünmez karakter');
      if (word !== word.normalize('NFC')) problems.push('NFC değil');
      if (foldKey(word) === '') problems.push('harf/rakam içermiyor');
      if (problems.length) bad.push(`${id} ${JSON.stringify(word)}: ${problems.join(', ')}`);
    }
    assert.deepEqual(bad, [], `sorunlu kelimeler: ${show(bad)}`);
  });
});

describe('kelime listesi: içerik', () => {
  test('900–1100 kayıt', () => {
    assert.ok(
      WORDS.length >= 900 && WORDS.length <= 1100,
      `kelime sayısı 900–1100 olmalı, şu an ${WORDS.length} (geçici liste duruyorsa bu hata beklenir)`,
    );
  });

  test('kelimeler benzersiz (harf büyüklüğü ve Türkçe karakter farkı gözetmeden)', () => {
    const seen = new Map();
    const dups = [];
    for (const [id, word] of WORDS) {
      const key = foldKey(word);
      if (seen.has(key)) dups.push(`${seen.get(key)} ↔ ${id} ${JSON.stringify(word)}`);
      else seen.set(key, `${id} ${JSON.stringify(word)}`);
    }
    assert.deepEqual(dups, [], `tekrar eden kelimeler: ${show(dups)}`);
  });

  test('yakın tekrar yok (bir kelimenin sözcükleri diğerinin ön eki olamaz: "Boks" ↔ "Boks ringi")', () => {
    const items = WORDS.map(([id, word]) => ({ id, word, toks: tokensOf(word) }));
    // İlk sözcüğe göre grupla: ön ek ilişkisi ancak aynı ilk sözcükle olabilir.
    const byFirst = new Map();
    for (const it of items) {
      if (it.toks.length === 0) continue;
      if (!byFirst.has(it.toks[0])) byFirst.set(it.toks[0], []);
      byFirst.get(it.toks[0]).push(it);
    }
    const isStrictPrefix = (a, b) => a.length < b.length && a.every((t, i) => t === b[i]);
    const near = [];
    for (const group of byFirst.values()) {
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          const a = group[i];
          const b = group[j];
          if (isStrictPrefix(a.toks, b.toks) || isStrictPrefix(b.toks, a.toks)) {
            near.push(`${a.id} ${JSON.stringify(a.word)} ↔ ${b.id} ${JSON.stringify(b.word)}`);
          }
        }
      }
    }
    assert.deepEqual(near, [], `yakın tekrarlar: ${show(near)}`);
  });

  test('yakın tekrar tanımının kendisi: "Boks"/"Boks ringi" yasak, "Uzay üssü"/"Uzay mekiği" serbest', () => {
    const isStrictPrefix = (a, b) => a.length < b.length && a.every((t, i) => t === b[i]);
    const clash = (x, y) => isStrictPrefix(tokensOf(x), tokensOf(y)) || isStrictPrefix(tokensOf(y), tokensOf(x));
    assert.equal(clash('Boks', 'Boks ringi'), true);
    assert.equal(clash('BOKS RİNGİ', 'boks'), true);
    assert.equal(clash('Uzay üssü', 'Uzay mekiği'), false);
    assert.equal(clash('Kol', 'Kola'), false);
    assert.equal(clash('Kol', 'Kol saati'), true);
  });

  test('seviye örneklerinin hepsi listede', () => {
    const keys = new Set(WORDS.map((e) => foldKey(e[1])));
    const missing = LEVEL_EXAMPLES.filter((w) => !keys.has(foldKey(w)));
    assert.deepEqual(missing, [], `eksik seviye örnekleri: ${missing.join(', ')}`);
  });
});

describe('kelime listesi: kategoriler', () => {
  test("kategori ID'leri benzersiz ve 1..K sıralı; adlar dolu", () => {
    CATEGORIES.forEach((c, i) => {
      assert.equal(c.id, i + 1, `kategori sırası ${i}`);
      assert.equal(typeof c.name, 'string');
      assert.ok(c.name.trim().length > 0, `kategori ${c.id} adı boş`);
      assert.ok(CATEGORY_GROUPS.includes(c.group), `kategori ${c.id} grubu geçersiz: ${c.group}`);
      assert.equal(categoryName(c.id), c.name);
    });
    assert.equal(new Set(CATEGORIES.map((c) => c.name)).size, CATEGORIES.length, 'kategori adları benzersiz olmalı');
  });

  test("her kelimenin kategoriId'si categories.js içinde var", () => {
    const valid = new Set(CATEGORIES.map((c) => c.id));
    const bad = WORDS.filter((e) => !valid.has(e[2])).map((e) => `${e[0]} ${JSON.stringify(e[1])} → kategori ${e[2]}`);
    assert.deepEqual(bad, [], `geçersiz kategoriler: ${show(bad)}`);
  });

  test('her kategoride en az 10 kelime', () => {
    const counts = new Map(CATEGORIES.map((c) => [c.id, 0]));
    for (const e of WORDS) counts.set(e[2], (counts.get(e[2]) ?? 0) + 1);
    const thin = CATEGORIES.filter((c) => counts.get(c.id) < 10).map((c) => `${c.id} "${c.name}": ${counts.get(c.id)}`);
    assert.deepEqual(thin, [], `10'dan az kelimesi olan kategoriler (geçici listede beklenir): ${show(thin, 40)}`);
  });
});

describe("kelime listesi: ID'ler sadece sona eklenir (anlık görüntü)", () => {
  test('tests/fixtures/words-snapshot.json ile uyumlu', () => {
    const file = fileURLToPath(SNAPSHOT_URL);
    assert.ok(
      existsSync(file),
      'tests/fixtures/words-snapshot.json bulunamadı. Bu dosya ID→kelime eşlemesinin commit edilmiş anlık görüntüsüdür; ' +
        '`npm run words:snapshot` ile üretilip commit edilmelidir.',
    );
    let snapshot;
    try {
      snapshot = JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
      assert.fail(`words-snapshot.json geçerli JSON değil: ${err.message}`);
    }
    assert.ok(snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot), 'anlık görüntü { "1": "Kelime", ... } biçiminde olmalı');
    const ids = Object.keys(snapshot).map(Number);
    assert.ok(ids.length > 0, 'anlık görüntü boş');
    assert.ok(ids.every((id) => Number.isInteger(id) && id >= 1), "anlık görüntüdeki ID'ler pozitif tamsayı olmalı");
    const maxId = Math.max(...ids);
    assert.equal(ids.length, maxId, `anlık görüntü 1..${maxId} arasındaki her ID'yi içermeli (boşluk var)`);

    const current = new Map(WORDS.map((e) => [e[0], e[1]]));
    const changed = [];
    for (const [idText, word] of Object.entries(snapshot)) {
      const id = Number(idText);
      if (!current.has(id)) changed.push(`${id}: ${JSON.stringify(word)} silinmiş`);
      else if (current.get(id) !== word) changed.push(`${id}: ${JSON.stringify(word)} → ${JSON.stringify(current.get(id))}`);
    }
    assert.deepEqual(
      changed,
      [],
      `Commit edilmiş ID→kelime eşlemesi değişmiş (ID'ler asla değişmez, sadece sona eklenir): ${show(changed)}`,
    );
    // Yeni kayıtlar yalnızca anlık görüntünün en büyük ID'sinden SONRA gelebilir.
    assert.ok(WORDS.length >= maxId, `liste kısalmış: anlık görüntüde ${maxId}, listede ${WORDS.length} kayıt`);
    const added = WORDS.filter((e) => !(String(e[0]) in snapshot));
    assert.ok(added.every((e) => e[0] > maxId), "yeni ID'ler anlık görüntünün en büyük ID'sinden büyük olmalı");
  });
});
