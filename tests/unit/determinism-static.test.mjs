// Statik koruma: oyun üretimi yalnızca tamsayı aritmetiği kullanır; uygulama hiçbir dış kaynağa (CDN, harici font) bağlı değildir.
// (SPEC "Teknik kurallar" / "Determinizm", CONTRACT §0)

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { relative, extname, join, dirname } from 'node:path';
import { ROOT, APP_DIR, walk, scanJs, stripCssComments, stripHtmlComments, exists } from '../helpers/source.mjs';

const rel = (p) => relative(ROOT, p).split('\\').join('/');
const read = (p) => readFileSync(p, 'utf8');

/** Oyun üretiminde yasak olanlar (yorumlar atıldıktan ve metin sabitlerinin içi boşaltıldıktan sonra aranır). */
const FORBIDDEN = [
  ['Math.random', /\bMath\s*\.\s*random\b/],
  ['Math.pow', /\bMath\s*\.\s*pow\b/],
  ['** (üs alma)', /\*\*/],
  ['Date', /\bDate\s*[.(]|\bnew\s+Date\b/],
  ['toFixed', /\.\s*toFixed\b/],
  ['parseFloat', /\bparseFloat\b/],
  ['toPrecision / toExponential', /\.\s*(toPrecision|toExponential)\b/],
  ['Intl', /\bIntl\s*\./],
  ['localeCompare', /\.\s*localeCompare\b/],
  ['ondalıklı Math fonksiyonu', /\bMath\s*\.\s*(sqrt|cbrt|log|log2|log10|log1p|exp|expm1|sin|cos|tan|asin|acos|atan|atan2|hypot|fround|round|ceil)\b/],
  ['karşılaştırıcısız sort()', /\.\s*sort\s*\(\s*\)/],
  ['performance.now', /\bperformance\s*\.\s*now\b/],
];

function findForbidden(file) {
  const src = read(join(ROOT, file));
  const { codeNoStrings } = scanJs(src);
  const hits = [];
  for (const [name, re] of FORBIDDEN) {
    const m = re.exec(codeNoStrings);
    if (m) {
      const line = codeNoStrings.slice(0, m.index).split('\n').length;
      hits.push(`${file}: ${name} (yorumsuz kodda ~${line}. satır: "${codeNoStrings.slice(m.index, m.index + 40).split('\n')[0]}")`);
    }
  }
  return hits;
}

describe('determinizm: oyun üretimi yalnızca tamsayı aritmetiği', () => {
  test('yardımcı ayrıştırıcı yorumları ve metinleri doğru ayırır (testin kendi testi)', () => {
    const sample = [
      '/** JSDoc ** yıldızlı; Math.random yok */',
      'const a = "Math.pow // değil"; // Math.random()',
      "const b = 'Date.now()';",
      'const c = `x ${1 + 2} ** y`;',
      'const re = /\\/\\/ Math.random/g;',
      'const d = 6 / 2; const e = a ** 2;',
    ].join('\n');
    const { codeNoStrings, strings } = scanJs(sample);
    assert.ok(!/Math\.pow/.test(codeNoStrings));
    assert.ok(!/Date\./.test(codeNoStrings));
    assert.ok(!/JSDoc/.test(codeNoStrings));
    assert.equal((codeNoStrings.match(/\*\*/g) ?? []).length, 1, 'yalnızca gerçek ** kalmalı');
    assert.ok(/const d = 6 \/ 2/.test(codeNoStrings));
    assert.ok(strings.includes('Math.pow // değil'));
  });

  for (const file of ['app/js/core/prng.js', 'app/js/core/game.js', 'app/js/core/wordlist.js']) {
    test(`${file}: Math.random / Math.pow / ** / Date / toFixed / parseFloat yok`, () => {
      assert.ok(exists(file), `${file} bulunamadı`);
      const hits = findForbidden(file);
      if (file.endsWith('prng.js')) {
        // Rastgele tohum yalnızca crypto.getRandomValues ile alınır.
        const { codeNoStrings } = scanJs(read(join(ROOT, file)));
        assert.match(codeNoStrings, /getRandomValues/, 'prng.js tohumları crypto.getRandomValues ile almalı');
      }
      assert.deepEqual(hits, [], `yasak kullanım:\n${hits.join('\n')}`);
    });
  }

  test('prng.js Math.imul ve >>> 0 tabanlı', () => {
    const { codeNoStrings } = scanJs(read(join(ROOT, 'app/js/core/prng.js')));
    assert.match(codeNoStrings, />>>\s*0/);
    assert.match(codeNoStrings, /\|\s*0|Math\.imul/);
    const wl = scanJs(read(join(ROOT, 'app/js/core/wordlist.js'))).codeNoStrings + codeNoStrings;
    assert.match(wl, /Math\.imul/, 'FNV-1a çarpımı Math.imul ile yapılmalı');
  });

  test('core/ altında hiçbir yerde Math.random yok (tohumlar crypto dan)', () => {
    const hits = [];
    for (const p of walk(join(APP_DIR, 'js', 'core'))) {
      if (extname(p) !== '.js') continue;
      if (/\bMath\s*\.\s*random\b/.test(scanJs(read(p)).codeNoStrings)) hits.push(rel(p));
    }
    assert.deepEqual(hits, []);
  });

  test('game.js / prng.js / wordlist.js DOM a ve zamana dokunmaz', () => {
    for (const file of ['app/js/core/prng.js', 'app/js/core/game.js', 'app/js/core/wordlist.js', 'app/js/core/tr.js', 'app/js/core/codec.js']) {
      const { codeNoStrings } = scanJs(read(join(ROOT, file)));
      assert.doesNotMatch(codeNoStrings, /\bdocument\s*\.|\bwindow\s*\.|\blocalStorage\b|\bsetTimeout\b/, `${file} DOM / zamanlayıcı kullanmamalı`);
    }
  });

  test('Türkçe harf dönüşümü yalnızca tr-TR ile (yerelsiz toLocale…Case yok; core/ içinde çıplak toUpperCase yok)', () => {
    for (const p of walk(join(APP_DIR, 'js'))) {
      if (extname(p) !== '.js' || rel(p).includes('/vendor/')) continue;
      const { codeNoStrings } = scanJs(read(p));
      // Yerelsiz toUpperCase/toLowerCase Türkçe metni bozar (i → I). İzin verilen: toLocaleUpperCase('tr-TR').
      const bare = codeNoStrings.match(/\.\s*to(Upper|Lower)Case\s*\(\s*\)/g) ?? [];
      const localeNoArg = codeNoStrings.match(/\.\s*toLocale(Upper|Lower)Case\s*\(\s*\)/g) ?? [];
      assert.deepEqual(localeNoArg, [], `${rel(p)}: toLocaleUpperCase/LowerCase yerel belirtilmeden çağrılmış`);
      if (rel(p).startsWith('app/js/core/') && !rel(p).endsWith('/qr.js') && !rel(p).endsWith('/codec.js')) {
        assert.deepEqual(bare, [], `${rel(p)}: yerelsiz toUpperCase/toLowerCase (trUpper / trLower kullanılmalı)`);
      }
    }
  });
});

describe('dış kaynak yok: CDN, harici betik / stil / font', () => {
  const files = walk(APP_DIR);
  const textExt = new Set(['.html', '.css', '.js', '.mjs', '.webmanifest', '.json', '.svg']);
  const EXTERNAL = /^(?:https?:)?\/\//i;
  const ASSET_URL = /https?:\/\/[^\s"'`<>)]+/gi;
  const ASSET_EXT = /\.(?:m?js|css|woff2?|ttf|otf|eot)(?:[?#]|$)/i;
  const CDN_HOST = /(?:cdn\.|cdnjs|jsdelivr|unpkg|googleapis|gstatic|bootstrapcdn|cloudflare|fontawesome|typekit|fonts\.)/i;

  test('app/ var ve yalnızca statik dosyalar içeriyor', () => {
    assert.ok(files.length > 0, 'app/ boş');
    const odd = files.map(rel).filter((f) => /\.(php|py|rb|sh|ts|tsx|jsx|map)$/.test(f) || f.includes('node_modules'));
    assert.deepEqual(odd, [], 'build çıktısı / sunucu kodu / bağımlılık klasörü olmamalı');
  });

  test('HTML: betik, stil, ikon, manifest ve görseller göreli yoldan', () => {
    const htmlFiles = files.filter((p) => extname(p) === '.html');
    const problems = [];
    for (const p of htmlFiles) {
      const html = stripHtmlComments(read(p));
      const tagRe = /<(script|link|img|source|audio|video|iframe|object|embed|use|image)\b[^>]*>/gi;
      for (const m of html.matchAll(tagRe)) {
        const tag = m[0];
        for (const a of tag.matchAll(/\s(src|href|data|srcset|poster|xlink:href)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
          const value = (a[3] ?? a[4] ?? a[5] ?? '').trim();
          if (value === '' || value.startsWith('#') || value.startsWith('data:')) continue;
          if (EXTERNAL.test(value)) problems.push(`${rel(p)}: dış kaynak ${tag}`);
          else if (value.startsWith('/')) problems.push(`${rel(p)}: kökten başlayan yol ${tag}`);
        }
      }
      for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
        if (/@import|url\(\s*["']?(?:https?:)?\/\//i.test(m[1])) problems.push(`${rel(p)}: <style> içinde dış kaynak`);
      }
      if (/<base\b/i.test(html)) problems.push(`${rel(p)}: <base> etiketi göreli yolları bozar`);
    }
    assert.deepEqual(problems, []);
  });

  test('index.html zorunlu başlık öğelerini göreli yollarla içerir', () => {
    assert.ok(exists('app', 'index.html'), 'app/index.html bulunamadı');
    const html = stripHtmlComments(read(join(APP_DIR, 'index.html')));
    assert.match(html, /<html[^>]*\slang="tr"/i, '<html lang="tr">');
    assert.match(html, /<meta[^>]*charset="?utf-8"?/i);
    assert.match(html, /<meta[^>]*name="viewport"[^>]*viewport-fit=cover/i);
    assert.match(html, /<link[^>]*rel="manifest"[^>]*href="\.\/manifest\.webmanifest"/i);
    assert.match(html, /<link[^>]*rel="apple-touch-icon"[^>]*href="\.\/icons\/apple-touch-icon\.png"/i);
    assert.match(html, /<link[^>]*rel="stylesheet"[^>]*href="\.\/css\/style\.css"/i);
    assert.match(html, /<script[^>]*type="module"[^>]*src="\.\/js\/main\.js"/i);
    assert.match(html, /<meta[^>]*name="apple-mobile-web-app-capable"[^>]*content="yes"/i);
    assert.match(html, /<meta[^>]*name="apple-mobile-web-app-status-bar-style"/i);
    // Satır içi olay öznitelikleri / javascript: adresleri olmasın (CSP dostu, saf modül).
    assert.doesNotMatch(html, /\son(click|load|error)\s*=|javascript:/i);
    // Tüm yerel başvurular diskte var.
    for (const m of html.matchAll(/\s(?:src|href)="(\.\/[^"#?]+)"/g)) {
      assert.ok(exists('app', m[1]), `index.html → ${m[1]} dosyası yok`);
    }
  });

  test('CSS: @import ve url() ile dış kaynak / kökten yol yok; harici font yok', () => {
    const problems = [];
    for (const p of files.filter((f) => extname(f) === '.css')) {
      const css = stripCssComments(read(p));
      if (/@import/i.test(css)) problems.push(`${rel(p)}: @import`);
      for (const m of css.matchAll(/url\(\s*(["']?)([^"')]*)\1\s*\)/gi)) {
        const value = m[2].trim();
        if (value.startsWith('data:') || value.startsWith('#')) continue;
        if (EXTERNAL.test(value)) problems.push(`${rel(p)}: dış kaynak url(${value})`);
        else if (value.startsWith('/')) problems.push(`${rel(p)}: kökten başlayan yol url(${value})`);
      }
      if (/@font-face/i.test(css) && /url\(\s*["']?(?:https?:)?\/\//i.test(css)) problems.push(`${rel(p)}: harici @font-face`);
    }
    assert.deepEqual(problems, []);
  });

  test('JS: içe aktarmalar göreli; CDN / dış betik-stil-font adresi yok', () => {
    const problems = [];
    for (const p of files.filter((f) => ['.js', '.mjs'].includes(extname(f)))) {
      const { code, strings } = scanJs(read(p));
      // import ... from '...', import('...'), importScripts('...'), new Worker('...')
      const specRe = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\bimportScripts\s*\(\s*|\bnew\s+(?:Shared)?Worker\s*\(\s*)(["'])([^"']+)\1/g;
      for (const m of code.matchAll(specRe)) {
        const spec = m[2];
        if (EXTERNAL.test(spec)) problems.push(`${rel(p)}: dış modül ${spec}`);
        else if (/^import\s|from\s/.test(m[0]) && !spec.startsWith('./') && !spec.startsWith('../')) {
          problems.push(`${rel(p)}: göreli olmayan içe aktarma '${spec}'`);
        }
      }
      // Metin sabitlerinde betik/stil/font uzantılı ya da bilinen CDN adresleri
      for (const s of strings) {
        for (const m of s.matchAll(ASSET_URL)) {
          const url = m[0];
          if (/^https?:\/\/www\.w3\.org\//i.test(url)) continue; // XML ad alanları
          if (ASSET_EXT.test(url) || CDN_HOST.test(url)) problems.push(`${rel(p)}: dış kaynak adresi ${url}`);
        }
      }
    }
    assert.deepEqual(problems, []);
  });

  test('içe aktarılan her yerel modül diskte var', () => {
    const missing = [];
    for (const p of files.filter((f) => extname(f) === '.js')) {
      const { code } = scanJs(read(p));
      for (const m of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(\.{1,2}\/[^"']+)\1/g)) {
        const target = join(dirname(p), m[2]);
        if (!existsSync(target)) missing.push(`${rel(p)} → ${m[2]}`);
      }
    }
    assert.deepEqual(missing, []);
  });

  test('manifest: göreli start_url / scope / ikon yolları', () => {
    assert.ok(exists('app', 'manifest.webmanifest'), 'app/manifest.webmanifest bulunamadı');
    const manifest = JSON.parse(read(join(APP_DIR, 'manifest.webmanifest')));
    for (const key of ['start_url', 'scope']) {
      const v = manifest[key];
      assert.equal(typeof v, 'string', `manifest.${key}`);
      assert.ok(!EXTERNAL.test(v) && !v.startsWith('/'), `manifest.${key} göreli olmalı: ${v}`);
    }
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'manifest.icons');
    for (const icon of manifest.icons) {
      assert.ok(!EXTERNAL.test(icon.src) && !icon.src.startsWith('/'), `ikon yolu göreli olmalı: ${icon.src}`);
      assert.ok(exists('app', icon.src), `ikon dosyası yok: ${icon.src}`);
    }
    const sizes = manifest.icons.map((i) => `${i.sizes}:${i.purpose ?? 'any'}`).join(' ');
    assert.match(sizes, /192x192/);
    assert.match(sizes, /512x512/);
    assert.ok(manifest.icons.some((i) => /maskable/.test(i.purpose ?? '')), 'maskable ikon');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.lang ?? 'tr', 'tr');
  });

  test('metin dosyalarında başka hiçbir yerde betik/stil/font CDN adresi geçmiyor', () => {
    const problems = [];
    for (const p of files.filter((f) => textExt.has(extname(f)))) {
      let text = read(p);
      const ext = extname(p);
      if (ext === '.js' || ext === '.mjs') continue; // yukarıda (yorumlar hariç) denetlendi
      if (ext === '.css') text = stripCssComments(text);
      if (ext === '.html' || ext === '.svg') text = stripHtmlComments(text);
      for (const m of text.matchAll(ASSET_URL)) {
        if (ASSET_EXT.test(m[0]) || CDN_HOST.test(m[0])) problems.push(`${rel(p)}: ${m[0]}`);
      }
    }
    assert.deepEqual(problems, []);
  });
});
