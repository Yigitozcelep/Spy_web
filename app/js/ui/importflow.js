// Link içe aktarma akışı. Açılıştaki #j=..., hashchange ve "Linki yapıştır" aynı işlevi kullanır.

import { showDialog, confirmDialog } from './overlay.js';
import { decodePayload, LinkError } from '../core/codec.js';
import { cleanUrl } from './nav.js';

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

  async function runImport(payload, { onLinkError, ready } = {}) {
    const { store } = ctx;
    if (ready && typeof ready.then === 'function') {
      try {
        await ready;
      } catch {
        /* yoksay */
      }
    }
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
      // Kilit, oyundan çıkılsa ya da telefona başka oyun yüklense de sürer: lockedName bu telefonun
      // o oyunda bağlandığı isimdir (telefonda şu an o oyun olmayabilir).
      const locked = res.lockedName
        ? `Bu telefon bu oyunda “${res.lockedName}” olarak kayıtlı.`
        : 'Bu oyun bu telefonda başka bir oyuncu için kayıtlı.';
      await showDialog({
        testid: 'dialog-locked',
        title: 'Bu link başkasına ait',
        message: [
          locked,
          `“${res.attemptedName ?? ''}” için hazırlanan link bu telefonda açılamaz. Herkes kendi linkini kendi telefonunda açmalı.`,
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

/**
 * "Uygulamayı güncelle" diyaloğu.
 * - Linkten (payload): link uygulamanın başka sürümüyle hazırlanmış. "Yenile" güncelleme arar; bulunursa
 *   sayfa yenilenir ve link kendiliğinden yeniden denenir.
 * - Kayıtlı oyun (storedGame): kelime listesi oyun kurulduktan sonra değişmiş, oyun sürdürülemez.
 *   Kurucu oyunu bitirip skoru görebilir (skor kelime listesine bağlı değildir); oyuncu oyundan çıkabilir.
 */
export function updateRequiredDialog(ctx, { payload = null, storedGame = false } = {}) {
  const { store } = ctx;
  const game = storedGame ? store.getGame() : null;
  const isHost = !!game && game.role === 'host';

  let message;
  if (game && isHost) {
    message = [
      'Kelime listesi güncellendi. Bu oyun eski listeyle kurulmuştu; devam edilemez.',
      'Skoru görmek için oyunu bitir, sonra yeni oyun kur.',
    ];
  } else if (game) {
    message = [
      'Kelime listesi güncellendi. Bu oyun eski listeyle kurulmuştu; devam edilemez.',
      'Herkes uygulamayı güncelledikten sonra kurucunun yeni oyun kurup yeni link göndermesi gerekir. Bu oyundan çıkabilirsin.',
    ];
  } else {
    message = [
      'Bu link uygulamanın farklı bir sürümüyle hazırlanmış (kelime listesi uyuşmuyor).',
      'Uygulamayı yenileyip linki tekrar aç. Kurucunun uygulaması da güncel olmalı.',
    ];
  }

  function restoreHash() {
    if (!payload) return;
    // Yenilemeden sonra aynı link kendiliğinden yeniden denensin.
    try {
      history.replaceState(history.state, '', `${cleanUrl()}#j=${payload}`);
    } catch {
      /* yoksay */
    }
  }
  function scrubHash() {
    if (!payload) return;
    try {
      history.replaceState(history.state, '', cleanUrl());
    } catch {
      /* yoksay */
    }
  }

  const actions = [];
  if (game && isHost) {
    actions.push({
      label: 'Oyunu bitir ve skoru göster',
      kind: 'primary',
      testid: 'update-required-finish',
      handler: (ctrl) => {
        let result = null;
        try {
          const current = store.getGame();
          if (current && current.role === 'host' && current.config.sid === game.config.sid) result = store.finishGame();
        } catch {
          result = null;
        }
        ctrl.close('finish');
        if (result) ctx.navigate('scores', { result, celebrate: true });
        else ctx.toast('Oyun bitirilemedi.');
      },
    });
  } else if (game) {
    actions.push({
      label: 'Oyundan çık',
      kind: 'primary',
      testid: 'update-required-leave',
      handler: (ctrl) => {
        try {
          const current = store.getGame();
          if (current && current.config.sid === game.config.sid) store.leaveGame();
        } catch {
          /* yoksay */
        }
        ctrl.close('leave');
        ctx.navigate('home');
        ctx.toast('Oyundan çıkıldı');
      },
    });
  }
  actions.push({
    label: 'Yenile',
    kind: game ? 'secondary' : 'primary',
    testid: 'update-required-reload',
    handler: async (ctrl) => {
      ctrl.setBusy(true);
      ctrl.setLabel('Güncelleniyor…');
      restoreHash();
      let outcome = 'none';
      try {
        outcome = await ctx.runUpdate();
      } catch {
        outcome = 'none';
      }
      if (outcome !== 'none') return; // sayfa yenileniyor
      scrubHash();
      ctrl.setLabel('Yenile');
      ctrl.setBusy(false);
      ctrl.setMessage(
        game
          ? ['Uygulama zaten güncel.', ...message]
          : [
              'Uygulama zaten güncel.',
              'Bu link uygulamanın farklı bir sürümüyle hazırlanmış. Kurucu da uygulamayı güncelleyip yeni oyun kurmalı.',
            ],
      );
    },
  });
  actions.push({ label: 'Kapat', value: false, kind: 'ghost', testid: 'update-required-close' });

  return showDialog({
    testid: 'dialog-update-required',
    key: 'update-required',
    title: 'Uygulamayı güncelle',
    message,
    dismissValue: false,
    actions,
  });
}
