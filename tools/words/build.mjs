// Kelime listesi hattı: adaylar + iki bağımsız oy + denetim kararları -> app/js/words.js
//
//   node tools/words/build.mjs passed     -> tools/words/passed.json (iki denetçiden de iki şarta Evet alanlar)
//   node tools/words/build.mjs shortlist  -> tools/words/shortlist.json (kategori başına en güçlü hedef×1,3 aday) + mechanical.txt
//   node tools/words/build.mjs build      -> app/js/words.js (denetim kararları uygulanır, ID'ler atanır)
//
// DİKKAT: `build` yalnızca liste İLK KEZ oluşturulurken kullanılır. ID'ler bir kez yayınlandıktan sonra
// words.js'e sadece sona ekleme yapılır (bkz. README) ve bu betik bir daha çalıştırılmaz.

import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { CATEGORIES } from '../../app/js/categories.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const CAND_DIR = join(HERE, 'candidates');
const VOTE_DIR = join(HERE, 'votes');

// Seviye örnekleri: listede mutlaka bulunur (ürün sahibinin verdiği örnekler).
export const REQUIRED = {
  'Uzay üssü': 36, Mars: 36, Atom: 36, Pizza: 24, 'Çekiç': 20, Ofis: 14, 'Eyfel Kulesi': 13, 'Gözlük': 22, Kol: 23,
  'Usain Bolt': 3, 'Dambıl': 29, Paris: 12, 'İstanbul': 11, 'Diyarbakır': 11, Lise: 14, 'Üniversite': 14, 'Uçak': 27,
};

const FOLD = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
export function foldKey(s) {
  return s.normalize('NFC').toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, (ch) => FOLD[ch]).replace(/[^a-z0-9]/g, '');
}
export function foldTokens(s) {
  return s.trim().split(/\s+/).map(foldKey).filter(Boolean);
}
/** a, b'nin başındaki sözcüklerle aynıysa (Boks / Boks ringi) yakın tekrardır. */
export function isTokenPrefix(a, b) {
  const ta = foldTokens(a), tb = foldTokens(b);
  if (ta.length >= tb.length) return false;
  return ta.every((t, i) => t === tb[i]);
}

function readJson(p) { return JSON.parse(readFileSync(p, 'utf8')); }

function loadPassed() {
  const groups = readdirSync(CAND_DIR).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
  const passed = [];
  const stats = {};
  for (const g of groups) {
    const cands = readJson(join(CAND_DIR, `${g}.json`));
    const voteFiles = readdirSync(VOTE_DIR).filter((f) => f.startsWith(`${g}.`) && f.endsWith('.json')).sort();
    if (voteFiles.length < 2) throw new Error(`${g}: en az 2 oy dosyası gerekli, bulunan ${voteFiles.length}`);
    const votes = voteFiles.map((f) => new Map(readJson(join(VOTE_DIR, f)).map((v) => [v.i, v])));
    for (const c of cands) {
      const st = (stats[c.c] ||= { cand: 0, pass: 0 });
      st.cand++;
      let ok = true;
      for (const vm of votes) {
        const v = vm.get(c.i);
        if (!v) throw new Error(`${g}: aday ${c.i} (${c.w}) için oy eksik`);
        if (!(v.b === 1 && v.k === 1)) ok = false;
      }
      if (ok) { st.pass++; passed.push({ c: c.c, w: c.w.trim().replace(/\s+/g, ' '), g, i: c.i }); }
    }
  }
  return { passed, stats };
}

function cmdPassed() {
  const { passed, stats } = loadPassed();
  // kategori sırasına diz (kategori içinde üretim sırası = güven sırası korunur)
  const out = [];
  for (const cat of CATEGORIES) for (const p of passed) if (p.c === cat.id) out.push({ c: p.c, w: p.w });
  writeFileSync(join(HERE, 'passed.json'), '[\n' + out.map((o) => JSON.stringify(o)).join(',\n') + '\n]\n');
  for (const cat of CATEGORIES) {
    const s = stats[cat.id] || { cand: 0, pass: 0 };
    console.log(`${String(cat.id).padStart(2)} ${cat.name.padEnd(40)} hedef ${String(cat.target).padStart(3)}  aday ${String(s.cand).padStart(3)}  geçen ${String(s.pass).padStart(3)}`);
  }
  console.log(`TOPLAM geçen: ${out.length}`);
}

function cmdShortlist() {
  const passed = readJson(join(HERE, 'passed.json'));
  const FACTOR = Number(process.env.SHORT_FACTOR || 1.3);
  const seen = new Set();
  const out = [];
  for (const cat of CATEGORIES) {
    const all = passed.filter((p) => p.c === cat.id);
    out.push(...all.slice(0, Math.ceil(cat.target * FACTOR)));
  }
  for (const [w, c] of Object.entries(REQUIRED)) if (!out.some((o) => foldKey(o.w) === foldKey(w))) out.push({ c, w });
  writeFileSync(join(HERE, 'shortlist.json'), '[\n' + out.map((o) => JSON.stringify(o)).join(',\n') + '\n]\n');
  // mekanik bulgular: birebir tekrarlar ve "A / A + ek sözcük" çiftleri
  const lines = [];
  const byKey = new Map();
  for (const o of out) { const k = foldKey(o.w); (byKey.get(k) || byKey.set(k, []).get(k)).push(o); }
  for (const [, arr] of byKey) if (arr.length > 1) lines.push('TEKRAR: ' + arr.map((o) => `${o.w} [${o.c}]`).join(' = '));
  for (const a of out) for (const b of out) if (a !== b && isTokenPrefix(a.w, b.w)) lines.push(`YAKIN TEKRAR: ${a.w} [${a.c}]  /  ${b.w} [${b.c}]`);
  writeFileSync(join(HERE, 'mechanical.txt'), lines.join('\n') + '\n');
  console.log(`shortlist: ${out.length} kelime; mekanik bulgu: ${lines.length}`);
}

function cmdBuild() {
  const passed = readJson(join(HERE, 'shortlist.json'));
  const auditPath = join(HERE, 'audit.json');
  const audit = existsSync(auditPath) ? readJson(auditPath) : {};
  // kaldırma: "c" verilmişse yalnızca o kategorideki kopya silinir
  const removed = new Set((audit.remove || []).map((r) => (r.c ? `${r.c}:` : '*:') + foldKey(r.w)));
  const renames = new Map((audit.rename || []).map((r) => [r.from, r.to]));
  const moves = new Map((audit.move || []).map((r) => [foldKey(r.w), r.c]));
  const CAP = Number(process.env.CAP_FACTOR || 1.05);

  let items = [];
  for (const p of passed) {
    const k = foldKey(p.w);
    if (removed.has(`${p.c}:${k}`) || removed.has(`*:${k}`)) continue;
    const w = renames.get(p.w) ?? p.w;
    const c = moves.get(k) ?? moves.get(foldKey(w)) ?? p.c;
    items.push({ w, c });
  }
  // zorunlu örnekler: yoksa ekle, kategorisini sabitle, en öne al
  for (const [w, c] of Object.entries(REQUIRED)) {
    const k = foldKey(w);
    items = items.filter((it) => foldKey(it.w) !== k);
    items.unshift({ w, c, required: true });
  }
  // birebir tekrarlar (ilk gelen kalır)
  const seen = new Set();
  items = items.filter((it) => { const k = foldKey(it.w); if (seen.has(k)) return false; seen.add(k); return true; });
  // yakın tekrarlar: uzun olan atılır (kısa olan zorunlu değilse bile temel kelime kalır)
  const dropped = [];
  items = items.filter((it) => {
    const clash = items.find((o) => o !== it && isTokenPrefix(o.w, it.w));
    if (clash && !it.required) { dropped.push(`${it.w}  (≈ ${clash.w})`); return false; }
    return true;
  });
  // kategori başına üst sınır
  const out = [];
  const report = [];
  for (const cat of CATEGORIES) {
    const all = items.filter((it) => it.c === cat.id);
    const cap = Math.round(cat.target * CAP);
    const kept = all.slice(0, cap);
    report.push(`${String(cat.id).padStart(2)} ${cat.name.padEnd(40)} hedef ${String(cat.target).padStart(3)}  uygun ${String(all.length).padStart(3)}  alınan ${String(kept.length).padStart(3)}`);
    out.push(...kept);
  }
  const lines = out.map((it, idx) => `  [${idx + 1}, ${JSON.stringify(it.w)}, ${it.c}],`);
  const src = `// Spy kelime listesi. Biçim: [id, kelime, kategoriId] (kategoriler: ./categories.js)
// KURAL: ID'ler asla değişmez ve yeniden kullanılmaz. Yeni kelime SADECE listenin sonuna, sıradaki ID ile eklenir.
// Her kelime iki bağımsız denetimden geçmiştir: (1) bilinirlik, (2) konuşulabilirlik. Ayrıntı: tools/words/RULES.md
export const WORDS = [
${lines.join('\n')}
];
`;
  writeFileSync(join(ROOT, 'app', 'js', 'words.js'), src);
  console.log(report.join('\n'));
  if (dropped.length) console.log('\nYakın tekrar nedeniyle atılanlar:\n  ' + dropped.join('\n  '));
  console.log(`\nTOPLAM: ${out.length} kelime -> app/js/words.js`);
}

const cmd = process.argv[2];
if (cmd === 'passed') cmdPassed();
else if (cmd === 'shortlist') cmdShortlist();
else if (cmd === 'build') cmdBuild();
else if (import.meta.url === `file://${process.argv[1]}`) { console.error('kullanım: node tools/words/build.mjs passed|shortlist|build'); process.exit(1); }
