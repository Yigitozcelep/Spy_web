// Tek telefon modu (elden ele): isim listesi → rol → "Gizle ve telefonu ver" → herkes bakınca ilk soran.

import { h, button, icon } from './dom.js';
import { menuButton } from './overlay.js';
import { createRoleCard } from './hold.js';
import { endRoundFlow, finishGameFlow } from './roundend.js';
import { computeRound, roleFor } from '../core/game.js';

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

    function spyCountLine() {
      return config.spyMode > 0
        ? h('p', { class: 'spy-count', testid: 'game-spy-count', text: `Bu turda ${config.spyMode} casus var` })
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
            onClick: async () => {
              const done = await endRoundFlow(ctx, game.round);
              if (done && ctx.current === 'pass') {
                const fresh = store.getGame();
                if (fresh) {
                  game = fresh;
                  view = { kind: 'list' };
                  draw();
                }
              }
            },
          }),
        );
      }
      actions.appendChild(button('Oyunu bitir', { kind: 'ghost', testid: 'game-finish', onClick: () => finishGameFlow(ctx) }));
      parts.push(actions);
      root.replaceChildren(...parts.filter(Boolean));
    }

    function drawRole() {
      const index = view.index;
      const name = config.names[index];
      const current = view;
      card = createRoleCard({
        getView: () => roleFor(config, game.round, index),
        onReveal: () => {
          // Rol bir kez göründüyse isim bu tur için kilitlenir (sayfa yenilense bile).
          if (!current.revealed) {
            current.revealed = true;
            markSeen(index);
            wrongBtn.hidden = true;
          }
        },
      });
      const wrongBtn = button('Yanlış isme dokundum', {
        kind: 'ghost',
        onClick: () => {
          if (current.revealed) return;
          view = { kind: 'list' };
          draw();
        },
      });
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
        h(
          'div',
          { class: 'actions' },
          button('Gizle ve telefonu ver', {
            kind: 'primary',
            testid: 'pass-hide',
            onClick: () => {
              if (card) card.conceal();
              markSeen(index);
              view = { kind: 'list' };
              draw();
            },
          }),
          wrongBtn,
        ),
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
