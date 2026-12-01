// Kurulum ekranı: 3–12 oyuncu, "Ben hangisiyim?", casus sayısı seçenekleri, hata mesajları, son kullanılan isimler.

import { test, expect } from '@playwright/test';
import { NAMES5, trackErrors, expectScreen, fillSetup, createGame, readGame, finishGame } from '../helpers/e2e.mjs';

test.describe('kurulum', () => {
  test('3 satırla başlar; 12 oyuncuya kadar eklenir, 3 ün altına inilmez; casus seçenekleri 1..n-1 + Random', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('./');
    await page.getByTestId('home-multi').click();
    await expectScreen(page, 'setup');
    const inputs = page.getByTestId('setup-name-input');
    await expect(inputs).toHaveCount(3);
    for (const btn of await page.getByTestId('setup-remove-player').all()) await expect(btn).toBeDisabled();
    await expect(page.getByTestId('setup-spy-mode')).toHaveCount(3); // Random, 1, 2
    await expect(page.locator('[data-testid="setup-spy-mode"][data-value="0"]')).toHaveText('Random');
    // Varsayılanlar: 1 casus, kategori açık.
    await expect(page.locator('[data-testid="setup-spy-mode"][data-value="1"]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('setup-show-category')).toBeChecked();

    for (let n = 4; n <= 12; n++) {
      await page.getByTestId('setup-add-player').click();
      await expect(inputs).toHaveCount(n);
      await expect(page.getByTestId('setup-me')).toHaveCount(n);
      await expect(page.getByTestId('setup-spy-mode')).toHaveCount(n); // 0..n-1
    }
    await expect(page.getByTestId('setup-add-player')).toBeDisabled();
    const values = await page.getByTestId('setup-spy-mode').evaluateAll((els) => els.map((el) => el.dataset.value));
    expect(values).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11']);

    // En yüksek casus sayısı seçiliyken oyuncu silinirse seçim geçerli aralığa iner.
    await page.locator('[data-testid="setup-spy-mode"][data-value="11"]').click();
    await page.getByTestId('setup-remove-player').last().click();
    await expect(inputs).toHaveCount(11);
    await expect(page.getByTestId('setup-spy-mode')).toHaveCount(11);
    await expect(page.locator('[data-testid="setup-spy-mode"][aria-checked="true"]')).toHaveAttribute('data-value', '10');
    expect(errors).toEqual([]);
  });

  test('isim alanı: en çok 12 karakter, emoji yazılamaz, Türkçe harfler korunur', async ({ page }) => {
    await page.goto('./');
    await page.getByTestId('home-multi').click();
    const inputs = page.getByTestId('setup-name-input');
    await expect(inputs.first()).toHaveAttribute('maxlength', '12');
    await inputs.nth(0).fill('Çağrı😀');
    await expect(inputs.nth(0)).toHaveValue('Çağrı');
    await inputs.nth(1).pressSequentially('Abdurrahmangazi');
    await expect(inputs.nth(1)).toHaveValue('Abdurrahmang');
    await inputs.nth(2).fill('  Işıl   Su ');
    await inputs.nth(2).blur();
    await expect(inputs.nth(2)).toHaveValue('Işıl Su');
    // "Ben hangisiyim?" seçenekleri yazılan isimleri gösterir.
    await expect(page.getByTestId('setup-me')).toHaveText(['Çağrı', 'Abdurrahmang', 'Işıl Su']);
    // Yazı boyutu en az 16px (iOS odaklanınca yakınlaştırmasın).
    const fontSize = await inputs.nth(0).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(fontSize).toBeGreaterThanOrEqual(16);
  });

  test('geçersiz kurulum: boş isim / aynı isim hata gösterir ve oyun kurulmaz', async ({ page }) => {
    await page.goto('./');
    await page.getByTestId('home-multi').click();
    const inputs = page.getByTestId('setup-name-input');
    const error = page.getByTestId('setup-error');
    await expect(error).toBeHidden();

    await inputs.nth(0).fill('Ali');
    await inputs.nth(1).fill('Veli');
    await page.getByTestId('setup-submit').click();
    await expect(error).toBeVisible();
    await expect(error).not.toBeEmpty();
    await expectScreen(page, 'setup');
    expect(await readGame(page)).toBeNull();

    // Türkçe büyük/küçük harf farkıyla aynı isim
    await inputs.nth(2).fill('ALİ');
    await page.getByTestId('setup-submit').click();
    await expect(error).toBeVisible();
    await expect(error).toContainText(/ALİ|aynı|farklı/i);
    await expectScreen(page, 'setup');
    expect(await readGame(page)).toBeNull();

    await inputs.nth(2).fill('Işıl');
    await page.getByTestId('setup-submit').click();
    await expectScreen(page, 'distribute');
    const game = await readGame(page);
    expect(game.config.names).toEqual(['Ali', 'Veli', 'Işıl']);
    expect(game.role).toBe('host');
    expect(game.me).toBe(0);
  });

  test('isim yazdıktan hemen sonra "Ben hangisiyim?" seçimine TEK tıklama yeter (odak hâlâ isim alanındayken)', async ({ page }) => {
    await page.goto('./');
    await page.getByTestId('home-multi').click();
    const inputs = page.getByTestId('setup-name-input');
    await inputs.nth(0).fill('Çağrı');
    await inputs.nth(1).fill('Işıl');
    await inputs.nth(2).fill('Gülşen'); // odak son isim alanında (klavye açık)
    await expect(inputs.nth(2)).toBeFocused();
    await page.locator('[data-testid="setup-me"][data-index="2"]').click(); // gerçek fare girdisi: mousedown → mouseup
    await expect(
      page.locator('[data-testid="setup-me"][data-index="2"]'),
      'isim alanı odaktayken yapılan ilk tıklama kayboluyor (blur → seçenekler yeniden çiziliyor)',
    ).toHaveAttribute('aria-checked', 'true');
  });

  test('isim yazdıktan hemen sonra "Ben hangisiyim?" seçimine TEK dokunuş yeter (dokunmatik)', async ({ page }) => {
    await page.goto('./');
    await page.getByTestId('home-multi').click();
    const inputs = page.getByTestId('setup-name-input');
    await inputs.nth(0).fill('Çağrı');
    await inputs.nth(1).fill('Işıl');
    await inputs.nth(2).tap();
    await inputs.nth(2).fill('Gülşen');
    await expect(inputs.nth(2)).toBeFocused();
    await page.locator('[data-testid="setup-me"][data-index="1"]').tap(); // gerçek dokunma girdisi
    await expect(
      page.locator('[data-testid="setup-me"][data-index="1"]'),
      'isim alanı odaktayken yapılan ilk dokunuş kayboluyor',
    ).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('setup-submit').tap();
    await expectScreen(page, 'distribute');
    expect((await readGame(page)).me).toBe(1);
  });

  test('tek telefon kurulumunda "Ben hangisiyim?" yok; son isimler ve ayarlar bir sonraki kurulumda hazır gelir', async ({ page }) => {
    await createGame(page, { mode: 'single', names: ['Zeynep', 'Ömer', 'Şule', 'Ümit'], spyMode: 2, showCategory: false });
    const game = await readGame(page);
    expect(game.mode).toBe('single');
    expect(game.me).toBeNull();
    expect(game.config.spyMode).toBe(2);
    expect(game.config.showCategory).toBe(false);
    await finishGame(page);
    await page.getByTestId('scores-home').click();
    await page.getByTestId('home-multi').click();
    await expectScreen(page, 'setup');
    await expect(page.getByTestId('setup-name-input')).toHaveCount(4);
    expect(await page.getByTestId('setup-name-input').evaluateAll((els) => els.map((el) => el.value))).toEqual(['Zeynep', 'Ömer', 'Şule', 'Ümit']);
    await expect(page.locator('[data-testid="setup-spy-mode"][data-value="2"]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('setup-show-category')).not.toBeChecked();
  });

  test('kurucu kendi ismine bağlanır: seçilen "Ben hangisiyim?" oyun ekranında "Bu telefon" olur', async ({ page }) => {
    await createGame(page, { names: NAMES5, me: 4, spyMode: 0 });
    await expect(page.getByTestId('dist-card')).toHaveCount(4);
    expect(await page.getByTestId('dist-card').evaluateAll((els) => els.map((el) => el.dataset.name))).toEqual(['Çağrı', 'Işıl', 'Gülşen', 'İsmail']);
    await page.getByTestId('dist-start').click();
    await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Ahmet');
    const game = await readGame(page);
    expect(game.me).toBe(4);
    expect(game.role).toBe('host');
  });
});
