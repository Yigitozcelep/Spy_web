// "Linki yapıştır": linki uygulamanın içine aktarır (iOS'ta ana ekran uygulamasının verisi Safari'den ayrıdır).

import { h, button, icon, iconButton, topBar } from './dom.js';
import { extractPayload } from '../core/codec.js';
import { readClipboardText } from '../platform.js';

function clipboardReadSupported() {
  try {
    return !!(navigator.clipboard && typeof navigator.clipboard.readText === 'function');
  } catch {
    return false;
  }
}

export function pasteScreen(ctx) {
  return function render(root) {
    let busy = false;

    const input = h('textarea', {
      class: 'input input--area',
      testid: 'paste-input',
      rows: '5',
      placeholder: 'Linki ya da linkin geçtiği mesajı buraya yapıştır',
      'aria-label': 'Oyun linki',
      autocomplete: 'off',
      autocapitalize: 'off',
      autocorrect: 'off',
      spellcheck: 'false',
    });
    const errorEl = h('div', { class: 'error', testid: 'paste-error', role: 'alert', hidden: true });

    function showError(message) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    }
    function hideError() {
      errorEl.hidden = true;
      errorEl.textContent = '';
    }
    input.addEventListener('input', hideError);

    async function submit() {
      if (busy) return;
      hideError();
      const text = input.value.trim();
      if (text === '') {
        showError('Önce linki yapıştır.');
        return;
      }
      const payload = extractPayload(text);
      if (payload === null) {
        showError('Bu metinde geçerli bir Spy linki bulunamadı. Linkin tamamını kopyalayıp tekrar dene.');
        return;
      }
      busy = true;
      try {
        // Linki açmakla aynı akış: aynı kilit, aynı onaylar.
        await ctx.importPayload(payload, { onLinkError: showError });
      } finally {
        busy = false;
      }
    }

    const clipboardBtn = clipboardReadSupported()
      ? button('Panodan yapıştır', {
          kind: 'secondary',
          testid: 'paste-clipboard',
          onClick: async () => {
            const text = await readClipboardText();
            if (text && text.trim() !== '') {
              input.value = text;
              hideError();
            } else {
              ctx.toast('Pano okunamadı. Alana basılı tutup "Yapıştır" de.');
              input.focus();
            }
          },
        })
      : null;

    root.append(
      topBar({
        left: iconButton('back', 'Geri', { onClick: () => ctx.navigate('home') }),
        title: 'Linki yapıştır',
      }),
      h(
        'div',
        { class: 'note' },
        icon('phone', 20),
        h('p', {
          text: 'Sana gönderilen linki kopyalayıp buraya yapıştır. iPhone\'da ana ekrandaki uygulama Safari\'den ayrı çalıştığı için link uygulamaya bu yolla alınır.',
        }),
      ),
      h(
        'form',
        {
          class: 'form',
          novalidate: true,
          onSubmit: (e) => {
            e.preventDefault();
            submit();
          },
        },
        input,
        clipboardBtn,
        errorEl,
        h('div', { class: 'grow' }),
        h(
          'div',
          { class: 'form__actions' },
          h(
            'button',
            { type: 'submit', class: 'btn btn--block btn--primary', testid: 'paste-submit' },
            h('span', { class: 'btn__label', text: 'Linki aç' }),
          ),
        ),
      ),
    );
  };
}
