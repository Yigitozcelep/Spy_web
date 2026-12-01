// Kaynak kod üzerinde statik denetimler için yardımcılar.

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const APP_DIR = join(ROOT, 'app');

export function readText(...parts) {
  return readFileSync(join(ROOT, ...parts), 'utf8');
}

export function exists(...parts) {
  return existsSync(join(ROOT, ...parts));
}

/** dir altındaki tüm dosyalar (özyinelemeli), mutlak yol. */
export function walk(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const REGEX_PREV = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^', '']);

/**
 * JS kaynağını parçalar: yorumları atar; metin sabitlerini ayrı toplar.
 * Dönüş: { code, strings } — code içinde yorum yoktur, metin sabitlerinin içi korunur;
 * codeNoStrings içinde metin sabitlerinin içi boşaltılmıştır ('' / "" / ``).
 * Tam bir ayrıştırıcı değildir; bu depodaki sade ES modülleri için yeterlidir.
 */
export function scanJs(src) {
  let code = '';
  let codeNoStrings = '';
  const strings = [];
  let i = 0;
  const n = src.length;
  let prevSig = ''; // yorum/boşluk dışı son karakter
  let prevWord = '';
  let gap = false; // son anlamlı karakterden sonra boşluk geçti mi
  const push = (s, isString = false) => {
    code += s;
    codeNoStrings += isString ? s[0] + s[s.length - 1] : s;
  };
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      push(' ');
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      const lit = src.slice(i, j + 1);
      strings.push(lit.slice(1, -1));
      push(lit, true);
      i = j + 1;
      prevSig = c;
      prevWord = '';
      continue;
    }
    if (c === '`') {
      // Şablon metni: ${...} içini ayrıştırmadan bütün olarak al (iç içe ` nadir).
      let j = i + 1;
      let depth = 0;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '$' && src[j + 1] === '{') { depth++; j += 2; continue; }
        if (src[j] === '}' && depth > 0) { depth--; j++; continue; }
        if (src[j] === '`' && depth === 0) break;
        j++;
      }
      const lit = src.slice(i, j + 1);
      strings.push(lit.slice(1, -1));
      push(lit, true);
      i = j + 1;
      prevSig = '`';
      prevWord = '';
      continue;
    }
    if (c === '/' && (REGEX_PREV.has(prevSig) || ['return', 'typeof', 'case', 'in', 'of'].includes(prevWord))) {
      // Düzenli ifade sabiti
      let j = i + 1;
      let inClass = false;
      while (j < n && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '[') inClass = true;
        else if (src[j] === ']') inClass = false;
        else if (src[j] === '/' && !inClass) break;
        j++;
      }
      j++;
      while (j < n && /[a-z]/i.test(src[j])) j++;
      push(src.slice(i, j));
      i = j;
      prevSig = '/';
      prevWord = '';
      continue;
    }
    push(c);
    if (/\s/.test(c)) {
      gap = true;
    } else {
      if (/[A-Za-z0-9_$]/.test(c)) prevWord = !gap && /[A-Za-z0-9_$]/.test(prevSig) ? prevWord + c : c;
      else prevWord = '';
      prevSig = c;
      gap = false;
    }
    i++;
  }
  return { code, codeNoStrings, strings };
}

/** CSS yorumlarını atar. */
export function stripCssComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, ' ');
}

/** HTML yorumlarını atar. */
export function stripHtmlComments(src) {
  return src.replace(/<!--[\s\S]*?-->/g, ' ');
}
