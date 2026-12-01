// Link içe aktarma akışı. Açılıştaki #j=..., hashchange ve "Linki yapıştır" aynı işlevi kullanır.

import { showDialog, confirmDialog } from './overlay.js';
import { decodePayload, LinkError } from '../core/codec.js';

function isLinkError(err) {
  return err instanceof LinkError || (err && err.name === 'LinkError');
}

export function createImporter(ctx) {
  let chain = Promise.resolve();

  /** @returns {Promise<string>} 'ok' | 'same' | 'locked' | 'cancelled' | 'update-required' | 'error' */
  function importPayload(payload, options = {}) {
    const run = chain.then(() => runImport(payload, options));
    chain = run.catch(() => {});
    return run.catch(() => 'error');
  }

  async function linkError(message, onLinkError) {
    if (typeof onLinkError === 'function') {
      onLinkError(message);
      return;
    }
    await showDialog({
      testid: 'dialog-link-error',
      title: 'Link açılamadı',
      message: [message, 'Linkin tamamını kopyaladığından emin ol ya da kurucudan yeniden iste.'],
      actions: [{ label: 'Tamam', value: true, kind: 'primary', testid: 'link-error-ok' }],
    });
  }

  async function runImport(payload, { onLinkError } = {}) {
    const { store } = ctx;
    let decoded;
    try {
      decoded = await decodePayload(typeof payload === 'string' ? payload : '');
    } catch (err) {
      await linkError(isLinkError(err) && err.message ? err.message : 'Link okunamadı.', onLinkError);
      return 'error';
    }

    let res;
    try {
      res = store.importLink(decoded);
      if (res.status === 'confirm-new') {
        const name = decoded.config.names[decoded.me];
        const yes = await confirmDialog({
          testid: 'dialog-new-game',
          title: 'Yeni oyun yüklensin mi?',
          message: [
            'Bu telefonda başka bir oyun var. Yeni oyun yüklenirse eski oyun bu telefondan silinir.',
            `Yeni oyunda bu telefon: ${name}`,
          ],
          yesLabel: 'Yeni oyunu yükle',
          noLabel: 'Vazgeç',
          yesTestid: 'new-game-yes',
          noTestid: 'new-game-no',
        });
        if (!yes) return 'cancelled';
        res = store.importLink(decoded, { confirmNew: true });
      }
    } catch {
      await linkError('Link bu telefona yüklenemedi.', onLinkError);
      return 'error';
    }

    if (res.status === 'ok' || res.status === 'same') {
      const game = res.game || store.getGame();
      const name = game && game.me !== null && game.me !== undefined ? game.config.names[game.me] : '';
      ctx.enterGame();
      if (res.status === 'ok' && name) ctx.toast(`Bu telefon: ${name}`);
      return res.status;
    }

    if (res.status === 'locked') {
      const locked = res.lockedName
        ? `Bu telefon bu oyunda “${res.lockedName}” olarak kayıtlı.`
        : 'Bu oyun zaten bu telefonda oynanıyor.';
      await showDialog({
        testid: 'dialog-locked',
        title: 'Bu link başkasına ait',
        message: [
          locked,
          `“${res.attemptedName}” için hazırlanan link bu telefonda açılamaz. Herkes kendi linkini kendi telefonunda açmalı.`,
        ],
        actions: [{ label: 'Tamam', value: true, kind: 'primary', testid: 'locked-ok' }],
      });
      return 'locked';
    }

    if (res.status === 'update-required') {
      await ctx.showUpdateRequired({ payload });
      return 'update-required';
    }

    return 'cancelled';
  }

  return { importPayload };
}

/** "Uygulamayı güncelle" diyaloğu. payload verilirse yenilemeden sonra link yeniden denenir. */
export async function updateRequiredDialog(ctx, { payload = null, storedGame = false } = {}) {
  const reload = await showDialog({
    testid: 'dialog-update-required',
    title: 'Uygulamayı güncelle',
    message: storedGame
      ? 'Bu telefondaki oyun, uygulamanın farklı bir kelime listesi sürümüyle kurulmuş. Uygulamayı yenile; sorun sürerse Ayarlar\'dan oyundan çıkıp linki yeniden aç.'
      : 'Bu link uygulamanın farklı bir sürümüyle hazırlanmış (kelime listesi uyuşmuyor). Uygulamayı yenileyip linki tekrar aç. Kurucunun uygulaması da güncel olmalı.',
    dismissValue: false,
    actions: [
      { label: 'Yenile', value: true, kind: 'primary', testid: 'update-required-reload' },
      { label: 'Kapat', value: false, kind: 'ghost', testid: 'update-required-close' },
    ],
  });
  if (!reload) return false;
  if (payload) {
    // Yenilemeden sonra aynı link kendiliğinden yeniden denensin.
    try {
      history.replaceState(history.state, '', `${location.pathname}${location.search}#j=${payload}`);
    } catch {
      /* yoksay */
    }
  }
  ctx.reloadApp();
  return true;
}
