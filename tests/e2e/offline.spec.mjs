// Çevrimdışı: ilk yüklemeden sonra (service worker sayfayı yönetirken) internetsiz yenileme çalışır;
// `#j=` linkiyle çevrimdışı açılış da çalışır.
//
// "İnternet kesildi" iki yolla benzetilir:
//   1. Bu teste özel bir sunucu (tools/serve.mjs → startServer) başlatılır ve KAPATILIR: gerçekten ağ yok.
//      Her iki motorda da çalışır (Playwright WebKit'te context.setOffline, SW'nin karşıladığı yüklemeleri de keser).
//   2. Chromium'da ayrıca context.setOffline(true).

import { test, expect } from '@playwright/test';
import { startServer } from '../../tools/serve.mjs';
import {
  PROFILE, contextOptions, trackErrors, createGame, craftGame, expectScreen, waitForServiceWorker, peekRole, endRound,
  finishGame, readGame, expectCleanUrl,
} from '../helpers/e2e.mjs';

// Çevrimdışıyken de konsolda hiçbir hata beklenmez (yok sayılan ileti yok): önbellekte olmayan bir dosya istenirse yakalanır.
const NETWORK_NOISE = [];

/** Bu teste özel sunucu + bağlam. close() sunucuyu kapatır (= ağ yok). */
async function isolatedApp(browser, browserName) {
  const server = await startServer({ port: 0 });
  const baseURL = server.url;
  const context = await browser.newContext(contextOptions(PROFILE[browserName], { baseURL }));
  const page = await context.newPage();
  let closed = false;
  return {
    server,
    baseURL,
    context,
    page,
    async goOffline() {
      if (!closed) {
        closed = true;
        await server.close();
      }
    },
    async dispose() {
      await context.close();
      if (!closed) await server.close();
    },
  };
}

/**
 * Ağın gerçekten kesildiğini doğrular: SW'nin önbelleğinde olmayan bir adres artık gelmez.
 * Ayrı (hataları izlenmeyen) bir sekmede yapılır: WebKit, SW'nin karşılayamadığı isteği sayfa hatası olarak da
 * bildirir ve bu yoklamanın kendi hatası uygulama hatası sayılmamalıdır.
 */
async function expectNetworkDown(context) {
  const probe = await context.newPage();
  await probe.goto('./'); // çevrimdışı açılış: önbellekten
  const outcome = await probe.evaluate(async () => {
    try {
      const res = await fetch(`./onbellekte-olmayan-${Date.now()}.txt`, { cache: 'no-store' });
      return `yanıt ${res.status}`;
    } catch (err) {
      return 'ağ hatası';
    }
  });
  await probe.close();
  expect(outcome, 'sunucu kapalıyken önbellekte olmayan adres yanıt vermemeli').toBe('ağ hatası');
}

test.describe('çevrimdışı', () => {
  test('ilk yüklemeden sonra internetsiz yenileme çalışır ve oyun baştan sona oynanır', async ({ browser, browserName }) => {
    test.slow();
    const app = await isolatedApp(browser, browserName);
    const { page } = app;
    try {
      const errors = trackErrors(page, { ignore: NETWORK_NOISE });
      await page.goto('./');
      await expectScreen(page, 'home');
      await waitForServiceWorker(page);
      // Kurulum tamamlandı: her uygulama dosyası önbellekte.
      const cached = await page.evaluate(async () => {
        const names = await caches.keys();
        const urls = [];
        for (const name of names) for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
        return urls;
      });
      for (const must of ['/index.html', '/css/style.css', '/js/main.js', '/js/words.js', '/js/core/game.js', '/js/core/qr.js', '/manifest.webmanifest', '/icons/icon-192.png']) {
        expect(cached, `önbellekte ${must}`).toContain(must);
      }

      await app.goOffline();
      await expectNetworkDown(app.context);

      // İnternetsiz yenileme
      await page.reload();
      await expectScreen(page, 'home');
      await expect(page.getByTestId('home-multi')).toBeVisible();
      expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
      // Stil ve betikler de önbellekten geldi (çıplak HTML değil).
      const styled = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(styled).not.toBe('rgba(0, 0, 0, 0)');

      // Çevrimdışı tam bir oyun: kur, QR üret, oyna, bitir.
      await createGame(page, { names: ['Çağrı', 'Işıl', 'Gülşen'], me: 0, spyMode: 1, navigate: false });
      await page.locator('[data-testid="dist-card"][data-index="1"]').getByTestId('dist-qr').click();
      await expect(page.getByTestId('qr-image').locator('svg')).toBeVisible();
      const link = await page.getByTestId('qr-image').getAttribute('data-link');
      await page.getByTestId('qr-done').click();
      await page.getByTestId('dist-start').click();
      await expectScreen(page, 'game');
      const role = await peekRole(page);
      expect(role.text.length).toBeGreaterThan(0);
      await endRound(page, 'W');

      // Oyun sırasında yeniden internetsiz yenileme: oyun yerinde.
      await page.reload();
      await expectScreen(page, 'home');
      await page.getByTestId('home-continue').click();
      await expect(page.getByTestId('game-round')).toHaveText('2');
      expect((await readGame(page)).results).toEqual({ 0: 'W' });

      // Diğer ekranlar da çevrimdışı açılır.
      await page.getByTestId('game-menu').click();
      await page.getByRole('menuitem', { name: 'Nasıl oynanır' }).click();
      await expectScreen(page, 'howto');
      await page.goBack();

      // Aynı telefonda (aynı tarayıcı verisi) yeni sekme: `#j=` linkiyle çevrimdışı AÇILIŞ.
      const tab = await app.context.newPage();
      const tabErrors = trackErrors(tab, { ignore: NETWORK_NOISE });
      await tab.goto(link.replace('index.html#', '?kaynak=whatsapp#')); // sorgu parametreli klasör adresi de çalışmalı
      await expect(tab.getByTestId('dialog-locked'), 'kurucunun telefonunda başka oyuncunun linki: uygulama açıldı ve linki işledi').toBeVisible();
      await expectCleanUrl(tab);
      await tab.close();

      await page.getByTestId('home-continue').click();
      await finishGame(page);
      await expect(page.getByTestId('scores-row')).toHaveCount(3);
      expect(errors).toEqual([]);
      expect(tabErrors).toEqual([]);
    } finally {
      await app.dispose();
    }
  });

  test('oyuncu telefonu: linkle açtıktan sonra internet kesilse de oyun ve yenileme çalışır; `#j=` ile çevrimdışı açılış', async ({ browser, browserName }) => {
    const app = await isolatedApp(browser, browserName);
    const { page } = app;
    try {
      const errors = trackErrors(page, { ignore: NETWORK_NOISE });
      const game = await craftGame(app.baseURL, { spyMode: 1 });
      // İlk ziyaret doğrudan linkle (oyuncunun tipik yolu).
      await page.goto(game.links[2]);
      await expectScreen(page, 'game');
      await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Gülşen');
      await waitForServiceWorker(page);
      const before = await peekRole(page);

      await app.goOffline();
      await expectNetworkDown(app.context);

      await page.reload();
      await expectScreen(page, 'home');
      await page.getByTestId('home-continue').click();
      await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Gülşen');
      expect(await peekRole(page)).toEqual(before);
      await page.getByTestId('game-next').click();
      await expect(page.getByTestId('game-round')).toHaveText('2');

      // Çevrimdışıyken link yeniden açılır (WhatsApp'tan tekrar dokunma): yeni sekmede ilk yükleme.
      const tab = await app.context.newPage();
      const tabErrors = trackErrors(tab, { ignore: NETWORK_NOISE });
      await tab.goto(game.links[2]);
      await expectScreen(tab, 'game');
      await expect(tab.getByTestId('game-me')).toHaveText('Bu telefon: Gülşen');
      await expect(tab.getByTestId('game-round')).toHaveText('2');
      await expectCleanUrl(tab);
      // Başka oyuncunun linki çevrimdışıyken de reddedilir.
      await tab.goto(game.links[0]);
      await expect(tab.getByTestId('dialog-locked')).toBeVisible();
      expect(tabErrors).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await app.dispose();
    }
  });

  test('Chromium: context.setOffline(true) ile de yenileme ve link açılışı çalışır', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'Playwright WebKit te setOffline service worker yanıtlarını da keser; WebKit için sunucuyu kapatan testler geçerli');
    const app = await isolatedApp(browser, browserName);
    const { page, context } = app;
    try {
      const game = await craftGame(app.baseURL);
      await page.goto('./');
      await waitForServiceWorker(page);
      await context.setOffline(true);
      expect(await page.evaluate(() => navigator.onLine)).toBe(false);
      await page.reload();
      await expectScreen(page, 'home');
      await page.goto(game.links[1]);
      await expectScreen(page, 'game');
      await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Işıl');
      await page.reload();
      await expectScreen(page, 'home');
      await expect(page.getByTestId('home-continue')).toBeVisible();
      await context.setOffline(false);
    } finally {
      await app.dispose();
    }
  });

  test('service worker: ilk kurulumda "Güncelleme var" bandı çıkmaz; sayfa SW tarafından yönetilir', async ({ browser, browserName }) => {
    const app = await isolatedApp(browser, browserName);
    const { page } = app;
    try {
      const errors = trackErrors(page);
      await page.goto('./');
      await waitForServiceWorker(page);
      await expect(page.getByTestId('update-banner')).toBeHidden();
      const info = await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        return { scope: reg.scope, script: reg.active && reg.active.scriptURL, waiting: !!reg.waiting };
      });
      expect(info.scope).toBe(app.baseURL);
      expect(info.script).toBe(`${app.baseURL}sw.js`);
      expect(info.waiting).toBe(false);
      await page.reload();
      await expectScreen(page, 'home');
      await expect(page.getByTestId('update-banner')).toBeHidden();
      expect(errors).toEqual([]);
    } finally {
      await app.dispose();
    }
  });
});
