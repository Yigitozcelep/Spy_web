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

/** Uzun kelime / kategori sabit boyutlu karta sığsın diye yazı boyu sınıfı (kart boyutu hiç değişmez). */
function sizeClass(text, base) {
  const len = String(text ?? '').length;
  if (len > 16) return `${base} ${base}--xlong`;
  if (len > 10) return `${base} ${base}--long`;
  return base;
}

function categoryBlock(category) {
  return h(
    'div',
    { class: 'role__cat' },
    h('span', { class: 'role__cat-label', text: 'Kategori' }),
    h('span', { class: String(category).length > 24 ? 'role__cat-name role__cat-name--long' : 'role__cat-name', testid: 'role-category', text: category }),
  );
}

// Casus ve casus olmayan kartı AYNI görünür (zemin, çerçeve, yazı rengi, boyut): masanın öbür
// ucundan bakan biri kartın renginden rol çıkaramaz. Yalnızca içindeki yazı farklıdır.
function fillRole(content, view) {
  content.dataset.spy = String(!!view.isSpy);
  const hasCategory = view.category !== null && view.category !== undefined;
  if (view.isSpy) {
    content.appendChild(h('div', { class: 'role__eyebrow', text: 'Rolün' }));
    content.appendChild(h('div', { class: 'role__word role__word--long', testid: 'role-spy-label', text: 'Sen casussun' }));
    if (hasCategory) content.appendChild(categoryBlock(view.category));
    else content.appendChild(h('div', { class: 'role__note', text: 'Kelimeyi ve kategoriyi bilmiyorsun.' }));
  } else {
    content.appendChild(h('div', { class: 'role__eyebrow', text: 'Kelime' }));
    content.appendChild(h('div', { class: sizeClass(view.word, 'role__word'), testid: 'role-word', text: view.word ?? '' }));
    if (hasCategory) content.appendChild(categoryBlock(view.category));
  }
}

/** Parmağın titremesi kartın kenarında rolü kapatmasın: bu kadar piksel dışarı taşma hoş görülür. */
const EDGE_SLOP = 6;

/**
 * @param {{ getView: () => (import('../core/game.js').RoleView | null), onReveal?: () => void, armDelay?: number }} options
 *   armDelay (ms): kart ekrana geldikten sonraki bu süre içinde başlayan basış hemen göstermez; süre dolduğunda
 *   parmak hâlâ basılıysa gösterir. Böylece bir önceki ekrandaki çift dokunuşun ikinci dokunuşu rolü
 *   "bir an gösterip" kapatamaz (tek telefon modunda isim, rol görünür görünmez kilitlenir).
 * @returns {{ el: HTMLElement, conceal(): void, destroy(): void }}
 */
export function createRoleCard({ getView, onReveal, armDelay = 0 }) {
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
  let armed = armDelay <= 0;
  let pressed = false; // kart henüz hazır değilken başlayan ve süren basış
  let armTimer = 0;
  if (!armed) {
    armTimer = setTimeout(() => {
      armed = true;
      if (pressed) {
        pressed = false;
        reveal();
      }
    }, armDelay);
  }

  /** Basış başladı: kart hazırsa göster, değilse hazır olana kadar "basılı" diye not et. */
  function press() {
    if (!armed) {
      pressed = true;
      return;
    }
    reveal();
  }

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
    pressed = false;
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
      press();
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) {
      card.addEventListener(type, conceal);
    }
    card.addEventListener('pointermove', (e) => {
      if (!shown && !pressed) return;
      // Dokunmatikte parmak kartın dışına kayarsa pointerleave gelmez; elle kontrol et.
      const rect = card.getBoundingClientRect();
      if (
        e.clientX < rect.left - EDGE_SLOP ||
        e.clientX > rect.right + EDGE_SLOP ||
        e.clientY < rect.top - EDGE_SLOP ||
        e.clientY > rect.bottom + EDGE_SLOP
      ) {
        conceal();
      }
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
        press();
      },
      { passive: false },
    );
    card.addEventListener('touchend', conceal);
    card.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      press();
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
      if (!e.repeat) press();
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
    clearTimeout(armTimer);
    conceal();
    window.removeEventListener('blur', globalHide);
    window.removeEventListener('pagehide', globalHide);
    window.removeEventListener('pointerup', globalHide);
    window.removeEventListener('pointercancel', globalHide);
    document.removeEventListener('visibilitychange', globalHide);
  }

  return { el: card, conceal, destroy };
}
