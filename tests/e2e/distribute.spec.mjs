// Dağıtım ekranı: QR tam ekran açılır ve gerçek ekran piksellerinden jsQR ile okununca o oyuncunun linkini verir;
// "Okuttu" işaretler, tekrar göstermek onay ister; "Link gönder" navigator.share ile (yoksa panoyla) gönderir.

import { test, expect } from '@playwright/test';
import { scanRgba } from '../helpers/qr-raster.mjs';
import { decodePng } from '../helpers/png.mjs';
import { encodeQr } from '../../app/js/core/qr.js';
import {
  NAMES5, SHARE_TEXT, trackErrors, createGame, decodeLink, expectScreen, readGame, expectNoHorizontalScroll,
} from '../helpers/e2e.mjs';

const card = (page, i) => page.locator(`[data-testid="dist-card"][data-index="${i}"]`);
const status = (page, i) => card(page, i).getByTestId('dist-status');

/** navigator.share'i taklit eder; çağrılar window.__shares içinde birikir. mode: 'ok' | 'abort' | 'fail' */
async function mockShare(page, mode = 'ok') {
  await page.addInitScript((m) => {
    window.__shares = [];
    const share = async (data) => {
      window.__shares.push(data);
      if (m === 'abort') throw new DOMException('Paylaşım iptal edildi', 'AbortError');
      if (m === 'fail') throw new DOMException('İzin yok', 'NotAllowedError');
    };
    Object.defineProperty(Navigator.prototype, 'share', { configurable: true, writable: true, value: share });
    Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, writable: true, value: () => true });
  }, mode);
}

/** navigator.share yok; pano taklidi. */
async function mockClipboardOnly(page) {
  await page.addInitScript(() => {
    window.__clips = [];
    try { delete Navigator.prototype.share; } catch { /* yoksay */ }
    try { delete Navigator.prototype.canShare; } catch { /* yoksay */ }
    Object.defineProperty(Navigator.prototype, 'share', { configurable: true, writable: true, value: undefined });
    Object.defineProperty(Navigator.prototype, 'clipboard', {
      configurable: true,
      get: () => ({ writeText: async (t) => { window.__clips.push(t); }, readText: async () => window.__clips[window.__clips.length - 1] ?? '' }),
    });
  });
}

test.describe('dağıtım: QR', () => {
  test('her oyuncunun QR ı ekrandan okununca o oyuncunun linkini verir; link doğru oyuncuya ait', async ({ page }) => {
    const errors = trackErrors(page);
    await createGame(page, { names: NAMES5, me: 0, spyMode: 2 });
    const config = (await readGame(page)).config;
    // Kurucu hariç her oyuncu için bir kart; kurucunun kartı yok.
    await expect(page.getByTestId('dist-card')).toHaveCount(4);
    await expect(card(page, 0)).toHaveCount(0);
    expect(await page.getByTestId('dist-card').evaluateAll((els) => els.map((el) => [Number(el.dataset.index), el.dataset.name]))).toEqual([
      [1, 'Işıl'], [2, 'Gülşen'], [3, 'İsmail'], [4, 'Ahmet'],
    ]);

    const links = new Set();
    for (const i of [1, 2, 3, 4]) {
      await expect(status(page, i)).toHaveAttribute('data-scanned', 'false');
      await card(page, i).getByTestId('dist-qr').click();
      const overlay = page.getByTestId('qr-overlay');
      await expect(overlay).toBeVisible();
      await expect(overlay).toContainText(NAMES5[i]);
      const image = page.getByTestId('qr-image');
      const link = await image.getAttribute('data-link');
      links.add(link);

      // Tam ekran: katman görünümün tamamını kaplar ve QR ekrana sığar.
      const viewport = page.viewportSize();
      const obox = await overlay.boundingBox();
      expect(obox.width).toBeGreaterThanOrEqual(viewport.width - 1);
      expect(obox.height).toBeGreaterThanOrEqual(viewport.height - 1);
      const ibox = await image.boundingBox();
      expect(ibox.x).toBeGreaterThanOrEqual(0);
      expect(ibox.x + ibox.width).toBeLessThanOrEqual(viewport.width + 0.5);
      expect(ibox.width, 'QR okunacak kadar büyük').toBeGreaterThanOrEqual(240);
      expect(Math.abs(ibox.width - ibox.height), 'QR kare').toBeLessThanOrEqual(2);
      await expectNoHorizontalScroll(page, 'QR katmanı');

      // "Kamera": katmanın gerçek ekran görüntüsü → jsQR
      // Açılış geçişi (0,15 sn solma) bitmiş haliyle: kamera sabit görüntüyü okur.
      const png = decodePng(await overlay.screenshot({ animations: 'disabled' }));
      const scanned = scanRgba(png.data, png.width, png.height);
      expect(scanned, `${NAMES5[i]}: ekrandaki QR okununca`).toBe(link);

      // Link gerçekten bu oyuncuya ve bu oyuna ait; sürüm ≤ 12.
      const decoded = await decodeLink(scanned);
      expect(decoded.me).toBe(i);
      expect(decoded.config).toEqual(config);
      expect(new URL(link).hash.startsWith('#j=')).toBe(true);
      expect(link.startsWith(new URL('index.html', page.url()).href + '#j=')).toBe(true);
      expect(encodeQr(link).version).toBeLessThanOrEqual(12);

      await page.getByTestId('qr-done').click();
      await expect(overlay).toHaveCount(0);
      await expect(status(page, i)).toHaveAttribute('data-scanned', 'true');
      await expect(status(page, i)).toContainText('Okutuldu');
    }
    expect(links.size, 'her oyuncunun linki farklı').toBe(4);
    expect(errors).toEqual([]);
  });

  test('"Okuttu" işaretler; tekrar göstermek onay ister ("Sadece … baksın"); "Okutmadan kapat" işaretlemez', async ({ page }) => {
    await createGame(page, { names: NAMES5, me: 2, spyMode: 1 });
    const overlay = page.getByTestId('qr-overlay');

    // Okutmadan kapat: işaret yok, tekrar açmak onay istemez.
    await card(page, 4).getByTestId('dist-qr').click();
    await expect(overlay).toBeVisible();
    await page.getByRole('button', { name: 'Okutmadan kapat' }).click();
    await expect(overlay).toHaveCount(0);
    await expect(status(page, 4)).toHaveAttribute('data-scanned', 'false');
    await card(page, 4).getByTestId('dist-qr').click();
    await expect(page.getByTestId('qr-confirm-yes')).toHaveCount(0);
    await expect(overlay).toBeVisible();
    const firstLink = await page.getByTestId('qr-image').getAttribute('data-link');

    // Okuttu → kapanır + işaret
    await page.getByTestId('qr-done').click();
    await expect(overlay).toHaveCount(0);
    await expect(status(page, 4)).toHaveAttribute('data-scanned', 'true');
    await expect(status(page, 4)).toHaveAttribute('data-sent', 'false');
    // Diğer kartlar etkilenmez.
    for (const i of [0, 1, 3]) await expect(status(page, i)).toHaveAttribute('data-scanned', 'false');

    // Tekrar göster → onay; Vazgeç → QR açılmaz
    await card(page, 4).getByTestId('dist-qr').click();
    await expect(page.getByTestId('qr-confirm-yes')).toBeVisible();
    await expect(page.getByTestId('qr-confirm-no')).toBeVisible();
    await expect(page.locator('#overlay-root')).toContainText('Sadece Ahmet baksın');
    await expect(overlay).toHaveCount(0);
    await page.getByTestId('qr-confirm-no').click();
    await expect(overlay).toHaveCount(0);
    await expect(page.getByTestId('qr-confirm-yes')).toHaveCount(0);

    // Onayla → aynı QR tekrar açılır
    await card(page, 4).getByTestId('dist-qr').click();
    await page.getByTestId('qr-confirm-yes').click();
    await expect(overlay).toBeVisible();
    expect(await page.getByTestId('qr-image').getAttribute('data-link')).toBe(firstLink);
    await page.getByRole('button', { name: 'Okutmadan kapat' }).click();
    await expect(status(page, 4)).toHaveAttribute('data-scanned', 'true');

    // İşaretler kalıcı: yenile → devam et → dağıtım ekranı (oyun henüz başlamadı)
    await page.reload();
    await page.getByTestId('home-continue').click();
    await expectScreen(page, 'distribute');
    await expect(status(page, 4)).toHaveAttribute('data-scanned', 'true');
    await expect(status(page, 0)).toHaveAttribute('data-scanned', 'false');
    expect((await readGame(page)).dist['4']).toEqual({ sent: false, scanned: true });

    // Geri tuşu açık QR'ı kapatır (ekranda unutulmaz).
    await card(page, 0).getByTestId('dist-qr').click();
    await expect(overlay).toBeVisible();
    await page.goBack();
    await expect(overlay).toHaveCount(0);
  });

  test('oyun başladıktan sonra menüden "Linkleri tekrar göster": aynı linkler, "Oyuna dön"', async ({ page }) => {
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1 });
    await card(page, 1).getByTestId('dist-qr').click();
    const link = await page.getByTestId('qr-image').getAttribute('data-link');
    await page.getByTestId('qr-done').click();
    await expect(page.getByTestId('dist-start')).toHaveText('Oyuna başla');
    await page.getByTestId('dist-start').click();
    await expectScreen(page, 'game');
    await page.getByTestId('game-next').click();

    await page.getByTestId('game-menu').click();
    await page.getByTestId('game-show-links').click();
    await expectScreen(page, 'distribute');
    await expect(status(page, 1)).toHaveAttribute('data-scanned', 'true');
    await card(page, 1).getByTestId('dist-qr').click();
    await page.getByTestId('qr-confirm-yes').click();
    expect(await page.getByTestId('qr-image').getAttribute('data-link'), 'link oyun boyunca aynı kalır').toBe(link);
    await page.getByRole('button', { name: 'Okutmadan kapat' }).click();
    await expect(page.getByTestId('dist-start')).toHaveText('Oyuna dön');
    await page.getByTestId('dist-start').click();
    await expectScreen(page, 'game');
    await expect(page.getByTestId('game-round')).toHaveText('2');
    // Oyuncu telefonunun menüsünde bu seçenek yoktur (aşağıda links.spec oyuncu ekranını ayrıca sınar).
  });
});

test.describe('dağıtım: link gönder', () => {
  test('navigator.share: tek metin (mesaj + alt satırda link), ayrı url alanı yok; kart "Gönderildi" olur', async ({ page }) => {
    await mockShare(page, 'ok');
    const errors = trackErrors(page);
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1 });
    await card(page, 3).getByTestId('dist-qr').click();
    const link = await page.getByTestId('qr-image').getAttribute('data-link');
    await page.getByRole('button', { name: 'Okutmadan kapat' }).click();

    await card(page, 3).getByTestId('dist-share').click();
    await expect(status(page, 3)).toHaveAttribute('data-sent', 'true');
    await expect(status(page, 3)).toContainText('Gönderildi');
    const shares = await page.evaluate(() => window.__shares);
    expect(shares).toHaveLength(1);
    expect(shares[0]).toEqual({ text: `${SHARE_TEXT}\n${link}` });
    expect(Object.keys(shares[0])).toEqual(['text']);
    expect(shares[0].text.startsWith('Bu link sadece sana özel, kimseyle paylaşma.')).toBe(true);
    // Paylaşılan metinden çıkan link doğru oyuncuya ait.
    expect((await decodeLink(shares[0].text)).me).toBe(3);
    for (const i of [1, 2, 4]) await expect(status(page, i)).toHaveAttribute('data-sent', 'false');
    await expect(status(page, 3)).toHaveAttribute('data-scanned', 'false');
    expect((await readGame(page)).dist['3']).toEqual({ sent: true, scanned: false });
    // Başka oyuncuya gönderilen link farklıdır.
    await card(page, 1).getByTestId('dist-share').click();
    await expect(status(page, 1)).toHaveAttribute('data-sent', 'true');
    const second = (await page.evaluate(() => window.__shares))[1];
    expect(second.text).not.toBe(shares[0].text);
    expect((await decodeLink(second.text)).me).toBe(1);
    expect(errors).toEqual([]);
  });

  test('paylaşım iptal edilirse kart işaretlenmez ve hata çıkmaz', async ({ page }) => {
    await mockShare(page, 'abort');
    const errors = trackErrors(page);
    await createGame(page, { names: NAMES5, me: 0 });
    await card(page, 2).getByTestId('dist-share').click();
    await expect.poll(() => page.evaluate(() => window.__shares.length)).toBe(1);
    await expect(status(page, 2)).toHaveAttribute('data-sent', 'false');
    await expect(page.getByTestId('toast')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('paylaşım yoksa link panoya kopyalanır ("Link kopyalandı")', async ({ page }) => {
    await mockClipboardOnly(page);
    const errors = trackErrors(page);
    await createGame(page, { names: NAMES5, me: 4 });
    expect(await page.evaluate(() => typeof navigator.share)).toBe('undefined');
    await card(page, 0).getByTestId('dist-share').click();
    await expect(page.getByTestId('toast')).toHaveText('Link kopyalandı');
    await expect(status(page, 0)).toHaveAttribute('data-sent', 'true');
    const clips = await page.evaluate(() => window.__clips);
    expect(clips).toHaveLength(1);
    expect(clips[0].startsWith(`${SHARE_TEXT}\n`)).toBe(true);
    const decoded = await decodeLink(clips[0]);
    expect(decoded.me).toBe(0);
    expect(decoded.config.names).toEqual(NAMES5);
    expect(errors).toEqual([]);
  });

  test('paylaşım hata verirse panoya düşer', async ({ page }) => {
    await page.addInitScript(() => {
      window.__clips = [];
      Object.defineProperty(Navigator.prototype, 'share', {
        configurable: true, writable: true,
        value: async () => { throw new DOMException('İzin yok', 'NotAllowedError'); },
      });
      Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, writable: true, value: () => true });
      Object.defineProperty(Navigator.prototype, 'clipboard', {
        configurable: true,
        get: () => ({ writeText: async (t) => { window.__clips.push(t); } }),
      });
    });
    await createGame(page, { names: NAMES5, me: 0 });
    await card(page, 1).getByTestId('dist-share').click();
    await expect(page.getByTestId('toast')).toHaveText('Link kopyalandı');
    await expect(status(page, 1)).toHaveAttribute('data-sent', 'true');
    expect((await decodeLink((await page.evaluate(() => window.__clips))[0])).me).toBe(1);
  });
});
