// Linkler ve telefon kilidi: başka oyuncunun linki reddedilir; "Linki yapıştır" linkle açmakla aynı sonucu verir;
// payload adres çubuğundan temizlenir; bozuk / değiştirilmiş link hata gösterir; yeni oyun onay ister;
// kelime listesi sürümü farklı link "Uygulamayı güncelle" der.

import { test, expect } from '@playwright/test';
import { WORDS_VERSION } from '../../app/js/core/wordlist.js';
import { extractPayload } from '../../app/js/core/codec.js';
import { mutatePayload } from '../helpers/b64url.mjs';
import {
  NAMES5, SHARE_TEXT, STORAGE_KEY, trackErrors, craftGame, createGame, readLinks, expectScreen, expectCleanUrl,
  readGame, peekRole, contextOptions, PROFILE,
} from '../helpers/e2e.mjs';

const rawState = (page) => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
/** Karşılaştırma için oyunun zamana bağlı olmayan kısmı. */
const essence = (game) => game && { config: game.config, mode: game.mode, role: game.role, me: game.me, round: game.round, results: game.results };

async function pasteLink(page, text) {
  await page.getByTestId('home-paste').click();
  await expectScreen(page, 'paste');
  await page.getByTestId('paste-input').fill(text);
  await page.getByTestId('paste-submit').click();
}

async function goHome(page) {
  await page.getByTestId('game-menu').click();
  await page.getByRole('menuitem', { name: 'Ana ekran' }).click();
  await expectScreen(page, 'home');
}

test.describe('link açma', () => {
  test('link telefonu o oyuncuya bağlar ve payload adres çubuğundan temizlenir', async ({ page, baseURL }) => {
    const errors = trackErrors(page);
    const game = await craftGame(baseURL, { spyMode: 2 });
    await page.goto(game.links[2]);
    await expectScreen(page, 'game');
    await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Gülşen');
    await expect(page.getByTestId('toast')).toHaveText('Bu telefon: Gülşen');
    await expectCleanUrl(page);
    expect(new URL(page.url()).pathname).toMatch(/\/index\.html$/);
    // Geçmişte de payload kalmaz: geri/ileri ile adres çubuğuna geri gelmez.
    expect(await page.evaluate(() => JSON.stringify(history.state) + location.href)).not.toContain(extractPayload(game.links[2]));
    const stored = await readGame(page);
    expect(stored.config).toEqual(game.config);
    expect(stored.me).toBe(2);
    expect(stored.role).toBe('player');
    expect(stored.mode).toBe('multi');
    // Oyuncu telefonunda kurucu düğmeleri yok.
    await expect(page.getByTestId('game-end-round')).toHaveCount(0);
    await expect(page.getByTestId('game-finish')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('aynı link tekrar açılınca oyun sıfırlanmaz (tur korunur)', async ({ page, baseURL }) => {
    const game = await craftGame(baseURL);
    await page.goto(game.links[1]);
    await expectScreen(page, 'game');
    await page.getByTestId('game-next').click();
    await page.getByTestId('game-next').click();
    await expect(page.getByTestId('game-round')).toHaveText('3');
    // Aynı sekmede (hashchange) ve yeni sekmede (ilk yükleme)
    await page.goto(game.links[1]);
    await expectScreen(page, 'game');
    await expect(page.getByTestId('game-round')).toHaveText('3');
    await expectCleanUrl(page);
    const tab = await page.context().newPage();
    await tab.goto(game.links[1]);
    await expectScreen(tab, 'game');
    await expect(tab.getByTestId('game-round')).toHaveText('3');
    await expect(tab.getByTestId('game-me')).toHaveText('Bu telefon: Işıl');
    await expect(tab.getByTestId('dialog-locked')).toHaveCount(0);
    await expect(tab.getByTestId('dialog-new-game')).toHaveCount(0);
  });

  test('bağlı telefonda aynı oyundan başka oyuncunun linki reddedilir; hiçbir şey değişmez', async ({ page, baseURL }) => {
    const errors = trackErrors(page);
    const game = await craftGame(baseURL, { spyMode: 1 });
    await page.goto(game.links[1]); // bu telefon: Işıl
    await expectScreen(page, 'game');
    await page.getByTestId('game-next').click();
    await expect(page.getByTestId('game-round')).toHaveText('2');
    const before = await rawState(page);
    const roleBefore = await peekRole(page);

    // 1) Aynı sekmede başka linke gidilir (hashchange)
    await page.goto(game.links[3]); // İsmail'in linki
    const dialog = page.getByTestId('dialog-locked');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Işıl');
    await expect(dialog).toContainText('İsmail');
    await expectCleanUrl(page);
    expect(await rawState(page)).toBe(before);
    await page.getByTestId('locked-ok').click();
    await expect(dialog).toHaveCount(0);
    await expectScreen(page, 'game');
    await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Işıl');
    await expect(page.getByTestId('game-round')).toHaveText('2');
    expect(await peekRole(page)).toEqual(roleBefore);

    // 2) Yeni sekmede (ilk yükleme) — her diğer oyuncunun linkiyle
    for (const other of [0, 2, 3, 4]) {
      const tab = await page.context().newPage();
      await tab.goto(game.links[other]);
      const d = tab.getByTestId('dialog-locked');
      await expect(d).toBeVisible();
      await expect(d).toContainText('Işıl');
      await expect(d).toContainText(NAMES5[other]);
      await expectCleanUrl(tab);
      await tab.getByTestId('locked-ok').click();
      // Reddedilen linkin oyuncusuna dair hiçbir rol bilgisi ekranda yok; telefon hâlâ Işıl.
      await expectScreen(tab, 'home');
      await tab.getByTestId('home-continue').click();
      await expect(tab.getByTestId('game-me')).toHaveText('Bu telefon: Işıl');
      expect(await rawState(tab)).toBe(before);
      await tab.close();
    }
    expect(await rawState(page)).toBe(before);
    expect(errors).toEqual([]);
  });

  test('kurucunun telefonu kendi oyununun diğer linklerini açamaz (arayüzden kurulan oyun)', async ({ page }) => {
    await createGame(page, { names: NAMES5, me: 1, spyMode: 1 });
    const links = await readLinks(page);
    const before = await rawState(page);
    await page.goto(links[4]);
    const dialog = page.getByTestId('dialog-locked');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Işıl');
    await expect(dialog).toContainText('Ahmet');
    await page.getByTestId('locked-ok').click();
    expect(await rawState(page)).toBe(before);
    const game = await readGame(page);
    expect(game.role).toBe('host');
    expect(game.me).toBe(1);
  });

  test('başka bir oyunun linki: "Yeni oyun yüklensin mi?" — Vazgeç hiçbir şeyi değiştirmez, onay yeni oyunu yükler', async ({ page, baseURL }) => {
    const first = await craftGame(baseURL, { spyMode: 1 });
    const second = await craftGame(baseURL, { names: ['Zeynep', 'Ömer', 'Şule', 'Ümit'], spyMode: 0, showCategory: false });
    await page.goto(first.links[0]);
    await expectScreen(page, 'game');
    await page.getByTestId('game-next').click();
    const before = await rawState(page);

    await page.goto(second.links[2]);
    const dialog = page.getByTestId('dialog-new-game');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Şule');
    await expectCleanUrl(page);
    expect(await rawState(page)).toBe(before);
    await page.getByTestId('new-game-no').click();
    await expect(dialog).toHaveCount(0);
    expect(await rawState(page)).toBe(before);
    expect(essence(await readGame(page)).config).toEqual(first.config);

    await page.goto(second.links[2]);
    await expect(page.getByTestId('dialog-new-game')).toBeVisible();
    await page.getByTestId('new-game-yes').click();
    await expectScreen(page, 'game');
    await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Şule');
    await expect(page.getByTestId('game-round')).toHaveText('1');
    expect(await page.getByTestId('game-player').evaluateAll((els) => els.map((el) => el.textContent.trim()))).toEqual(['Zeynep', 'Ömer', 'Şule', 'Ümit']);
    const game = await readGame(page);
    expect(game.config).toEqual(second.config);
    expect(game.me).toBe(2);
    expect(game.role).toBe('player');
    // Artık yeni oyuna kilitli.
    await page.goto(second.links[0]);
    await expect(page.getByTestId('dialog-locked')).toBeVisible();
    await page.getByTestId('locked-ok').click();

    // Eski oyunun kilidi de sürer: orada Çağrı olan bu telefon, eski oyunun başka oyuncusunun linkini
    // yeni oyun yüklenmiş olsa da açamaz ("Yeni oyun yüklensin mi?" diye bile sorulmaz).
    const loaded = await rawState(page);
    await page.goto(first.links[3]);
    const locked = page.getByTestId('dialog-locked');
    await expect(locked).toBeVisible();
    await expect(locked).toContainText('Çağrı');
    await expect(locked).toContainText('İsmail');
    await expect(page.getByTestId('dialog-new-game')).toHaveCount(0);
    await page.getByTestId('locked-ok').click();
    expect(await rawState(page)).toBe(loaded);
    // Eski oyundaki KENDİ linki ise onayla geri yüklenir.
    await page.goto(first.links[0]);
    await expect(page.getByTestId('dialog-new-game')).toBeVisible();
    await page.getByTestId('new-game-yes').click();
    await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Çağrı');
    expect((await readGame(page)).config).toEqual(first.config);
  });

  test('değiştirilmiş (sıra numarası) / kısaltılmış / çöp link açık bir hata gösterir ve telefonu bağlamaz', async ({ page, baseURL }) => {
    const errors = trackErrors(page);
    const game = await craftGame(baseURL);
    const base = new URL('index.html', baseURL).href;
    const payload = extractPayload(game.links[1]);
    const forgedMe = mutatePayload(payload, (b) => {
      b[29] = (b[29] & 0xf0) | 3; // Işıl'ın linki elle İsmail'e çevrilmiş
    });
    const cases = {
      'sıra numarası değiştirilmiş': `${base}#j=${forgedMe}`,
      'sondan kısaltılmış': `${base}#j=${payload.slice(0, payload.length - 9)}`,
      'ortasından karakter değişmiş': `${base}#j=${payload.slice(0, 40)}${payload[40] === 'A' ? 'B' : 'A'}${payload.slice(41)}`,
      'çöp': `${base}#j=bu-bir-link-degil`,
      'boş': `${base}#j=`,
    };
    for (const [what, link] of Object.entries(cases)) {
      const tab = await page.context().newPage();
      const tabErrors = trackErrors(tab);
      await tab.goto(link);
      const dialog = tab.getByTestId('dialog-link-error');
      await expect(dialog, what).toBeVisible();
      await expect(dialog).toContainText(/link/i);
      await expectCleanUrl(tab);
      expect(await readGame(tab), `${what}: telefon bağlanmamalı`).toBeNull();
      await tab.getByTestId('link-error-ok').click();
      await expect(dialog).toHaveCount(0);
      await expectScreen(tab, 'home');
      await expect(tab.getByTestId('home-continue')).toHaveCount(0);
      expect(tabErrors, `${what}: konsol hatası`).toEqual([]);
      await tab.close();
    }
    // Bağlı telefonda bozuk link mevcut oyunu bozmaz.
    await page.goto(game.links[1]);
    await expectScreen(page, 'game');
    const before = await rawState(page);
    await page.goto(cases['sıra numarası değiştirilmiş']);
    await expect(page.getByTestId('dialog-link-error')).toBeVisible();
    await page.getByTestId('link-error-ok').click();
    expect(await rawState(page)).toBe(before);
    await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Işıl');
    expect(errors).toEqual([]);
  });

  test('sondaki "-" / "_" karakteri sohbet uygulamasında düşmüş link yine açılır; iki karakter eksikse açılmaz', async ({ page, browser, browserName, baseURL }) => {
    // Linkin son karakteri imzaya bağlıdır: '-' ve '_' ile biten birer link bulunana kadar oyun üret.
    const found = {};
    for (let i = 0; i < 4000 && !(found['-'] && found._); i++) {
      const game = await craftGame(baseURL, { names: ['Çağrı', 'Işıl', 'Gülşen'] });
      game.links.forEach((link, me) => {
        const last = link[link.length - 1];
        if ((last === '-' || last === '_') && !found[last]) found[last] = { link, me, config: game.config };
      });
    }
    expect(Object.keys(found).sort(), "'-' ve '_' ile biten örnek linkler").toEqual(['-', '_']);
    for (const [last, { link, me, config }] of Object.entries(found)) {
      const cut = link.slice(0, -1);
      expect(cut + last).toBe(link);
      // 1) Adresle açma
      const c1 = await browser.newContext(contextOptions(PROFILE[browserName], { baseURL }));
      const p1 = await c1.newPage();
      const errors = trackErrors(p1);
      await p1.goto(cut);
      await expectScreen(p1, 'game');
      await expect(p1.getByTestId('game-me'), `son karakter '${last}' düşmüş link`).toHaveText(`Bu telefon: ${config.names[me]}`);
      expect((await readGame(p1)).config).toEqual(config);
      expect((await readGame(p1)).me).toBe(me);
      await expectCleanUrl(p1);
      expect(errors).toEqual([]);
      await c1.close();
      // 2) Yapıştırma (mesajın devamında metin var: link sonundaki işaret bu yüzden dışarıda kalmış)
      const c2 = await browser.newContext(contextOptions(PROFILE[browserName], { baseURL }));
      const p2 = await c2.newPage();
      await p2.goto('./');
      await pasteLink(p2, `${SHARE_TEXT}\n${cut} ${last === '-' ? '- akşam görüşürüz' : ''}`);
      await expectScreen(p2, 'game');
      await expect(p2.getByTestId('game-me')).toHaveText(`Bu telefon: ${config.names[me]}`);
      // 3) İki karakter eksik: gerçek kısaltma → hata
      await p2.getByTestId('game-menu').click();
      await p2.getByRole('menuitem', { name: 'Ana ekran' }).click();
      const state = await rawState(p2);
      await p2.getByTestId('home-paste').click();
      await p2.getByTestId('paste-input').fill(link.slice(0, -2));
      await p2.getByTestId('paste-submit').click();
      await expect(p2.getByTestId('paste-error')).toBeVisible();
      expect(await rawState(p2)).toBe(state);
      await c2.close();
    }
    await page.goto('./');
  });

  test('kelime listesi sürümü farklı link: "Uygulamayı güncelle" uyarısı; telefon bağlanmaz', async ({ page, baseURL }) => {
    const stale = await craftGame(baseURL, { patch: { wordsVersion: (WORDS_VERSION ^ 0x00000100) >>> 0 } });
    await page.goto(stale.links[1]);
    const dialog = page.getByTestId('dialog-update-required');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/güncelle/i);
    await expect(page.getByTestId('update-required-reload')).toBeVisible();
    expect(await readGame(page)).toBeNull();
    await page.getByTestId('update-required-close').click();
    await expect(dialog).toHaveCount(0);
    await expectScreen(page, 'home');
    await expect(page.getByTestId('home-continue')).toHaveCount(0);
    await expectCleanUrl(page);

    // Oyunu olan telefonda da mevcut oyun korunur.
    const good = await craftGame(baseURL);
    await page.goto(good.links[0]);
    await expectScreen(page, 'game');
    const before = await rawState(page);
    await page.goto(stale.links[1]);
    await expect(page.getByTestId('dialog-update-required')).toBeVisible();
    await page.getByTestId('update-required-close').click();
    expect(await rawState(page)).toBe(before);
  });
});

test.describe('"Linki yapıştır"', () => {
  test('yapıştırmak, linki açmakla aynı sonucu verir (tam link, WhatsApp mesajı, çıplak payload)', async ({ page, browser, browserName, baseURL }) => {
    const game = await craftGame(baseURL, { spyMode: 2 });
    // Referans: linki adresle açan telefon
    await page.goto(game.links[3]);
    await expectScreen(page, 'game');
    const viaUrl = essence(await readGame(page));
    const roleViaUrl = await peekRole(page);

    const variants = {
      'tam link': game.links[3],
      'WhatsApp mesajı': `${SHARE_TEXT}\n${game.links[3]}`,
      'çıplak payload': extractPayload(game.links[3]),
      'başında/sonunda boşluk ve satır sonu': `\n  ${game.links[3]}  \n`,
    };
    for (const [what, text] of Object.entries(variants)) {
      const context = await browser.newContext(contextOptions(PROFILE[browserName], { baseURL }));
      const p = await context.newPage();
      const errors = trackErrors(p);
      await p.goto('./');
      await pasteLink(p, text);
      await expectScreen(p, 'game');
      await expect(p.getByTestId('game-me'), what).toHaveText('Bu telefon: İsmail');
      await expect(p.getByTestId('toast')).toHaveText('Bu telefon: İsmail');
      expect(essence(await readGame(p)), `${what}: depodaki oyun linkle açılanla aynı`).toEqual(viaUrl);
      expect(await peekRole(p), `${what}: rol aynı`).toEqual(roleViaUrl);
      expect(await p.getByTestId('game-first-asker').getAttribute('data-index')).toBe(await page.getByTestId('game-first-asker').getAttribute('data-index'));
      expect(errors).toEqual([]);
      await context.close();
    }
  });

  test('yapıştırılan başka oyuncu linki reddedilir; başka oyunun linki onay ister (linkle açmakla aynı)', async ({ page, baseURL }) => {
    const first = await craftGame(baseURL);
    const second = await craftGame(baseURL, { names: ['Zeynep', 'Ömer', 'Şule'] });
    await page.goto('./');
    await pasteLink(page, first.links[4]); // bu telefon: Ahmet
    await expectScreen(page, 'game');
    await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Ahmet');
    const before = await rawState(page);

    // Aynı link tekrar yapıştırılırsa oyuna döner, sıfırlamaz.
    await page.getByTestId('game-next').click();
    const progressed = await rawState(page);
    await goHome(page);
    await pasteLink(page, first.links[4]);
    await expectScreen(page, 'game');
    await expect(page.getByTestId('game-round')).toHaveText('2');
    expect(await rawState(page)).toBe(progressed);
    expect(progressed).not.toBe(before);

    // Başka oyuncunun linki → kilit
    await goHome(page);
    await pasteLink(page, `${SHARE_TEXT}\n${first.links[0]}`);
    const locked = page.getByTestId('dialog-locked');
    await expect(locked).toBeVisible();
    await expect(locked).toContainText('Ahmet');
    await expect(locked).toContainText('Çağrı');
    await page.getByTestId('locked-ok').click();
    expect(await rawState(page)).toBe(progressed);

    // Başka oyunun linki → onay; Vazgeç → değişmez
    await page.getByTestId('paste-input').fill(second.links[1]);
    await page.getByTestId('paste-submit').click();
    await expect(page.getByTestId('dialog-new-game')).toBeVisible();
    await page.getByTestId('new-game-no').click();
    expect(await rawState(page)).toBe(progressed);
    await expectScreen(page, 'paste');

    // Onay → yeni oyun
    await page.getByTestId('paste-submit').click();
    await page.getByTestId('new-game-yes').click();
    await expectScreen(page, 'game');
    await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Ömer');
    expect((await readGame(page)).config).toEqual(second.config);
  });

  test('bozuk / değiştirilmiş / boş metin: hata yapıştırma ekranında satır içi gösterilir; telefon bağlanmaz', async ({ page, baseURL }) => {
    const errors = trackErrors(page);
    const game = await craftGame(baseURL);
    const payload = extractPayload(game.links[1]);
    const base = new URL('index.html', baseURL).href;
    const forged = `${base}#j=${mutatePayload(payload, (b) => { b[29] = (b[29] & 0xf0) | 2; })}`;
    await page.goto('./');
    await page.getByTestId('home-paste').click();
    const error = page.getByTestId('paste-error');
    await expect(error).toBeHidden();

    for (const [what, text] of Object.entries({
      'boş': '',
      'link içermeyen metin': 'Akşam oyuna geliyor musun? 🙂',
      'değiştirilmiş link': forged,
      'kısaltılmış link': game.links[1].slice(0, -12),
      'sürümü farklı': `${base}#j=${mutatePayload(payload, (b) => { b[0] = 7; })}`,
    })) {
      await page.getByTestId('paste-input').fill(text);
      await page.getByTestId('paste-submit').click();
      await expect(error, what).toBeVisible();
      await expect(error, what).not.toBeEmpty();
      await expect(page.getByTestId('dialog-link-error'), `${what}: yapıştırmada diyalog değil satır içi hata`).toHaveCount(0);
      await expectScreen(page, 'paste');
      expect(await readGame(page), what).toBeNull();
    }
    // Yazmaya başlayınca hata kaybolur; doğru link sonra çalışır.
    await page.getByTestId('paste-input').fill(game.links[1]);
    await expect(error).toBeHidden();
    await page.getByTestId('paste-submit').click();
    await expectScreen(page, 'game');
    await expect(page.getByTestId('game-me')).toHaveText('Bu telefon: Işıl');
    expect(errors).toEqual([]);
  });

  test('yapıştırılan sürümü farklı link de "Uygulamayı güncelle" der', async ({ page, baseURL }) => {
    const stale = await craftGame(baseURL, { patch: { wordsVersion: (WORDS_VERSION + 1) >>> 0 } });
    await page.goto('./');
    await pasteLink(page, stale.links[0]);
    await expect(page.getByTestId('dialog-update-required')).toBeVisible();
    await page.getByTestId('update-required-close').click();
    expect(await readGame(page)).toBeNull();
  });
});
