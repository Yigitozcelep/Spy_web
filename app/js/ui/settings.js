// Ayarlar: deste, oyundan çıkış, sürüm bilgisi.

import { h, button, iconButton, topBar } from './dom.js';
import { confirmDialog } from './overlay.js';
import { WORD_COUNT, wordsVersionHex } from '../core/wordlist.js';

export function settingsScreen(ctx) {
  return function render(root, params) {
    const { store } = ctx;
    const from = params && typeof params.from === 'string' ? params.from : 'home';

    const deckEl = h('p', { class: 'kv__value' });
    function drawDeck() {
      const info = store.getDeckInfo();
      deckEl.textContent = `${info.pos} / ${info.total} kelime kullanıldı · ${info.cycle + 1}. karışım`;
    }
    drawDeck();

    const game = store.getGame();
    let gameLine = 'Bu telefonda devam eden oyun yok.';
    if (game) {
      if (game.mode === 'single') gameLine = `Tek telefon oyunu · ${game.config.names.length} oyuncu`;
      else gameLine = `Bu telefon: ${game.config.names[game.me] ?? ''}${game.role === 'host' ? ' (kurucu)' : ''}`;
    }

    const leaveBtn = button('Oyundan çık', {
      kind: 'secondary',
      testid: 'settings-leave-game',
      disabled: !game,
      onClick: async () => {
        const current = store.getGame();
        if (!current) return;
        const yes = await confirmDialog({
          title: 'Oyundan çıkılsın mı?',
          message:
            current.role === 'host'
              ? 'Bu oyun bu telefondan silinir, skorlar kaydedilmez. Skoru görmek istiyorsan oyun ekranında "Oyunu bitir" de.'
              : 'Bu oyun bu telefondan silinir. Tekrar katılmak için linkini yeniden açman gerekir.',
          yesLabel: 'Oyundan çık',
        });
        if (!yes) return;
        store.leaveGame();
        ctx.navigate('home');
        ctx.toast('Oyundan çıkıldı');
      },
    });

    // Güncelleme: yeni sürüm aranır; bulunursa kurulup sayfa yenilenir, yoksa "zaten güncel" denir.
    let updating = false;
    const updateBtn = button('Güncellemeleri denetle ve yenile', {
      kind: 'quiet',
      onClick: async () => {
        if (updating) return;
        updating = true;
        const label = updateBtn.querySelector('.btn__label');
        const original = label.textContent;
        label.textContent = 'Güncelleniyor…';
        updateBtn.disabled = true;
        let outcome = 'none';
        try {
          outcome = await ctx.runUpdate();
        } catch {
          outcome = 'none';
        }
        if (outcome !== 'none') return; // sayfa yenileniyor
        updating = false;
        label.textContent = original;
        updateBtn.disabled = false;
        ctx.toast('Uygulama zaten güncel');
      },
    });

    root.append(
      topBar({
        left: iconButton('back', 'Geri', { onClick: () => ctx.navigate(from === 'settings' ? 'home' : from) }),
        title: 'Ayarlar',
      }),
      h(
        'section',
        { class: 'section' },
        h('div', { class: 'section__head' }, h('h2', { class: 'section__title', text: 'Kelime destesi' })),
        h('div', { class: 'kv' }, deckEl),
        h('p', {
          class: 'hint',
          text: 'Bu telefonda kurulan oyunlar desteye kaldığı yerden devam eder; kelimeler bitince deste yeniden karışır.',
        }),
        button('Desteyi sıfırla', {
          kind: 'secondary',
          testid: 'settings-reset-deck',
          onClick: async () => {
            const yes = await confirmDialog({
              title: 'Deste sıfırlansın mı?',
              message: 'Kelimeler yeniden karışır ve sıradaki yeni oyun baştan başlar. Daha önce çıkmış kelimeler tekrar gelebilir.',
              yesLabel: 'Desteyi sıfırla',
            });
            if (!yes) return;
            store.resetDeck();
            drawDeck();
            ctx.toast('Deste sıfırlandı');
          },
        }),
      ),
      h(
        'section',
        { class: 'section' },
        h('div', { class: 'section__head' }, h('h2', { class: 'section__title', text: 'Oyun' })),
        h('div', { class: 'kv' }, h('p', { class: 'kv__value', text: gameLine })),
        leaveBtn,
      ),
      h(
        'section',
        { class: 'section' },
        h('div', { class: 'section__head' }, h('h2', { class: 'section__title', text: 'Sürüm' })),
        h(
          'div',
          { class: 'kv' },
          h('p', { class: 'kv__value' }, 'Kelime listesi sürümü: ', h('code', { text: wordsVersionHex() })),
          h('p', { class: 'kv__value', text: `Kelime sayısı: ${WORD_COUNT}` }),
        ),
        h('p', {
          class: 'hint',
          text: 'Aynı oyundaki tüm telefonlarda bu sürüm aynı olmalı. Farklıysa uygulamayı yenileyin.',
        }),
        updateBtn,
      ),
    );
  };
}
