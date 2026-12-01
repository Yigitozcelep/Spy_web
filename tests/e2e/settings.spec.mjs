// Ayarlar ve ana ekran: "Desteyi sıfırla", "Oyundan çık", sürüm bilgisi, deste hafızası (yeni oyun kalınan yerden),
// "Nasıl oynanır", iPhone'da ana ekrana ekleme rehberi / Android'de yükleme düğmesi.

import { test, expect } from '@playwright/test';
import { WORD_COUNT, wordsVersionHex } from '../../app/js/core/wordlist.js';
import { computeRound } from '../../app/js/core/game.js';
import {
  NAMES5, trackErrors, createGame, craftGame, expectScreen, readGame, readState, endRound, finishGame, screenOf, visibleText,
} from '../helpers/e2e.mjs';

test.describe('ayarlar', () => {
  test('sürüm bilgisi, deste durumu; deste oyunlar arasında kalınan yerden devam eder; "Desteyi sıfırla"', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('./');
    await page.getByTestId('home-settings').click();
    await expectScreen(page, 'settings');
    const settings = screenOf(page, 'settings');
    await expect(settings).toContainText(`0 / ${WORD_COUNT} kelime kullanıldı`);
    await expect(settings).toContainText(wordsVersionHex());
    await expect(settings).toContainText(`Kelime sayısı: ${WORD_COUNT}`);
    await expect(page.getByTestId('settings-leave-game')).toBeDisabled();
    await page.goBack();

    // 1. oyun: 3 tur oynanır (3. turun sonucu girilir → 4. tur açılır = 4 kelime kullanıldı)
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1, navigate: false });
    const first = (await readGame(page)).config;
    expect(first.deckStart).toBe(0);
    await page.getByTestId('dist-start').click();
    await endRound(page, 'W');
    await endRound(page, 'L');
    await endRound(page, 'P');
    await finishGame(page);
    await page.getByTestId('scores-home').click();
    await page.getByTestId('home-settings').click();
    await expect(settings).toContainText(`4 / ${WORD_COUNT} kelime kullanıldı`);
    await page.goBack();

    // 2. oyun kalınan yerden başlar: ilk kelimesi 1. oyunda hiç çıkmamış sıradaki kelimedir.
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1, navigate: false });
    const second = (await readGame(page)).config;
    expect(second.deckSeed).toEqual(first.deckSeed);
    expect(second.deckStart).toBe(4);
    const usedBefore = [0, 1, 2, 3].map((r) => computeRound(first, r).word);
    expect(usedBefore).not.toContain(computeRound(second, 0).word);
    expect(computeRound(second, 0).word).toBe(computeRound(first, 4).word);
    await page.getByTestId('dist-start').click();
    await finishGame(page); // 1 tur açıldı → 5 kelime
    await page.getByTestId('scores-home').click();

    // Desteyi sıfırla: önce onay; Vazgeç değiştirmez.
    await page.getByTestId('home-settings').click();
    await expect(settings).toContainText(`5 / ${WORD_COUNT} kelime kullanıldı`);
    await page.getByTestId('settings-reset-deck').click();
    await page.getByTestId('confirm-no').click();
    await expect(settings).toContainText(`5 / ${WORD_COUNT} kelime kullanıldı`);
    await page.getByTestId('settings-reset-deck').click();
    await page.getByTestId('confirm-yes').click();
    await expect(settings).toContainText(`0 / ${WORD_COUNT} kelime kullanıldı`);
    await expect(page.getByTestId('toast')).toHaveText('Deste sıfırlandı');
    await page.reload();
    await page.getByTestId('home-settings').click();
    await expect(settings).toContainText(`0 / ${WORD_COUNT} kelime kullanıldı`);
    await page.goBack();
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1, navigate: false });
    const third = (await readGame(page)).config;
    expect(third.deckStart).toBe(0);
    expect(third.deckSeed).not.toEqual(first.deckSeed);
    expect(errors).toEqual([]);
  });

  test('"Oyundan çık" (oyuncu): onay ister; çıkınca oyun silinir ama telefon kilidi kalır — başka oyuncunun linki yine açılmaz, kendi linki açılır', async ({ page, baseURL }) => {
    const game = await craftGame(baseURL);
    await page.goto(game.links[1]);
    await expectScreen(page, 'game');
    await page.getByTestId('game-next').click();
    await page.getByTestId('game-menu').click();
    await page.getByRole('menuitem', { name: 'Ayarlar' }).click();
    await expectScreen(page, 'settings');
    await expect(screenOf(page, 'settings')).toContainText('Bu telefon: Işıl');
    await page.getByTestId('settings-leave-game').click();
    await page.getByTestId('confirm-no').click();
    expect((await readGame(page)).me).toBe(1);
    await page.getByTestId('settings-leave-game').click();
    await page.getByTestId('confirm-yes').click();
    await expectScreen(page, 'home');
    await expect(page.getByTestId('home-continue')).toHaveCount(0);
    await expect(page.getByTestId('home-last-result')).toHaveCount(0);
    expect(await readGame(page)).toBeNull();
    expect((await readState(page)).lastResult ?? null).toBeNull();

    // Oyundan çıkıp başka oyuncunun linkini açarak onun rolüne bakmak mümkün değil: kilit kalıcıdır.
    for (const other of [3, 0]) {
      await page.goto(game.links[other]);
      const dialog = page.getByTestId('dialog-locked');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('Işıl');
      await expect(dialog).toContainText(NAMES5[other]);
      await page.getByTestId('locked-ok').click();
      await expect(dialog).toHaveCount(0);
      expect(await readGame(page), 'reddedilen link oyunu yüklemez').toBeNull();
      await expect(page.getByTestId('role-card')).toHaveCount(0);
    }
    // "Linki yapıştır" ile de aşılamaz.
    await page.goto('./');
    await page.getByTestId('home-paste').click();
    await page.getByTestId('paste-input').fill(game.links[4]);
    await page.getByTestId('paste-submit').click();
    await expect(page.getByTestId('dialog-locked')).toBeVisible();
    await page.getByTestId('locked-ok').click();
    expect(await readGame(page)).toBeNull();

    // Kendi linki: yeniden katılır.
    await page.goto(game.links[1]);
    await expectScreen(page, 'game');
    await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Işıl');
    await expect(page.getByTestId('game-round')).toHaveText('1');
  });

  test('"Oyundan çık" (kurucu): skor tablosu oluşmaz; deste ilerler', async ({ page }) => {
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1 });
    await page.getByTestId('dist-start').click();
    await endRound(page, 'W');
    await endRound(page, 'W');
    await page.getByTestId('game-menu').click();
    await page.getByRole('menuitem', { name: 'Ayarlar' }).click();
    await expect(screenOf(page, 'settings')).toContainText('Çağrı (kurucu)');
    await page.getByTestId('settings-leave-game').click();
    await page.getByTestId('confirm-yes').click();
    await expectScreen(page, 'home');
    await expect(page.getByTestId('home-continue')).toHaveCount(0);
    await expect(page.getByTestId('home-last-result'), 'çıkılan oyunun skoru kaydedilmez').toHaveCount(0);
    await expect(page.getByTestId('scores-table')).toHaveCount(0);
    await page.getByTestId('home-settings').click();
    await expect(screenOf(page, 'settings')).toContainText(`3 / ${WORD_COUNT} kelime kullanıldı`);
  });

  test('ana ekrandan yeni oyun: süren oyun varken onay ister; Vazgeç oyunu korur', async ({ page }) => {
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1 });
    await page.getByTestId('dist-start').click();
    await endRound(page, 'W');
    const before = await readGame(page);
    await page.getByTestId('game-menu').click();
    await page.getByRole('menuitem', { name: 'Ana ekran' }).click();
    for (const id of ['home-multi', 'home-single']) {
      await page.getByTestId(id).click();
      await expect(page.getByTestId('dialog-new-game')).toBeVisible();
      await page.getByTestId('new-game-no').click();
      await expectScreen(page, 'home');
      expect(await readGame(page)).toEqual(before);
    }
    // Onaylanırsa kurulum açılır; oyun ancak yeni oyun KURULUNCA değişir (kurulumdan geri dönülürse eski oyun durur).
    await page.getByTestId('home-single').click();
    await page.getByTestId('new-game-yes').click();
    await expectScreen(page, 'setup');
    expect(await readGame(page)).toEqual(before);
    await page.goBack();
    await expect(page.getByTestId('home-continue')).toBeVisible();
    await page.getByTestId('home-continue').click();
    await expect(page.getByTestId('game-round')).toHaveText('2');
  });
});

test.describe('ana ekran', () => {
  test('dört ana seçenek; "Nasıl oynanır" açılır ve geri döner; boş telefonda devam / son sonuç yok', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('./');
    await expectScreen(page, 'home');
    await expect(page.getByTestId('home-multi')).toContainText('Herkes kendi telefonunda');
    await expect(page.getByTestId('home-single')).toContainText('Tek telefon');
    await expect(page.getByTestId('home-paste')).toContainText('Linki yapıştır');
    await expect(page.getByTestId('home-howto')).toContainText('Nasıl oynanır');
    await expect(page.getByTestId('home-continue')).toHaveCount(0);
    await expect(page.getByTestId('home-last-result')).toHaveCount(0);
    await expect(page).toHaveTitle('Spy');
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('tr');

    await page.getByTestId('home-howto').click();
    await expectScreen(page, 'howto');
    const text = await screenOf(page, 'howto').textContent();
    for (const phrase of ['basılı tut', 'Casus kazandı', 'Tek telefon', 'Random']) expect(text).toContain(phrase);
    // CSS ile büyütülen başlıklar Türkçe kurallarıyla büyür (<html lang="tr">): "Bir tur" → "BİR TUR", "BIR TUR" değil.
    const shown = await visibleText(page);
    expect(shown).toContain('BİR TUR');
    expect(shown).not.toContain('BIR TUR');
    await page.getByRole('button', { name: 'Geri' }).click();
    await expectScreen(page, 'home');
    // Tarayıcının geri tuşu da ekranlar arasında çalışır.
    await page.getByTestId('home-paste').click();
    await expectScreen(page, 'paste');
    await page.goBack();
    await expectScreen(page, 'home');
    expect(errors).toEqual([]);
  });

  test('yükleme: iPhone Safari de "Ana Ekrana Ekle" rehberi, Android de beforeinstallprompt ile "Uygulamayı yükle"', async ({ page, browserName }) => {
    await page.addInitScript(() => {
      window.__prompted = 0;
    });
    await page.goto('./');
    await expectScreen(page, 'home');
    const ios = await page.evaluate(() => /iPhone|iPad/.test(navigator.userAgent));
    if (ios) {
      // iPhone profili: rehber görünür, yükleme düğmesi görünmez.
      await expect(page.getByTestId('ios-install-guide')).toBeVisible();
      await expect(page.getByTestId('ios-install-guide')).toContainText('Ana Ekrana Ekle');
      await expect(page.getByTestId('install-button')).toBeHidden();
    } else {
      await expect(page.getByTestId('ios-install-guide')).toHaveCount(0);
      // beforeinstallprompt gelene kadar düğme gizli.
      await expect(page.getByTestId('install-button')).toBeHidden();
      await page.evaluate(() => {
        const ev = new Event('beforeinstallprompt', { cancelable: true });
        ev.prompt = async () => { window.__prompted += 1; };
        ev.userChoice = Promise.resolve({ outcome: 'dismissed' });
        window.dispatchEvent(ev);
        window.__defaultPrevented = ev.defaultPrevented;
      });
      await expect(page.getByTestId('install-button')).toBeVisible();
      await expect(page.getByTestId('install-button')).toContainText('Uygulamayı yükle');
      expect(await page.evaluate(() => window.__defaultPrevented)).toBe(true);
      await page.getByTestId('install-button').click();
      await expect.poll(() => page.evaluate(() => window.__prompted)).toBe(1);
      // İstem bir kez kullanılır: düğme yeniden gizlenir.
      await expect(page.getByTestId('install-button')).toBeHidden();
    }
    expect(browserName).toBeTruthy();
  });

  test('uygulama ana ekrandan (standalone) açılmışsa iPhone rehberi çıkmaz', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'standalone', { configurable: true, get: () => true });
      const original = window.matchMedia.bind(window);
      window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : original(q));
    });
    await page.goto('./');
    await expectScreen(page, 'home');
    await expect(page.getByTestId('ios-install-guide')).toHaveCount(0);
  });
});
