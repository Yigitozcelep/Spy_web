// Gizlilik ve skor: tur sonunda casus hiçbir ekranda açıklanmaz; oyun sürerken skor tablosuna hiçbir yoldan
// ulaşılamaz; "Oyunu bitir" sonrası tablo doğru çıkar ve "Son oyunun sonucu" ile tekrar görülür.

import { test, expect } from '@playwright/test';
import { computeRound, computeScores } from '../../app/js/core/game.js';
import {
  NAMES5, PROFILE, contextOptions, trackErrors, createGame, readLinks, decodeLink, expectScreen, peekRole, endRound,
  finishGame, readScoreRows, expectedScoreRows, expectRoleHidden, visibleText, readGame, readState, screenOf, reloadInto, ensureScreen,
  expectNoSecret, domTextNodes, hasWholeWord,
} from '../helpers/e2e.mjs';

/** Kurucu + iki oyuncu telefonu (aynı motor, ayrı bağlamlar). */
async function startGame({ page, browser, browserName, baseURL }, { hostIndex = 0, spyMode = 2, showCategory = true, players = [1, 3] } = {}) {
  await createGame(page, { names: NAMES5, me: hostIndex, spyMode, showCategory });
  const links = await readLinks(page);
  const { config } = await decodeLink(Object.values(links)[0]);
  const phones = [{ index: hostIndex, page, isHost: true }];
  const contexts = [];
  for (const index of players) {
    const context = await browser.newContext(contextOptions(PROFILE[browserName], { baseURL }));
    contexts.push(context);
    const p = await context.newPage();
    await p.goto(links[index]);
    await expectScreen(p, 'game');
    phones.push({ index, page: p, isHost: false });
  }
  await page.getByTestId('dist-start').click();
  await expectScreen(page, 'game');
  return { phones, config, links, close: async () => { for (const c of contexts) await c.close(); } };
}

/** Skor tablosu hiçbir biçimde ekranda / DOM'da yok. */
async function expectNoScoreboard(page, label) {
  await expect(screenOf(page, 'scores'), `${label}: skor ekranı gizli`).toBeHidden();
  expect(await screenOf(page, 'scores').evaluate((el) => el.innerHTML), `${label}: skor ekranının DOM'u boş`).toBe('');
  await expect(page.getByTestId('scores-table'), label).toHaveCount(0);
  await expect(page.getByTestId('scores-row'), label).toHaveCount(0);
  const text = await visibleText(page);
  expect(text, label).not.toMatch(/\bpuan\b/i);
  expect(text, label).not.toMatch(/kazanan/i);
}

/**
 * Casus açıklanmıyor: görünen metinde ve DOM'da hiçbir oyuncu casus olarak işaretli değil.
 * - rol kartı gizli ve boş;
 * - hiçbir yerde data-spy yok;
 * - oyuncu listesinde casuslar ile casus olmayanlar (kendi satırı / ilk soran dışında) birebir aynı işaretlenmiş;
 * - görünen metinde "casus" kelimesi hiçbir oyuncu ismiyle aynı satırda geçmiyor;
 * - turun kelimesi ekranda yok.
 */
async function expectNoSpyReveal(page, { config, round, label }) {
  const truth = computeRound(config, round);
  await expectRoleHidden(page);
  await expect(page.locator('[data-spy]'), `${label}: data-spy işareti`).toHaveCount(0);

  const players = await page.getByTestId('game-player').evaluateAll((els) =>
    els.map((el) => ({
      index: Number(el.dataset.index),
      classes: [...el.classList].filter((c) => c !== 'is-me' && c !== 'is-first').sort().join(' '),
      data: Object.keys(el.dataset).sort().join(','),
      attrs: el.getAttributeNames().filter((a) => !['class', 'data-index', 'data-testid'].includes(a)).sort().join(','),
      html: el.innerHTML.replace(el.textContent, 'NAME'),
      style: el.getAttribute('style') ?? '',
    })),
  );
  const shape = (p) => JSON.stringify({ classes: p.classes, data: p.data, attrs: p.attrs, html: p.html, style: p.style });
  const shapes = new Set(players.map(shape));
  expect(shapes.size, `${label}: oyuncu satırları (casus / değil) aynı görünmeli: ${[...shapes].join(' | ')}`).toBe(1);

  // Tam sözcük eşleşmesi, tr-TR harf katlamasıyla (innerText CSS büyük harf dönüşümünü yansıtır).
  const text = await visibleText(page);
  for (const line of text.split('\n')) {
    if (!hasWholeWord(line, 'casus') && !/casus/i.test(line)) continue;
    for (const name of config.names) {
      expect(hasWholeWord(line, name), `${label}: "casus" ile oyuncu ismi aynı satırda: "${line}"`).toBe(false);
    }
  }
  // Turun kelimesi ne ekranda ne DOM'da (gizli öğeler dahil). Kelime arayüz metniyle karışıyorsa
  // (ör. "Telefon") metin denetimi atlanır; yukarıdaki yapısal denetimler yine geçerlidir.
  await expectNoSecret(page, truth.word, `${label}: turun kelimesi`, { names: config.names });
  expect((await domTextNodes(page)).filter((t) => hasWholeWord(t, 'Sen casussun')), `${label}: rol metni DOM'da`).toEqual([]);
  await expect(page.locator('[data-testid="role-word"], [data-testid="role-category"], [data-testid="role-spy-label"]'), `${label}: rol öğeleri`).toHaveCount(0);
}

test.describe('gizlilik ve skor', () => {
  test('turu bitirince casus açıklanmaz; oyun boyunca skor yok; "Oyunu bitir" sonrası tablo doğru', async ({ page, browser, browserName, baseURL }) => {
    test.slow();
    const errors = trackErrors(page);
    const game = await startGame({ page, browser, browserName, baseURL }, { hostIndex: 0, spyMode: 2 });
    const { phones, config } = game;
    const host = phones[0];
    try {
      const plan = ['W', 'L', 'P', 'W'];
      const results = {};
      for (let r = 0; r < plan.length; r++) {
        // Herkes rolüne bakar (bakmak hiçbir şeyi açık bırakmaz).
        for (const phone of phones) {
          await expect(phone.page.getByTestId('game-round')).toHaveText(String(r + 1));
          await peekRole(phone.page);
          await expectNoSpyReveal(phone.page, { config, round: r, label: `tur ${r + 1} öncesi, ${NAMES5[phone.index]}` });
          await expectNoScoreboard(phone.page, `tur ${r + 1}, ${NAMES5[phone.index]}`);
        }

        // Kurucu "Turu bitir" der: sonuç diyaloğu casusları söylemez.
        await host.page.getByTestId('game-end-round').click();
        await expect(host.page.getByTestId('result-spy-won')).toBeVisible();
        await expect(host.page.getByTestId('result-spy-lost')).toBeVisible();
        await expect(host.page.getByTestId('result-pass')).toBeVisible();
        const dialogText = await host.page.locator('#overlay-root').textContent();
        for (const name of NAMES5) expect(hasWholeWord(dialogText, name), `tur ${r + 1}: sonuç diyaloğunda oyuncu ismi (${name})`).toBe(false);
        await expectNoSpyReveal(host.page, { config, round: r, label: `tur ${r + 1} sonuç diyaloğu` });
        await host.page.getByTestId({ W: 'result-spy-won', L: 'result-spy-lost', P: 'result-pass' }[plan[r]]).click();
        results[r] = plan[r];
        await expect(host.page.getByTestId('game-round')).toHaveText(String(r + 2));

        // Sonuç kaydedildi bildirimi de isim / casus içermez.
        const toast = await host.page.getByTestId('toast').textContent();
        for (const name of NAMES5) expect(hasWholeWord(toast, name), `bildirimde oyuncu ismi (${name})`).toBe(false);
        expect(toast).not.toMatch(/casus/i);
        // Tur sonrasında (yeni turda) da hiçbir telefonda açıklama / skor yok.
        await expectNoSpyReveal(host.page, { config, round: r + 1, label: `tur ${r + 1} sonrası, kurucu` });
        await expectNoScoreboard(host.page, `tur ${r + 1} sonrası, kurucu`);
        // Kurucu bitmiş tura geri dönerse yalnızca kaydettiği sonucu görür; casusları yine görmez.
        await host.page.getByTestId('game-prev').click();
        await expect(host.page.getByTestId('game-round')).toHaveText(String(r + 1));
        await expectNoSpyReveal(host.page, { config, round: r, label: `tur ${r + 1}e geri dönüş, kurucu` });
        await expectNoScoreboard(host.page, `tur ${r + 1}e geri dönüş`);
        await host.page.getByTestId('game-next').click();
        await expect(host.page.getByTestId('game-round')).toHaveText(String(r + 2));

        for (const phone of phones.slice(1)) {
          await phone.page.getByTestId('game-next').click();
          await expect(phone.page.getByTestId('game-round')).toHaveText(String(r + 2));
          await expectNoSpyReveal(phone.page, { config, round: r + 1, label: `tur ${r + 1} sonrası, ${NAMES5[phone.index]}` });
          await expectNoScoreboard(phone.page, `tur ${r + 1} sonrası, ${NAMES5[phone.index]}`);
        }
      }

      // Depoda kayıtlı sonuçlar girilenlerle aynı.
      expect((await readGame(host.page)).results).toEqual(Object.fromEntries(Object.entries(results).map(([k, v]) => [String(k), v])));

      // Oyuncu telefonunda "Oyunu bitir" / "Turu bitir" hiç yok.
      for (const phone of phones.slice(1)) {
        await expect(phone.page.getByTestId('game-finish')).toHaveCount(0);
        await expect(phone.page.getByTestId('game-end-round')).toHaveCount(0);
      }

      // "Oyunu bitir": önce onay ister; vazgeçilirse skor açılmaz.
      await host.page.getByTestId('game-finish').click();
      await expect(host.page.getByTestId('game-finish-confirm')).toBeVisible();
      await expectNoScoreboard(host.page, 'bitirme onayı beklerken');
      await host.page.getByRole('button', { name: 'Vazgeç' }).click();
      await expectScreen(host.page, 'game');
      await expectNoScoreboard(host.page, 'bitirmekten vazgeçince');

      await finishGame(host.page);
      const expected = expectedScoreRows(computeScores(config, results));
      const rows = await readScoreRows(host.page);
      expect(rows, 'skor tablosu = computeScores(config, girilen sonuçlar)').toEqual(expected);
      expect(rows).toHaveLength(5);
      // Bağımsız sağlama: W turlarının casusları +1.
      const points = [0, 0, 0, 0, 0];
      for (const [r, code] of Object.entries(results)) if (code === 'W') for (const s of computeRound(config, Number(r)).spies) points[s] += 1;
      for (const row of rows) expect(row.points, `${row.name} puanı`).toBe(points[row.index]);
      const top = Math.max(...points);
      for (const row of rows) expect(row.winner).toBe(top > 0 && row.points === top);
      // Kazanan vurgulanır.
      await expect(host.page.locator('[data-testid="scores-row"][data-winner="true"]').first()).toHaveClass(/is-winner/);
      const winners = rows.filter((x) => x.winner).map((x) => x.name);
      for (const name of winners) await expect(screenOf(host.page, 'scores').locator('h1')).toContainText(winners.length > 3 ? /kişi/ : name);

      // Oyun kapandı; skor "Son oyunun sonucu" ile tekrar görülür (yenilemeden sonra da).
      expect(await readGame(host.page)).toBeNull();
      await host.page.getByTestId('scores-home').click();
      await expectScreen(host.page, 'home');
      await expect(host.page.getByTestId('home-continue')).toHaveCount(0);
      await host.page.getByTestId('home-last-result').click();
      await expectScreen(host.page, 'scores');
      expect(await readScoreRows(host.page)).toEqual(expected);
      await host.page.reload();
      await expectScreen(host.page, 'home');
      await host.page.getByTestId('home-last-result').click();
      expect(await readScoreRows(host.page)).toEqual(expected);

      // Oyuncu telefonlarında skor hiç oluşmaz.
      for (const phone of phones.slice(1)) {
        await expectNoScoreboard(phone.page, `oyun bitti, ${NAMES5[phone.index]}`);
        expect((await readState(phone.page)).lastResult ?? null).toBeNull();
      }
      expect(errors).toEqual([]);
    } finally {
      await game.close();
    }
  });

  test('oyun sürerken skor tablosuna hiçbir yoldan ulaşılamaz (ana ekran, geri/ileri, yenileme, geçmişle oynama)', async ({ page, browser, browserName, baseURL }) => {
    const game = await startGame({ page, browser, browserName, baseURL }, { hostIndex: 2, spyMode: 1, players: [0] });
    const { phones } = game;
    const host = phones[0];
    try {
      await endRound(host.page, 'W');
      await endRound(host.page, 'W');
      for (const phone of phones) {
        const p = phone.page;
        const label = phone.isHost ? 'kurucu' : 'oyuncu';
        await expectNoScoreboard(p, label);

        // Ana ekran: bitmiş oyun yokken "Son oyunun sonucu" yok.
        await p.getByTestId('game-menu').click();
        await p.getByRole('menuitem', { name: 'Ana ekran' }).click();
        await expectScreen(p, 'home');
        await expect(p.getByTestId('home-last-result'), `${label}: süren oyunun sonucu görülemez`).toHaveCount(0);
        await expectNoScoreboard(p, `${label} ana ekran`);

        // Ayarlar ve "Nasıl oynanır" ekranlarında da yok.
        await p.getByTestId('home-settings').click();
        await expectScreen(p, 'settings');
        await expectNoScoreboard(p, `${label} ayarlar`);
        await p.goBack();
        await expectScreen(p, 'home');
        await p.getByTestId('home-howto').click();
        await expectScreen(p, 'howto');
        await expect(p.getByTestId('scores-table')).toHaveCount(0);
        await p.goBack();
        await expectScreen(p, 'home');

        // Geri / ileri
        await p.getByTestId('home-continue').click();
        await expectScreen(p, 'game');
        await p.goBack();
        await expectNoScoreboard(p, `${label} geri`);
        await p.goForward();
        await expectNoScoreboard(p, `${label} ileri`);

        // Yenileme
        await reloadInto(p, 'game');
        await expectNoScoreboard(p, `${label} yenileme`);
        // Yeni sekmede (taze açılış) ana ekran: süren oyunun sonucu yine yok.
        const fresh = await p.context().newPage();
        await fresh.goto('./');
        await expectScreen(fresh, 'home');
        await expect(fresh.getByTestId('home-continue')).toBeVisible();
        await expectNoScoreboard(fresh, `${label} taze açılış`);
        await expect(fresh.getByTestId('home-last-result')).toHaveCount(0);
        await fresh.close();

        // Geçmiş kaydıyla oynama: "scores" ekranı istenirse ana ekrana düşer.
        await p.evaluate(() => {
          history.pushState({ spy: 1, screen: 'scores', params: { celebrate: true }, slot: 1 }, '');
          history.pushState({ spy: 1, screen: 'home', params: null, slot: 1 }, '');
          history.back();
        });
        await expect.poll(() => p.evaluate(() => history.state && history.state.screen)).toBe('scores');
        await expectNoScoreboard(p, `${label} sahte geçmiş kaydı`);
        await expectScreen(p, 'home');
        // Adrese #scores / ?screen=scores yazmak da işe yaramaz.
        await p.goto('./#scores');
        await expectNoScoreboard(p, `${label} #scores`);
        await p.goto('./?screen=scores');
        await expectNoScoreboard(p, `${label} ?screen=scores`);
        await ensureScreen(p, 'game');
        // Kurucu iki tur bitirdi (3. turda); oyuncu kendi telefonunda hâlâ 1. turda.
        await expect(p.getByTestId('game-round')).toHaveText(phone.isHost ? '3' : '1');
      }
    } finally {
      await game.close();
    }
  });

  test('"Son oyunun sonucu" yeni oyun sürerken yalnızca ÖNCEKİ bitmiş oyunu gösterir', async ({ page }) => {
    // 1. oyun: 3 oyuncu, 1 casus, iki tur W → bitir.
    await createGame(page, { names: ['Zeynep', 'Ömer', 'Şule'], me: 0, spyMode: 1 });
    const config1 = (await readGame(page)).config;
    await page.getByTestId('dist-start').click();
    await endRound(page, 'W');
    await endRound(page, 'W');
    await finishGame(page);
    const expected1 = expectedScoreRows(computeScores(config1, { 0: 'W', 1: 'W' }));
    expect(await readScoreRows(page)).toEqual(expected1);
    await page.getByTestId('scores-home').click();

    // 2. oyun: farklı oyuncular; turlar oynanır.
    await createGame(page, { names: NAMES5, me: 0, spyMode: 2, navigate: false });
    const config2 = (await readGame(page)).config;
    expect(config2.sid).not.toBe(config1.sid);
    // Deste kalınan yerden devam eder: 1. oyun 3 kelime kullandı (tur 1, 2 ve açılan 3. tur).
    expect(config2.deckStart).toBe(config1.deckStart + 3);
    expect(config2.deckSeed).toEqual(config1.deckSeed);
    await page.getByTestId('dist-start').click();
    await endRound(page, 'W');
    await endRound(page, 'L');

    await page.getByTestId('game-menu').click();
    await page.getByRole('menuitem', { name: 'Ana ekran' }).click();
    await expect(page.getByTestId('home-continue')).toBeVisible();
    await page.getByTestId('home-last-result').click();
    await expectScreen(page, 'scores');
    const shown = await readScoreRows(page);
    expect(shown, 'gösterilen tablo 1. oyunun tablosu').toEqual(expected1);
    expect(shown.map((r) => r.name).sort()).toEqual(['Zeynep', 'Ömer', 'Şule'].sort());
    const scoreText = await visibleText(page);
    for (const name of ['Çağrı', 'Işıl', 'Gülşen', 'İsmail', 'Ahmet']) {
      expect(hasWholeWord(scoreText, name), `süren oyunun oyuncusu (${name}) skor ekranında görünmez`).toBe(false);
    }
    // Süren oyun etkilenmez.
    await page.getByTestId('scores-home').click();
    await page.getByTestId('home-continue').click();
    await expect(page.getByTestId('game-round')).toHaveText('3');
    expect((await readGame(page)).results).toEqual({ 0: 'W', 1: 'L' });

    // 2. oyun bitince "Son oyunun sonucu" artık 2. oyunu gösterir.
    await finishGame(page);
    const expected2 = expectedScoreRows(computeScores(config2, { 0: 'W', 1: 'L' }));
    expect(await readScoreRows(page)).toEqual(expected2);
    await page.getByTestId('scores-home').click();
    await page.getByTestId('home-last-result').click();
    expect(await readScoreRows(page)).toEqual(expected2);
  });

  test('yenileme oyunun ortasında hiçbir şeyi kaybettirmez (kurucu: tur + sonuçlar; oyuncu: bağlılık + tur)', async ({ page, browser, browserName, baseURL }) => {
    const game = await startGame({ page, browser, browserName, baseURL }, { hostIndex: 4, spyMode: 1, players: [1] });
    const { phones, config } = game;
    const [host, player] = phones;
    try {
      await endRound(host.page, 'W');
      await endRound(host.page, 'L');
      await endRound(host.page, 'W');
      await player.page.getByTestId('game-next').click();
      await player.page.getByTestId('game-next').click();
      const hostRole = await peekRole(host.page);
      const playerRole = await peekRole(player.page);
      const hostBefore = await readGame(host.page);

      for (const phone of phones) {
        await reloadInto(phone.page, 'game');
        await expect(phone.page.getByTestId('game-me')).toHaveText(`Bu telefon: ${NAMES5[phone.index]}`);
      }
      await expect(host.page.getByTestId('game-round')).toHaveText('4');
      await expect(player.page.getByTestId('game-round')).toHaveText('3');
      expect(await readGame(host.page)).toEqual(hostBefore);
      expect(await peekRole(host.page)).toEqual(hostRole);
      expect(await peekRole(player.page)).toEqual(playerRole);

      await finishGame(host.page);
      expect(await readScoreRows(host.page)).toEqual(expectedScoreRows(computeScores(config, { 0: 'W', 1: 'L', 2: 'W' })));
    } finally {
      await game.close();
    }
  });
});
