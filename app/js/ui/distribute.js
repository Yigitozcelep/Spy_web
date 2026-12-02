// Dağıtım ekranı (kurucu, multi): kurucu hariç her oyuncuya QR / link.

import { h, button, icon, iconButton, topBar } from './dom.js';
import { confirmDialog, showDialog, registerOverlay, DIALOG_ARM_MS } from './overlay.js';
import { encodeLink, baseUrlFor } from '../core/codec.js';
import { encodeQr, qrToSvg } from '../core/qr.js';
import { shareOrCopy } from '../platform.js';

const SHARE_TEXT = 'Bu link sadece sana özel, kimseyle paylaşma.';

function qrNode(link) {
  const qr = encodeQr(link);
  const svgText = qrToSvg(qr);
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== 'svg') throw new Error('QR üretilemedi');
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'QR kod');
  return document.importNode(svg, true);
}

export function distributeScreen(ctx) {
  return function render(root) {
    const { store } = ctx;
    let game = store.getGame();
    const config = game.config;
    const hostIndex = game.me;
    const links = new Map(); // oyuncu sırası -> link
    const statusEls = new Map();
    let qrOverlay = null;
    let unregisterQr = () => {};
    let qrBusy = false; // "QR göster" akışı sürerken (onay / üretim) ikinci kez başlamasın
    let disposed = false;

    const baseUrl = baseUrlFor();
    const ready = Promise.all(
      config.names.map(async (_, i) => {
        if (i === hostIndex) return;
        links.set(i, await encodeLink(config, i, baseUrl));
      }),
    ).catch(() => {
      if (!disposed) ctx.toast('Linkler üretilemedi. Sayfayı yenileyip tekrar dene.');
    });

    async function linkFor(i) {
      if (!links.has(i)) await ready;
      return links.get(i) || null;
    }

    function distOf(i) {
      const entry = game.dist && game.dist[i];
      return { sent: !!(entry && entry.sent), scanned: !!(entry && entry.scanned) };
    }

    function drawStatus(i) {
      const el = statusEls.get(i);
      if (!el) return;
      const { sent, scanned } = distOf(i);
      el.dataset.sent = String(sent);
      el.dataset.scanned = String(scanned);
      el.replaceChildren();
      if (!sent && !scanned) el.appendChild(h('span', { class: 'badge', text: 'Bekliyor' }));
      if (scanned) el.appendChild(h('span', { class: 'badge badge--on' }, icon('check', 14), 'Okutuldu'));
      if (sent) el.appendChild(h('span', { class: 'badge badge--on' }, icon('check', 14), 'Gönderildi'));
    }

    function mark(i, patch) {
      try {
        game = store.setDist(i, patch);
      } catch {
        /* oyun bu arada silinmiş olabilir */
      }
      drawStatus(i);
    }

    function closeQr() {
      if (qrOverlay) {
        qrOverlay.remove();
        qrOverlay = null;
        unregisterQr();
        unregisterQr = () => {};
      }
    }

    async function showQr(i) {
      if (qrBusy || qrOverlay) return;
      qrBusy = true;
      try {
        await openQr(i);
      } finally {
        qrBusy = false;
      }
    }

    async function openQr(i) {
      const name = config.names[i];
      if (distOf(i).scanned) {
        const yes = await confirmDialog({
          title: 'QR tekrar gösterilsin mi?',
          message: `Sadece ${name} baksın. Bu QR'ı başkası okutursa onun telefonu ${name} olarak bağlanır.`,
          yesLabel: 'Göster',
          noLabel: 'Vazgeç',
          yesTestid: 'qr-confirm-yes',
          noTestid: 'qr-confirm-no',
        });
        if (!yes || disposed) return;
      }
      const link = await linkFor(i);
      if (disposed) return;
      if (!link) {
        ctx.toast('Link üretilemedi.');
        return;
      }
      let svg;
      try {
        svg = qrNode(link);
      } catch {
        ctx.toast('QR üretilemedi. "Link gönder" ile dene.');
        return;
      }
      closeQr();
      // Çift dokunuşun ikinci dokunuşu "Okuttu"ya düşmesin: katman açıldıktan kısa süre sonra dokunuş alır.
      const openedAt = Date.now();
      const tooEarly = () => Date.now() - openedAt < DIALOG_ARM_MS;
      const overlay = (qrOverlay = h(
        'div',
        { class: 'qr-overlay', testid: 'qr-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': `${name} için QR kod` },
        h(
          'div',
          { class: 'qr-overlay__head' },
          h('div', { class: 'qr-overlay__name', text: name }),
          h('div', { class: 'qr-overlay__hint', text: `Sadece ${name} okutsun: telefonunun kamerasını QR'a tutsun.` }),
        ),
        h('div', { class: 'qr-overlay__code', testid: 'qr-image', dataset: { link } }, svg),
        h(
          'div',
          { class: 'qr-overlay__actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn--block btn--dark',
              testid: 'qr-done',
              onClick: () => {
                if (tooEarly()) return;
                closeQr();
                mark(i, { scanned: true });
              },
            },
            h('span', { class: 'btn__label', text: 'Okuttu' }),
          ),
          h('button', {
            type: 'button',
            class: 'btn btn--block btn--plain',
            text: 'Okutmadan kapat',
            onClick: () => {
              if (!tooEarly()) closeQr();
            },
          }),
        ),
      ));
      overlay.classList.add('is-arming');
      setTimeout(() => overlay.classList.remove('is-arming'), DIALOG_ARM_MS);
      ctx.overlayRoot.appendChild(overlay);
      // Geri tuşu QR'ı kapatır (okutuldu diye işaretlemeden); ekran değişmez.
      unregisterQr = registerOverlay(closeQr);
    }

    async function share(i) {
      const link = await linkFor(i);
      if (disposed) return;
      if (!link) {
        ctx.toast('Link üretilemedi.');
        return;
      }
      const outcome = await shareOrCopy({ text: SHARE_TEXT, url: link });
      if (disposed) return;
      if (outcome === 'shared') {
        mark(i, { sent: true });
      } else if (outcome === 'copied') {
        mark(i, { sent: true });
        ctx.toast('Link kopyalandı');
      } else if (outcome === 'failed') {
        // Ne paylaşım ne pano çalıştı: linki elle kopyalanabilir biçimde göster.
        const area = h('textarea', { class: 'input input--area', readonly: true, rows: '5', 'aria-label': 'Link' });
        area.value = `${SHARE_TEXT}\n${link}`;
        area.addEventListener('focus', () => area.select());
        await showDialog({
          title: `${config.names[i]} için link`,
          message: 'Link otomatik kopyalanamadı. Aşağıdaki metni elle kopyalayıp özelden gönder.',
          content: area,
          actions: [{ label: 'Tamam', value: true, kind: 'primary' }],
        });
      }
    }

    const cards = h('div', { class: 'dist-list' });
    config.names.forEach((name, i) => {
      if (i === hostIndex) return;
      const status = h('div', { class: 'dist-card__status', testid: 'dist-status' });
      statusEls.set(i, status);
      cards.appendChild(
        h(
          'article',
          { class: 'dist-card', testid: 'dist-card', dataset: { index: i, name } },
          h('div', { class: 'dist-card__head' }, h('h2', { class: 'dist-card__name', text: name }), status),
          h(
            'div',
            { class: 'row' },
            button('QR göster', { kind: 'secondary', testid: 'dist-qr', iconName: 'qr', onClick: () => showQr(i) }),
            button('Link gönder', { kind: 'secondary', testid: 'dist-share', iconName: 'send', onClick: () => share(i) }),
          ),
        ),
      );
      drawStatus(i);
    });

    const started = game.maxRound >= 0;
    root.append(
      topBar({
        left: iconButton('back', 'Geri', { onClick: () => (started ? ctx.navigate('game') : ctx.navigate('home')) }),
        title: 'Linkleri dağıt',
      }),
      h(
        'div',
        { class: 'note' },
        icon('lock', 20),
        h(
          'p',
          null,
          'Her oyuncu kendi linkini ',
          h('strong', { text: 'kendi telefonunda' }),
          ' açsın. QR\'ı telefonun normal kamerasıyla okutabilir ya da linki özelden gönderebilirsin.',
        ),
      ),
      h('p', { class: 'hint hint--me' }, 'Bu telefon: ', h('strong', { text: config.names[hostIndex] ?? '' }), ' (kurucu)'),
      cards,
      h(
        'div',
        { class: 'actions actions--sticky' },
        button(started ? 'Oyuna dön' : 'Oyuna başla', { kind: 'primary', testid: 'dist-start', onClick: () => ctx.navigate('game') }),
      ),
    );

    return () => {
      disposed = true;
      closeQr();
    };
  };
}
