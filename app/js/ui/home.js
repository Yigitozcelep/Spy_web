// Ana ekran.

import { h, button, icon, iconButton } from './dom.js';
import { confirmDialog } from './overlay.js';
import { promptInstall, shouldShowIosInstallGuide } from '../platform.js';

export function homeScreen(ctx) {
  return function render(root) {
    const { store } = ctx;
    const game = store.getGame();
    const last = store.getLastResult();

    async function startNew(mode) {
      if (store.getGame()) {
        const yes = await confirmDialog({
          testid: 'dialog-new-game',
          title: 'Yeni oyun kurulsun mu?',
          message: 'Bu telefonda devam eden bir oyun var. Yeni oyun kurulunca eski oyun silinir ve skorları kaydedilmez.',
          yesLabel: 'Yeni oyun kur',
          noLabel: 'Vazgeç',
          yesTestid: 'new-game-yes',
          noTestid: 'new-game-no',
        });
        if (!yes) return;
      }
      ctx.navigate('setup', { mode });
    }

    const hero = h(
      'div',
      { class: 'hero' },
      h('div', { class: 'hero__stamp', text: 'ÇOK GİZLİ' }),
      h('div', { class: 'hero__logo', 'aria-hidden': 'true' }, h('span', { text: 'S' }), h('span', { text: 'P' }), h('span', { text: 'Y' })),
      h('h1', { class: 'visually-hidden', text: 'Spy' }),
      h('p', { class: 'hero__tagline', text: 'Aranızda bir casus var. Kim olduğunu sorularla bul.' }),
    );

    const actions = h('div', { class: 'stack' });

    if (game) {
      const who =
        game.mode === 'single'
          ? 'Tek telefon'
          : `${game.config.names[game.me] ?? ''}${game.role === 'host' ? ' (kurucu)' : ''}`;
      const cont = h(
        'button',
        { type: 'button', class: 'btn btn--block btn--primary btn--tall', testid: 'home-continue', onClick: () => ctx.enterGame() },
        h(
          'span',
          { class: 'btn__col' },
          h('span', { class: 'btn__label', text: 'Oyuna devam et' }),
          h('span', { class: 'btn__sub', text: `${who} · ${game.round + 1}. tur` }),
        ),
      );
      actions.appendChild(cont);
    }

    actions.appendChild(
      h(
        'button',
        {
          type: 'button',
          class: `btn btn--block btn--tall ${game ? 'btn--secondary' : 'btn--primary'}`,
          testid: 'home-multi',
          onClick: () => startNew('multi'),
        },
        icon('phones', 26),
        h(
          'span',
          { class: 'btn__col' },
          h('span', { class: 'btn__label', text: 'Herkes kendi telefonunda' }),
          h('span', { class: 'btn__sub', text: 'Kurucu oyunu kurar, herkese özel link verir' }),
        ),
      ),
    );
    actions.appendChild(
      h(
        'button',
        { type: 'button', class: 'btn btn--block btn--tall btn--secondary', testid: 'home-single', onClick: () => startNew('single') },
        icon('phone', 26),
        h(
          'span',
          { class: 'btn__col' },
          h('span', { class: 'btn__label', text: 'Tek telefon' }),
          h('span', { class: 'btn__sub', text: 'Telefon elden ele dolaşır' }),
        ),
      ),
    );
    actions.appendChild(
      h(
        'div',
        { class: 'row' },
        button('Linki yapıştır', { kind: 'quiet', testid: 'home-paste', onClick: () => ctx.navigate('paste') }),
        button('Nasıl oynanır', { kind: 'quiet', testid: 'home-howto', onClick: () => ctx.navigate('howto') }),
      ),
    );
    if (last) {
      actions.appendChild(
        button('Son oyunun sonucu', {
          kind: 'quiet',
          testid: 'home-last-result',
          iconName: 'star',
          onClick: () => {
            const result = store.getLastResult();
            if (result) ctx.navigate('scores', { result, celebrate: false });
          },
        }),
      );
    }

    // Android: "Uygulamayı yükle". Hazır değilken gizli.
    const installBtn = button('Uygulamayı yükle', {
      kind: 'ghost',
      testid: 'install-button',
      iconName: 'plus',
      onClick: async () => {
        const outcome = await promptInstall();
        if (outcome === 'accepted') ctx.toast('Uygulama yükleniyor');
      },
    });
    installBtn.hidden = !ctx.install.available;
    actions.appendChild(installBtn);
    const offInstall = ctx.install.subscribe((available) => {
      installBtn.hidden = !available;
    });

    // iPhone: Safari'de ana ekrana ekleme rehberi (uygulama ana ekrandan açıldıysa çıkmaz).
    if (shouldShowIosInstallGuide()) {
      actions.appendChild(
        h(
          'div',
          { class: 'note note--guide', testid: 'ios-install-guide' },
          icon('share', 22),
          h(
            'p',
            null,
            h('strong', { text: 'Uygulama gibi kullan: ' }),
            'Safari\'de Paylaş → "Ana Ekrana Ekle". Sonra linkini uygulamada "Linki yapıştır" ile aç.',
          ),
        ),
      );
    }

    root.append(
      h(
        'div',
        { class: 'home-top' },
        iconButton('settings', 'Ayarlar', { testid: 'home-settings', onClick: () => ctx.navigate('settings', { from: 'home' }) }),
      ),
      hero,
      actions,
    );

    return offInstall;
  };
}
