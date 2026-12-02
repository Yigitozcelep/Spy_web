// Kelime listesi sürümü, oyun telefonda kayıtlıyken değişirse (uygulama güncellendi): oyun sürdürülemez ama
// kimse çıkmaza girmez — kurucu oyunu bitirip skoru görebilir, oyuncu oyundan çıkabilir.
// "Güncelleme" depodaki oyunun wordsVersion alanı değiştirilerek benzetilir (uygulama dosyalarına dokunulmaz).

import { test, expect } from '@playwright/test';
import { computeScores } from '../../app/js/core/game.js';
import { WORDS_VERSION } from '../../app/js/core/wordlist.js';
import {
  NAMES5, STORAGE_KEY, trackErrors, craftGame, createGame, expectScreen, readGame, readState, endRound, readScoreRows,
  expectedScoreRows, expectNoSecret, peekRole,
} from '../helpers/e2e.mjs';

/** Depodaki oyunu "eski kelime listesiyle kurulmuş" yapar. */
async function makeStored(page) {
  const stale = await page.evaluate((key) => {
    const state = JSON.parse(localStorage.getItem(key));
    state.game.config.wordsVersion = (state.game.config.wordsVersion ^ 0x00ff00ff) >>> 0;
    localStorage.setItem(key, JSON.stringify(state));
    return state.game.config.wordsVersion;
  }, STORAGE_KEY);
  expect(stale).not.toBe(WORDS_VERSION);
  return stale;
}

test.describe('kayıtlı oyunun kelime listesi sürümü uyuşmuyor', () => {
  test('kurucu: oyun ekranı açılmaz, "Uygulamayı güncelle" çıkar; oyunu bitirip skoru görebilir', async ({ page }) => {
    const errors = trackErrors(page);
    await createGame(page, { names: NAMES5, me: 0, spyMode: 2 });
    await page.getByTestId('dist-start').click();
    await endRound(page, 'W');
    await endRound(page, 'L');
    await endRound(page, 'W');
    const before = await readGame(page);
    const results = { 0: 'W', 1: 'L', 2: 'W' };
    expect(before.results).toEqual(results);
    // Skor, eski listeyle kurulan oyunun KENDİ configinden hesaplanır (casuslar kelime listesine bağlı değildir).
    const expected = expectedScoreRows(computeScores(before.config, results));

    await makeStored(page);

    // Yenileme: oyun ekranına dönülmez (roller yanlış kelimeyle gösterilmesin); uyarı çıkar.
    await page.reload();
    await expectScreen(page, 'home');
    const dialog = page.getByTestId('dialog-update-required');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/güncellendi|güncelle/i);
    await expect(page.getByTestId('role-card')).toHaveCount(0);
    await expect(page.getByTestId('update-required-finish')).toBeVisible();
    await expect(page.getByTestId('update-required-leave')).toHaveCount(0);

    // Kapatılırsa oyun durur ama oynanamaz: "Oyuna devam et" yine uyarıyı açar.
    await page.getByTestId('update-required-close').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('home-continue')).toBeVisible();
    await page.getByTestId('home-continue').click();
    await expect(dialog).toBeVisible();
    await expectScreen(page, 'home');
    await expect(page.getByTestId('role-card')).toHaveCount(0);
    await expect(page.getByTestId('scores-table')).toHaveCount(0);
    expect((await readGame(page)).results).toEqual(results);

    // "Oyunu bitir ve skoru göster": girilen sonuçlar kaybolmaz.
    await page.getByTestId('update-required-finish').click();
    await expectScreen(page, 'scores');
    expect(await readScoreRows(page)).toEqual(expected);
    expect(await readGame(page)).toBeNull();
    await page.getByTestId('scores-home').click();
    await expect(page.getByTestId('home-continue')).toHaveCount(0);
    await expect(page.getByTestId('dialog-update-required')).toHaveCount(0);
    await page.getByTestId('home-last-result').click();
    expect(await readScoreRows(page)).toEqual(expected);

    // Sonra normal biçimde yeni oyun kurulabilir (güncel sürümle).
    await page.getByTestId('scores-home').click();
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1, navigate: false });
    expect((await readGame(page)).config.wordsVersion).toBe(WORDS_VERSION);
    expect(errors).toEqual([]);
  });

  test('oyuncu: uyarı "Oyundan çık" sunar; çıkınca telefon temizlenir; kapatırsa oyun ekranı yine açılmaz', async ({ page, baseURL }) => {
    const errors = trackErrors(page);
    const game = await craftGame(baseURL, { spyMode: 1 });
    await page.goto(game.links[2]);
    await expectScreen(page, 'game');
    await page.getByTestId('game-next').click();
    const role = await peekRole(page);
    await makeStored(page);

    // Taze açılış
    const tab = await page.context().newPage();
    await tab.goto('./');
    await expectScreen(tab, 'home');
    const dialog = tab.getByTestId('dialog-update-required');
    await expect(dialog).toBeVisible();
    await expect(tab.getByTestId('update-required-leave')).toBeVisible();
    await expect(tab.getByTestId('update-required-finish'), 'oyuncu oyunu bitiremez').toHaveCount(0);
    await tab.getByTestId('update-required-close').click();
    await tab.getByTestId('home-continue').click();
    await expect(dialog).toBeVisible();
    await expect(tab.getByTestId('role-card')).toHaveCount(0);
    // Ekranda / DOM'da eski turun kelimesi görünmez.
    await expectNoSecret(tab, role.word, 'sürümü eski oyunun kelimesi', { names: game.config.names });

    await tab.getByTestId('update-required-leave').click();
    await expect(dialog).toHaveCount(0);
    await expectScreen(tab, 'home');
    await expect(tab.getByTestId('toast')).toHaveText('Oyundan çıkıldı');
    await expect(tab.getByTestId('home-continue')).toHaveCount(0);
    expect(await readGame(tab)).toBeNull();
    expect((await readState(tab)).lastResult ?? null).toBeNull();
    await expect(tab.getByTestId('scores-table')).toHaveCount(0);

    // Eski sekme de oyun ekranında kalmaz.
    await expectScreen(page, 'home');
    await expect(page.getByTestId('role-card')).toHaveCount(0);
    // Güncel sürümle hazırlanan yeni link normal açılır.
    const fresh = await craftGame(baseURL);
    await tab.goto(fresh.links[0]);
    await expectScreen(tab, 'game');
    await expect(tab.getByTestId('game-me')).toHaveText('Bu telefon: Çağrı');
    expect(errors).toEqual([]);
  });

  test('tek telefon oyunu: kurucu gibi bitirilip skor görülebilir', async ({ page }) => {
    await createGame(page, { mode: 'single', names: ['Zeynep', 'Ömer', 'Şule'], spyMode: 1 });
    const before = await readGame(page);
    for (let i = 0; i < 3; i++) {
      await page.locator(`[data-testid="pass-player"][data-index="${i}"]`).click();
      await page.getByTestId('pass-hide').click();
    }
    await endRound(page, 'W', { screen: 'pass' });
    await makeStored(page);
    await page.reload();
    await expectScreen(page, 'home');
    await expect(page.getByTestId('dialog-update-required')).toBeVisible();
    await expect(page.getByTestId('pass-player')).toHaveCount(0);
    await page.getByTestId('update-required-finish').click();
    await expectScreen(page, 'scores');
    expect(await readScoreRows(page)).toEqual(expectedScoreRows(computeScores(before.config, { 0: 'W' })));
  });
});
