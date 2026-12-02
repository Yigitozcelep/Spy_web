// Kurulum ekranı: isimler, "Ben hangisiyim?" (multi), casus sayısı, kategori anahtarı.

import { h, button, icon, iconButton, topBar } from './dom.js';
import { NAME_MAX, sanitizeName, isNameCharAllowed } from '../core/tr.js';
import { MIN_PLAYERS, MAX_PLAYERS, validateSetup } from '../core/game.js';
import { isStandalone, requestPersistentStorage } from '../platform.js';

function stripDisallowed(value) {
  let out = '';
  for (const ch of String(value).normalize('NFC')) {
    if (ch === ' ' || isNameCharAllowed(ch)) out += ch;
  }
  return out;
}

export function setupScreen(ctx) {
  return function render(root, params) {
    const { store } = ctx;
    const mode = params && params.mode === 'single' ? 'single' : 'multi';
    const settings = store.getLastSettings() || { spyMode: 1, showCategory: true, showSpyCount: true };

    const recent = (store.getRecentNames() || []).map(sanitizeName).filter(Boolean).slice(0, MAX_PLAYERS);
    const state = {
      names: recent.length >= MIN_PLAYERS ? recent.slice() : [...recent, ...Array(MIN_PLAYERS - recent.length).fill('')],
      me: 0,
      spyMode: Number.isInteger(settings.spyMode) ? settings.spyMode : 1,
      showCategory: settings.showCategory !== false,
      showSpyCount: true,
    };
    clampSpyMode();
    // Son kullanılan ayar; kayıtlı değilse modun varsayılanı (sabit → açık, Random → kapalı).
    state.showSpyCount = typeof settings.showSpyCount === 'boolean' ? settings.showSpyCount : state.spyMode > 0;

    function clampSpyMode() {
      const max = state.names.length - 1;
      if (state.spyMode > max) state.spyMode = max;
      if (state.spyMode < 0) state.spyMode = 0;
    }

    // --- İsim satırları ---------------------------------------------------
    const rowsEl = h('div', { class: 'name-rows' });
    const countEl = h('span', { class: 'section__meta' });
    const addBtn = button('Oyuncu ekle', { kind: 'quiet', testid: 'setup-add-player', iconName: 'plus', onClick: addPlayer });

    function drawRows(focusIndex = -1) {
      rowsEl.replaceChildren();
      state.names.forEach((name, i) => {
        const input = h('input', {
          class: 'input',
          type: 'text',
          testid: 'setup-name-input',
          maxlength: String(NAME_MAX),
          value: name,
          placeholder: `${i + 1}. oyuncu`,
          'aria-label': `${i + 1}. oyuncunun ismi`,
          autocomplete: 'off',
          autocapitalize: 'words',
          autocorrect: 'off',
          spellcheck: 'false',
          enterkeyhint: i === state.names.length - 1 ? 'done' : 'next',
          dataset: { index: i },
        });
        input.addEventListener('input', (e) => {
          if (!e.isComposing) {
            const cleaned = stripDisallowed(input.value);
            if (cleaned !== input.value) input.value = cleaned;
          }
          state.names[i] = input.value;
          input.classList.remove('is-invalid');
          drawMe();
        });
        input.addEventListener('blur', () => {
          const cleaned = sanitizeName(input.value);
          if (cleaned !== input.value) input.value = cleaned;
          state.names[i] = cleaned;
          drawMe();
        });
        input.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const inputs = rowsEl.querySelectorAll('input');
          if (inputs[i + 1]) inputs[i + 1].focus();
          else input.blur();
        });
        const remove = iconButton('close', `${i + 1}. oyuncuyu sil`, {
          testid: 'setup-remove-player',
          cls: 'icon-btn--muted',
          onClick: () => removePlayer(i),
        });
        remove.disabled = state.names.length <= MIN_PLAYERS;
        rowsEl.appendChild(h('div', { class: 'name-row' }, h('span', { class: 'name-row__no', text: String(i + 1) }), input, remove));
      });
      countEl.textContent = `${state.names.length} kişi`;
      addBtn.disabled = state.names.length >= MAX_PLAYERS;
      if (focusIndex >= 0) {
        const target = rowsEl.querySelectorAll('input')[focusIndex];
        if (target) target.focus();
      }
    }

    function addPlayer() {
      if (state.names.length >= MAX_PLAYERS) return;
      state.names.push('');
      drawRows(state.names.length - 1);
      drawMe();
      drawSpy();
      hideErrors();
    }

    function removePlayer(i) {
      if (state.names.length <= MIN_PLAYERS) return;
      state.names.splice(i, 1);
      if (i < state.me) state.me -= 1;
      if (state.me >= state.names.length) state.me = state.names.length - 1;
      clampSpyMode();
      drawRows();
      drawMe();
      drawSpy();
      hideErrors();
    }

    // --- Ben hangisiyim? ----------------------------------------------------
    // Seçenekler yalnızca oyuncu SAYISI değişince yeniden kurulur. İsim yazılırken / alan odağı
    // kaybederken etiketler yerinde güncellenir: yeniden kurmak, o anda basılan seçeneği DOM'dan
    // çıkarıp dokunuşu yutardı.
    const meEl = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Ben hangisiyim?' });
    function buildMe() {
      if (mode !== 'multi') return;
      meEl.replaceChildren();
      state.names.forEach((_, i) => {
        meEl.appendChild(
          h('button', {
            type: 'button',
            class: 'chip',
            role: 'radio',
            testid: 'setup-me',
            dataset: { index: i },
            onClick: () => {
              state.me = i;
              drawMe();
            },
          }),
        );
      });
      drawMe();
    }
    function drawMe() {
      if (mode !== 'multi') return;
      if (meEl.children.length !== state.names.length) {
        buildMe();
        return;
      }
      state.names.forEach((name, i) => {
        const chip = meEl.children[i];
        const label = sanitizeName(name) || `${i + 1}. oyuncu`;
        if (chip.textContent !== label) chip.textContent = label;
        const checked = String(state.me === i);
        if (chip.getAttribute('aria-checked') !== checked) chip.setAttribute('aria-checked', checked);
      });
    }

    // --- Casus sayısı -------------------------------------------------------
    const spyEl = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Casus sayısı' });
    const spyHint = h('p', { class: 'hint' });
    function buildSpy() {
      spyEl.replaceChildren();
      const max = state.names.length - 1;
      for (let value = 0; value <= max; value++) {
        spyEl.appendChild(
          h('button', {
            type: 'button',
            class: `chip ${value === 0 ? 'chip--wide' : 'chip--num'}`,
            role: 'radio',
            testid: 'setup-spy-mode',
            'aria-label': value === 0 ? 'Random' : `${value} casus`,
            dataset: { value },
            text: value === 0 ? 'Random' : String(value),
            onClick: () => {
              // Random ↔ sabit geçişinde "Casus sayısı gösterilsin" o modun varsayılanına döner
              // (sabit → açık, Random → kapalı). İki sabit sayı arasında geçiş anahtara dokunmaz.
              const wasRandom = state.spyMode === 0;
              state.spyMode = value;
              if ((value === 0) !== wasRandom) state.showSpyCount = value > 0;
              drawSpy();
              hideErrors();
            },
          }),
        );
      }
    }
    function drawSpy() {
      clampSpyMode();
      if (spyEl.children.length !== state.names.length) buildSpy();
      for (const chip of spyEl.children) {
        const checked = String(Number(chip.dataset.value) === state.spyMode);
        if (chip.getAttribute('aria-checked') !== checked) chip.setAttribute('aria-checked', checked);
      }
      spyHint.textContent =
        state.spyMode === 0
          ? `Casus sayısı her tur değişir (1 ile ${state.names.length - 1} arası, çoğunlukla 1).`
          : `Her turda tam ${state.spyMode} casus olur.`;
      drawSpyCountSwitch();
    }

    // --- "Casus sayısı gösterilsin" anahtarı -------------------------------
    const spyCountSwitch = h('input', {
      type: 'checkbox',
      class: 'switch',
      role: 'switch',
      id: 'setup-show-spy-count',
      testid: 'setup-show-spy-count',
      checked: state.showSpyCount,
      'aria-checked': String(state.showSpyCount),
    });
    const spyCountHint = h('span', { class: 'switch-row__sub' });
    function drawSpyCountSwitch() {
      if (spyCountSwitch.checked !== state.showSpyCount) spyCountSwitch.checked = state.showSpyCount;
      spyCountSwitch.setAttribute('aria-checked', String(state.showSpyCount));
      spyCountHint.textContent = state.showSpyCount
        ? 'Her turda kaç casus olduğu herkese gösterilir.'
        : 'Kaç casus olduğu kimseye gösterilmez.';
    }
    spyCountSwitch.addEventListener('change', () => {
      state.showSpyCount = spyCountSwitch.checked;
      drawSpyCountSwitch();
    });

    // --- Kategori anahtarı --------------------------------------------------
    const categorySwitch = h('input', {
      type: 'checkbox',
      class: 'switch',
      role: 'switch',
      id: 'setup-show-category',
      testid: 'setup-show-category',
      checked: state.showCategory,
      'aria-checked': String(state.showCategory),
    });
    categorySwitch.addEventListener('change', () => {
      state.showCategory = categorySwitch.checked;
      categorySwitch.setAttribute('aria-checked', String(state.showCategory));
    });

    // --- Hatalar ve gönderim ------------------------------------------------
    const errorEl = h('div', { class: 'error', testid: 'setup-error', role: 'alert', hidden: true });
    function hideErrors() {
      errorEl.hidden = true;
      errorEl.replaceChildren();
    }
    function showErrors(errors) {
      errorEl.replaceChildren();
      const seen = new Set();
      for (const err of errors) {
        if (seen.has(err.message)) continue;
        seen.add(err.message);
        errorEl.appendChild(h('p', { text: err.message }));
      }
      errorEl.hidden = false;
      const inputs = rowsEl.querySelectorAll('input');
      inputs.forEach((input) => input.classList.remove('is-invalid'));
      for (const err of errors) {
        if (Number.isInteger(err.index) && inputs[err.index]) inputs[err.index].classList.add('is-invalid');
      }
      if (typeof errorEl.scrollIntoView === 'function') errorEl.scrollIntoView({ block: 'nearest' });
    }

    function submit() {
      // Alanlardaki son hali al (blur gelmeden gönderilmiş olabilir).
      const inputs = rowsEl.querySelectorAll('input');
      const names = state.names.map((name, i) => sanitizeName(inputs[i] ? inputs[i].value : name));
      const check = validateSetup({ names, spyMode: state.spyMode });
      if (!check.ok) {
        showErrors(check.errors);
        return;
      }
      try {
        store.createGame({
          names,
          me: mode === 'multi' ? state.me : null,
          spyMode: state.spyMode,
          showCategory: state.showCategory,
          showSpyCount: state.showSpyCount,
          mode,
        });
      } catch (err) {
        showErrors([{ message: (err && err.message) || 'Oyun kurulamadı. Tekrar dene.' }]);
        return;
      }
      // Kurucunun verisi kalıcı olsun (tarayıcı izin verirse).
      requestPersistentStorage().catch(() => {});
      ctx.navigate(mode === 'multi' ? 'distribute' : 'pass');
    }

    drawRows();
    drawMe();
    drawSpy();

    const form = h(
      'form',
      {
        class: 'form',
        novalidate: true,
        autocomplete: 'off',
        onSubmit: (e) => {
          e.preventDefault();
          submit();
        },
      },
      h(
        'section',
        { class: 'section' },
        h('div', { class: 'section__head' }, h('h2', { class: 'section__title', text: 'Oyuncular' }), countEl),
        h('p', { class: 'hint', text: `${MIN_PLAYERS}–${MAX_PLAYERS} kişi. İsim en fazla ${NAME_MAX} karakter.` }),
        rowsEl,
        addBtn,
      ),
      mode === 'multi'
        ? h(
            'section',
            { class: 'section' },
            h('div', { class: 'section__head' }, h('h2', { class: 'section__title', text: 'Ben hangisiyim?' })),
            h('p', { class: 'hint', text: 'Bu telefon seçtiğin isme bağlanır. Diğerleri linkle katılır.' }),
            meEl,
          )
        : null,
      h(
        'section',
        { class: 'section' },
        h('div', { class: 'section__head' }, h('h2', { class: 'section__title', text: 'Casus sayısı' })),
        spyEl,
        spyHint,
        h(
          'label',
          { class: 'switch-row switch-row--divided', for: 'setup-show-spy-count' },
          h(
            'span',
            { class: 'switch-row__text' },
            h('span', { class: 'switch-row__title', text: 'Casus sayısı gösterilsin' }),
            spyCountHint,
          ),
          spyCountSwitch,
        ),
      ),
      h(
        'section',
        { class: 'section' },
        h(
          'label',
          { class: 'switch-row', for: 'setup-show-category' },
          h(
            'span',
            { class: 'switch-row__text' },
            h('span', { class: 'switch-row__title', text: 'Casus kategoriyi görsün' }),
            h('span', { class: 'switch-row__sub', text: 'Casus kelimeyi bilmez ama kategorisini görür.' }),
          ),
          categorySwitch,
        ),
      ),
      !isStandalone()
        ? h(
            'div',
            { class: 'note' },
            icon('lock', 20),
            h('p', {
              text: 'Kurucuya öneri: Oyunu ana ekrana eklediğin uygulamadan kur. Orada veriler kalıcıdır; tarayıcı sekmesindeki veriler silinebilir.',
            }),
          )
        : null,
      errorEl,
      h(
        'div',
        { class: 'form__actions' },
        h(
          'button',
          { type: 'submit', class: 'btn btn--block btn--primary', testid: 'setup-submit' },
          h('span', { class: 'btn__label', text: mode === 'multi' ? 'Oyunu kur ve linkleri dağıt' : 'Oyunu başlat' }),
        ),
      ),
    );

    root.append(
      topBar({
        left: iconButton('back', 'Geri', { onClick: () => ctx.navigate('home') }),
        title: mode === 'multi' ? 'Herkes kendi telefonunda' : 'Tek telefon',
      }),
      form,
    );
  };
}
