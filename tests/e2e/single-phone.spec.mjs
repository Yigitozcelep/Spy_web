// Tek telefon (elden ele) modu baştan sona: isim listesi → rol → "Gizle ve telefonu ver" → herkes bakınca ilk soran →
// tur sonu → sıradaki tur → oyunu bitir → skor. Dokunulmuş bir isim aynı turda ikinci kez açılamaz (yenilemeden sonra da).

import { test, expect } from '@playwright/test';
import { computeRound, computeScores } from '../../app/js/core/game.js';
import { WORDS_VERSION } from '../../app/js/core/wordlist.js';
import {
  trackErrors, createGame, expectScreen, readGame, readRole, expectRoleHidden, endRound, finishGame, readScoreRows,
  expectedScoreRows, visibleText, screenOf, reloadInto, expectNoSecret, expectTextsLack, domTextNodes, hasWholeWord,
} from '../helpers/e2e.mjs';

const NAMES = ['Çağrı', 'Işıl', 'Gülşen', 'İsmail'];
const player = (page, i) => page.locator(`[data-testid="pass-player"][data-index="${i}"]`);

/** Rol ekranında karta basılı tutar, rolü okur, bırakır. */
async function holdAndRead(page) {
  const card = page.getByTestId('role-card');
  await expectRoleHidden(page);
  await card.scrollIntoViewIfNeeded();
  const box = await card.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  let role;
  try {
    role = await readRole(page);
  } finally {
    await page.mouse.up();
  }
  await expectRoleHidden(page);
  return role;
}

/** Bir oyuncu telefonu alır: ismine dokunur, rolüne bakar, "Gizle ve telefonu ver" der. */
async function takeTurn(page, i) {
  await player(page, i).click();
  await expect(page.getByTestId('pass-hide')).toBeVisible();
  await expect(page.getByTestId('pass-player')).toHaveCount(0); // rol ekranında liste yok
  await expect(screenOf(page, 'pass').locator('h2')).toHaveText(NAMES[i]);
  const role = await holdAndRead(page);
  await page.getByTestId('pass-hide').click();
  await expect(page.getByTestId('pass-player')).toHaveCount(NAMES.length);
  await expect(page.getByTestId('role-card')).toHaveCount(0);
  return role;
}

async function seenFlags(page) {
  return page.getByTestId('pass-player').evaluateAll((els) => els.map((el) => ({ seen: el.dataset.seen === 'true', disabled: el.disabled })));
}

test.describe('tek telefon modu', () => {
  test('baştan sona: roller, isim kilidi, ilk soran, tur sonu, sıradaki tur, skor', async ({ page }) => {
    test.slow();
    const errors = trackErrors(page);
    await createGame(page, { mode: 'single', names: NAMES, spyMode: 1, showCategory: true });
    const game = await readGame(page);
    const config = game.config;
    expect(game.mode).toBe('single');
    expect(game.role).toBe('host');
    expect(game.me).toBeNull();
    expect(config.names).toEqual(NAMES);
    expect(config.wordsVersion).toBe(WORDS_VERSION);

    // --- 1. tur ---------------------------------------------------------
    const r0 = computeRound(config, 0);
    await expect(page.getByTestId('game-round')).toHaveText('1');
    await expect(page.getByTestId('game-spy-count')).toHaveText('Bu turda 1 casus var');
    await expect(page.getByTestId('pass-player')).toHaveText(NAMES);
    expect(await seenFlags(page)).toEqual(NAMES.map(() => ({ seen: false, disabled: false })));
    await expect(page.getByTestId('pass-first-asker')).toHaveCount(0);
    await expect(page.getByTestId('pass-end-round')).toHaveCount(0);
    // Liste ekranında hiçbir rol bilgisi yok.
    await expectNoSecret(page, r0.word, 'isim listesi: turun kelimesi', { names: NAMES });
    await expect(page.getByTestId('role-content')).toHaveCount(0);

    const roles = [];
    // 0. oyuncu bakar
    roles[0] = await takeTurn(page, 0);
    let flags = await seenFlags(page);
    expect(flags[0]).toEqual({ seen: true, disabled: true });
    expect(flags.slice(1)).toEqual([1, 2, 3].map(() => ({ seen: false, disabled: false })));
    await expect(player(page, 0)).toBeDisabled();

    // Bakılmış isim ikinci kez açılamaz: gerçek dokunuş da, zorla tıklama da, klavye de işe yaramaz.
    await player(page, 0).click({ force: true });
    await expect(page.getByTestId('pass-hide')).toHaveCount(0);
    await player(page, 0).dispatchEvent('click');
    await expect(page.getByTestId('pass-hide')).toHaveCount(0);
    await expect(page.getByTestId('role-card')).toHaveCount(0);
    await expect(page.getByTestId('pass-player')).toHaveCount(4);

    // 1. oyuncu yanlışlıkla 2. ismin üstüne dokunur: rol görünmeden geri dönebilir, isim kilitlenmez.
    await player(page, 2).click();
    await expect(page.getByTestId('pass-hide')).toBeVisible();
    await page.getByRole('button', { name: 'Yanlış isme dokundum' }).click();
    await expect(page.getByTestId('pass-player')).toHaveCount(4);
    expect((await seenFlags(page))[2]).toEqual({ seen: false, disabled: false });

    // 1. oyuncu rolüne bakar ama "Gizle ve telefonu ver" demeden sayfa yenilenir: isim yine kilitlidir.
    await player(page, 1).click();
    roles[1] = await holdAndRead(page);
    await expect(page.getByRole('button', { name: 'Yanlış isme dokundum' })).toBeHidden();
    await reloadInto(page, 'pass');
    await expect(page.getByTestId('game-round')).toHaveText('1');
    flags = await seenFlags(page);
    expect(flags.map((f) => f.seen), 'yenilemeden sonra bakılmış isimler kilitli').toEqual([true, true, false, false]);
    expect(flags.map((f) => f.disabled)).toEqual([true, true, false, false]);
    await player(page, 1).click({ force: true });
    await player(page, 0).click({ force: true });
    await expect(page.getByTestId('pass-hide')).toHaveCount(0);
    await expect(page.getByTestId('pass-first-asker')).toHaveCount(0);

    roles[2] = await takeTurn(page, 2);
    await expect(page.getByTestId('pass-first-asker'), 'herkes bakmadan ilk soran görünmez').toHaveCount(0);
    await expect(page.getByTestId('pass-end-round')).toHaveCount(0);
    roles[3] = await takeTurn(page, 3);

    // Roller: tam 1 casus (Node hesabıyla aynı kişi), diğerleri aynı kelime.
    expect(roles.map((x) => x.isSpy)).toEqual(NAMES.map((_, i) => r0.spies.includes(i)));
    expect(roles.filter((x) => x.isSpy)).toHaveLength(1);
    for (const role of roles) {
      if (role.isSpy) {
        expect(role.spyLabel).toBe('Sen casussun');
        expect(role.word).toBeNull();
        expect(role.category).toBe(r0.category);
      } else {
        expect(role.word).toBe(r0.word);
        expect(role.category).toBe(r0.category);
      }
    }

    // Herkes baktı → "İlk soruyu X sorar"
    const asker = page.getByTestId('pass-first-asker');
    await expect(asker).toBeVisible();
    await expect(asker).toHaveAttribute('data-index', String(r0.firstAsker));
    await expect(asker).toHaveText(`İlk soruyu ${NAMES[r0.firstAsker]} sorar`);
    expect((await seenFlags(page)).every((f) => f.seen && f.disabled)).toBe(true);
    // Bu ekranda da casus açıklanmaz, skor yok.
    await expectNoSecret(page, r0.word, 'ilk soran ekranı: turun kelimesi', { names: NAMES });
    expect((await domTextNodes(page)).filter((t) => hasWholeWord(t, 'Sen casussun'))).toEqual([]);
    await expect(page.locator('[data-spy]')).toHaveCount(0);
    await expect(page.getByTestId('scores-table')).toHaveCount(0);
    const shapes = await page.getByTestId('pass-player').evaluateAll((els) => els.map((el) => `${el.className}|${el.disabled}|${el.dataset.seen}|${el.children.length}`));
    expect(new Set(shapes).size, 'casus ile diğerleri listede aynı görünür').toBe(1);

    // Yenileme: herkes bakmış durumda ilk soran yine görünür, kimse tekrar bakamaz.
    await reloadInto(page, 'pass');
    await expect(page.getByTestId('pass-first-asker')).toHaveAttribute('data-index', String(r0.firstAsker));
    expect((await seenFlags(page)).every((f) => f.seen && f.disabled)).toBe(true);

    // Tur sonu: sonuç diyaloğu casusu söylemez.
    await page.getByTestId('pass-end-round').click();
    const dialogText = await page.locator('#overlay-root').textContent();
    for (const name of NAMES) expect(hasWholeWord(dialogText, name), `sonuç diyaloğunda oyuncu ismi (${name})`).toBe(false);
    await page.getByTestId('result-spy-won').click();

    // --- 2. tur: isimler yeniden açık ---------------------------------------
    await expect(page.getByTestId('game-round')).toHaveText('2');
    expect(await seenFlags(page)).toEqual(NAMES.map(() => ({ seen: false, disabled: false })));
    await expect(page.getByTestId('pass-first-asker')).toHaveCount(0);
    const r1 = computeRound(config, 1);
    const roles2 = [];
    for (const i of [3, 0, 2, 1]) roles2[i] = await takeTurn(page, i); // sıra serbest
    expect(roles2.map((x) => x.isSpy)).toEqual(NAMES.map((_, i) => r1.spies.includes(i)));
    for (const role of roles2) if (!role.isSpy) expect(role.word).toBe(r1.word);
    expect(r1.word).not.toBe(r0.word);
    await expect(page.getByTestId('pass-first-asker')).toHaveAttribute('data-index', String(r1.firstAsker));
    await endRound(page, 'L', { screen: 'pass' });

    // --- 3. tur: yarım kalır (iki kişi bakar), sonra oyun biter ---------------
    await expect(page.getByTestId('game-round')).toHaveText('3');
    await takeTurn(page, 0);
    await takeTurn(page, 1);
    await expect(page.getByTestId('pass-end-round')).toHaveCount(0);
    await expect(page.getByTestId('scores-table')).toHaveCount(0);

    const stored = await readGame(page);
    expect(stored.results).toEqual({ 0: 'W', 1: 'L' });
    expect([...stored.seen['2']].sort()).toEqual([0, 1]);

    await finishGame(page);
    const expected = expectedScoreRows(computeScores(config, { 0: 'W', 1: 'L' }));
    const rows = await readScoreRows(page);
    expect(rows).toEqual(expected);
    // 1. turun casusu 1 puanla kazanır.
    expect(rows[0].index).toBe(r0.spies[0]);
    expect(rows[0].points).toBe(1);
    expect(rows[0].winner).toBe(true);
    expect(rows.filter((x) => x.winner)).toHaveLength(1);
    await expect(screenOf(page, 'scores').locator('h1')).toContainText(NAMES[r0.spies[0]]);

    await page.getByTestId('scores-home').click();
    await expect(page.getByTestId('home-continue')).toHaveCount(0);
    await page.getByTestId('home-last-result').click();
    expect(await readScoreRows(page)).toEqual(expected);
    expect(errors).toEqual([]);
  });

  test('rol görünürken yerleşim değişmez: kartın üst / alt kenarına yakın basış rolü açık tutar (kart parmağın altından kaymaz)', async ({ page }) => {
    await createGame(page, { mode: 'single', names: NAMES, spyMode: 1 });
    const boxOf = async (locator) => {
      const b = await locator.boundingBox();
      return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) };
    };
    const edges = { 'üst kenar': (b) => b.y + 4, 'alt kenar': (b) => b.y + b.height - 4, orta: (b) => b.y + b.height / 2 };
    let index = 0;
    for (const [what, yOf] of Object.entries(edges)) {
      await player(page, index).click();
      await expect(page.getByTestId('pass-hide')).toBeVisible();
      const card = page.getByTestId('role-card');
      await card.scrollIntoViewIfNeeded();
      const before = { card: await boxOf(card), hide: await boxOf(page.getByTestId('pass-hide')), scroll: await page.evaluate(() => window.scrollY) };
      const raw = await card.boundingBox();
      await page.mouse.move(raw.x + raw.width / 2, yOf(raw));
      await page.mouse.down();
      const content = page.getByTestId('role-content');
      await expect(content, `${what}: basınca rol görünür`).toHaveAttribute('aria-hidden', 'false');
      // Geçişler bitsin, sonra tekrar bak: rol hâlâ açık ve hiçbir şey yerinden oynamamış.
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
      await expect(content, `${what}: basılı tutarken rol açık kalır`).toHaveAttribute('aria-hidden', 'false');
      const during = { card: await boxOf(card), hide: await boxOf(page.getByTestId('pass-hide')), scroll: await page.evaluate(() => window.scrollY) };
      expect(during, `${what}: rol görünürken kart / düğme yer değiştirmemeli`).toEqual(before);
      // Parmağın küçük titremesi (2 px) rolü kapatmaz.
      await page.mouse.move(raw.x + raw.width / 2 + 2, yOf(raw) + (what === 'alt kenar' ? 2 : -2));
      await expect(content).toHaveAttribute('aria-hidden', 'false');
      const role = await readRole(page);
      expect(role.text.length).toBeGreaterThan(0);
      await page.mouse.up();
      await expectRoleHidden(page);
      expect({ card: await boxOf(card), hide: await boxOf(page.getByTestId('pass-hide')), scroll: await page.evaluate(() => window.scrollY) }, `${what}: bırakınca da aynı yerleşim`).toEqual(before);
      await page.getByTestId('pass-hide').click();
      await expect(player(page, index)).toHaveAttribute('data-seen', 'true');
      index += 1;
    }
  });

  test('Random mod + kategori kapalı: casus sayısı yazmaz; casus hiçbir şey görmez', async ({ page }) => {
    await createGame(page, { mode: 'single', names: ['Zeynep', 'Ömer', 'Şule', 'Ümit'], spyMode: 0, showCategory: false });
    const { config } = await readGame(page);
    const names = config.names;
    for (let r = 0; r < 2; r++) {
      const truth = computeRound(config, r);
      await expect(page.getByTestId('game-round')).toHaveText(String(r + 1));
      await expect(page.getByTestId('game-spy-count')).toHaveCount(0);
      expect(await visibleText(page)).not.toMatch(/\d+\s*casus/i);
      const spies = [];
      for (let i = 0; i < names.length; i++) {
        await page.locator(`[data-testid="pass-player"][data-index="${i}"]`).click();
        await expect(page.getByTestId('game-spy-count')).toHaveCount(0);
        const role = await holdAndRead(page);
        expect(role.text).not.toMatch(/\d+\s*casus/i);
        if (role.isSpy) {
          spies.push(i);
          expect(role.word).toBeNull();
          expect(role.category).toBeNull();
          expectTextsLack(role.texts, truth.category, 'casusun kartı (kategori kapalı)');
          expect(role.texts).toContain('Sen casussun');
          expect(role.texts.length).toBeLessThanOrEqual(3);
        } else {
          expect(role.word).toBe(truth.word);
          expect(role.category).toBe(truth.category);
        }
        await page.getByTestId('pass-hide').click();
      }
      expect(spies).toEqual(truth.spies);
      await expect(page.getByTestId('pass-first-asker')).toHaveAttribute('data-index', String(truth.firstAsker));
      expect(await visibleText(page)).not.toMatch(/\d+\s*casus/i);
      await endRound(page, 'P', { screen: 'pass' });
    }
  });

  test('rol ekranından menüyle çıkılınca / yenilenince rol görünmeden isim kilitlenmez; oyun sürerken skor yok', async ({ page }) => {
    await createGame(page, { mode: 'single', names: NAMES, spyMode: 2 });
    await expect(page.getByTestId('game-spy-count')).toHaveText('Bu turda 2 casus var');
    // İsme dokunuldu ama karta basılmadı → yenile: isim hâlâ açık.
    await player(page, 3).click();
    await expect(page.getByTestId('pass-hide')).toBeVisible();
    await expectRoleHidden(page);
    await reloadInto(page, 'pass');
    expect((await seenFlags(page)).map((f) => f.seen)).toEqual([false, false, false, false]);
    await page.getByTestId('game-menu').click();
    await page.getByRole('menuitem', { name: 'Ana ekran' }).click();
    await expect(page.getByTestId('home-last-result')).toHaveCount(0);
    await page.getByTestId('home-continue').click();
    await expectScreen(page, 'pass');
    await expect(page.getByTestId('scores-table')).toHaveCount(0);

    // "Gizle ve telefonu ver" bakmadan basılırsa da isim kilitlenir (telefon elden çıktı).
    await player(page, 3).click();
    await page.getByTestId('pass-hide').click();
    expect((await seenFlags(page)).map((f) => f.seen)).toEqual([false, false, false, true]);

    // Geri tuşu rol ekranını skor ekranına çevirmez.
    await page.goBack();
    await expect(page.getByTestId('scores-table')).toHaveCount(0);
  });
});
