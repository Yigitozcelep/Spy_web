// Karışık oyun: kurucu 5 oyunculu oyun açar; 4 oyuncunun linki ayrı tarayıcı bağlamlarında açılır —
// bir kısmı iPhone 14 (WebKit), bir kısmı Pixel 7 (Chromium), çalışan projeden bağımsız olarak.
// Hepsinde aynı isimler ve aynı ilk soran görünür; casus sayısı doğru, casus olmayanların kelimesi aynıdır.

import { test, expect } from '@playwright/test';
import { computeRound } from '../../app/js/core/game.js';
import { WORDS_VERSION } from '../../app/js/core/wordlist.js';
import {
  NAMES5, PROFILE, contextOptions, trackErrors, createGame, readLinks, decodeLink, expectScreen, expectCleanUrl,
  peekRole, endRound, launchOtherEngine, visibleText, readGame, expectTextsLack,
} from '../helpers/e2e.mjs';

/**
 * Kurucu + 4 oyuncu telefonu hazırlar. Oyuncu telefonları iki motora dağıtılır:
 * çalışan projenin motoru ve diğer motor (her biri kendi doğal profiliyle).
 */
async function openPhones({ page, browser, browserName, baseURL }, { hostIndex, spyMode, showCategory }) {
  const errors = { host: trackErrors(page) };
  await createGame(page, { names: NAMES5, me: hostIndex, spyMode, showCategory });
  const links = await readLinks(page);
  expect(Object.keys(links).map(Number).sort()).toEqual([0, 1, 2, 3, 4].filter((i) => i !== hostIndex));

  const other = await launchOtherEngine(browserName);
  const engines = [
    { name: browserName, browser, device: PROFILE[browserName] },
    { name: other.name, browser: other.browser, device: other.device },
  ];
  const phones = [];
  const contexts = [];
  let k = 0;
  for (const [indexText, link] of Object.entries(links)) {
    const index = Number(indexText);
    const engine = engines[k++ % 2]; // sırayla: aynı motor, diğer motor, aynı motor, diğer motor
    const context = await engine.browser.newContext(contextOptions(engine.device, { baseURL }));
    contexts.push(context);
    const p = await context.newPage();
    errors[`${NAMES5[index]} (${engine.name})`] = trackErrors(p);
    await p.goto(link);
    await expectScreen(p, 'game');
    await expect(p.getByTestId('toast')).toHaveText(`Bu telefon: ${NAMES5[index]}`);
    await expectCleanUrl(p);
    phones.push({ index, page: p, engine: engine.name, isHost: false });
  }
  // Kurucunun configi = herhangi bir linkten çözülen config.
  const { config } = await decodeLink(Object.values(links)[0]);
  expect(config.names).toEqual(NAMES5);
  expect(config.wordsVersion).toBe(WORDS_VERSION);

  await page.getByTestId('dist-start').click();
  await expectScreen(page, 'game');
  phones.push({ index: hostIndex, page, engine: browserName, isHost: true });
  phones.sort((a, b) => a.index - b.index);

  const cleanup = async () => {
    for (const c of contexts) await c.close();
    await other.browser.close();
  };
  return { phones, config, links, errors, cleanup, engines: engines.map((e) => e.name) };
}

async function phoneHeader(phone) {
  const p = phone.page;
  return {
    me: await p.getByTestId('game-me').textContent(),
    round: await p.getByTestId('game-round').textContent(),
    names: await p.getByTestId('game-player').evaluateAll((els) => els.map((el) => el.textContent.trim())),
    indexes: await p.getByTestId('game-player').evaluateAll((els) => els.map((el) => Number(el.dataset.index))),
    askerIndex: Number(await p.getByTestId('game-first-asker').getAttribute('data-index')),
    askerText: await p.getByTestId('game-first-asker').textContent(),
  };
}

test.describe('karışık oyun (Android + iPhone telefonlar)', () => {
  test('sabit 2 casus: aynı isimler, aynı ilk soran, doğru casus sayısı, casus olmayanların kelimesi aynı', async ({ page, browser, browserName, baseURL }) => {
    test.slow();
    const game = await openPhones({ page, browser, browserName, baseURL }, { hostIndex: 0, spyMode: 2, showCategory: true });
    const { phones, config } = game;
    try {
      // İki motor da gerçekten kullanılıyor.
      expect(new Set(phones.map((p) => p.engine)).size).toBe(2);
      expect(phones.filter((p) => p.engine === 'webkit').length).toBeGreaterThanOrEqual(2);
      expect(phones.filter((p) => p.engine === 'chromium').length).toBeGreaterThanOrEqual(2);

      const results = ['W', 'L', 'P'];
      for (let r = 0; r < results.length; r++) {
        const truth = computeRound(config, r);
        const views = [];
        for (const phone of phones) {
          const head = await phoneHeader(phone);
          const who = `tur ${r + 1}, ${NAMES5[phone.index]} (${phone.engine})`;
          expect(head.round, who).toBe(String(r + 1));
          expect(head.me, who).toBe(`Bu telefon: ${NAMES5[phone.index]}`);
          expect(head.names, `${who}: oyuncu listesi her telefonda aynı sırada`).toEqual(NAMES5);
          expect(head.indexes).toEqual([0, 1, 2, 3, 4]);
          expect(head.askerIndex, `${who}: ilk soran`).toBe(truth.firstAsker);
          expect(head.askerText, who).toBe(`İlk soruyu soran: ${NAMES5[truth.firstAsker]}`);
          // Sabit modda sayı herkese gösterilir.
          await expect(phone.page.getByTestId('game-spy-count')).toHaveText('Bu turda 2 casus var');
          views.push({ phone, role: await peekRole(phone.page) });
        }
        // Casus sayısı doğru ve tam olarak beklenen kişiler.
        const spies = views.filter((v) => v.role.isSpy).map((v) => v.phone.index);
        expect(spies, `tur ${r + 1}: casuslar`).toEqual(truth.spies);
        expect(spies).toHaveLength(2);
        // Casus olmayanların hepsi aynı kelimeyi ve kategoriyi görür.
        const innocents = views.filter((v) => !v.role.isSpy);
        expect(new Set(innocents.map((v) => v.role.word)).size, `tur ${r + 1}: kelime herkeste aynı`).toBe(1);
        for (const v of innocents) {
          expect(v.role.word).toBe(truth.word);
          expect(v.role.category).toBe(truth.category);
          expect(v.role.spyLabel).toBeNull();
        }
        // Casus: "Sen casussun" + (ayar açık) kategori; kelime yok.
        for (const v of views.filter((x) => x.role.isSpy)) {
          expect(v.role.spyLabel).toBe('Sen casussun');
          expect(v.role.word).toBeNull();
          expect(v.role.category).toBe(truth.category);
          expectTextsLack(v.role.texts, truth.word, `tur ${r + 1}: casusun kartı`);
        }
        // Tur sonu yalnızca kurucuda; oyuncular oku kullanır.
        for (const phone of phones) {
          if (phone.isHost) continue;
          await expect(phone.page.getByTestId('game-end-round')).toHaveCount(0);
          await expect(phone.page.getByTestId('game-finish')).toHaveCount(0);
        }
        const host = phones.find((p) => p.isHost);
        await endRound(host.page, results[r]);
        for (const phone of phones) {
          if (phone.isHost) continue;
          await phone.page.getByTestId('game-next').click();
          await expect(phone.page.getByTestId('game-round')).toHaveText(String(r + 2));
        }
      }
      // Geri oku: önceki turun görünümü aynen geri gelir (senkron kontrolü).
      const player = phones.find((p) => !p.isHost);
      await player.page.getByTestId('game-prev').click();
      await expect(player.page.getByTestId('game-round')).toHaveText(String(results.length));
      const back = computeRound(config, results.length - 1);
      await expect(player.page.getByTestId('game-first-asker')).toHaveAttribute('data-index', String(back.firstAsker));

      for (const [who, list] of Object.entries(game.errors)) expect(list, `${who}: konsol / sayfa hatası`).toEqual([]);
    } finally {
      await game.cleanup();
    }
  });

  test('Random mod: casus sayısı hiçbir telefonda yazmaz; casuslar Node hesabıyla aynı; kategori kapalıyken casus hiçbir şey görmez', async ({ page, browser, browserName, baseURL }) => {
    test.slow();
    const game = await openPhones({ page, browser, browserName, baseURL }, { hostIndex: 3, spyMode: 0, showCategory: false });
    const { phones, config } = game;
    try {
      expect(config.spyMode).toBe(0);
      expect(config.showCategory).toBe(false);
      const host = phones.find((p) => p.isHost);
      expect(host.index).toBe(3);
      const stored = await readGame(host.page);
      expect(stored.config).toEqual(config);

      const counts = new Set();
      for (let r = 0; r < 3; r++) {
        const truth = computeRound(config, r);
        counts.add(truth.spyCount);
        const views = [];
        for (const phone of phones) {
          const who = `tur ${r + 1}, ${NAMES5[phone.index]} (${phone.engine})`;
          await expect(phone.page.getByTestId('game-round')).toHaveText(String(r + 1));
          await expect(phone.page.getByTestId('game-first-asker'), who).toHaveAttribute('data-index', String(truth.firstAsker));
          // Random modda casus sayısı kimseye gösterilmez: öğe yok (ya da gizli) ve metinde sayı geçmez.
          const count = phone.page.getByTestId('game-spy-count');
          if ((await count.count()) > 0) await expect(count).toBeHidden();
          const text = await visibleText(phone.page);
          expect(text, who).not.toMatch(/\d+\s*casus/i);
          expect(text, who).not.toMatch(/casus sayısı/i);
          const role = await peekRole(phone.page);
          expect(role.text, `${who}: rol kartında da casus sayısı yok`).not.toMatch(/\d+\s*casus/i);
          views.push({ phone, role });
        }
        const spies = views.filter((v) => v.role.isSpy).map((v) => v.phone.index);
        expect(spies, `tur ${r + 1}: casuslar`).toEqual(truth.spies);
        expect(spies.length).toBeGreaterThanOrEqual(1);
        expect(spies.length).toBeLessThanOrEqual(4);
        for (const v of views) {
          if (v.role.isSpy) {
            expect(v.role.word).toBeNull();
            expect(v.role.category, 'kategori ayarı kapalı: casus kategoriyi görmez').toBeNull();
            expectTextsLack(v.role.texts, truth.word, `tur ${r + 1}: casusun kartı`);
            expectTextsLack(v.role.texts, truth.category, `tur ${r + 1}: casusun kartı (kategori kapalı)`);
            // Kartta yalnızca sabit metin var: "Sen casussun" + en çok iki satır açıklama; kategori öğesi yok.
            expect(v.role.texts).toContain('Sen casussun');
            expect(v.role.texts.length).toBeLessThanOrEqual(3);
          } else {
            expect(v.role.word).toBe(truth.word);
            expect(v.role.category).toBe(truth.category);
          }
        }
        await endRound(host.page, 'P');
        const after = await visibleText(host.page);
        expect(after).not.toMatch(/\d+\s*casus/i);
        for (const phone of phones) {
          if (!phone.isHost) await phone.page.getByTestId('game-next').click();
        }
      }
      for (const [who, list] of Object.entries(game.errors)) expect(list, `${who}: konsol / sayfa hatası`).toEqual([]);
    } finally {
      await game.cleanup();
    }
  });
});
