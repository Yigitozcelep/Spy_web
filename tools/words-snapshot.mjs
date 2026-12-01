// Kelime ID anlık görüntüsü: tests/fixtures/words-snapshot.json = { "1": "Kelime", ... }
//
//   npm run words:snapshot            mevcut anlık görüntüye SADECE yeni ID'leri ekler
//   npm run words:snapshot -- --check değişiklik yapmadan doğrular (CI/test bunu kullanabilir)
//
// Var olan bir ID'nin kelimesi değişmiş ya da silinmişse hata verir: ID'ler kalıcıdır, çünkü
// paylaşılan linkler ve deste sırası kelime ID'lerine/sırasına dayanır.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { WORDS } from '../app/js/words.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(ROOT, 'tests', 'fixtures', 'words-snapshot.json');
const check = process.argv.includes('--check');

const snapshot = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
const current = new Map(WORDS.map(([id, word]) => [String(id), word]));
const errors = [];

for (const [id, word] of Object.entries(snapshot)) {
  if (!current.has(id)) errors.push(`ID ${id} ("${word}") listeden silinmiş`);
  else if (current.get(id) !== word) errors.push(`ID ${id} değişmiş: "${word}" -> "${current.get(id)}"`);
}
const maxOld = Object.keys(snapshot).reduce((m, id) => Math.max(m, Number(id)), 0);
const added = [...current.keys()].filter((id) => !(id in snapshot));
for (const id of added) if (Number(id) <= maxOld) errors.push(`ID ${id} araya eklenmiş; yeni kelimeler sadece sona eklenir`);

if (errors.length) {
  console.error('Kelime listesi kuralı ihlal edildi (ID\'ler değişmez, sadece sona eklenir):\n  ' + errors.join('\n  '));
  process.exit(1);
}
if (check) {
  if (added.length) { console.error(`Anlık görüntü eski: ${added.length} yeni kelime var. "npm run words:snapshot" çalıştır.`); process.exit(1); }
  console.log(`Anlık görüntü güncel (${current.size} kelime).`);
} else {
  const out = {};
  for (const [id, word] of WORDS) out[String(id)] = word;
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(out, null, 0).replace(/","/g, '",\n"').replace(/^\{/, '{\n').replace(/\}$/, '\n}\n'));
  console.log(`Anlık görüntü yazıldı: ${current.size} kelime (${added.length} yeni).`);
}
