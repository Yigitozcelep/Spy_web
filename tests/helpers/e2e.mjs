// E2E testleri için ortak yardımcılar (Playwright). Uygulama yalnızca zorunlu data-testid'ler üzerinden sürülür.

import { expect, devices, chromium, webkit } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanJs } from './source.mjs';
import { encodeLink, decodePayload, extractPayload } from '../../app/js/core/codec.js';
import { newGameConfig } from '../../app/js/core/game.js';

export const NAMES5 = ['Çağrı', 'Işıl', 'Gülşen', 'İsmail', 'Ahmet'];
export const SHARE_TEXT = 'Bu link sadece sana özel, kimseyle paylaşma.';
export const STORAGE_KEY = 'spy.v1';

/** Motor → doğal telefon profili. */
export const PROFILE = { chromium: devices['Pixel 7'], webkit: devices['iPhone 14'] };

/** Cihaz tanımını newContext seçeneklerine çevirir (defaultBrowserType bağlam seçeneği değildir). */
export function contextOptions(device, extra = {}) {
  const { defaultBrowserType, ...rest } = device;
  return { ...rest, serviceWorkers: 'allow', ...extra };
}

/** Sayfadaki hataları toplar: yakalanmamış istisnalar + console.error. Dönen dizi test sonunda boş olmalı. */
export function trackErrors(page, { ignore = [] } = {}) {
  const errors = [];
  const skip = (text) => ignore.some((re) => re.test(text));
  page.on('pageerror', (err) => {
    const text = `pageerror: ${err.message}`;
    if (!skip(text)) errors.push(text);
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = `console.error: ${msg.text()}`;
    if (!skip(text)) errors.push(text);
  });
  return errors;
}

export const screenOf = (page, name) => page.locator(`[data-screen="${name}"]`);

/** Yalnızca `name` ekranı görünür. */
export async function expectScreen(page, name) {
  await expect(screenOf(page, name)).toBeVisible();
  await expect(page.locator('section[data-screen]:not([hidden])')).toHaveCount(1);
}

/**
 * Sayfayı yeniler ve `screen` ekranına döner.
 * Oyun / tek telefon / dağıtım ekranındayken yenilenirse uygulama doğrudan o ekranda açılır; ana ekranda açılırsa
 * (ör. yeni sekme, ya da geçmiş kaydı olmayan açılış) "Oyuna devam et" ile dönülür. Her iki yol da kabul edilir;
 * "yenileyince aynı ekranda kal" davranışının kendisi persistence testinde ayrıca, katı biçimde sınanır.
 */
export async function reloadInto(page, screen) {
  await page.reload();
  const visible = page.locator('section[data-screen]:not([hidden])');
  await expect(visible).toHaveCount(1);
  const shown = await visible.getAttribute('data-screen');
  if (shown !== screen) {
    expect(shown, `yenilemeden sonra "${screen}" ya da ana ekran bekleniyordu`).toBe('home');
    await page.getByTestId('home-continue').click();
  }
  await expectScreen(page, screen);
}

/** Görünen ekran `screen` değilse (ana ekrandaysa) "Oyuna devam et" ile oraya döner. */
export async function ensureScreen(page, screen) {
  const visible = page.locator('section[data-screen]:not([hidden])');
  await expect(visible).toHaveCount(1);
  const shown = await visible.getAttribute('data-screen');
  if (shown !== screen) {
    expect(shown, `"${screen}" ya da ana ekran bekleniyordu`).toBe('home');
    await page.getByTestId('home-continue').click();
  }
  await expectScreen(page, screen);
}

/** Depodaki durum (tek JSON, spy.v1). */
export function readState(page) {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, STORAGE_KEY);
}

export async function readGame(page) {
  const state = await readState(page);
  return state ? state.game : null;
}

/** Adres çubuğunda payload kalmamış olmalı. */
export async function expectCleanUrl(page) {
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('');
  expect(page.url()).not.toContain('#j=');
  expect(page.url()).not.toContain('j=');
}

/**
 * Ana ekrandan oyun kurar. multi → dağıtım ekranında, single → pass ekranında biter.
 * existingGame: telefonda oyun varken "Yeni oyun kurulsun mu?" onayını geçer.
 */
export async function createGame(page, { mode = 'multi', names = NAMES5, me = 0, spyMode = 1, showCategory = true, showSpyCount, existingGame = false, navigate = true } = {}) {
  if (navigate) await page.goto('./');
  await expectScreen(page, 'home');
  await page.getByTestId(mode === 'multi' ? 'home-multi' : 'home-single').click();
  if (existingGame) await page.getByTestId('new-game-yes').click();
  await expectScreen(page, 'setup');
  await fillSetup(page, { mode, names, me, spyMode, showCategory, showSpyCount });
  await page.getByTestId('setup-submit').click();
  await expectScreen(page, mode === 'multi' ? 'distribute' : 'pass');
}

/**
 * showSpyCount verilmezse "Casus sayısı gösterilsin" anahtarına dokunulmaz: seçilen casus modunun varsayılanı
 * geçerli olur (sabit → açık, Random → kapalı). Verilirse casus modu seçildikten SONRA ayarlanır
 * (mod Random ↔ sabit değişince anahtar varsayılana döndüğü için).
 */
export async function fillSetup(page, { mode = 'multi', names, me = 0, spyMode = 1, showCategory = true, showSpyCount }) {
  const inputs = page.getByTestId('setup-name-input');
  await expect(inputs.first()).toBeVisible();
  let count = await inputs.count();
  while (count < names.length) {
    await page.getByTestId('setup-add-player').click();
    count += 1;
    await expect(inputs).toHaveCount(count);
  }
  while (count > names.length) {
    await page.getByTestId('setup-remove-player').last().click();
    count -= 1;
    await expect(inputs).toHaveCount(count);
  }
  for (let i = 0; i < names.length; i++) await inputs.nth(i).fill(names[i]);
  // Odak isim alanından çıksın (klavyeyi kapatmak gibi). Odak alandayken ilk dokunuşun ne yaptığını
  // setup.spec.mjs ayrıca sınar; burada diğer senaryolar o davranışa bağlı kalmasın.
  await inputs.nth(names.length - 1).evaluate((el) => el.blur());
  if (mode === 'multi') {
    const chip = page.locator(`[data-testid="setup-me"][data-index="${me}"]`);
    await chip.click();
    await expect(page.locator(`[data-testid="setup-me"][data-index="${me}"]`)).toHaveAttribute('aria-checked', 'true');
  } else {
    await expect(page.getByTestId('setup-me')).toHaveCount(0);
  }
  await page.locator(`[data-testid="setup-spy-mode"][data-value="${spyMode}"]`).click();
  await expect(page.locator(`[data-testid="setup-spy-mode"][data-value="${spyMode}"]`)).toHaveAttribute('aria-checked', 'true');
  const sw = page.getByTestId('setup-show-category');
  if ((await sw.isChecked()) !== showCategory) await sw.click();
  expect(await sw.isChecked()).toBe(showCategory);
  if (showSpyCount !== undefined) {
    const count = page.getByTestId('setup-show-spy-count');
    if ((await count.isChecked()) !== showSpyCount) await count.click();
    expect(await count.isChecked()).toBe(showSpyCount);
    await expect(count).toHaveAttribute('aria-checked', String(showSpyCount));
  }
}

/** Dağıtım ekranındaki her kartın linkini QR katmanından okur: { oyuncuSırası: link }. Kartları işaretlemez. */
export async function readLinks(page) {
  await expectScreen(page, 'distribute');
  const cards = page.getByTestId('dist-card');
  const n = await cards.count();
  const links = {};
  for (let i = 0; i < n; i++) {
    const card = cards.nth(i);
    const index = Number(await card.getAttribute('data-index'));
    await card.getByTestId('dist-qr').click();
    const image = page.getByTestId('qr-image');
    await expect(image).toBeVisible();
    links[index] = await image.getAttribute('data-link');
    await page.getByRole('button', { name: 'Okutmadan kapat' }).click();
    await expect(page.getByTestId('qr-overlay')).toHaveCount(0);
  }
  return links;
}

/** Linki Node'da çözer (uygulamanın codec'i ile): { config, me }. */
export async function decodeLink(link) {
  return decodePayload(extractPayload(link));
}

/** Node'da (arayüz olmadan) yeni bir oyun ve tüm oyuncuların linklerini üretir. */
export async function craftGame(baseURL, { names = NAMES5, spyMode = 1, showCategory = true, showSpyCount, patch } = {}) {
  // showSpyCount verilmezse sözleşme varsayılanı (spyMode > 0) geçerlidir.
  let config = newGameConfig({ names, spyMode, showCategory, showSpyCount, deck: undefined });
  if (patch) config = { ...config, ...patch };
  const base = new URL('index.html', baseURL).href;
  const links = [];
  for (let i = 0; i < names.length; i++) links.push(await encodeLink(config, i, base));
  return { config, links };
}

/** Rol içeriği gizli: hidden + aria-hidden + DOM'u boş. */
export async function expectRoleHidden(page) {
  const content = page.getByTestId('role-content');
  await expect(content).toHaveAttribute('aria-hidden', 'true');
  await expect(content).toBeHidden();
  expect(await content.evaluate((el) => ({ hidden: el.hidden, html: el.innerHTML, spy: el.dataset.spy ?? null }))).toEqual({ hidden: true, html: '', spy: null });
}

/** Açık rol kartını okur. */
export async function readRole(page) {
  const content = page.getByTestId('role-content');
  await expect(content).toHaveAttribute('aria-hidden', 'false');
  return content.evaluate((el) => {
    const text = (id) => {
      const node = el.querySelector(`[data-testid="${id}"]`);
      return node ? node.textContent : null;
    };
    return {
      hidden: el.hidden,
      isSpy: el.dataset.spy === 'true',
      spyAttr: el.dataset.spy ?? null,
      word: text('role-word'),
      category: text('role-category'),
      spyLabel: text('role-spy-label'),
      text: el.textContent,
      // Satır satır (her metin düğümü ayrı): sözcük sınırı gerektiren denetimler için.
      texts: (() => {
        const out = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const t = node.nodeValue.trim();
          if (t !== '') out.push(t);
        }
        return out;
      })(),
    };
  });
}

/** Karta gerçek girdiyle (fare/pointer) basılı tutar, rolü okur, bırakır ve gizlendiğini doğrular. */
export async function peekRole(page) {
  const card = page.getByTestId('role-card');
  await card.scrollIntoViewIfNeeded();
  await expectRoleHidden(page);
  const box = await card.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  let role;
  try {
    role = await readRole(page);
  } finally {
    await page.mouse.up();
  }
  await expectRoleHidden(page);
  return role;
}

/** Görünen tüm metin (ekranlar + diyaloglar + bildirim). */
export function visibleText(page) {
  return page.evaluate(() => document.body.innerText);
}

// --- "Bu metin ekranda / DOM'da YOK" denetimleri -------------------------------------------------
// Oyunlar her koşuda taze (crypto) tohumla kurulur; turun kelimesi rastgele ve kısa olabilir ("Ay", "Ayı").
// Düz alt-dizi araması o zaman masum metinlere takılır ("Ayarlar", "kayıtlı"). Bu yüzden:
//   1. yalnızca TAM SÖZCÜK eşleşmesi aranır (Unicode harf/rakam sınırları; \b Türkçe harflerde çalışmaz),
//      harf büyüklüğü tr-TR kurallarıyla yok sayılır (CSS ile büyütülmüş "AYI" da yakalanır);
//   2. kelime arayüzün kendi sabit metinlerinde ya da bir oyuncu isminde tam sözcük olarak geçiyorsa
//      (ör. kelime "Telefon" ise "Bu telefon: …") ayırt edilemez: o kelime için metin denetimi atlanır.
//      Yapısal denetimler (rol içeriği boş, data-spy yok, role-word öğesi yok) her durumda geçerlidir.

const foldTr = (s) => String(s ?? '').normalize('NFC').toLocaleLowerCase('tr-TR');

/** `phrase`, `text` içinde tam sözcük(ler) olarak geçiyor mu? (tr-TR, harf büyüklüğü gözetmeden) */
export function hasWholeWord(text, phrase) {
  const needle = foldTr(phrase).trim();
  if (needle === '') return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(foldTr(text));
}

let uiCorpusCache = null;
/** Arayüzün sabit metinleri: index.html'deki metin + ui/*.js, main.js, platform.js içindeki metin sabitleri. */
function uiCorpus() {
  if (uiCorpusCache !== null) return uiCorpusCache;
  const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'app');
  const parts = [];
  const html = readFileSync(path.join(appDir, 'index.html'), 'utf8');
  parts.push(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' \n '));
  const jsFiles = [path.join(appDir, 'js', 'main.js'), path.join(appDir, 'js', 'platform.js')];
  for (const name of readdirSync(path.join(appDir, 'js', 'ui'))) if (name.endsWith('.js')) jsFiles.push(path.join(appDir, 'js', 'ui', name));
  for (const file of jsFiles) parts.push(scanJs(readFileSync(file, 'utf8')).strings.join(' \n '));
  uiCorpusCache = parts.join(' \n ');
  return uiCorpusCache;
}

/** Bu kelime arayüz metinlerinden / oyuncu isimlerinden ayırt edilemiyor mu? (o zaman metin denetimi yapılamaz) */
export function isAmbiguousSecret(phrase, names = []) {
  return hasWholeWord(uiCorpus(), phrase) || names.some((name) => hasWholeWord(name, phrase) || hasWholeWord(phrase, name));
}

/**
 * DOM'daki metin düğümleri (gizli öğeler dahil), her biri ayrı öğe olarak.
 * Durağan "Nasıl oynanır" ekranı, betik ve stil içerikleri hariç (oyun bilgisi taşıyamazlar).
 * textContent birleştirmesi ("KelimeAyı") sözcük sınırlarını yok ettiği için düğümler ayrı ayrı döndürülür.
 */
export function domTextNodes(page) {
  return page.evaluate(() => {
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || parent.closest('script, style, noscript, [data-screen="howto"]')) continue;
      const text = node.nodeValue.trim();
      if (text !== '') out.push(text);
    }
    return out;
  });
}

/**
 * `secret` (turun kelimesi, kategori adı, "Sen casussun"…) ne görünen metinde ne de DOM'da tam sözcük olarak geçer.
 * @returns {Promise<boolean>} denetim yapıldıysa true; kelime arayüz metniyle karıştığı için atlandıysa false
 */
export async function expectNoSecret(page, secret, label = '', { names = [], dom = true } = {}) {
  if (secret === null || secret === undefined || secret === '') return false;
  if (isAmbiguousSecret(secret, names)) return false;
  const shown = (await visibleText(page)).split('\n').filter((line) => hasWholeWord(line, secret));
  expect(shown, `${label}: "${secret}" ekranda görünüyor`).toEqual([]);
  if (dom) {
    const nodes = (await domTextNodes(page)).filter((text) => hasWholeWord(text, secret));
    expect(nodes, `${label}: "${secret}" DOM'da (gizli öğelerde) duruyor`).toEqual([]);
  }
  return true;
}

/** Verilen metin parçalarında (dizi ya da tek metin) `secret` tam sözcük olarak geçmez. */
export function expectTextsLack(texts, secret, label = '', { names = [] } = {}) {
  if (secret === null || secret === undefined || secret === '') return false;
  if (isAmbiguousSecret(secret, names)) return false;
  const list = Array.isArray(texts) ? texts : String(texts ?? '').split('\n');
  expect(list.filter((t) => hasWholeWord(t, secret)), `${label}: "${secret}" metinde geçiyor`).toEqual([]);
  return true;
}

/** DOM'un tamamındaki ham metin (gizli öğeler dahil; CSS büyük harf dönüşümünden etkilenmez). */
export function domText(page) {
  return page.evaluate(() => document.documentElement.textContent);
}

/** Yatay taşma yok. */
export async function expectNoHorizontalScroll(page, label = '') {
  const m = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    inner: window.innerWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(m.doc, `${label}: yatay taşma (scrollWidth ${m.doc} > innerWidth ${m.inner})`).toBeLessThanOrEqual(m.inner);
  expect(m.body, `${label}: body yatay taşıyor (${m.body} > ${m.inner})`).toBeLessThanOrEqual(m.inner);
}

/**
 * `action` sürerken (ör. kart çevirme geçişi) her karede sayfa genişliğini örnekler; hiçbir karede yatay taşma olmamalı.
 * Geçiş sırasındaki anlık taşma, ekranın yana kaymasına yol açar ve tek kare ölçümle yakalanamaz.
 */
export async function expectNoOverflowDuring(page, action, label = '') {
  await page.evaluate(() => {
    window.__ovf = { max: 0, running: true };
    const tick = () => {
      const w = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
      if (w > window.__ovf.max) window.__ovf.max = w;
      if (window.__ovf.running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await action();
  // Geçişin (≤ 0,3 sn) tamamı örneklensin: birkaç kare daha bekle.
  await page.evaluate(() => new Promise((resolve) => {
    let frames = 0;
    const wait = () => (++frames >= 24 ? resolve() : requestAnimationFrame(wait));
    requestAnimationFrame(wait);
  }));
  const result = await page.evaluate(() => {
    window.__ovf.running = false;
    return { max: window.__ovf.max, inner: window.innerWidth };
  });
  expect(result.max, `${label}: geçiş sırasında yatay taşma (en çok ${result.max} > ${result.inner})`).toBeLessThanOrEqual(result.inner);
}

/** Kurucu: turu bitirir (W/L/P) ve sıradaki tura geçildiğini bekler. screen: 'game' | 'pass' */
export async function endRound(page, code, { screen = 'game' } = {}) {
  const before = Number(await page.getByTestId('game-round').textContent());
  await page.getByTestId(screen === 'game' ? 'game-end-round' : 'pass-end-round').click();
  await page.getByTestId({ W: 'result-spy-won', L: 'result-spy-lost', P: 'result-pass' }[code]).click();
  await expect(page.getByTestId('game-round')).toHaveText(String(before + 1));
}

/** Kurucu: oyunu bitirir; skor ekranı açılır. */
export async function finishGame(page) {
  await page.getByTestId('game-finish').click();
  await page.getByTestId('game-finish-confirm').click();
  await expectScreen(page, 'scores');
}

/** Skor tablosundaki satırlar (DOM sırasıyla). */
export function readScoreRows(page) {
  return page.getByTestId('scores-row').evaluateAll((rows) =>
    rows.map((tr) => ({
      index: Number(tr.dataset.index),
      points: Number(tr.dataset.points),
      spyRounds: Number(tr.dataset.spyRounds),
      wins: Number(tr.dataset.wins),
      winner: tr.dataset.winner === 'true',
      rank: Number(tr.querySelector('td').textContent),
      name: tr.querySelector('th').textContent.trim(),
      cells: [...tr.querySelectorAll('td')].map((td) => td.textContent.trim()),
    })),
  );
}

/** computeScores çıktısını tablo satırlarıyla karşılaştırılabilir hale getirir. */
export function expectedScoreRows(rows) {
  return rows.map((r) => ({
    index: r.index,
    points: r.points,
    spyRounds: r.spyRounds,
    wins: r.wins,
    winner: r.winner,
    rank: r.rank,
    name: r.name,
    cells: [String(r.rank), String(r.points), String(r.spyRounds), String(r.wins)],
  }));
}

/** Service worker sayfayı yönetene kadar bekler (ilk yükleme: kur → etkinleş → clients.claim). */
export async function waitForServiceWorker(page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

/** Çalışan projenin motorundan FARKLI motoru başlatır (karışık telefonlar için). */
export async function launchOtherEngine(browserName) {
  const type = browserName === 'webkit' ? chromium : webkit;
  const name = browserName === 'webkit' ? 'chromium' : 'webkit';
  const browser = await type.launch();
  return { browser, name, device: PROFILE[name] };
}
