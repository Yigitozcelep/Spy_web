// Tek telefon modu (elden ele): isim listesi → rol → "Gizle ve telefonu ver" → herkes bakınca ilk soran.

import { h, button, icon } from './dom.js';
import { menuButton } from './overlay.js';
import { createRoleCard } from './hold.js';
import { endRoundFlow, finishGameFlow } from './roundend.js';
import { computeRound, roleFor } from '../core/game.js';

/** Rol ekranı açıldıktan sonra bu süre boyunca dokunuşlar işlenmez (çift dokunuş koruması). */
const ARM_MS = 400;

export function passScreen(ctx) {
  return function render(root) {
    const { store } = ctx;
    let game = store.getGame();
    if (game.maxRound < game.round) game = store.setRound(game.round);
    const config = game.config;
    const n = config.names.length;

    /** @type {{ kind: 'list' } | { kind: 'role', index: number, revealed: boolean }} */
    let view = { kind: 'list' };
    let card = null;
    let flowOpen = false; // tur sonu / oyun sonu diyaloğu açıkken ikinci kez tetiklenmesin

    function dropCard() {
      if (card) {
        card.destroy();
        card = null;
      }
    }

    function seenSet() {
      const list = (game.seen && game.seen[game.round]) || [];
      return new Set(list);
    }

    function markSeen(index) {
      try {
        game = store.markSeen(game.round, index);
      } catch {
        /* yoksay */
      }
    }

    async function runFlow(flow) {
      if (flowOpen) return;
      flowOpen = true;
      try {
        const done = await flow({ sid: config.sid, round: game.round });
        if (done && ctx.current === 'pass') {
          const fresh = store.getGame();
          if (fresh && fresh.config.sid === config.sid) {
            game = fresh;
            view = { kind: 'list' };
            draw();
          }
        }
      } finally {
        flowOpen = false;
      }
    }

    function header() {
      return h(
        'header',
        { class: 'bar' },
        h(
          'div',
          { class: 'bar__side' },
          menuButton({
            testid: 'game-menu',
            items: [
              { label: 'Nasıl oynanır', onSelect: () => ctx.navigate('howto', { from: 'pass' }) },
              { label: 'Ayarlar', onSelect: () => ctx.navigate('settings', { from: 'pass' }) },
              { label: 'Ana ekran', onSelect: () => ctx.navigate('home') },
            ],
          }),
        ),
        h('p', { class: 'bar__title', text: 'Tek telefon' }),
        h('div', { class: 'bar__side bar__side--end' }),
      );
    }

    function roundBadge() {
      return h(
        'div',
        { class: 'round round--compact' },
        h(
          'div',
          { class: 'round__mid' },
          h('span', { class: 'round__label', text: 'TUR' }),
          h('span', { class: 'round__num', testid: 'game-round', text: String(game.round + 1) }),
        ),
      );
    }

    /** Yalnızca "Casus sayısı gösterilsin" açıkken (spyCountShown !== null); sayı herkes için aynıdır. */
    function spyCountLine() {
      let shown = null;
      try {
        shown = roleFor(config, game.round, 0).spyCountShown;
      } catch {
        shown = null;
      }
      return shown !== null && shown !== undefined
        ? h('p', { class: 'spy-count', testid: 'game-spy-count', text: `Bu turda ${shown} casus var` })
        : null;
    }

    function drawList() {
      const r = game.round;
      const seen = seenSet();
      let seenCount = 0;
      for (let i = 0; i < n; i++) if (seen.has(i)) seenCount += 1;
      const allSeen = seenCount >= n;

      const list = h('div', { class: 'pass-list' });
      config.names.forEach((name, i) => {
        const isSeen = seen.has(i);
        list.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: 'pass-player',
              testid: 'pass-player',
              title: name,
              disabled: isSeen ? true : undefined,
              dataset: { index: i, seen: isSeen },
              onClick: () => {
                if (seenSet().has(i)) return;
                view = { kind: 'role', index: i, revealed: false };
                draw();
              },
            },
            h('span', { class: 'pass-player__name', text: name }),
            isSeen ? icon('lock', 18) : null,
          ),
        );
      });

      const parts = [header(), roundBadge(), h('div', { class: 'round-info' }, spyCountLine())];

      if (allSeen) {
        const info = computeRound(config, r);
        parts.push(
          h(
            'div',
            { class: 'first-asker' },
            h('span', { class: 'first-asker__label', text: 'Herkes rolüne baktı' }),
            h(
              'p',
              { class: 'first-asker__text', testid: 'pass-first-asker', dataset: { index: info.firstAsker } },
              'İlk soruyu ',
              h('strong', { text: config.names[info.firstAsker] }),
              ' sorar',
            ),
          ),
        );
      } else {
        parts.push(
          h('p', { class: 'lead', text: 'Telefonu alan kendi ismine dokunsun.' }),
          h('p', { class: 'hint', text: `${seenCount} / ${n} kişi rolüne baktı. Bakılan isim bu tur için kilitlenir.` }),
        );
      }
      // İsimler ekranın altında dursun: tek elle, başparmakla ulaşılır.
      parts.push(h('div', { class: 'grow' }), list);

      const actions = h('div', { class: 'actions actions--split' });
      if (allSeen) {
        actions.appendChild(
          button('Turu bitir', {
            kind: 'primary',
            testid: 'pass-end-round',
            onClick: () => runFlow((at) => endRoundFlow(ctx, at)),
          }),
        );
      }
      actions.appendChild(
        button('Oyunu bitir', { kind: 'ghost', testid: 'game-finish', onClick: () => runFlow((at) => finishGameFlow(ctx, at)) }),
      );
      parts.push(actions);
      root.replaceChildren(...parts.filter(Boolean));
    }

    function drawRole() {
      const index = view.index;
      const name = config.names[index];
      const current = view;
      const round = game.round;
      // Yerleşim rol görünürken DEĞİŞMEZ: düğme gizlenirken yeri korunur (visibility), kart yerinden oynamaz.
      // Kart parmağın altından kayarsa rol kapanır ve isim kilitli kalırdı.
      // Listedeki isme çift dokunulursa ikinci dokunuş bu ekrandaki düğmelere / karta düşebilir:
      // ekran açıldıktan sonraki ARM_MS boyunca dokunuşlar işlenmez (CSS: .is-arming → pointer-events: none).
      const openedAt = Date.now();
      const tooEarly = () => Date.now() - openedAt < ARM_MS;
      const wrongBtn = button('Yanlış isme dokundum', {
        kind: 'ghost',
        onClick: () => {
          if (tooEarly() || current.revealed) return;
          view = { kind: 'list' };
          draw();
        },
      });
      card = createRoleCard({
        // Listedeki isme çift dokunulduysa ikinci dokunuş kartı "bir an" açıp ismi kilitlemesin.
        armDelay: ARM_MS,
        getView: () => roleFor(config, round, index),
        onReveal: () => {
          // Rol bir kez göründüyse isim bu tur için kilitlenir (sayfa yenilense bile).
          if (!current.revealed) {
            current.revealed = true;
            markSeen(index);
            wrongBtn.classList.add('is-invisible');
            wrongBtn.disabled = true;
            wrongBtn.setAttribute('aria-hidden', 'true');
          }
        },
      });
      const actions = h(
        'div',
        { class: 'actions is-arming' },
        button('Gizle ve telefonu ver', {
          kind: 'primary',
          testid: 'pass-hide',
          onClick: () => {
            if (tooEarly()) return;
            if (card) card.conceal();
            markSeen(index);
            view = { kind: 'list' };
            draw();
          },
        }),
        wrongBtn,
      );
      setTimeout(() => actions.classList.remove('is-arming'), ARM_MS);
      root.replaceChildren(
        header(),
        roundBadge(),
        h(
          'div',
          { class: 'pass-who' },
          h('span', { class: 'pass-who__label', text: 'Telefon şimdi onda' }),
          h('h2', { class: 'pass-who__name', text: name }),
          h('p', { class: 'hint hint--center', text: 'Ekranı kimse görmüyorken karta basılı tut.' }),
        ),
        h('div', { class: 'round-info' }, spyCountLine()),
        h('div', { class: 'grow' }),
        card.el,
        actions,
      );
    }

    function draw() {
      dropCard();
      if (view.kind === 'role') drawRole();
      else drawList();
      try {
        window.scrollTo(0, 0);
      } catch {
        /* yoksay */
      }
    }

    draw();
    return dropCard;
  };
}
