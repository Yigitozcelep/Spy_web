// Güncelleme: yeni sürüm gelince "Güncelleme var, yenile" bandı çıkar; oyun ekranlarında çıkmaz (tur ortasında
// kimse güncellemesin); "Yenile" yeni sürümü etkinleştirir, sayfayı yeniler ve oyun kaybolmaz.
//
// Her test app/ klasörünün geçici bir kopyasını kendi sunucusundan yayınlar; "yeni sürüm" bu kopyada
// index.html ve sw.js değiştirilerek üretilir (asıl app/ dosyalarına dokunulmaz).

import { test, expect } from '@playwright/test';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../tools/serve.mjs';
import { PROFILE, contextOptions, trackErrors, craftGame, expectScreen, waitForServiceWorker, readGame, peekRole } from '../helpers/e2e.mjs';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'app');

async function versionedApp(browser, browserName) {
  const root = await mkdtemp(path.join(tmpdir(), 'spy-e2e-update-'));
  await cp(APP_DIR, root, { recursive: true });
  const server = await startServer({ port: 0, root });
  const context = await browser.newContext(contextOptions(PROFILE[browserName], { baseURL: server.url }));
  const page = await context.newPage();
  return {
    root,
    baseURL: server.url,
    context,
    page,
    /** Sunucudaki dosyaları "yeni sürüm" yapar: başlık değişir, sw.js'in sürümü değişir. */
    async publishNewVersion(tag) {
      const indexFile = path.join(root, 'index.html');
      const html = await readFile(indexFile, 'utf8');
      await writeFile(indexFile, html.replace(/<title>[^<]*<\/title>/, `<title>Spy ${tag}</title>`));
      const swFile = path.join(root, 'sw.js');
      const sw = await readFile(swFile, 'utf8');
      const next = sw.replace(/const CACHE_VERSION = '([^']+)';/, `const CACHE_VERSION = '$1-${tag}';`);
      expect(next, 'sw.js içinde CACHE_VERSION satırı bulunmalı').not.toBe(sw);
      await writeFile(swFile, next);
    },
    async dispose() {
      await context.close();
      await server.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

const swState = (page) =>
  page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    return { waiting: !!(reg && reg.waiting), installing: !!(reg && reg.installing), active: !!(reg && reg.active), caches: await caches.keys() };
  });

/** Tarayıcıya güncelleme aratır (sayfa açılışında / belirli aralıklarla kendisi de arar) ve yeni sürümün beklediğini görür. */
async function waitForWaitingWorker(page) {
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg.update();
  });
  await expect.poll(async () => (await swState(page)).waiting, { timeout: 15_000 }).toBe(true);
}

test.describe('güncelleme bandı', () => {
  test('yeni sürüm: ana ekranda bant çıkar; "Yenile" yeni sürümü yükler ve oyun kaybolmaz', async ({ browser, browserName }) => {
    test.slow();
    const app = await versionedApp(browser, browserName);
    const { page } = app;
    try {
      const errors = trackErrors(page);
      const game = await craftGame(app.baseURL, { spyMode: 1 });
      await page.goto(game.links[1]);
      await expectScreen(page, 'game');
      await waitForServiceWorker(page);
      await expect(page).toHaveTitle('Spy');
      const banner = page.getByTestId('update-banner');
      await expect(banner).toBeHidden();
      await page.getByTestId('game-next').click();
      const roleBefore = await peekRole(page);
      const oldCaches = (await swState(page)).caches;
      expect(oldCaches).toHaveLength(1);

      await app.publishNewVersion('v2');
      await waitForWaitingWorker(page);

      // Oyun ekranında bant GÖSTERİLMEZ (tur ortasında güncelleme yok); eski sürüm çalışmaya devam eder.
      await expectScreen(page, 'game');
      await expect(banner, 'oyun ekranında güncelleme bandı çıkmamalı').toBeHidden();
      await expect(page).toHaveTitle('Spy');
      expect(await peekRole(page)).toEqual(roleBefore);

      // Ana ekrana dönünce bant görünür.
      await page.getByTestId('game-menu').click();
      await page.getByRole('menuitem', { name: 'Ana ekran' }).click();
      await expectScreen(page, 'home');
      await expect(banner).toBeVisible();
      await expect(banner).toContainText('Güncelleme var');
      // Bant içeriğin üstünü örtüp yatay taşma yapmaz.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      // Oyuna dönülürse yine gizlenir.
      await page.getByTestId('home-continue').click();
      await expectScreen(page, 'game');
      await expect(banner).toBeHidden();
      await page.goBack();
      await expectScreen(page, 'home');
      await expect(banner).toBeVisible();

      // "Yenile": yeni worker etkinleşir, sayfa yenilenir, yeni sürüm gelir.
      await Promise.all([page.waitForEvent('load'), page.getByTestId('update-reload').click()]);
      await expect(page).toHaveTitle('Spy v2');
      await expectScreen(page, 'home');
      await expect(page.getByTestId('update-banner')).toBeHidden();
      await expect.poll(async () => (await swState(page)).waiting).toBe(false);
      // Eski önbellek silinir, yenisi kalır.
      await expect.poll(async () => (await swState(page)).caches).toHaveLength(1);
      const newCaches = (await swState(page)).caches;
      expect(newCaches[0]).not.toBe(oldCaches[0]);
      expect(newCaches[0]).toContain('-v2');

      // Oyun yerinde: aynı oyuncu, aynı tur, aynı rol.
      const stored = await readGame(page);
      expect(stored.config).toEqual(game.config);
      expect(stored.me).toBe(1);
      await page.getByTestId('home-continue').click();
      await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Işıl');
      await expect(page.getByTestId('game-round')).toHaveText('2');
      expect(await peekRole(page)).toEqual(roleBefore);
      expect(errors).toEqual([]);
    } finally {
      await app.dispose();
    }
  });

  test('bekleyen sürüm bir sonraki açılışta da hatırlanır; ayarlar / kurulum / skor ekranlarında bant görünür, tek telefon oyun ekranında görünmez', async ({ browser, browserName }) => {
    test.slow();
    const app = await versionedApp(browser, browserName);
    const { page } = app;
    try {
      await page.goto('./');
      await expectScreen(page, 'home');
      await waitForServiceWorker(page);
      const banner = page.getByTestId('update-banner');
      await expect(banner).toBeHidden();

      await app.publishNewVersion('v3');
      await waitForWaitingWorker(page);
      await expect(banner).toBeVisible();

      // Yeniden açılış (yeni sekme): güncelleme hâlâ bekliyor → bant yine çıkar; eski sürüm çalışır.
      const tab = await app.context.newPage();
      await tab.goto('./');
      await expectScreen(tab, 'home');
      await expect(tab.getByTestId('update-banner')).toBeVisible();
      await expect(tab).toHaveTitle('Spy');
      await tab.close();

      await page.getByTestId('home-settings').click();
      await expectScreen(page, 'settings');
      await expect(banner).toBeVisible();
      await page.goBack();

      // Tek telefon oyunu ve dağıtım ekranı: bant gizli.
      await page.getByTestId('home-single').click();
      await expect(banner, 'kurulum ekranında bant görünebilir').toBeVisible();
      const inputs = page.getByTestId('setup-name-input');
      for (const [i, name] of ['Zeynep', 'Ömer', 'Şule'].entries()) await inputs.nth(i).fill(name);
      await page.getByTestId('setup-submit').click();
      await expectScreen(page, 'pass');
      await expect(banner, 'tek telefon oyun ekranında bant çıkmamalı').toBeHidden();
      await page.getByTestId('game-finish').click();
      await page.getByTestId('game-finish-confirm').click();
      await expectScreen(page, 'scores');
      await expect(banner).toBeVisible();

      await Promise.all([page.waitForEvent('load'), page.getByTestId('update-reload').click()]);
      await expect(page).toHaveTitle('Spy v3');
      await expect(page.getByTestId('update-banner')).toBeHidden();
      // Biten oyunun sonucu güncellemeden sonra da duruyor.
      await expectScreen(page, 'home');
      await expect(page.getByTestId('home-last-result')).toBeVisible();
    } finally {
      await app.dispose();
    }
  });

  test('ayarlar: "Güncellemeleri denetle ve yenile" güncelleme yokken "zaten güncel" der, varken yeni sürümü yükler', async ({ browser, browserName }) => {
    test.slow();
    const app = await versionedApp(browser, browserName);
    const { page } = app;
    try {
      const errors = trackErrors(page);
      await page.goto('./');
      await waitForServiceWorker(page);
      await page.getByTestId('home-settings').click();
      const check = page.getByRole('button', { name: 'Güncellemeleri denetle ve yenile' });
      await check.click();
      await expect(page.getByTestId('toast')).toHaveText('Uygulama zaten güncel');
      await expect(page).toHaveTitle('Spy');
      await expectScreen(page, 'settings');

      await app.publishNewVersion('v4');
      await Promise.all([page.waitForEvent('load'), check.click()]);
      await expect(page).toHaveTitle('Spy v4');
      await expectScreen(page, 'home');
      await expect(page.getByTestId('update-banner')).toBeHidden();
      expect(errors).toEqual([]);
    } finally {
      await app.dispose();
    }
  });
});
