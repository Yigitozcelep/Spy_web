// Service worker önbellek listesi güncel mi? (CONTRACT §10: liste + sürüm tools/update-sw.mjs ile üretilir.)
// app/ altında bir dosya değiştiyse `npm run sw` çalıştırılıp app/sw.js commit edilmelidir.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ROOT, APP_DIR, walk, exists, scanJs } from '../helpers/source.mjs';

function readSw() {
  assert.ok(exists('app', 'sw.js'), 'app/sw.js bulunamadı');
  return readFileSync(join(APP_DIR, 'sw.js'), 'utf8');
}

/** sw.js içindeki önbellek listesi: `const PRECACHE = [ "...", ... ];` */
function precacheList(source) {
  const m = /\bPRECACHE\s*=\s*\[([\s\S]*?)\]/.exec(scanJs(source).code);
  assert.ok(m, 'app/sw.js içinde `PRECACHE = [ ... ]` listesi bulunamadı');
  return [...m[1].matchAll(/(["'])((?:\\.|(?!\1).)*)\1/g)].map((x) => x[2]);
}

describe('service worker', () => {
  test('`node tools/update-sw.mjs --check` 0 ile çıkar (app/sw.js güncel)', () => {
    assert.ok(exists('tools', 'update-sw.mjs'), 'tools/update-sw.mjs bulunamadı');
    const res = spawnSync(process.execPath, [join(ROOT, 'tools', 'update-sw.mjs'), '--check'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert.equal(res.error, undefined, `çalıştırılamadı: ${res.error?.message}`);
    assert.equal(
      res.status,
      0,
      `app/sw.js güncel değil — \`npm run sw\` çalıştırıp app/sw.js dosyasını commit et.\nstdout: ${res.stdout}\nstderr: ${res.stderr}`,
    );
  });

  test('--check hiçbir dosyayı değiştirmez', () => {
    const before = readSw();
    spawnSync(process.execPath, [join(ROOT, 'tools', 'update-sw.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8', timeout: 30_000 });
    assert.equal(readSw(), before);
  });

  test('önbellek listesindeki her yol diskte var, göreli ve tekrarsız', () => {
    const list = precacheList(readSw());
    assert.ok(list.length > 0, 'önbellek listesi boş');
    assert.equal(new Set(list).size, list.length, 'listede tekrar eden yol var');
    const problems = [];
    for (const entry of list) {
      if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(entry) || entry.startsWith('/')) {
        problems.push(`${entry}: göreli değil`);
        continue;
      }
      if (entry.includes('..')) problems.push(`${entry}: app/ dışına çıkıyor`);
      const local = decodeURI(entry.replace(/[?#].*$/, ''));
      const target = local === './' || local === '.' || local === '' ? 'index.html' : local;
      const abs = join(APP_DIR, target);
      let ok = false;
      try {
        ok = statSync(abs).isFile();
      } catch {
        ok = false;
      }
      if (!ok) problems.push(`${entry}: dosya yok (app/${relative(APP_DIR, abs)})`);
    }
    assert.deepEqual(problems, []);
  });

  test('app/ altındaki her dosya önbellek listesinde (tam çevrimdışı)', () => {
    const listed = new Set(precacheList(readSw()).map((e) => decodeURI(e).replace(/^\.\//, '')));
    const missing = walk(APP_DIR)
      .map((p) => relative(APP_DIR, p).split('\\').join('/'))
      .filter((f) => f !== 'sw.js' && !f.split('/').some((part) => part.startsWith('.')) && !/(^|\/)(Thumbs\.db|desktop\.ini)$/.test(f))
      .filter((f) => !listed.has(f));
    assert.deepEqual(missing, [], `önbelleğe alınmayan dosyalar (çevrimdışı açılmaz): ${missing.join(', ')}`);
  });

  test('uygulamanın çalışması için şart olan dosyalar listede', () => {
    const listed = new Set(precacheList(readSw()).map((e) => decodeURI(e).replace(/^\.\//, '')));
    for (const must of [
      'index.html', 'css/style.css', 'js/main.js', 'js/words.js', 'js/categories.js', 'manifest.webmanifest',
      'js/core/tr.js', 'js/core/prng.js', 'js/core/wordlist.js', 'js/core/game.js', 'js/core/codec.js', 'js/core/store.js', 'js/core/qr.js',
    ]) {
      assert.ok(listed.has(must) || (must === 'index.html' && listed.has('')), `önbellek listesinde yok: ${must}`);
    }
  });

  test('sürüm üretilmiş (yer tutucu değil) ve SW kendiliğinden skipWaiting yapmaz', () => {
    const source = readSw();
    const { code } = scanJs(source);
    const version = /\bCACHE_VERSION\s*=\s*(["'])([^"']+)\1/.exec(code);
    assert.ok(version, 'CACHE_VERSION bulunamadı');
    assert.notEqual(version[2], 'dev', 'CACHE_VERSION üretilmemiş (npm run sw)');
    assert.match(code, /SKIP_WAITING/, "postMessage({type:'SKIP_WAITING'}) desteklenmeli");
    assert.match(code, /ignoreSearch/, 'sorgu parametreli adresler de önbellekten karşılanmalı (ignoreSearch)');
    // install işleyicisinde koşulsuz skipWaiting olmamalı: yeni sürüm "waiting" durumunda bekler.
    const install = /addEventListener\(\s*(["'])install\1[\s\S]*?\n\}\);/.exec(code);
    if (install) assert.doesNotMatch(install[0], /skipWaiting/, 'install sırasında skipWaiting çağrılmamalı');
    // SW dış adrese istek atmaz / dış betik yüklemez.
    assert.doesNotMatch(code, /importScripts\s*\(/);
  });
});
