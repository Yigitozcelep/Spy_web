// "Basılı tut ve gör": basınca kart görünür; bırakınca ya da iptal olunca gizlenir; metin seçimi oluşmaz;
// uzun basma menüsü (contextmenu) engellenir. Gizliyken rol içeriğinin DOM'u boştur.

import { test, expect } from '@playwright/test';
import { roleFor, computeRound, deckOrder } from '../../app/js/core/game.js';
import { WORDS } from '../../app/js/words.js';
import {
  trackErrors, craftGame, expectScreen, expectRoleHidden, readRole, peekRole, createGame, contextOptions, PROFILE,
  expectNoSecret, domTextNodes, hasWholeWord, isAmbiguousSecret, NAMES5,
} from '../helpers/e2e.mjs';

const ME = 1;

async function openPlayer(page, baseURL, options = {}) {
  const game = await craftGame(baseURL, { spyMode: 1, ...options });
  await page.goto(game.links[ME]);
  await expectScreen(page, 'game');
  return game;
}

async function center(page) {
  const card = page.getByTestId('role-card');
  await card.scrollIntoViewIfNeeded();
  const box = await card.boundingBox();
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), box };
}

const pointerInit = (pt, extra = {}) => ({
  bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1,
  clientX: pt.x, clientY: pt.y, ...extra,
});

async function expectRevealed(page) {
  const content = page.getByTestId('role-content');
  await expect(content).toHaveAttribute('aria-hidden', 'false');
  await expect(content).not.toHaveAttribute('hidden');
  await expect(content).toHaveAttribute('data-spy', /^(true|false)$/);
  await expect(content).not.toBeEmpty();
}

const selectionText = (page) => page.evaluate(() => String(window.getSelection ? window.getSelection().toString() : ''));

test.describe('basılı tut ve gör', () => {
  test('gizliyken DOM boş; basınca rol görünür (Node hesabıyla aynı); bırakınca silinir', async ({ page, baseURL }) => {
    const errors = trackErrors(page);
    const game = await openPlayer(page, baseURL, { spyMode: 2 });
    for (let r = 0; r < 6; r++) {
      await expect(page.getByTestId('game-round')).toHaveText(String(r + 1));
      await expectRoleHidden(page);
      // Gizliyken sayfanın hiçbir yerinde (gizli öğeler dahil) kelime / rol metni yok.
      const truth = computeRound(game.config, r);
      await expectNoSecret(page, truth.word, `tur ${r + 1}: kelime`, { names: game.config.names });
      expect((await domTextNodes(page)).filter((t) => hasWholeWord(t, 'Sen casussun')), 'gizliyken rol metni DOM da yok').toEqual([]);
      await expect(page.locator('[data-testid="role-word"], [data-testid="role-category"], [data-testid="role-spy-label"]')).toHaveCount(0);

      const pt = await center(page);
      await page.mouse.move(pt.x, pt.y);
      await page.mouse.down();
      await expectRevealed(page);
      const role = await readRole(page);
      const expected = roleFor(game.config, r, ME);
      expect(role.isSpy).toBe(expected.isSpy);
      expect(role.word).toBe(expected.word);
      expect(role.category).toBe(expected.category);
      expect(role.spyLabel).toBe(expected.isSpy ? 'Sen casussun' : null);
      await expect(page.getByTestId('role-card')).toHaveClass(/is-revealed/);
      // Basılıyken de metin seçilmez.
      expect(await selectionText(page)).toBe('');
      await page.mouse.up();
      await expectRoleHidden(page);
      await expect(page.getByTestId('role-card')).not.toHaveClass(/is-revealed/);
      expect(await selectionText(page)).toBe('');
      await page.getByTestId('game-next').click();
    }
    expect(errors).toEqual([]);
  });

  test('uzun basış: kart basılı kaldıkça açık kalır; metin seçimi / büyüteç için gereken seçim oluşmaz', async ({ page, baseURL }) => {
    await openPlayer(page, baseURL);
    const pt = await center(page);
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.down();
    await expectRevealed(page);
    await page.waitForTimeout(650); // uzun basma eşiğinin (≈500 ms) ötesi — kaçınılmaz bekleme
    await expectRevealed(page);
    expect(await selectionText(page)).toBe('');
    // Kart içinde parmak hafifçe kayarsa açık kalır ve seçim oluşmaz.
    await page.mouse.move(pt.x + 12, pt.y + 8, { steps: 4 });
    await expectRevealed(page);
    expect(await selectionText(page)).toBe('');
    await page.mouse.up();
    await expectRoleHidden(page);
    expect(await selectionText(page)).toBe('');

    // Çift tıklama (kelime seçme hareketi) da seçim bırakmaz.
    await page.mouse.dblclick(pt.x, pt.y);
    await expectRoleHidden(page);
    expect(await selectionText(page)).toBe('');
    // Sürükleyerek seçme denemesi: kartın içinden dışına.
    await page.mouse.move(pt.x - 40, pt.y);
    await page.mouse.down();
    await page.mouse.move(pt.x + 60, pt.y + 10, { steps: 5 });
    expect(await selectionText(page)).toBe('');
    await page.mouse.up();
    expect(await selectionText(page)).toBe('');
    await expectRoleHidden(page);
  });

  test('parmak kartın dışına kayarsa ya da kart dışında kalkarsa gizlenir', async ({ page, baseURL }) => {
    await openPlayer(page, baseURL);
    const pt = await center(page);
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.down();
    await expectRevealed(page);
    await page.mouse.move(pt.x, Math.max(2, pt.box.y - 60), { steps: 6 }); // kartın üstüne, dışarı
    await expectRoleHidden(page);
    await page.mouse.up();
    await expectRoleHidden(page);
    // Dışarıda basıp kartın üstüne sürüklemek kartı AÇMAZ (yalnızca kartın üstünde basmak açar).
    await page.mouse.move(pt.x, Math.max(2, pt.box.y - 60));
    await page.mouse.down();
    await page.mouse.move(pt.x, pt.y, { steps: 4 });
    await expectRoleHidden(page);
    await page.mouse.up();
    await expectRoleHidden(page);
  });

  test('pointercancel / touchcancel / pointerleave / lostpointercapture gelince gizlenir', async ({ page, baseURL }) => {
    await openPlayer(page, baseURL);
    const card = page.getByTestId('role-card');
    const pt = await center(page);
    for (const cancel of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture', 'touchcancel']) {
      await card.dispatchEvent('pointerdown', pointerInit(pt));
      await expectRevealed(page);
      if (cancel === 'touchcancel') {
        await card.evaluate((el) => el.dispatchEvent(new Event('touchcancel', { bubbles: true, cancelable: true })));
      } else {
        await card.dispatchEvent(cancel, pointerInit(pt, { buttons: 0 }));
      }
      await expectRoleHidden(page);
    }
    // Pencereye giden iptal (parmak başka öğenin üstündeyken sistem hareketi iptal etti).
    for (const type of ['pointercancel', 'pointerup']) {
      await card.dispatchEvent('pointerdown', pointerInit(pt));
      await expectRevealed(page);
      await page.evaluate((t) => window.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 7, pointerType: 'touch' })), type);
      await expectRoleHidden(page);
    }
  });

  test('sayfa arka plana gidince / pencere odağı kaybedince / tur değişince gizlenir', async ({ page, baseURL }) => {
    await openPlayer(page, baseURL);
    const card = page.getByTestId('role-card');
    const pt = await center(page);
    const steps = {
      visibilitychange: () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))),
      'window blur': () => page.evaluate(() => window.dispatchEvent(new Event('blur'))),
      pagehide: () => page.evaluate(() => window.dispatchEvent(new Event('pagehide'))),
      'kart blur': () => card.evaluate((el) => el.dispatchEvent(new FocusEvent('blur'))),
    };
    for (const [what, hide] of Object.entries(steps)) {
      await card.dispatchEvent('pointerdown', pointerInit(pt));
      await expectRevealed(page);
      await hide();
      const content = page.getByTestId('role-content');
      await expect(content, what).toHaveAttribute('aria-hidden', 'true');
      await expectRoleHidden(page);
    }
    // Kart açıkken (parmak hâlâ basılı) sonraki tura geçilirse eski rol ekranda kalmaz.
    await card.dispatchEvent('pointerdown', pointerInit(pt));
    await expectRevealed(page);
    await page.getByTestId('game-next').click();
    await expect(page.getByTestId('game-round')).toHaveText('2');
    await expectRoleHidden(page);
  });

  test('contextmenu / selectstart / dragstart engellenir; CSS seçimi ve uzun basma balonunu kapatır', async ({ page, baseURL, browserName }) => {
    await openPlayer(page, baseURL);
    const card = page.getByTestId('role-card');
    const prevented = await card.evaluate((el) => {
      const out = {};
      for (const type of ['contextmenu', 'selectstart', 'dragstart']) {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        const notCancelled = el.dispatchEvent(ev);
        out[type] = ev.defaultPrevented && !notCancelled;
      }
      // Kartın içindeki öğelerde de (olay yukarı taşınır).
      const inner = el.querySelector('*');
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      inner.dispatchEvent(ev);
      out.innerContextmenu = ev.defaultPrevented;
      return out;
    });
    expect(prevented).toEqual({ contextmenu: true, selectstart: true, dragstart: true, innerContextmenu: true });

    // Gerçek sağ tık / uzun basma menüsü girişimi: kart açılmaz, menü olayı iptal edilir.
    await page.evaluate(() => {
      window.__ctx = [];
      document.addEventListener('contextmenu', (e) => window.__ctx.push(e.defaultPrevented));
    });
    await card.click({ button: 'right' });
    await expect.poll(() => page.evaluate(() => window.__ctx.length)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.__ctx.every(Boolean))).toBe(true);
    await expectRoleHidden(page);

    // Açıkken de seçim/menü kapalı (rol metninin kendisi dahil).
    const pt = await center(page);
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.down();
    await expectRevealed(page);
    const styles = await page.evaluate(() => {
      const read = (el) => {
        const cs = getComputedStyle(el);
        return {
          userSelect: cs.userSelect || cs.webkitUserSelect,
          webkitUserSelect: cs.webkitUserSelect,
          touchCallout: cs.webkitTouchCallout,
          touchAction: cs.touchAction,
        };
      };
      const card = document.querySelector('[data-testid="role-card"]');
      const content = document.querySelector('[data-testid="role-content"]');
      const leaf = content.querySelector('[data-testid="role-word"], [data-testid="role-spy-label"]');
      return { card: read(card), content: read(content), leaf: read(leaf) };
    });
    await page.mouse.up();
    for (const [where, s] of Object.entries(styles)) {
      expect(s.userSelect, `${where}: user-select`).toBe('none');
      if (s.webkitUserSelect !== undefined && s.webkitUserSelect !== '') expect(s.webkitUserSelect, `${where}: -webkit-user-select`).toBe('none');
      // -webkit-touch-callout yalnızca iOS Safari'de vardır; destekleyen motorda 'none' olmalı.
      if (s.touchCallout !== undefined && s.touchCallout !== '') expect(s.touchCallout, `${where}: -webkit-touch-callout`).toBe('none');
    }
    expect(styles.card.touchAction, 'kart üzerinde touch-action: none').toBe('none');
    // Stil sayfasında kural gerçekten yazılı (WebKit masaüstü yapısı özelliği hesaplanmış stilde göstermeyebilir).
    const css = await (await page.request.get('./css/style.css')).text();
    expect(css).toMatch(/-webkit-touch-callout:\s*none/);
    expect(css).toMatch(/-webkit-user-select:\s*none/);
    expect(browserName).toMatch(/chromium|webkit/);
  });

  test('casusun kartı ile casus olmayanın kartı uzaktan ayırt edilemez: zemin, çerçeve, renk ve boyut aynı; yalnızca yazı farklı', async ({ page, browser, browserName, baseURL }) => {
    // Kategori açık: iki kart da "başlık + büyük yazı + kategori" düzeninde.
    const game = await craftGame(baseURL, { spyMode: 1, showCategory: true });
    const r0 = computeRound(game.config, 0);
    const spy = r0.spies[0];
    const innocent = [0, 1, 2, 3, 4].find((i) => i !== spy);
    const look = async (index) => {
      const context = await browser.newContext(contextOptions(PROFILE[browserName], { baseURL }));
      const p = await context.newPage();
      await p.goto(game.links[index]);
      await expectScreen(p, 'game');
      const card = p.getByTestId('role-card');
      await card.scrollIntoViewIfNeeded();
      const box = await card.boundingBox();
      await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await p.mouse.down();
      await expect(p.getByTestId('role-content')).toHaveAttribute('aria-hidden', 'false');
      // Çevirme geçişi bitsin.
      await p.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
      const info = await p.evaluate(() => {
        const pick = (el) => {
          const cs = getComputedStyle(el);
          return {
            classes: [...el.classList].sort().join(' '),
            background: cs.backgroundColor,
            backgroundImage: cs.backgroundImage,
            color: cs.color,
            border: `${cs.borderTopColor} ${cs.borderTopWidth} ${cs.borderTopStyle}`,
            shadow: cs.boxShadow,
            outline: `${cs.outlineColor} ${cs.outlineStyle} ${cs.outlineWidth}`,
            width: Math.round(el.getBoundingClientRect().width),
            height: Math.round(el.getBoundingClientRect().height),
          };
        };
        const card = document.querySelector('[data-testid="role-card"]');
        const content = document.querySelector('[data-testid="role-content"]');
        const main = content.querySelector('[data-testid="role-word"], [data-testid="role-spy-label"]');
        const cat = content.querySelector('[data-testid="role-category"]');
        const mcs = getComputedStyle(main);
        return {
          isSpy: content.dataset.spy,
          card: pick(card),
          content: pick(content),
          inner: pick(card.firstElementChild),
          mainColor: mcs.color,
          mainWeight: mcs.fontWeight,
          categoryColor: cat ? getComputedStyle(cat).color : null,
          childCount: content.children.length,
          text: content.textContent,
        };
      });
      await p.mouse.up();
      await context.close();
      return info;
    };
    const a = await look(spy);
    const b = await look(innocent);
    expect(a.isSpy).toBe('true');
    expect(b.isSpy).toBe('false');
    expect(a.text).toContain('Sen casussun');
    expect(b.text).toContain(r0.word);
    // Görünüş: birebir aynı.
    expect(a.card, 'kartın görünüşü').toEqual(b.card);
    expect(a.content, 'kart yüzünün görünüşü').toEqual(b.content);
    expect(a.inner).toEqual(b.inner);
    expect(a.mainColor, 'ana yazının rengi').toBe(b.mainColor);
    expect(a.mainWeight).toBe(b.mainWeight);
    expect(a.categoryColor).toBe(b.categoryColor);
    expect(a.childCount, 'aynı sayıda satır').toBe(b.childCount);
  });

  test('kısa kelimeler ("Ay", "Ayı" gibi arayüz metinlerinin parçası olanlar): gizliyken tam sözcük olarak hiçbir yerde yok, basılıyken var', async ({ page, baseURL }) => {
    // Rastgele tohumlu oyunlarda kısa bir kelime çıkınca düz alt-dizi araması masum metinlere takılır
    // ("Ay" ⊂ "Ayarlar", "Ayı" ⊂ "kayıtlı"). Bu test o durumu BİLEREK kurar: sızıntı denetimi hem yanlış alarm
    // vermemeli hem de gerçekten görünen kelimeyi yakalayabilmeli.
    const shortWords = WORDS.map((w, i) => ({ i, word: w[1] }))
      .filter((w) => w.word.length <= 4 && !isAmbiguousSecret(w.word, NAMES5))
      .sort((a, b) => a.word.length - b.word.length)
      .slice(0, 4);
    // Gerçekten yanlış alarm vermiş iki kelime (listede oldukları sürece) mutlaka denensin.
    for (const known of ['Ay', 'Ayı']) {
      const i = WORDS.findIndex((w) => w[1] === known);
      if (i >= 0 && !shortWords.some((w) => w.i === i)) shortWords.push({ i, word: known });
    }
    expect(shortWords.length).toBeGreaterThanOrEqual(3);
    const seed = [0x51a2b3c4, 0x0d0e0f10];
    const order = Array.from(deckOrder(seed, 0));
    for (const { i, word } of shortWords) {
      const game = await craftGame(baseURL, { spyMode: 1, patch: { deckSeed: seed, deckCycle: 0, deckStart: order.indexOf(i) } });
      const r0 = computeRound(game.config, 0);
      expect(r0.word).toBe(word);
      const me = [0, 1, 2, 3, 4].find((x) => !r0.spies.includes(x));
      const context = await page.context().browser().newContext(contextOptions(PROFILE[page.context().browser().browserType().name()], { baseURL }));
      const p = await context.newPage();
      await p.goto(game.links[me]);
      await expectScreen(p, 'game');
      // Gizli: kelime tam sözcük olarak ne ekranda ne DOM'da; denetim gerçekten yapıldı (atlanmadı).
      expect(await expectNoSecret(p, word, `"${word}" gizliyken`, { names: NAMES5 }), `"${word}" denetlenebilir olmalı`).toBe(true);
      await expectRoleHidden(p);
      // Basılı: kelime görünür ve aynı denetim onu bulur.
      const card = p.getByTestId('role-card');
      await card.scrollIntoViewIfNeeded();
      const box = await card.boundingBox();
      await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await p.mouse.down();
      await expect(p.getByTestId('role-word')).toHaveText(word);
      expect(hasWholeWord(await p.evaluate(() => document.body.innerText), word), `"${word}" basılıyken ekranda`).toBe(true);
      expect((await domTextNodes(p)).some((t) => hasWholeWord(t, word))).toBe(true);
      await p.mouse.up();
      await expectRoleHidden(p);
      expect(await expectNoSecret(p, word, `"${word}" bırakınca`, { names: NAMES5 })).toBe(true);
      await context.close();
    }
  });

  test('klavye: boşluk / Enter basılıyken görünür, bırakınca gizlenir', async ({ page, baseURL }) => {
    await openPlayer(page, baseURL);
    const card = page.getByTestId('role-card');
    await card.focus();
    for (const key of [' ', 'Enter']) {
      await page.keyboard.down(key);
      await expectRevealed(page);
      await page.keyboard.up(key);
      await expectRoleHidden(page);
    }
  });

  test('kurucunun telefonunda da aynı: kart yalnızca basılıyken açık; "Turu bitir" kartı kapatır', async ({ page }) => {
    await createGame(page, { spyMode: 1 });
    await page.getByTestId('dist-start').click();
    await expectScreen(page, 'game');
    const role = await peekRole(page);
    expect(role.text.length).toBeGreaterThan(0);
    const card = page.getByTestId('role-card');
    const pt = await center(page);
    await card.dispatchEvent('pointerdown', pointerInit(pt));
    await expectRevealed(page);
    await page.getByTestId('game-end-round').click();
    await expectRoleHidden(page);
    await expect(page.getByTestId('result-pass')).toBeVisible();
  });
});

test.describe('basılı tut ve gör — gerçek dokunma girdisi', () => {
  test('parmak basınca görünür, kalkınca gizlenir; sistem dokunuşu iptal edince gizlenir (Chromium: CDP touch)', async ({ page, baseURL, browserName }) => {
    test.skip(browserName !== 'chromium', 'Gerçek çok adımlı dokunma girdisi yalnızca Chromium CDP ile üretilebiliyor; WebKit için aşağıdaki test var');
    const game = await openPlayer(page, baseURL);
    const pt = await center(page);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    const finger = [{ x: pt.x, y: pt.y, id: 1 }];
    const events = await page.evaluateHandle(() => {
      const log = [];
      const card = document.querySelector('[data-testid="role-card"]');
      for (const t of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'touchcancel']) {
        card.addEventListener(t, (e) => log.push(`${t}:${e.pointerType ?? 'touch'}`), true);
      }
      return log;
    });

    // Bas → görünür; kaldır → gizlenir
    await touch('touchStart', finger);
    await expectRevealed(page);
    const role = await readRole(page);
    const expected = roleFor(game.config, 0, ME);
    expect(role.isSpy).toBe(expected.isSpy);
    expect(role.word).toBe(expected.word);
    expect(await selectionText(page)).toBe('');
    await touch('touchEnd', []);
    await expectRoleHidden(page);
    expect(await selectionText(page)).toBe('');

    // Bas → uzun süre tut → hâlâ görünür, seçim yok → sistem iptal eder (arama geldi, hareket algılandı…) → gizlenir
    await touch('touchStart', finger);
    await expectRevealed(page);
    await page.waitForTimeout(650);
    await expectRevealed(page);
    expect(await selectionText(page)).toBe('');
    await touch('touchCancel', []);
    await expectRoleHidden(page);

    // Bas → parmak kartın dışına kayar → gizlenir
    await touch('touchStart', finger);
    await expectRevealed(page);
    await touch('touchMove', [{ x: pt.x, y: Math.max(2, pt.box.y - 80), id: 1 }]);
    await expectRoleHidden(page);
    await touch('touchEnd', []);
    await expectRoleHidden(page);

    const log = await events.jsonValue();
    expect(log).toContain('pointerdown:touch');
    expect(log).toContain('touchstart:touch');
    expect(log.some((e) => e.startsWith('touchcancel') || e.startsWith('pointercancel'))).toBe(true);
  });

  test('dokunma olayları (touchstart → touchend / touchcancel) ile de doğru çalışır (WebKit: sentezlenmiş Touch olayları)', async ({ page, baseURL }) => {
    await openPlayer(page, baseURL);
    const card = page.getByTestId('role-card');
    const pt = await center(page);
    // iOS Safari sırası: pointerdown + touchstart … pointerup + touchend  |  pointercancel + touchcancel
    const fire = (types, init) =>
      card.evaluate(
        (el, { types, init }) => {
          const results = {};
          for (const type of types) {
            const ev = type.startsWith('pointer')
              ? new PointerEvent(type, init)
              : new Event(type, { bubbles: true, cancelable: true });
            el.dispatchEvent(ev);
            results[type] = ev.defaultPrevented;
          }
          return results;
        },
        { types, init },
      );
    const down = await fire(['pointerdown', 'touchstart'], pointerInit(pt));
    // touchstart iptal edilir: uzun basışta büyüteç / seçim balonu / kaydırma başlamaz.
    expect(down.touchstart, 'touchstart preventDefault').toBe(true);
    await expectRevealed(page);
    await fire(['pointerup', 'touchend'], pointerInit(pt, { buttons: 0 }));
    await expectRoleHidden(page);

    await fire(['pointerdown', 'touchstart'], pointerInit(pt));
    await expectRevealed(page);
    await fire(['pointercancel', 'touchcancel'], pointerInit(pt, { buttons: 0 }));
    await expectRoleHidden(page);

    // Yalnızca touchcancel gelse bile (pointercancel olmadan) gizlenir.
    await fire(['pointerdown', 'touchstart'], pointerInit(pt));
    await expectRevealed(page);
    await fire(['touchcancel'], {});
    await expectRoleHidden(page);
    expect(await selectionText(page)).toBe('');
  });
});
