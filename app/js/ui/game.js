// Oyun ekranı (multi mod): her telefonda aynı yapı.

import { h, button, iconButton } from './dom.js';
import { menuButton } from './overlay.js';
import { createRoleCard } from './hold.js';
import { endRoundFlow, finishGameFlow, RESULT_LABELS } from './roundend.js';
import { computeRound, roleFor } from '../core/game.js';

export function gameScreen(ctx) {
  return function render(root) {
    const { store } = ctx;
    let game = store.getGame();
    if (game.maxRound < game.round) game = store.setRound(game.round);
    const config = game.config;
    const isHost = game.role === 'host';
    const me = game.me;
    let flowOpen = false; // tur sonu / oyun sonu diyaloğu açıkken ikinci kez tetiklenmesin

    const roundEl = h('span', { class: 'round__num', testid: 'game-round' });
    const prevBtn = iconButton('prev', 'Önceki tur', { testid: 'game-prev', cls: 'round__arrow', onClick: () => go(-1) });
    const nextBtn = iconButton('next', 'Sonraki tur', { testid: 'game-next', cls: 'round__arrow', onClick: () => go(1) });
    const askerEl = h('p', { class: 'asker', testid: 'game-first-asker' });
    // Casus sayısı yalnızca oyun "Casus sayısı gösterilsin" ile kurulduysa yazar (role.spyCountShown !== null);
    // kapalıyken öğe DOM'da hiç bulunmaz. Random modda sayı turdan tura değişir.
    const spyCountEl = h('p', { class: 'spy-count', testid: 'game-spy-count' });
    const roundInfoEl = h('div', { class: 'round-info' }, askerEl);
    const playersEl = h('ol', { class: 'players', testid: 'game-players' });
    const playerEls = config.names.map((name, i) =>
      h(
        'li',
        // title: dar ekranda kısaltılan (…) uzun ismin tamamı yine erişilebilir olsun.
        { class: `player${i === me ? ' is-me' : ''}`, testid: 'game-player', title: name, dataset: { index: i } },
        h('span', { class: 'player__name', text: name }),
      ),
    );
    playersEl.append(...playerEls);
    const resultNote = isHost ? h('p', { class: 'result-note', hidden: true }) : null;

    // Kart, EKRANDA YAZAN turun rolünü gösterir (depodaki tur başka sekmede değişmiş olsa bile).
    const card = createRoleCard({
      getView: () => roleFor(config, game.round, me),
    });

    function go(delta) {
      const target = game.round + delta;
      if (target < 0) return;
      card.conceal();
      try {
        game = store.setRound(target);
      } catch {
        return;
      }
      draw();
    }

    function draw() {
      const r = game.round;
      const info = computeRound(config, r);
      roundEl.textContent = String(r + 1);
      prevBtn.disabled = r <= 0;
      askerEl.dataset.index = String(info.firstAsker);
      askerEl.replaceChildren('İlk soruyu soran: ', h('strong', { text: config.names[info.firstAsker] }));
      playerEls.forEach((el, i) => el.classList.toggle('is-first', i === info.firstAsker));
      const shownCount = roleFor(config, r, me).spyCountShown;
      if (shownCount !== null && shownCount !== undefined) {
        spyCountEl.textContent = `Bu turda ${shownCount} casus var`;
        if (!spyCountEl.isConnected) roundInfoEl.appendChild(spyCountEl);
      } else if (spyCountEl.parentNode) {
        spyCountEl.remove();
      }
      if (resultNote) {
        const code = game.results ? game.results[r] : undefined;
        resultNote.hidden = !code;
        resultNote.textContent = code ? `Bu turun kayıtlı sonucu: ${RESULT_LABELS[code]}` : '';
      }
    }

    async function runFlow(flow) {
      if (flowOpen) return;
      flowOpen = true;
      card.conceal();
      try {
        const done = await flow({ sid: config.sid, round: game.round });
        if (done && ctx.current === 'game') {
          const fresh = store.getGame();
          if (fresh && fresh.config.sid === config.sid) {
            game = fresh;
            draw();
          }
        }
      } finally {
        flowOpen = false;
      }
    }

    const menu = menuButton({
      testid: 'game-menu',
      items: [
        isHost ? { label: 'Linkleri tekrar göster', testid: 'game-show-links', onSelect: () => ctx.navigate('distribute') } : null,
        { label: 'Nasıl oynanır', onSelect: () => ctx.navigate('howto', { from: 'game' }) },
        { label: 'Ayarlar', onSelect: () => ctx.navigate('settings', { from: 'game' }) },
        { label: 'Ana ekran', onSelect: () => ctx.navigate('home') },
      ],
    });

    root.append(
      h(
        'header',
        { class: 'bar' },
        h('div', { class: 'bar__side' }, menu),
        h('p', { class: 'bar__title bar__title--me', testid: 'game-me' }, 'Bu telefon: ', h('strong', { text: config.names[me] ?? '' })),
        h('div', { class: 'bar__side bar__side--end' }, isHost ? h('span', { class: 'tag', text: 'Kurucu' }) : null),
      ),
      h(
        'div',
        { class: 'round' },
        prevBtn,
        h('div', { class: 'round__mid' }, h('span', { class: 'round__label', text: 'TUR' }), roundEl),
        nextBtn,
      ),
      roundInfoEl,
      playersEl,
      h('div', { class: 'grow' }),
      resultNote,
      card.el,
      isHost
        ? h(
            'div',
            { class: 'actions actions--split' },
            button('Turu bitir', {
              kind: 'primary',
              testid: 'game-end-round',
              onClick: () => runFlow((at) => endRoundFlow(ctx, at)),
            }),
            button('Oyunu bitir', {
              kind: 'ghost',
              testid: 'game-finish',
              onClick: () => runFlow((at) => finishGameFlow(ctx, at)),
            }),
          )
        : h('p', { class: 'hint hint--center', text: 'Tur bitince kurucu sonucu kaydeder. Sonraki tur için oku kullan.' }),
    );
    draw();

    return () => card.destroy();
  };
}
