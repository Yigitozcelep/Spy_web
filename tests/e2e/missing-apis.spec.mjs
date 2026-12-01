// Özellik tespiti: navigator.vibrate ve wakeLock (ayrıca share / clipboard / storage.persist) yokken kısa bir oyun
// baştan sona hatasız oynanır — ne yakalanmamış istisna ne console.error. Varken de doğru kullanılırlar.

import { test, expect } from '@playwright/test';
import { computeScores } from '../../app/js/core/game.js';
import {
  NAMES5, trackErrors, createGame, readLinks, expectScreen, peekRole, endRound, finishGame, readScoreRows, expectedScoreRows,
  readGame, contextOptions, PROFILE, decodeLink,
} from '../helpers/e2e.mjs';

/** Sayfa betiklerinden ÖNCE çalışır: API'leri hem örnekten hem prototipten kaldırır. */
function removeApis(names) {
  for (const name of names) {
    try { delete Navigator.prototype[name]; } catch { /* yoksay */ }
    try { delete navigator[name]; } catch { /* yoksay */ }
    if (name in navigator) {
      // Silinemeyen (yapılandırılamaz) özellikler için: `in` kontrolü true kalsa da değer tanımsız olur.
      try { Object.defineProperty(Navigator.prototype, name, { configurable: true, get: () => undefined }); } catch { /* yoksay */ }
    }
  }
}

const REMOVED = ['vibrate', 'wakeLock', 'share', 'canShare', 'clipboard'];

async function expectApisMissing(page) {
  const state = await page.evaluate(() => ({
    vibrate: typeof navigator.vibrate,
    wakeLock: typeof navigator.wakeLock,
    share: typeof navigator.share,
    clipboard: typeof navigator.clipboard,
  }));
  expect(state).toEqual({ vibrate: 'undefined', wakeLock: 'undefined', share: 'undefined', clipboard: 'undefined' });
}

test.describe('tarayıcı API leri yokken', () => {
  test('vibrate / wakeLock / share / clipboard yok: çok telefonlu kısa oyun hatasız', async ({ page, browser, browserName, baseURL }) => {
    test.slow();
    await page.addInitScript(removeApis, REMOVED);
    const errors = trackErrors(page);
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1 });
    await expectApisMissing(page);
    const links = await readLinks(page);
    const { config } = await decodeLink(links[1]);

    // "Link gönder": paylaşım da pano da yok → eski yöntemle kopyalar ya da linki elle kopyalanacak biçimde gösterir.
    const card = page.locator('[data-testid="dist-card"][data-index="2"]');
    await card.getByTestId('dist-share').click();
    const manual = page.locator('#overlay-root textarea');
    const sent = card.locator('[data-testid="dist-status"][data-sent="true"]');
    await expect(manual.or(sent)).toBeVisible();
    if (await manual.isVisible()) {
      expect(await manual.inputValue()).toContain(links[2]);
      await page.getByRole('button', { name: 'Tamam' }).click();
      await expect(manual).toHaveCount(0);
    }

    // Oyuncu telefonu (aynı eksiklerle)
    const context = await browser.newContext(contextOptions(PROFILE[browserName], { baseURL }));
    await context.addInitScript(removeApis, REMOVED);
    const player = await context.newPage();
    const playerErrors = trackErrors(player);
    await player.goto(links[3]);
    await expectScreen(player, 'game');
    await expectApisMissing(player);

    await page.getByTestId('dist-start').click();
    await expectScreen(page, 'game');
    const results = {};
    for (const [r, code] of ['W', 'L', 'W'].entries()) {
      await peekRole(page); // titreşim yok → hata yok
      await peekRole(player);
      await endRound(page, code);
      results[r] = code;
      await player.getByTestId('game-next').click();
    }
    // Ekran değişimleri (wakeLock aç/kapa yolları)
    await page.getByTestId('game-menu').click();
    await page.getByRole('menuitem', { name: 'Ayarlar' }).click();
    await expectScreen(page, 'settings');
    await page.goBack();
    await page.getByTestId('home-continue').click();
    await expectScreen(page, 'game');
    // Sayfa arka plana gidip gelir (wakeLock yeniden alma yolu).
    for (const p of [page, player]) {
      await p.evaluate(() => {
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('pagehide'));
        window.dispatchEvent(new Event('pageshow'));
      });
    }
    await finishGame(page);
    expect(await readScoreRows(page)).toEqual(expectedScoreRows(computeScores(config, results)));
    await page.getByTestId('scores-home').click();
    await expectScreen(page, 'home');

    // "Linki yapıştır" ekranı: pano okunamıyorsa "Panodan yapıştır" düğmesi hiç çıkmaz.
    await page.getByTestId('home-paste').click();
    await expect(page.getByTestId('paste-clipboard')).toHaveCount(0);
    await expect(page.getByTestId('paste-input')).toBeVisible();

    expect(errors, 'kurucu: konsol / sayfa hatası').toEqual([]);
    expect(playerErrors, 'oyuncu: konsol / sayfa hatası').toEqual([]);
    await context.close();
  });

  test('vibrate / wakeLock yok: tek telefon modu baştan sona hatasız', async ({ page }) => {
    await page.addInitScript(removeApis, REMOVED);
    const errors = trackErrors(page);
    const names = ['Zeynep', 'Ömer', 'Şule'];
    await createGame(page, { mode: 'single', names, spyMode: 1 });
    await expectApisMissing(page);
    const { config } = await readGame(page);
    for (const code of ['W', 'P']) {
      for (let i = 0; i < names.length; i++) {
        await page.locator(`[data-testid="pass-player"][data-index="${i}"]`).click();
        await peekRole(page);
        await page.getByTestId('pass-hide').click();
      }
      await expect(page.getByTestId('pass-first-asker')).toBeVisible();
      await endRound(page, code, { screen: 'pass' });
    }
    await finishGame(page);
    expect(await readScoreRows(page)).toEqual(expectedScoreRows(computeScores(config, { 0: 'W', 1: 'P' })));
    expect(errors).toEqual([]);
  });

  test('serviceWorker, storage.persist, PointerEvent dışı ek API ler de yokken uygulama açılır ve oyun kurulur', async ({ page }) => {
    await page.addInitScript(() => {
      for (const name of ['vibrate', 'wakeLock', 'share', 'canShare', 'clipboard', 'storage', 'serviceWorker', 'userActivation', 'standalone']) {
        try { delete Navigator.prototype[name]; } catch { /* yoksay */ }
        if (name in navigator) {
          try { Object.defineProperty(Navigator.prototype, name, { configurable: true, get: () => undefined }); } catch { /* yoksay */ }
        }
      }
      try { delete window.BeforeInstallPromptEvent; } catch { /* yoksay */ }
    });
    const errors = trackErrors(page);
    await createGame(page, { names: ['Ali', 'Veli', 'Can'], me: 1 });
    expect(await page.evaluate(() => [typeof navigator.serviceWorker, typeof navigator.storage])).toEqual(['undefined', 'undefined']);
    await page.getByTestId('dist-start').click();
    await peekRole(page);
    await endRound(page, 'W');
    await finishGame(page);
    await expect(page.getByTestId('scores-row')).toHaveCount(3);
    expect(errors).toEqual([]);
  });
});

test.describe('tarayıcı API leri varken', () => {
  test('kart açılınca vibrate(30); oyun ekranında wakeLock alınır, çıkınca bırakılır', async ({ page, baseURL }) => {
    await page.addInitScript(() => {
      window.__vibrations = [];
      window.__wake = { requested: 0, released: 0, active: 0 };
      Object.defineProperty(Navigator.prototype, 'vibrate', {
        configurable: true, writable: true,
        value: (pattern) => { window.__vibrations.push(pattern); return true; },
      });
      Object.defineProperty(Navigator.prototype, 'wakeLock', {
        configurable: true,
        get: () => ({
          request: async (type) => {
            window.__wake.requested += 1;
            window.__wake.active += 1;
            window.__wake.type = type;
            const target = new EventTarget();
            target.released = false;
            target.release = async () => {
              if (target.released) return;
              target.released = true;
              window.__wake.released += 1;
              window.__wake.active -= 1;
              target.dispatchEvent(new Event('release'));
            };
            return target;
          },
        }),
      });
    });
    const errors = trackErrors(page);
    await createGame(page, { names: NAMES5, me: 0 });
    // Kurulum / dağıtım ekranlarında ekran açık tutulmaz.
    expect((await page.evaluate(() => window.__wake)).active).toBe(0);
    await page.getByTestId('dist-start').click();
    await expectScreen(page, 'game');
    await expect.poll(() => page.evaluate(() => window.__wake.active)).toBe(1);
    expect(await page.evaluate(() => window.__wake.type)).toBe('screen');

    expect(await page.evaluate(() => window.__vibrations)).toEqual([]);
    await peekRole(page);
    expect(await page.evaluate(() => window.__vibrations), 'kart açılınca kısa titreşim').toEqual([30]);
    await peekRole(page);
    expect(await page.evaluate(() => window.__vibrations)).toEqual([30, 30]);

    // Oyun ekranından çıkınca kilit bırakılır; dönünce yeniden alınır.
    await page.getByTestId('game-menu').click();
    await page.getByRole('menuitem', { name: 'Ana ekran' }).click();
    await expectScreen(page, 'home');
    await expect.poll(() => page.evaluate(() => window.__wake.active)).toBe(0);
    await page.getByTestId('home-continue').click();
    await expectScreen(page, 'game');
    await expect.poll(() => page.evaluate(() => window.__wake.active)).toBe(1);
    await finishGame(page);
    await expect.poll(() => page.evaluate(() => window.__wake.active)).toBe(0);
    expect(errors).toEqual([]);
    expect(baseURL).toBeTruthy();
  });
});
