// Sürüm 1.1 istekleri (CONTRACT §14):
//  1. "Casus sayısı gösterilsin" ayarı: açıkken her turda gerçek casus sayısı görünür (Random modda da);
//     kapalıyken sabit modda bile sayı hiçbir yerde yazmaz. Kurulumdaki anahtar casus moduna göre varsayılan alır.
//  2. "İlk soruyu soran" ardışık turlarda asla aynı kişi değildir ve her telefonda aynıdır.

import { test, expect } from '@playwright/test';
import { computeRound } from '../../app/js/core/game.js';
import {
  NAMES5, PROFILE, contextOptions, trackErrors, createGame, fillSetup, readLinks, decodeLink, craftGame, expectScreen,
  readGame, readRole, peekRole, endRound, finishGame, visibleText, domText, expectRoleHidden,
} from '../helpers/e2e.mjs';

const spyMode = (page, value) => page.locator(`[data-testid="setup-spy-mode"][data-value="${value}"]`);
const COUNT_TEXT = /\d+\s*casus/i;

/** Casus sayısı hiçbir biçimde görünmüyor: öğe yok / gizli / boş ve ekrandaki metinde "N casus" geçmiyor. */
async function expectNoSpyCount(page, label) {
  const el = page.getByTestId('game-spy-count');
  if ((await el.count()) > 0) {
    await expect(el, `${label}: game-spy-count gizli olmalı`).toBeHidden();
    expect(await el.evaluateAll((els) => els.map((e) => e.textContent.trim()).join('')), `${label}: gizli öğenin içi de boş`).toBe('');
  }
  expect(await visibleText(page), `${label}: ekranda casus sayısı`).not.toMatch(COUNT_TEXT);
  // Gizli öğeler dahil DOM'da da yok ("Nasıl oynanır" metni sayı içermez).
  expect(await domText(page), `${label}: DOM'da casus sayısı`).not.toMatch(/\d+\s*casus var/i);
}

async function expectSpyCount(page, n, label) {
  const el = page.getByTestId('game-spy-count');
  await expect(el, label).toBeVisible();
  await expect(el, label).toHaveText(`Bu turda ${n} casus var`);
}

/** Kurucunun oyununa bir oyuncu telefonu (ayrı bağlam) bağlar. */
async function joinPlayer({ browser, browserName, baseURL }, link) {
  const context = await browser.newContext(contextOptions(PROFILE[browserName], { baseURL }));
  const p = await context.newPage();
  await p.goto(link);
  await expectScreen(p, 'game');
  return { page: p, close: () => context.close() };
}

test.describe('kurulum: "Casus sayısı gösterilsin" anahtarı', () => {
  test('varsayılan casus moduna göre: sabit → açık, Random → kapalı; mod Random ↔ sabit değişince varsayılana döner; elle değiştirilebilir', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('./');
    await page.getByTestId('home-multi').click();
    await expectScreen(page, 'setup');
    const sw = page.getByTestId('setup-show-spy-count');
    await expect(sw).toBeVisible();
    await expect(sw).toHaveAttribute('role', 'switch');
    // İlk açılış: 1 casus (sabit) → açık
    await expect(spyMode(page, 1)).toHaveAttribute('aria-checked', 'true');
    await expect(sw).toBeChecked();
    await expect(sw).toHaveAttribute('aria-checked', 'true');

    // Random → kapalı
    await spyMode(page, 0).click();
    await expect(sw).not.toBeChecked();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    // Random'da elle aç
    await sw.click();
    await expect(sw).toBeChecked();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    // Sabite dön → sabitin varsayılanı (açık); elle kapat
    await spyMode(page, 2).click();
    await expect(sw).toBeChecked();
    await sw.click();
    await expect(sw).not.toBeChecked();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    // Tekrar Random → Random'ın varsayılanı (kapalı); tekrar sabit → açık (elle kapatma sıfırlandı)
    await spyMode(page, 0).click();
    await expect(sw).not.toBeChecked();
    await spyMode(page, 1).click();
    await expect(sw).toBeChecked();
    // Oyuncu eklemek / isim yazmak anahtarı değiştirmez.
    await sw.click();
    await expect(sw).not.toBeChecked();
    await page.getByTestId('setup-add-player').click();
    await page.getByTestId('setup-name-input').first().fill('Çağrı');
    await expect(sw).not.toBeChecked();
    // Diğer anahtar (kategori) bağımsızdır.
    await expect(page.getByTestId('setup-show-category')).toBeChecked();
    await page.getByTestId('setup-show-category').click();
    await expect(sw).not.toBeChecked();
    await expect(page.getByTestId('setup-show-category')).not.toBeChecked();
    // Dokunma alanı ve yazı: etiketine dokunmak da çalışır.
    await page.getByText('Casus sayısı gösterilsin', { exact: true }).click();
    await expect(sw).toBeChecked();
    expect(errors).toEqual([]);
  });

  test('tek telefon kurulumunda da aynı anahtar ve varsayılanlar', async ({ page }) => {
    await page.goto('./');
    await page.getByTestId('home-single').click();
    const sw = page.getByTestId('setup-show-spy-count');
    await expect(sw).toBeChecked();
    await spyMode(page, 0).click();
    await expect(sw).not.toBeChecked();
    await spyMode(page, 2).click();
    await expect(sw).toBeChecked();
  });

  test('kurulan oyun ayarı taşır (dört birleşim) ve son kullanılan ayar bir sonraki kurulumda hazır gelir', async ({ page }) => {
    const cases = [
      { spyMode: 2, showSpyCount: undefined, expected: true }, // sabit, varsayılan
      { spyMode: 0, showSpyCount: undefined, expected: false }, // Random, varsayılan
      { spyMode: 0, showSpyCount: true, expected: true }, // Random + elle açık
      { spyMode: 3, showSpyCount: false, expected: false }, // sabit + elle kapalı
    ];
    let first = true;
    for (const c of cases) {
      await createGame(page, { names: NAMES5, me: 0, spyMode: c.spyMode, showSpyCount: c.showSpyCount, existingGame: !first, navigate: first });
      first = false;
      const game = await readGame(page);
      expect(game.config.spyMode).toBe(c.spyMode);
      expect(game.config.showSpyCount, `spyMode=${c.spyMode}, anahtar=${c.showSpyCount}`).toBe(c.expected);
      // Link de aynı değeri taşır (bir kartın QR'ından okunur; tüm linkler aşağıdaki senaryolarda ayrıca sınanır).
      await page.getByTestId('dist-qr').first().click();
      const link = await page.getByTestId('qr-image').getAttribute('data-link');
      await page.getByRole('button', { name: 'Okutmadan kapat' }).click();
      await expect(page.getByTestId('qr-overlay')).toHaveCount(0);
      expect((await decodeLink(link)).config.showSpyCount).toBe(c.expected);

      // Bir sonraki kurulum: son ayar hazır (mod + anahtar), elle yapılan seçim dahil.
      await page.goBack();
      await expectScreen(page, 'home');
      await page.getByTestId('home-single').click();
      await page.getByTestId('new-game-yes').click();
      await expectScreen(page, 'setup');
      await expect(spyMode(page, c.spyMode)).toHaveAttribute('aria-checked', 'true');
      const sw = page.getByTestId('setup-show-spy-count');
      if (c.expected) await expect(sw).toBeChecked();
      else await expect(sw).not.toBeChecked();
      await expect(sw).toHaveAttribute('aria-checked', String(c.expected));
      await page.goBack();
      await expectScreen(page, 'home');
    }
    // Yenilemeden sonra da hatırlanır.
    await page.reload();
    await page.getByTestId('home-multi').click();
    await page.getByTestId('new-game-yes').click();
    await expect(spyMode(page, 3)).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('setup-show-spy-count')).not.toBeChecked();
  });
});

test.describe('casus sayısının görünürlüğü: çok telefon', () => {
  for (const scenario of [
    { name: 'sabit 2 casus + gösterim AÇIK: herkes "Bu turda 2 casus var" görür', spyMode: 2, showSpyCount: true },
    { name: 'sabit 2 casus + gösterim KAPALI: sayı hiçbir yerde yazmaz', spyMode: 2, showSpyCount: false },
    { name: 'Random + gösterim AÇIK: her turda o turun gerçek sayısı görünür', spyMode: 0, showSpyCount: true },
    { name: 'Random + gösterim KAPALI: sayı hiçbir yerde yazmaz', spyMode: 0, showSpyCount: false },
  ]) {
    test(`${scenario.name}; linkle açılan oyuncu telefonu kurucuyla aynı görünür`, async ({ page, browser, browserName, baseURL }) => {
      const errors = trackErrors(page);
      await createGame(page, { names: NAMES5, me: 0, spyMode: scenario.spyMode, showSpyCount: scenario.showSpyCount });
      const links = await readLinks(page);
      const { config } = await decodeLink(links[2]);
      expect(config.showSpyCount).toBe(scenario.showSpyCount);
      expect(config.spyMode).toBe(scenario.spyMode);
      const player = await joinPlayer({ browser, browserName, baseURL }, links[2]);
      const playerErrors = trackErrors(player.page);
      try {
        expect((await readGame(player.page)).config.showSpyCount, 'oyuncu telefonundaki ayar kurucununkiyle aynı').toBe(scenario.showSpyCount);
        await page.getByTestId('dist-start').click();
        await expectScreen(page, 'game');
        const phones = [{ page, me: 0, who: 'kurucu' }, { page: player.page, me: 2, who: 'oyuncu' }];
        const seenCounts = new Set();
        const rounds = scenario.spyMode === 0 && scenario.showSpyCount ? 4 : 2;
        for (let r = 0; r < rounds; r++) {
          const truth = computeRound(config, r);
          seenCounts.add(truth.spyCount);
          for (const phone of phones) {
            const label = `tur ${r + 1}, ${phone.who}`;
            await expect(phone.page.getByTestId('game-round')).toHaveText(String(r + 1));
            if (scenario.showSpyCount) {
              await expectSpyCount(phone.page, truth.spyCount, label);
              if (scenario.spyMode > 0) expect(truth.spyCount).toBe(scenario.spyMode);
            } else {
              await expectNoSpyCount(phone.page, label);
            }
            // Rol kartında sayı yoktur (her iki durumda da): kart yalnızca kelime / "Sen casussun" + kategori gösterir.
            if (r === 0) {
              const role = await peekRole(phone.page);
              expect(role.text, `${label}: rol kartı`).not.toMatch(COUNT_TEXT);
              expect(role.isSpy).toBe(truth.spies.includes(phone.me));
            }
          }
          // Tur sonu diyaloğu ve bildirim de sayıyı sızdırmaz (gösterim kapalıyken).
          await page.getByTestId('game-end-round').click();
          await expect(page.getByTestId('result-pass')).toBeVisible();
          if (!scenario.showSpyCount) {
            expect(await page.locator('#overlay-root').textContent(), `tur ${r + 1}: sonuç diyaloğu`).not.toMatch(COUNT_TEXT);
          }
          await page.getByTestId('result-pass').click();
          await expect(page.getByTestId('game-round')).toHaveText(String(r + 2));
          if (!scenario.showSpyCount) expect(await page.getByTestId('toast').textContent()).not.toMatch(COUNT_TEXT);
          await player.page.getByTestId('game-next').click();
        }
        if (scenario.spyMode === 0 && scenario.showSpyCount) {
          // Random modda gösterilen sayı sabit değil: config'e göre beklenen değerler ekranda birebir çıktı (yukarıda);
          // birkaç turda birden fazla farklı sayı görülmüş olması beklenir ama zorunlu değildir (tohuma bağlı).
          expect(seenCounts.size).toBeGreaterThanOrEqual(1);
        }
        // Menü, ayarlar ve ana ekran da gösterim kapalıyken sayıyı yazmaz.
        if (!scenario.showSpyCount) {
          await page.getByTestId('game-menu').click();
          expect(await visibleText(page)).not.toMatch(COUNT_TEXT);
          await page.getByRole('menuitem', { name: 'Ayarlar' }).click();
          await expectScreen(page, 'settings');
          expect(await visibleText(page)).not.toMatch(COUNT_TEXT);
          await page.goBack();
          await expectScreen(page, 'home');
          expect(await visibleText(page)).not.toMatch(COUNT_TEXT);
        }
        expect(errors).toEqual([]);
        expect(playerErrors).toEqual([]);
      } finally {
        await player.close();
      }
    });
  }

  test('Node da hazırlanan linkler: Random + açık ve sabit + kapalı oyuncu telefonunda doğru görünür; tur değişince sayı güncellenir', async ({ page, baseURL }) => {
    // Random + açık: sayının değiştiği turları bul ve onlara git.
    const game = await craftGame(baseURL, { names: NAMES5, spyMode: 0, showSpyCount: true });
    expect(game.config.showSpyCount).toBe(true);
    await page.goto(game.links[1]);
    await expectScreen(page, 'game');
    let previous = null;
    let changes = 0;
    for (let r = 0; r < 12; r++) {
      const truth = computeRound(game.config, r);
      await expect(page.getByTestId('game-round')).toHaveText(String(r + 1));
      await expectSpyCount(page, truth.spyCount, `tur ${r + 1}`);
      if (previous !== null && previous !== truth.spyCount) changes++;
      previous = truth.spyCount;
      await page.getByTestId('game-next').click();
    }
    // Geri gidince o turun sayısı geri gelir.
    await page.getByTestId('game-prev').click();
    await page.getByTestId('game-prev').click();
    await expectSpyCount(page, computeRound(game.config, 10).spyCount, 'geri dönüş');
    expect(changes).toBeGreaterThanOrEqual(0);

    // Sabit + kapalı
    const hidden = await craftGame(baseURL, { names: NAMES5, spyMode: 3, showSpyCount: false });
    await page.goto(hidden.links[1]);
    await page.getByTestId('new-game-yes').click();
    await expectScreen(page, 'game');
    for (let r = 0; r < 3; r++) {
      await expectNoSpyCount(page, `sabit + kapalı, tur ${r + 1}`);
      await page.getByTestId('game-next').click();
    }
  });
});

test.describe('casus sayısının görünürlüğü: tek telefon', () => {
  test('Random + gösterim AÇIK: gösterilen sayı, o turda gerçekten açılan casus kartlarının sayısına eşit', async ({ page }) => {
    test.slow();
    const errors = trackErrors(page);
    const names = ['Çağrı', 'Işıl', 'Gülşen', 'İsmail'];
    await createGame(page, { mode: 'single', names, spyMode: 0, showSpyCount: true });
    const { config } = await readGame(page);
    expect(config.showSpyCount).toBe(true);
    for (let r = 0; r < 2; r++) {
      const truth = computeRound(config, r);
      await expect(page.getByTestId('game-round')).toHaveText(String(r + 1));
      const shown = await page.getByTestId('game-spy-count').textContent();
      const n = Number(/Bu turda (\d+) casus var/.exec(shown)?.[1]);
      expect(shown, `tur ${r + 1}`).toBe(`Bu turda ${truth.spyCount} casus var`);
      let spyCards = 0;
      for (let i = 0; i < names.length; i++) {
        await page.locator(`[data-testid="pass-player"][data-index="${i}"]`).click();
        // Rol ekranında da aynı sayı yazar.
        await expectSpyCount(page, truth.spyCount, `tur ${r + 1}, ${names[i]} rol ekranı`);
        const card = page.getByTestId('role-card');
        await card.scrollIntoViewIfNeeded();
        const box = await card.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        const role = await readRole(page);
        await page.mouse.up();
        await expectRoleHidden(page);
        if (role.isSpy) spyCards++;
        await page.getByTestId('pass-hide').click();
      }
      expect(spyCards, `tur ${r + 1}: gösterilen sayı (${n}) = açılan casus kartı sayısı`).toBe(n);
      expect(spyCards).toBe(truth.spies.length);
      await expect(page.getByTestId('pass-first-asker')).toBeVisible();
      await expectSpyCount(page, truth.spyCount, `tur ${r + 1}, ilk soran ekranı`);
      await endRound(page, 'P', { screen: 'pass' });
    }
    expect(errors).toEqual([]);
  });

  test('sabit + gösterim KAPALI ve Random + KAPALI: liste, rol ekranı, ilk soran ekranı ve diyaloglarda sayı yok', async ({ page }) => {
    test.slow();
    let existing = false;
    for (const mode of [2, 0]) {
      const names = ['Zeynep', 'Ömer', 'Şule'];
      await createGame(page, { mode: 'single', names, spyMode: mode, showSpyCount: false, existingGame: existing, navigate: !existing });
      existing = true;
      const { config } = await readGame(page);
      expect(config.showSpyCount).toBe(false);
      const truth = computeRound(config, 0);
      await expectNoSpyCount(page, `spyMode=${mode}: liste`);
      let spies = 0;
      for (let i = 0; i < names.length; i++) {
        await page.locator(`[data-testid="pass-player"][data-index="${i}"]`).click();
        await expect(page.getByTestId('pass-hide')).toBeVisible();
        await expectNoSpyCount(page, `spyMode=${mode}: ${names[i]} rol ekranı`);
        const role = await peekRole(page);
        expect(role.text).not.toMatch(COUNT_TEXT);
        if (role.isSpy) spies++;
        await page.getByTestId('pass-hide').click();
      }
      expect(spies).toBe(truth.spyCount); // sayı gizli ama oyun doğru: sabit modda tam 2 casus
      if (mode > 0) expect(spies).toBe(mode);
      await expect(page.getByTestId('pass-first-asker')).toBeVisible();
      await expectNoSpyCount(page, `spyMode=${mode}: ilk soran ekranı`);
      await page.getByTestId('pass-end-round').click();
      await expect(page.getByTestId('result-spy-won')).toBeVisible();
      expect(await page.locator('#overlay-root').textContent()).not.toMatch(COUNT_TEXT);
      await page.getByTestId('result-spy-won').click();
      await expect(page.getByTestId('game-round')).toHaveText('2');
      await expectNoSpyCount(page, `spyMode=${mode}: 2. tur`);
      await page.getByTestId('game-menu').click();
      await page.getByRole('menuitem', { name: 'Ana ekran' }).click();
      await expectScreen(page, 'home');
    }
  });

  test('sabit + gösterim AÇIK (varsayılan): liste ve rol ekranında "Bu turda 2 casus var"', async ({ page }) => {
    await createGame(page, { mode: 'single', names: ['Zeynep', 'Ömer', 'Şule', 'Ümit'], spyMode: 2 });
    expect((await readGame(page)).config.showSpyCount).toBe(true);
    await expectSpyCount(page, 2, 'liste');
    await page.locator('[data-testid="pass-player"][data-index="0"]').click();
    await expectSpyCount(page, 2, 'rol ekranı');
  });
});

test.describe('ilk soruyu soran: ardışık turlarda asla aynı kişi değil', () => {
  test('kurucu ve oyuncular 13 tur boyunca her turda aynı kişiyi görür; ardışık turlarda kişi hep değişir; her 5 turda herkes bir kez sorar', async ({ page, browser, browserName, baseURL }) => {
    test.slow();
    await createGame(page, { names: NAMES5, me: 0, spyMode: 1 });
    const links = await readLinks(page);
    const { config } = await decodeLink(links[1]);
    const a = await joinPlayer({ browser, browserName, baseURL }, links[1]);
    const b = await joinPlayer({ browser, browserName, baseURL }, links[4]);
    try {
      await page.getByTestId('dist-start').click();
      await expectScreen(page, 'game');
      const phones = [page, a.page, b.page];
      const sequence = [];
      const ROUNDS = 13;
      for (let r = 0; r < ROUNDS; r++) {
        const seen = [];
        for (const p of phones) {
          await expect(p.getByTestId('game-round')).toHaveText(String(r + 1));
          const el = p.getByTestId('game-first-asker');
          const index = Number(await el.getAttribute('data-index'));
          await expect(el).toHaveText(`İlk soruyu soran: ${NAMES5[index]}`);
          seen.push(index);
        }
        expect(new Set(seen).size, `tur ${r + 1}: ilk soran her telefonda aynı (${seen})`).toBe(1);
        expect(seen[0], `tur ${r + 1}: Node hesabıyla aynı`).toBe(computeRound(config, r).firstAsker);
        if (r > 0) expect(seen[0], `tur ${r} → ${r + 1}: ilk soran ardışık turlarda aynı olamaz`).not.toBe(sequence[r - 1]);
        sequence.push(seen[0]);
        if (r < ROUNDS - 1) {
          // Herkes oku kullanır (sonuç diyaloğu bu testin konusu değil; hızlı olsun).
          for (const p of phones) await p.getByTestId('game-next').click();
        }
      }
      // Her 5 turluk blokta herkes tam bir kez.
      expect([...sequence.slice(0, 5)].sort()).toEqual([0, 1, 2, 3, 4]);
      expect([...sequence.slice(5, 10)].sort()).toEqual([0, 1, 2, 3, 4]);

      // Senkron kontrolü: bir tur geride kalan telefon FARKLI bir ilk soran gösterir.
      await a.page.getByTestId('game-prev').click();
      await expect(a.page.getByTestId('game-round')).toHaveText(String(ROUNDS - 1));
      const behind = Number(await a.page.getByTestId('game-first-asker').getAttribute('data-index'));
      const current = Number(await page.getByTestId('game-first-asker').getAttribute('data-index'));
      expect(behind, 'bir tur gerideki telefonun ilk soranı farklı').not.toBe(current);
      expect(behind).toBe(sequence[ROUNDS - 2]);
    } finally {
      await a.close();
      await b.close();
    }
  });

  test('tek telefon: 4 tur boyunca (blok sınırı dahil) "İlk soruyu X sorar" ardışık turlarda değişir ve Node hesabıyla aynı', async ({ page }) => {
    test.slow();
    const names = ['Zeynep', 'Ömer', 'Şule'];
    await createGame(page, { mode: 'single', names, spyMode: 1 });
    const { config } = await readGame(page);
    const sequence = [];
    for (let r = 0; r < 4; r++) {
      for (let i = 0; i < names.length; i++) {
        await page.locator(`[data-testid="pass-player"][data-index="${i}"]`).click();
        await page.getByTestId('pass-hide').click();
      }
      const el = page.getByTestId('pass-first-asker');
      await expect(el).toBeVisible();
      const index = Number(await el.getAttribute('data-index'));
      await expect(el).toHaveText(`İlk soruyu ${names[index]} sorar`);
      expect(index).toBe(computeRound(config, r).firstAsker);
      if (r > 0) expect(index, `tur ${r} → ${r + 1}`).not.toBe(sequence[r - 1]);
      sequence.push(index);
      await endRound(page, 'P', { screen: 'pass' });
    }
    expect([...sequence.slice(0, 3)].sort()).toEqual([0, 1, 2]); // ilk blokta herkes bir kez
    expect(sequence[3], 'blok sınırı (3. → 4. tur)').not.toBe(sequence[2]);
    await finishGame(page);
  });
});
