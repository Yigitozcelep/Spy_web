// Yerleşim: 360×640, 375×667 ve çentikli iPhone boyutunda (390×844, iPhone profili) hiçbir ekranda yatay kaydırma
// olmaz ve konsolda hata çıkmaz. En zor içerikle denenir: 12 oyuncu, 12 karakterlik geniş harfli isimler,
// listedeki en uzun kelime ve en uzun kategori adı.

import { test, expect, devices } from '@playwright/test';
import { deckOrder } from '../../app/js/core/game.js';
import { WORDS } from '../../app/js/words.js';
import { CATEGORIES } from '../../app/js/categories.js';
import { WORDS_VERSION } from '../../app/js/core/wordlist.js';
import {
  PROFILE, contextOptions, trackErrors, craftGame, createGame, expectScreen, expectNoHorizontalScroll, expectNoOverflowDuring,
  endRound, finishGame,
} from '../helpers/e2e.mjs';

// 12 karakterlik, foldKey ile benzersiz, en geniş harflerden (W, M, Ğ, Ş…) isimler.
const WIDE_NAMES = [
  'WWWWWWWWWW01', 'MMMMMMMMMM02', 'ĞĞĞĞĞĞĞĞĞĞ03', 'ŞÜKRÜİĞIÇÖ04', 'WMWMWMWMWM05', 'Abdurrahmang', 'Çağrışımcı07', 'GÜLŞENİSMAİL',
  'mmmmmmmmmm09', 'Wolfeschlege', 'ÖÖÖÖÖÖÖÖÖÖ11', 'QQQQQQQQQQ12',
];

const VIEWPORTS = [
  { name: '360×640', viewport: { width: 360, height: 640 } },
  { name: '375×667', viewport: { width: 375, height: 667 } },
  { name: '390×844 (iPhone 14 profili)', viewport: { width: 390, height: 844 }, iphone: true },
];

/** Görünen düğme / alanların hiçbiri görünümün yatayda dışına taşmamalı (kırpılmış içerik de sayılır). */
async function expectControlsInside(page, label) {
  const offenders = await page.evaluate(() => {
    const out = [];
    const width = window.innerWidth;
    for (const el of document.querySelectorAll('button, input, textarea, [data-testid]')) {
      if (el.closest('[hidden]')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.left < -0.5 || r.right > width + 0.5) {
        out.push(`${el.tagName.toLowerCase()}[${el.dataset.testid ?? el.textContent.trim().slice(0, 20)}] ${Math.round(r.left)}..${Math.round(r.right)} / ${width}`);
      }
    }
    return out;
  });
  expect(offenders, `${label}: görünümün dışına taşan öğeler`).toEqual([]);
}

/** Dokunma alanları en az 48px (SPEC "Tasarım"). */
async function expectTouchTargets(page, label) {
  const small = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('button, input, textarea, [role="button"], a[href]')) {
      if (el.closest('[hidden]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.width < 47.5 || r.height < 47.5) out.push(`${el.dataset.testid ?? el.textContent.trim().slice(0, 20)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small, `${label}: 48px'ten küçük dokunma alanları`).toEqual([]);
}

async function check(page, label) {
  await expectNoHorizontalScroll(page, label);
  await expectControlsInside(page, label);
  await expectTouchTargets(page, label);
}

/** İlk turu en uzun kelime + en uzun kategori adına denk gelen oyun. */
async function hardestGame(baseURL, spyMode) {
  const longestCategory = [...CATEGORIES].sort((a, b) => b.name.length - a.name.length)[0];
  const inCategory = WORDS.map((w, i) => ({ i, word: w[1], cat: w[2] })).filter((w) => w.cat === longestCategory.id);
  const target = inCategory.sort((a, b) => b.word.length - a.word.length)[0];
  const longestWord = WORDS.map((w, i) => ({ i, word: w[1] })).sort((a, b) => b.word.length - a.word.length)[0];
  const seed = [0x1a2b3c4d, 0x5e6f7081];
  const order = Array.from(deckOrder(seed, 0));
  const start = order.indexOf(target.i);
  const game = await craftGame(baseURL, { names: WIDE_NAMES, spyMode, patch: { deckSeed: seed, deckCycle: 0, deckStart: start, wordsVersion: WORDS_VERSION } });
  return { ...game, target, longestCategory, longestWord };
}

for (const vp of VIEWPORTS) {
  test.describe(`yerleşim ${vp.name}`, () => {
    test('kurucu yolculuğu: ana ekran → kurulum (12 oyuncu) → dağıtım → QR → oyun → skor; hiçbir ekranda yatay taşma yok', async ({ browser, browserName, baseURL }) => {
      test.slow();
      const device = vp.iphone ? devices['iPhone 14'] : PROFILE[browserName];
      const context = await browser.newContext(contextOptions(device, { baseURL, viewport: vp.viewport }));
      const page = await context.newPage();
      const errors = trackErrors(page);
      try {
        await page.goto('./');
        await expectScreen(page, 'home');
        expect(await page.evaluate(() => [window.innerWidth, window.innerHeight])).toEqual([vp.viewport.width, vp.viewport.height]);
        await check(page, 'ana ekran (boş)');

        await page.getByTestId('home-howto').click();
        await expectScreen(page, 'howto');
        await check(page, 'nasıl oynanır');
        await page.goBack();

        await page.getByTestId('home-paste').click();
        await expectScreen(page, 'paste');
        await page.getByTestId('paste-input').fill('https://ornek.github.io/Spy_web/index.html#j=' + 'A'.repeat(256));
        await page.getByTestId('paste-submit').click();
        await expect(page.getByTestId('paste-error')).toBeVisible();
        await check(page, 'linki yapıştır (uzun link + hata)');
        await page.goBack();

        await page.getByTestId('home-settings').click();
        await expectScreen(page, 'settings');
        await check(page, 'ayarlar');
        await page.getByTestId('settings-reset-deck').click();
        await expect(page.getByTestId('confirm-yes')).toBeVisible();
        await check(page, 'ayarlar: onay diyaloğu');
        await page.getByTestId('confirm-no').click();
        await page.goBack();

        // Kurulum: 12 oyuncu, geniş isimler, hata mesajı açık
        await page.getByTestId('home-multi').click();
        await expectScreen(page, 'setup');
        await check(page, 'kurulum (3 satır)');
        const inputs = page.getByTestId('setup-name-input');
        for (let n = 4; n <= 12; n++) await page.getByTestId('setup-add-player').click();
        await expect(inputs).toHaveCount(12);
        for (let i = 0; i < 11; i++) await inputs.nth(i).fill(WIDE_NAMES[i]);
        await page.getByTestId('setup-submit').click(); // 12. isim boş → hata
        await expect(page.getByTestId('setup-error')).toBeVisible();
        await check(page, 'kurulum (12 oyuncu + hata)');
        await inputs.nth(11).fill(WIDE_NAMES[11]);
        await inputs.nth(11).evaluate((el) => el.blur());
        await page.locator('[data-testid="setup-me"][data-index="0"]').click();
        await page.locator('[data-testid="setup-spy-mode"][data-value="11"]').click();
        await check(page, 'kurulum (12 oyuncu, 11 casus)');
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await check(page, 'kurulum (sayfa sonu)');
        await page.getByTestId('setup-submit').click();

        // Dağıtım: 11 kart
        await expectScreen(page, 'distribute');
        await expect(page.getByTestId('dist-card')).toHaveCount(11);
        await check(page, 'dağıtım (11 kart)');
        const first = page.locator('[data-testid="dist-card"][data-index="1"]');
        await first.getByTestId('dist-qr').click();
        await expect(page.getByTestId('qr-overlay')).toBeVisible();
        await check(page, 'QR katmanı');
        // QR ve "Okuttu" düğmesi kaydırmadan ekranda.
        const qrBox = await page.getByTestId('qr-image').boundingBox();
        const doneBox = await page.getByTestId('qr-done').boundingBox();
        expect(qrBox.y).toBeGreaterThanOrEqual(0);
        expect(doneBox.y + doneBox.height, '"Okuttu" kaydırmadan görünür').toBeLessThanOrEqual(vp.viewport.height + 0.5);
        expect(qrBox.width).toBeGreaterThanOrEqual(220);
        await page.getByTestId('qr-done').click();
        await first.getByTestId('dist-qr').click();
        await expect(page.getByTestId('qr-confirm-yes')).toBeVisible();
        await check(page, 'QR tekrar gösterme onayı');
        await page.getByTestId('qr-confirm-no').click();
        // İki rozet birden ("Okutuldu" + "Gönderildi") en uzun isimle
        await page.evaluate(() => {
          Object.defineProperty(Navigator.prototype, 'share', { configurable: true, writable: true, value: async () => {} });
          Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, writable: true, value: () => true });
        });
        await first.getByTestId('dist-share').click();
        await expect(first.getByTestId('dist-status')).toHaveAttribute('data-sent', 'true');
        await check(page, 'dağıtım (iki rozetli kart)');
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await check(page, 'dağıtım (sayfa sonu)');

        // Oyun (kurucu)
        await page.getByTestId('dist-start').click();
        await expectScreen(page, 'game');
        await expect(page.getByTestId('game-spy-count')).toHaveText('Bu turda 11 casus var');
        await check(page, 'oyun (kurucu, 12 oyuncu)');
        await page.getByTestId('game-menu').click();
        await expect(page.getByTestId('game-show-links')).toBeVisible();
        await check(page, 'oyun menüsü');
        await page.getByTestId('game-menu').click();
        const card = page.getByTestId('role-card');
        await card.scrollIntoViewIfNeeded();
        const box = await card.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        // Kart çevrilirken de (geçişin her karesinde) taşma olmamalı.
        await expectNoOverflowDuring(page, async () => {
          await page.mouse.down();
          await expect(page.getByTestId('role-content')).toHaveAttribute('aria-hidden', 'false');
        }, 'oyun (kart açılırken)');
        await check(page, 'oyun (kart açık)');
        await expectNoOverflowDuring(page, () => page.mouse.up(), 'oyun (kart kapanırken)');
        await page.getByTestId('game-end-round').click();
        await expect(page.getByTestId('result-spy-won')).toBeVisible();
        await check(page, 'tur sonu diyaloğu');
        await page.getByTestId('result-spy-won').click();
        await expect(page.getByTestId('game-round')).toHaveText('2');
        await check(page, 'oyun (2. tur, bildirim açık)');
        await endRound(page, 'L');
        await page.getByTestId('game-prev').click();
        await check(page, 'oyun (kayıtlı sonuç notu)');
        await page.getByTestId('game-finish').click();
        await expect(page.getByTestId('game-finish-confirm')).toBeVisible();
        await check(page, 'oyunu bitir onayı');
        await page.getByTestId('game-finish-confirm').click();

        // Skor (12 satır)
        await expectScreen(page, 'scores');
        await expect(page.getByTestId('scores-row')).toHaveCount(12);
        await check(page, 'skor tablosu (12 oyuncu)');
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await check(page, 'skor tablosu (sayfa sonu)');
        // Tablonun kendisi de kapsayıcısından taşmıyor (isimler kırpılmadan sığıyor ya da sarıyor).
        const table = await page.getByTestId('scores-table').boundingBox();
        expect(table.x).toBeGreaterThanOrEqual(0);
        expect(table.x + table.width).toBeLessThanOrEqual(vp.viewport.width + 0.5);
        await page.getByTestId('scores-home').click();
        await expectScreen(page, 'home');
        await expect(page.getByTestId('home-last-result')).toBeVisible();
        await check(page, 'ana ekran (son oyunun sonucu)');

        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    });

    test('oyuncu telefonu ve tek telefon modu: en uzun kelime / kategori, diyaloglar; yatay taşma yok', async ({ browser, browserName, baseURL }) => {
      test.slow();
      const device = vp.iphone ? devices['iPhone 14'] : PROFILE[browserName];
      const context = await browser.newContext(contextOptions(device, { baseURL, viewport: vp.viewport }));
      const page = await context.newPage();
      const errors = trackErrors(page);
      try {
        // Oyuncu: 1. turda en uzun kategori adındaki en uzun kelime.
        const game = await hardestGame(baseURL, 1);
        // Casus olmayan bir oyuncu seç (kelimeyi görsün).
        const { computeRound } = await import('../../app/js/core/game.js');
        const r0 = computeRound(game.config, 0);
        expect(r0.word).toBe(game.target.word);
        expect(r0.category).toBe(game.longestCategory.name);
        const innocent = [0, 1, 2, 3].find((i) => !r0.spies.includes(i));
        await page.goto(game.links[innocent]);
        await expectScreen(page, 'game');
        await check(page, 'oyun (oyuncu, bildirim açık)');
        const card = page.getByTestId('role-card');
        const hold = async (label, expectText) => {
          await card.scrollIntoViewIfNeeded();
          const box = await card.boundingBox();
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.down();
          const content = page.getByTestId('role-content');
          await expect(content).toHaveAttribute('aria-hidden', 'false');
          if (expectText) await expect(content).toContainText(expectText);
          await check(page, label);
          // Rol metni kartın içine sığar (taşan / kırpılan kelime olmaz).
          const fit = await page.evaluate(() => {
            const c = document.querySelector('[data-testid="role-card"]').getBoundingClientRect();
            const out = [];
            for (const id of ['role-word', 'role-category', 'role-spy-label']) {
              const el = document.querySelector(`[data-testid="${id}"]`);
              if (!el) continue;
              const r = el.getBoundingClientRect();
              if (r.left < c.left - 0.5 || r.right > c.right + 0.5 || el.scrollWidth > el.clientWidth + 1) out.push(`${id}: ${Math.round(r.left)}..${Math.round(r.right)} kart ${Math.round(c.left)}..${Math.round(c.right)} scroll ${el.scrollWidth}/${el.clientWidth}`);
            }
            return out;
          });
          expect(fit, `${label}: rol metni karta sığmalı`).toEqual([]);
          await page.mouse.up();
        };
        await hold(`kart: "${game.target.word}" / "${game.longestCategory.name}"`, game.target.word);

        // Casus görünümü (kategoriyle) — aynı oyunda casus olan oyuncunun telefonu
        const spyContext = await browser.newContext(contextOptions(device, { baseURL, viewport: vp.viewport }));
        const spyPage = await spyContext.newPage();
        const spyErrors = trackErrors(spyPage);
        await spyPage.goto(game.links[r0.spies[0]]);
        await expectScreen(spyPage, 'game');
        const spyCard = spyPage.getByTestId('role-card');
        await spyCard.scrollIntoViewIfNeeded(); // küçük ekranda 12 oyunculu listenin altında kalır
        const sbox = await spyCard.boundingBox();
        await spyPage.mouse.move(sbox.x + sbox.width / 2, sbox.y + sbox.height / 2);
        await spyPage.mouse.down();
        await expect(spyPage.getByTestId('role-spy-label')).toHaveText('Sen casussun');
        await expect(spyPage.getByTestId('role-category')).toHaveText(game.longestCategory.name);
        await check(spyPage, 'kart: casus + en uzun kategori');
        await spyPage.mouse.up();
        expect(spyErrors).toEqual([]);
        await spyContext.close();

        // Listedeki en uzun kelime: aynı oyunda o tura kadar ilerlemek yerine, o kelimeyle BAŞLAYAN ayrı bir oyun.
        {
          const order = Array.from(deckOrder(game.config.deckSeed, 0));
          const longGame = await craftGame(baseURL, {
            names: WIDE_NAMES, spyMode: 1,
            patch: { deckSeed: game.config.deckSeed, deckCycle: 0, deckStart: order.indexOf(game.longestWord.i), wordsVersion: WORDS_VERSION },
          });
          const lr = computeRound(longGame.config, 0);
          expect(lr.word).toBe(game.longestWord.word);
          const who = [0, 1, 2].find((i) => !lr.spies.includes(i));
          const longContext = await browser.newContext(contextOptions(device, { baseURL, viewport: vp.viewport }));
          const longPage = await longContext.newPage();
          const longErrors = trackErrors(longPage);
          await longPage.goto(longGame.links[who]);
          await expectScreen(longPage, 'game');
          const lcard = longPage.getByTestId('role-card');
          await lcard.scrollIntoViewIfNeeded();
          const lbox = await lcard.boundingBox();
          await longPage.mouse.move(lbox.x + lbox.width / 2, lbox.y + lbox.height / 2);
          await longPage.mouse.down();
          await expect(longPage.getByTestId('role-word')).toHaveText(game.longestWord.word);
          await check(longPage, `kart: en uzun kelime "${game.longestWord.word}"`);
          const overflow = await longPage.getByTestId('role-word').evaluate((el) => {
            const c = document.querySelector('[data-testid="role-card"]').getBoundingClientRect();
            const r = el.getBoundingClientRect();
            return r.left < c.left - 0.5 || r.right > c.right + 0.5 || el.scrollWidth > el.clientWidth + 1;
          });
          expect(overflow, 'en uzun kelime karta sığmalı').toBe(false);
          await longPage.mouse.up();
          expect(longErrors).toEqual([]);
          await longContext.close();
        }

        // Diyaloglar: kilit, yeni oyun, bozuk link, güncelleme
        await page.goto(game.links[5]);
        await expect(page.getByTestId('dialog-locked')).toBeVisible();
        await check(page, 'diyalog: bu link başkasına ait (uzun isimler)');
        await page.getByTestId('locked-ok').click();
        const other = await craftGame(baseURL, { names: WIDE_NAMES.slice(0, 5) });
        await page.goto(other.links[4]);
        await expect(page.getByTestId('dialog-new-game')).toBeVisible();
        await check(page, 'diyalog: yeni oyun yüklensin mi');
        await page.getByTestId('new-game-no').click();
        await page.goto(`${new URL('index.html', baseURL).href}#j=bozuk`);
        await expect(page.getByTestId('dialog-link-error')).toBeVisible();
        await check(page, 'diyalog: link açılamadı');
        await page.getByTestId('link-error-ok').click();
        const stale = await craftGame(baseURL, { patch: { wordsVersion: (WORDS_VERSION ^ 1) >>> 0 } });
        await page.goto(stale.links[0]);
        await expect(page.getByTestId('dialog-update-required')).toBeVisible();
        await check(page, 'diyalog: uygulamayı güncelle');
        await page.getByTestId('update-required-close').click();

        // Ana ekran: "Oyuna devam et" + uzun isim
        await page.goto('./');
        await expect(page.getByTestId('home-continue')).toBeVisible();
        await check(page, 'ana ekran (oyuna devam et)');
        await page.getByTestId('home-multi').click();
        await expect(page.getByTestId('dialog-new-game')).toBeVisible();
        await check(page, 'diyalog: yeni oyun kurulsun mu');
        await page.getByTestId('new-game-yes').click();
        await expectScreen(page, 'setup');
        await page.goBack();

        // Tek telefon: 12 oyuncu — liste, rol ekranı, açık kart, yarı kilitli liste
        await createGame(page, { mode: 'single', names: WIDE_NAMES, spyMode: 11, existingGame: true, navigate: false });
        await expect(page.getByTestId('pass-player')).toHaveCount(12);
        await check(page, 'tek telefon: isim listesi (12)');
        for (let i = 0; i < 2; i++) {
          await page.locator(`[data-testid="pass-player"][data-index="${i}"]`).click();
          await expect(page.getByTestId('pass-hide')).toBeVisible();
          if (i === 0) {
            await check(page, 'tek telefon: rol ekranı');
            const pcard = page.getByTestId('role-card');
            await pcard.scrollIntoViewIfNeeded();
            const pbox = await pcard.boundingBox();
            await page.mouse.move(pbox.x + pbox.width / 2, pbox.y + pbox.height / 2);
            await expectNoOverflowDuring(page, async () => {
              await page.mouse.down();
              await expect(page.getByTestId('role-content')).toHaveAttribute('aria-hidden', 'false');
            }, 'tek telefon: kart açılırken');
            await check(page, 'tek telefon: kart açık');
            await page.mouse.up();
          }
          await page.getByTestId('pass-hide').click();
        }
        await check(page, 'tek telefon: liste (kilitli isimlerle)');

        // "İlk soruyu X sorar" ekranı: herkesin bakması gerekir; 3 oyunculu oyunla (en geniş isimler) denenir.
        await page.getByTestId('game-menu').click();
        await page.getByRole('menuitem', { name: 'Ana ekran' }).click();
        await createGame(page, { mode: 'single', names: WIDE_NAMES.slice(0, 3), spyMode: 2, existingGame: true, navigate: false });
        for (let i = 0; i < 3; i++) {
          await page.locator(`[data-testid="pass-player"][data-index="${i}"]`).click();
          await page.getByTestId('pass-hide').click();
        }
        await expect(page.getByTestId('pass-first-asker')).toBeVisible();
        await check(page, 'tek telefon: ilk soruyu soran');
        await page.getByTestId('pass-end-round').click();
        await expect(page.getByTestId('result-pass')).toBeVisible();
        await check(page, 'tek telefon: tur sonu diyaloğu');
        await page.getByTestId('result-pass').click();
        await finishGame(page);
        await check(page, 'tek telefon: skor');
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  });
}
