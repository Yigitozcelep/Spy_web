// "Basılı tut ve gör" rol kartı.
// Gizlilik: role-content gizliyken DOM'unda hiçbir metin bulunmaz. Metin pointerdown'da yazılır,
// parmak kalkınca / iptal olunca / sayfa arka plana gidince silinir.

import { h, icon } from './dom.js';
import { vibrate } from '../platform.js';

function canVibrateQuietly() {
  // Chrome, sayfayla hiç etkileşim olmadan vibrate çağrılırsa konsola uyarı yazar; bunu önle.
  try {
    const ua = navigator.userActivation;
    if (ua && ua.hasBeenActive === false) return false;
  } catch {
    /* yoksay */
  }
  return true;
}

function fillRole(content, view) {
  content.dataset.spy = String(!!view.isSpy);
  if (view.isSpy) {
    content.appendChild(h('div', { class: 'role__eyebrow', text: 'Rolün' }));
    content.appendChild(h('div', { class: 'role__spy', testid: 'role-spy-label', text: 'Sen casussun' }));
    if (view.category !== null && view.category !== undefined) {
      content.appendChild(
        h(
          'div',
          { class: 'role__cat' },
          h('span', { class: 'role__cat-label', text: 'Kategori' }),
          h('span', { class: 'role__cat-name', testid: 'role-category', text: view.category }),
        ),
      );
    } else {
      content.appendChild(h('div', { class: 'role__note', text: 'Kelimeyi ve kategoriyi bilmiyorsun.' }));
    }
  } else {
    content.appendChild(h('div', { class: 'role__eyebrow', text: 'Kelime' }));
    content.appendChild(h('div', { class: 'role__word', testid: 'role-word', text: view.word ?? '' }));
    if (view.category !== null && view.category !== undefined) {
      content.appendChild(
        h(
          'div',
          { class: 'role__cat' },
          h('span', { class: 'role__cat-label', text: 'Kategori' }),
          h('span', { class: 'role__cat-name', testid: 'role-category', text: view.category }),
        ),
      );
    }
  }
}

/**
 * @param {{ getView: () => (import('../core/game.js').RoleView | null), onReveal?: () => void }} options
 * @returns {{ el: HTMLElement, conceal(): void, destroy(): void }}
 */
export function createRoleCard({ getView, onReveal }) {
  const content = h('div', { class: 'role-card__face role-card__back', testid: 'role-content', hidden: true, 'aria-hidden': 'true' });
  const front = h(
    'div',
    { class: 'role-card__face role-card__front' },
    icon('finger', 44),
    h('span', { class: 'role-card__hint', text: 'Basılı tut ve gör' }),
    h('span', { class: 'role-card__sub', text: 'Parmağını kaldırınca gizlenir' }),
  );
  const inner = h('div', { class: 'role-card__inner' }, front, content);
  const card = h(
    'div',
    {
      class: 'role-card',
      testid: 'role-card',
      role: 'button',
      tabindex: '0',
      'aria-label': 'Rolünü görmek için basılı tut',
    },
    inner,
  );

  let shown = false;

  function reveal() {
    if (shown) return;
    let view = null;
    try {
      view = getView();
    } catch {
      view = null;
    }
    if (!view) return;
    shown = true;
    content.replaceChildren();
    fillRole(content, view);
    content.hidden = false;
    content.setAttribute('aria-hidden', 'false');
    card.classList.add('is-revealed');
    if (canVibrateQuietly()) vibrate(30);
    if (onReveal) {
      try {
        onReveal();
      } catch {
        /* yoksay */
      }
    }
  }

  function conceal() {
    if (!shown && content.hidden && !content.firstChild) return;
    shown = false;
    content.replaceChildren();
    content.hidden = true;
    content.setAttribute('aria-hidden', 'true');
    delete content.dataset.spy;
    card.classList.remove('is-revealed');
    clearSelection();
  }

  function clearSelection() {
    try {
      const sel = window.getSelection && window.getSelection();
      if (sel && sel.rangeCount) sel.removeAllRanges();
    } catch {
      /* yoksay */
    }
  }

  const block = (e) => e.preventDefault();
  const hasPointer = typeof window.PointerEvent === 'function';

  if (hasPointer) {
    card.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.cancelable) e.preventDefault();
      reveal();
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) {
      card.addEventListener(type, conceal);
    }
    card.addEventListener('pointermove', (e) => {
      if (!shown) return;
      // Dokunmatikte parmak kartın dışına kayarsa pointerleave gelmez; elle kontrol et.
      const rect = card.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) conceal();
    });
    // iOS: uzun basışta büyüteç / seçim balonu çıkmasın (pointer olayları yine gelir).
    card.addEventListener(
      'touchstart',
      (e) => {
        if (e.cancelable) e.preventDefault();
      },
      { passive: false },
    );
  } else {
    // Pointer Events olmayan eski tarayıcılar için yedek.
    card.addEventListener(
      'touchstart',
      (e) => {
        if (e.cancelable) e.preventDefault();
        reveal();
      },
      { passive: false },
    );
    card.addEventListener('touchend', conceal);
    card.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      reveal();
    });
    card.addEventListener('mouseup', conceal);
    card.addEventListener('mouseleave', conceal);
  }
  card.addEventListener('touchcancel', conceal);
  card.addEventListener('contextmenu', block);
  card.addEventListener('selectstart', block);
  card.addEventListener('dragstart', block);

  // Klavye: boşluk / Enter basılıyken göster.
  card.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) reveal();
    }
  });
  card.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.key === 'Enter') conceal();
  });
  card.addEventListener('blur', conceal);

  // Kart dışında biten her şey de gizler.
  const globalHide = () => conceal();
  window.addEventListener('blur', globalHide);
  window.addEventListener('pagehide', globalHide);
  window.addEventListener('pointerup', globalHide);
  window.addEventListener('pointercancel', globalHide);
  document.addEventListener('visibilitychange', globalHide);

  function destroy() {
    conceal();
    window.removeEventListener('blur', globalHide);
    window.removeEventListener('pagehide', globalHide);
    window.removeEventListener('pointerup', globalHide);
    window.removeEventListener('pointercancel', globalHide);
    document.removeEventListener('visibilitychange', globalHide);
  }

  return { el: card, conceal, destroy };
}
