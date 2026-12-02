// Yenileme, geri tuşu, çift dokunuş ve ikinci sekme davranışları:
//  - Oyun / tek telefon / dağıtım ekranındayken sayfa yenilenirse aynı ekranda açılır (iOS arka plandaki sekmeyi sık yeniler);
//    taze açılış ana ekranda "Oyuna devam et" ile başlar.
//  - Geri tuşu önce açık katmanı (diyalog / QR) kapatır; ekranı değiştirmez, hiçbir şey kaydetmez.
//  - Diyaloglar ve rol ekranı açıldıktan hemen sonraki dokunuşu yok sayar (çift dokunuş alttaki düğmeye düşmesin).
//  - Aynı telefonda ikinci sekme: depo değişince eski sekme kendini günceller.
//  - '#' işareti %23 olarak ya da ?j= biçiminde gelmiş linkler de açılır ve adresten temizlenir.

import { test, expect } from '@playwright/test';
import { computeRound, roleFor } from '../../app/js/core/game.js';
import { extractPayload } from '../../app/js/core/codec.js';
import {
  NAMES5, trackErrors, craftGame, createGame, expectScreen, readGame, peekRole, readRole, endRound, expectRoleHidden,
  expectCleanUrl, waitForServiceWorker, contextOptions, PROFILE,
} from '../helpers/e2e.mjs';

test.describe('yenileme: kalınan ekranda açılır', () => {
  test('oyun ekranı (oyuncu ve kurucu): yenileyince doğrudan oyun, aynı tur; yeni sekme ana ekranda başlar', async ({ page, baseURL }) => {
    const errors = trackErrors(page);
    const game = await craftGame(baseURL, { spyMode: 1 });
    await page.goto(game.links[2]);
    await expectScreen(page, 'game');
    await page.getByTestId('game-next').click();
    await page.getByTestId('game-next').click();
    await expect(page.getByTestId('game-round')).toHaveText('3');
    const role = await peekRole(page);

    await page.reload();
    await expectScreen(page, 'game'); // "Oyuna devam et"e gerek kalmadan
    await expect(page.getByTestId('game-round')).toHaveText('3');
    await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Gülşen');
    await expectRoleHidden(page); // yenilemeden sonra rol kendiliğinden açık gelmez
    expect(await peekRole(page)).toEqual(role);
    // Geri tuşu yenilemeden sonra da ana ekrana döner (uygulamadan çıkmaz).
    await page.goBack();
    await expectScreen(page, 'home');
    await expect(page.getByTestId('home-continue')).toBeVisible();

    // Taze açılış (yeni sekme): ana ekran + "Oyuna devam et"
    const tab = await page.context().newPage();
    await tab.goto('./');
    await expectScreen(tab, 'home');
    await expect(tab.getByTestId('home-continue')).toContainText('Gülşen');
    await expect(tab.getByTestId('home-continue')).toContainText('3. tur');
    await tab.getByTestId('home-continue').click();
    await expectScreen(tab, 'game');
    await expect(tab.getByTestId('game-round')).toHaveText('3');
    expect(errors).toEqual([]);
  });

  test('kurucu: dağıtım ekranında ve oyun ekranında yenileme; sonuçlar ve işaretler yerinde', async ({ page }) => {
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1 });
    await page.locator('[data-testid="dist-card"][data-index="2"]').getByTestId('dist-qr').click();
    await page.getByTestId('qr-done').click();
    await page.reload();
    await expectScreen(page, 'distribute');
    await expect(page.getByTestId('qr-overlay'), 'QR yenilemeden sonra kendiliğinden açılmaz').toHaveCount(0);
    await expect(page.locator('[data-testid="dist-card"][data-index="2"]').getByTestId('dist-status')).toHaveAttribute('data-scanned', 'true');

    await page.getByTestId('dist-start').click();
    await endRound(page, 'W');
    await endRound(page, 'L');
    const before = await readGame(page);
    await page.reload();
    await expectScreen(page, 'game');
    await expect(page.getByTestId('game-round')).toHaveText('3');
    await expect(page.getByTestId('game-end-round')).toBeVisible();
    expect(await readGame(page)).toEqual(before);
    // Yenileme sonuç diyaloğunu / skor ekranını açmaz.
    await expect(page.getByTestId('result-spy-won')).toHaveCount(0);
    await expect(page.getByTestId('scores-table')).toHaveCount(0);
  });

  test('tek telefon: yenileyince isim listesine döner (açık rol ekranına değil)', async ({ page }) => {
    await createGame(page, { mode: 'single', names: ['Zeynep', 'Ömer', 'Şule'], spyMode: 1 });
    await page.locator('[data-testid="pass-player"][data-index="1"]').click();
    await expect(page.getByTestId('pass-hide')).toBeVisible();
    await page.reload();
    await expectScreen(page, 'pass');
    await expect(page.getByTestId('pass-player')).toHaveCount(3);
    await expect(page.getByTestId('role-card'), 'yenileme sonrası kimsenin rol ekranı açık kalmaz').toHaveCount(0);
    await expect(page.getByTestId('game-round')).toHaveText('1');
  });

  test('oyun dışı ekranlarda (ayarlar, kurulum, yapıştır, skor) yenileme ana ekrana döner; biten oyunun skoru yenilemeyle kendiliğinden açılmaz', async ({ page }) => {
    await page.goto('./');
    for (const id of ['home-settings', 'home-paste', 'home-howto', 'home-multi']) {
      await page.getByTestId(id).click();
      await expect(page.locator('section[data-screen="home"]')).toBeHidden();
      await page.reload();
      await expectScreen(page, 'home');
    }
    await createGame(page, { names: ['Ali', 'Veli', 'Can'], me: 0, navigate: false });
    await page.getByTestId('dist-start').click();
    await endRound(page, 'W');
    await page.getByTestId('game-finish').click();
    await page.getByTestId('game-finish-confirm').click();
    await expectScreen(page, 'scores');
    await page.reload();
    await expectScreen(page, 'home');
    await expect(page.getByTestId('home-last-result')).toBeVisible();
    await expect(page.getByTestId('home-continue')).toHaveCount(0);
  });
});

test.describe('geri tuşu ve çift dokunuş', () => {
  test('geri tuşu açık diyaloğu kapatır: ekran değişmez, sonuç kaydedilmez, oyun bitmez', async ({ page }) => {
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1 });
    await page.getByTestId('dist-start').click();
    await expectScreen(page, 'game');

    await page.getByTestId('game-end-round').click();
    await expect(page.getByTestId('result-spy-won')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('result-spy-won')).toHaveCount(0);
    await expectScreen(page, 'game');
    await expect(page.getByTestId('game-round')).toHaveText('1');
    expect((await readGame(page)).results).toEqual({});

    await page.getByTestId('game-finish').click();
    await expect(page.getByTestId('game-finish-confirm')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('game-finish-confirm')).toHaveCount(0);
    await expectScreen(page, 'game');
    expect(await readGame(page)).not.toBeNull();
    await expect(page.getByTestId('scores-table')).toHaveCount(0);

    // Katman yokken geri tuşu ana ekrana döner; oyun durur.
    await page.goBack();
    await expectScreen(page, 'home');
    await expect(page.getByTestId('home-continue')).toBeVisible();
  });

  test('geri tuşu QR katmanını "okutuldu" diye işaretlemeden kapatır ve dağıtım ekranında kalır', async ({ page }) => {
    await createGame(page, { names: NAMES5, me: 0 });
    const card = page.locator('[data-testid="dist-card"][data-index="1"]');
    await card.getByTestId('dist-qr').click();
    await expect(page.getByTestId('qr-overlay')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('qr-overlay')).toHaveCount(0);
    await expectScreen(page, 'distribute');
    await expect(card.getByTestId('dist-status')).toHaveAttribute('data-scanned', 'false');
  });

  test('sonuç diyaloğu açılır açılmaz gelen dokunuş yok sayılır (çift dokunuş "Casus kazandı"ya düşmez)', async ({ page }) => {
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1 });
    await page.getByTestId('dist-start').click();
    // "Turu bitir"e basılır ve AYNI anda (aynı görev içinde, 0 ms sonra) açılan diyaloğun düğmelerine tıklanır.
    const early = await page.evaluate(() => {
      document.querySelector('[data-testid="game-end-round"]').click();
      const won = document.querySelector('[data-testid="result-spy-won"]');
      const pass = document.querySelector('[data-testid="result-pass"]');
      if (won) won.click();
      if (pass) pass.click();
      return { dialogOpened: !!won && !!pass };
    });
    expect(early.dialogOpened, 'diyalog tıklamayla aynı anda açılmış olmalı').toBe(true);
    expect((await readGame(page)).results, 'erken dokunuş sonuç kaydetmemeli').toEqual({});
    await expect(page.getByTestId('result-spy-won')).toBeVisible();
    await expect(page.getByTestId('game-round')).toHaveText('1');
    // Gerçek (zamanında) dokunuş çalışır.
    await page.getByTestId('result-spy-lost').click();
    await expect(page.getByTestId('game-round')).toHaveText('2');
    expect((await readGame(page)).results).toEqual({ 0: 'L' });

    // "Turu bitir"e art arda üç kez basılsa da (üçlü dokunuş) tek diyalog açılır, hiçbir sonuç kendiliğinden yazılmaz.
    const triple = await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="game-end-round"]');
      btn.click();
      btn.click();
      btn.click();
      // Üçüncü dokunuş diyaloğun düğmesine denk gelmiş olsun:
      for (const el of document.querySelectorAll('[data-testid="result-spy-won"], [data-testid="result-spy-lost"], [data-testid="result-pass"]')) el.click();
      return document.querySelectorAll('[data-testid="result-spy-won"]').length;
    });
    expect(triple, 'tek diyalog').toBe(1);
    expect((await readGame(page)).results, 'üçlü dokunuş sonuç yazmamalı').toEqual({ 0: 'L' });
    await expect(page.getByTestId('game-round')).toHaveText('2');
    await expect(page.getByTestId('result-spy-won')).toHaveCount(1);
    await page.getByTestId('result-spy-won').click();
    await expect(page.getByTestId('game-round')).toHaveText('3');
    expect((await readGame(page)).results).toEqual({ 0: 'L', 1: 'W' });
    await expect(page.getByTestId('result-spy-won')).toHaveCount(0);
  });

  test('"Oyunu bitir" onayı da erken dokunuşu yok sayar: çift dokunuşla oyun yanlışlıkla bitmez', async ({ page }) => {
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1 });
    await page.getByTestId('dist-start').click();
    const early = await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="game-finish"]');
      btn.click();
      btn.click();
      btn.click();
      const confirms = document.querySelectorAll('[data-testid="game-finish-confirm"]');
      for (const el of confirms) el.click();
      return { dialogOpened: confirms.length >= 1, dialogs: confirms.length };
    });
    expect(early.dialogOpened).toBe(true);
    expect(early.dialogs, 'tek onay diyaloğu').toBe(1);
    // "Turu bitir" + "Oyunu bitir" aynı anda da üst üste açılmaz.
    expect(await page.evaluate(() => {
      document.querySelector('[data-testid="game-end-round"]').click();
      return document.querySelectorAll('[data-testid="result-spy-won"]').length;
    })).toBe(0);
    await expect(page.getByTestId('game-finish-confirm')).toBeVisible();
    expect(await readGame(page)).not.toBeNull();
    await expect(page.getByTestId('scores-table')).toHaveCount(0);
    await page.getByTestId('game-finish-confirm').click();
    await expectScreen(page, 'scores');
  });

  test('tek telefon: isme çift dokunuş rolü "bir an" açıp ismi kilitlemez', async ({ page }) => {
    await createGame(page, { mode: 'single', names: ['Zeynep', 'Ömer', 'Şule'], spyMode: 1 });
    const name = page.locator('[data-testid="pass-player"][data-index="0"]');
    const box = await name.boundingBox();
    // Aynı noktaya hızlı çift tıklama: ikinci tıklama açılan rol ekranında ne varsa onun üstüne düşer.
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByTestId('pass-hide')).toBeVisible();
    await expectRoleHidden(page);
    expect((await readGame(page)).seen, 'çift dokunuş ismi kilitlememeli').toEqual({});
    // Hâlâ vazgeçilebilir.
    await page.getByRole('button', { name: 'Yanlış isme dokundum' }).click();
    await expect(page.getByTestId('pass-player')).toHaveCount(3);
    expect(await page.getByTestId('pass-player').evaluateAll((els) => els.map((el) => el.dataset.seen))).toEqual(['false', 'false', 'false']);

    // Açılır açılmaz "Gizle ve telefonu ver"e gelen dokunuş ismi kilitlemez.
    const early = await page.evaluate(() => {
      document.querySelector('[data-testid="pass-player"][data-index="0"]').click();
      const hide = document.querySelector('[data-testid="pass-hide"]');
      if (hide) hide.click();
      return { roleScreenOpened: !!hide };
    });
    expect(early.roleScreenOpened).toBe(true);
    await expect(page.getByTestId('pass-hide')).toBeVisible();
    expect((await readGame(page)).seen).toEqual({});
    // Kart, ekran açılır açılmaz basılıp BASILI TUTULURSA kısa süre sonra açılır (basış kaybolmaz).
    const card = page.getByTestId('role-card');
    const cbox = await card.boundingBox();
    await page.mouse.move(cbox.x + cbox.width / 2, cbox.y + cbox.height / 2);
    await page.mouse.down();
    await expect(page.getByTestId('role-content')).toHaveAttribute('aria-hidden', 'false');
    const role = await readRole(page);
    await page.mouse.up();
    await expectRoleHidden(page);
    const { config } = await readGame(page);
    expect(role.isSpy).toBe(roleFor(config, 0, 0).isSpy);
    expect((await readGame(page)).seen).toEqual({ 0: [0] });
  });
});

test.describe('aynı telefonda ikinci sekme', () => {
  test('bir sekmede tur değişince diğer sekme de güncellenir; kart ekranda yazan turun rolünü gösterir', async ({ page, baseURL }) => {
    const game = await craftGame(baseURL, { spyMode: 2 });
    await page.goto(game.links[1]);
    await expectScreen(page, 'game');
    const second = await page.context().newPage();
    await second.goto(game.links[1]); // WhatsApp'tan linke tekrar dokunuldu: yeni sekme
    await expectScreen(second, 'game');
    await expect(second.getByTestId('game-round')).toHaveText('1');

    await second.getByTestId('game-next').click();
    await second.getByTestId('game-next').click();
    await expect(second.getByTestId('game-round')).toHaveText('3');
    // Eski sekme depodaki tura eşitlenir.
    await expect(page.getByTestId('game-round')).toHaveText('3');
    const truth = computeRound(game.config, 2);
    await expect(page.getByTestId('game-first-asker')).toHaveAttribute('data-index', String(truth.firstAsker));
    const expected = roleFor(game.config, 2, 1);
    for (const p of [page, second]) {
      const role = await peekRole(p);
      expect(role.isSpy).toBe(expected.isSpy);
      expect(role.word).toBe(expected.word);
    }
    // Ters yönde de.
    await page.getByTestId('game-prev').click();
    await expect(second.getByTestId('game-round')).toHaveText('2');
  });

  test('bir sekmede oyundan çıkılınca diğer sekme oyun ekranında kalmaz', async ({ page, baseURL }) => {
    const game = await craftGame(baseURL);
    await page.goto(game.links[3]);
    await expectScreen(page, 'game');
    const second = await page.context().newPage();
    await second.goto('./');
    await second.getByTestId('home-settings').click();
    await second.getByTestId('settings-leave-game').click();
    await second.getByTestId('confirm-yes').click();
    await expectScreen(second, 'home');
    // Eski sekme: oyun artık yok → ana ekran; rol kartı kalmaz.
    await expectScreen(page, 'home');
    await expect(page.getByTestId('role-card')).toHaveCount(0);
    await expect(page.getByTestId('home-continue')).toHaveCount(0);
  });

  test('kurucu başka sekmede oyunu bitirince eski sekmedeki "Turu bitir" artık sonuç yazamaz', async ({ page }) => {
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1 });
    await page.getByTestId('dist-start').click();
    await endRound(page, 'W');
    // İkinci sekmede oyun bitirilir.
    const second = await page.context().newPage();
    await second.goto('./');
    await second.getByTestId('home-continue').click();
    await second.getByTestId('game-finish').click();
    await second.getByTestId('game-finish-confirm').click();
    await expectScreen(second, 'scores');
    const state = await second.evaluate(() => localStorage.getItem('spy.v1'));
    // İlk sekme oyun ekranında kalmaz; depo değişmez.
    await expectScreen(page, 'home');
    await expect(page.getByTestId('game-end-round')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('spy.v1'))).toBe(state);
    await expect(page.getByTestId('home-last-result')).toBeVisible();
  });
});

test.describe('bozulmuş adres biçimleri', () => {
  test('`#` işareti %23 olarak gelmiş link (…/index.html%23j=…) ve ?j= biçimi de açılır; adres temizlenir', async ({ browser, browserName, baseURL }) => {
    const game = await craftGame(baseURL);
    const payload = extractPayload(game.links[2]);
    const base = new URL('index.html', baseURL).href;
    const variants = {
      'kodlanmış # (%23)': `${base}%23j=${payload}`,
      'sorgu parametresi (?j=)': `${base}?j=${payload}`,
      'klasör adresi + #': `${new URL('./', baseURL).href}#j=${payload}`,
      'izleme parametresiyle': `${base}?utm_source=whatsapp#j=${payload}`,
    };
    for (const [what, url] of Object.entries(variants)) {
      // İlk ziyaret (service worker yok) ve ikinci ziyaret (service worker sayfayı yönetiyor) — ikisi de çalışmalı.
      for (const warm of [false, true]) {
        const context = await browser.newContext(contextOptions(PROFILE[browserName], { baseURL }));
        const p = await context.newPage();
        const errors = trackErrors(p, { ignore: [/Failed to load resource.*404/i] });
        if (warm) {
          await p.goto('./');
          await waitForServiceWorker(p);
        }
        await p.goto(url);
        await expectScreen(p, 'game');
        await expect(p.getByTestId('game-me'), `${what} (${warm ? 'SW etkin' : 'ilk ziyaret'})`).toHaveText('Bu telefon: Gülşen');
        await expect.poll(() => p.url(), `${what}: adreste payload kalmamalı`).not.toContain(payload);
        expect(p.url()).not.toMatch(/%23|[?&]j=/i);
        await expectCleanUrl(p);
        expect((await readGame(p)).me).toBe(2);
        expect(errors, `${what}: konsol hatası`).toEqual([]);
        await context.close();
      }
    }
  });

  test('var olmayan bir adres: "Sayfa bulunamadı" sayfası ana sayfaya götürür', async ({ page, baseURL }) => {
    const res = await page.goto('./boyle-bir-sayfa-yok');
    expect(res.status()).toBe(404);
    await expect(page.locator('h1').first()).toHaveText('Sayfa bulunamadı');
    await page.getByRole('link', { name: 'Ana sayfaya git' }).click();
    await expectScreen(page, 'home');
    expect(new URL(page.url()).pathname).toBe(new URL(baseURL).pathname);
  });
});
