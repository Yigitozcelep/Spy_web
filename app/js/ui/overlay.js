// Diyaloglar, bildirim (toast) ve açılır menü. Hepsi sade DOM; geçişler CSS ile.

import { h, icon } from './dom.js';

let overlayRoot = null;
let toastEl = null;
let toastTimer = 0;
let dialogSeq = 0;
const openDialogs = new Set();
const openMenus = new Set();

export function initOverlays({ root, toast: toastNode }) {
  overlayRoot = root;
  toastEl = toastNode;
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const top = lastOf(openDialogs);
    if (top && top.dismissable) {
      e.preventDefault();
      top.close(top.dismissValue);
    }
  });
}

function lastOf(set) {
  let last = null;
  for (const item of set) last = item;
  return last;
}

/** Kısa bildirim. data-testid="toast" öğesi her zaman DOM'dadır; boşken hidden. */
export function toast(message, ms = 3000) {
  if (!toastEl) return;
  clearTimeout(toastTimer);
  toastEl.textContent = message;
  toastEl.hidden = false;
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
    toastEl.textContent = '';
  }, ms);
}

export function hideToast() {
  if (!toastEl) return;
  clearTimeout(toastTimer);
  toastEl.hidden = true;
  toastEl.textContent = '';
}

/**
 * Modal diyalog. Promise, seçilen eylemin `value` değeriyle çözülür.
 * actions: [{ label, value, kind, testid }]
 */
export function showDialog({
  testid,
  title,
  message,
  content,
  actions = [],
  dismissValue = null,
  dismissable = true,
  variant = '',
}) {
  return new Promise((resolve) => {
    if (!overlayRoot) {
      resolve(dismissValue);
      return;
    }
    const titleId = `dlg-title-${++dialogSeq}`;
    const previousFocus = document.activeElement;
    const box = h(
      'div',
      {
        class: `dialog ${variant}`.trim(),
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': titleId,
        tabindex: '-1',
        testid,
      },
      h('h2', { class: 'dialog__title', id: titleId, text: title }),
    );
    const messages = Array.isArray(message) ? message : message ? [message] : [];
    for (const line of messages) box.appendChild(h('p', { class: 'dialog__text', text: line }));
    if (content) box.appendChild(content);

    const actionsEl = h('div', { class: 'dialog__actions' });
    for (const action of actions) {
      actionsEl.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `btn btn--block btn--${action.kind || 'secondary'}`,
            testid: action.testid,
            onClick: () => entry.close(action.value),
          },
          h('span', { class: 'btn__label', text: action.label }),
        ),
      );
    }
    box.appendChild(actionsEl);

    const backdrop = h('div', { class: 'overlay' }, box);
    const entry = {
      dismissable,
      dismissValue,
      close(value) {
        if (!openDialogs.has(entry)) return;
        openDialogs.delete(entry);
        backdrop.remove();
        if (previousFocus && typeof previousFocus.focus === 'function' && document.contains(previousFocus)) {
          try {
            previousFocus.focus({ preventScroll: true });
          } catch {
            /* odak geri verilemedi: önemli değil */
          }
        }
        resolve(value);
      },
    };
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop && dismissable) entry.close(dismissValue);
    });
    backdrop.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const focusables = box.querySelectorAll('button:not([disabled]), textarea, input, [href]');
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
    openDialogs.add(entry);
    overlayRoot.appendChild(backdrop);
    try {
      box.focus({ preventScroll: true });
    } catch {
      /* odaklanamadı */
    }
  });
}

/** Evet/hayır onayı -> boolean. */
export function confirmDialog({
  testid,
  title,
  message,
  yesLabel = 'Evet',
  noLabel = 'Vazgeç',
  yesTestid = 'confirm-yes',
  noTestid = 'confirm-no',
}) {
  return showDialog({
    testid,
    title,
    message,
    dismissValue: false,
    actions: [
      { label: yesLabel, value: true, kind: 'primary', testid: yesTestid },
      { label: noLabel, value: false, kind: 'ghost', testid: noTestid },
    ],
  });
}

/** Açık tüm diyalog ve menüleri "vazgeç" olarak kapatır (ekran değişimi / geri tuşu). */
export function dismissOverlays() {
  for (const entry of [...openDialogs]) entry.close(entry.dismissValue);
  for (const close of [...openMenus]) close();
}

export function hasOpenDialog() {
  return openDialogs.size > 0;
}

/**
 * Açılır menü (arka plan örtüsü yok; dışarı dokununca kapanır).
 * items: [{ label, testid, onSelect }]
 */
export function menuButton({ testid, label = 'Menü', items }) {
  const pop = h('div', { class: 'menu__pop', role: 'menu', hidden: true });
  const btn = h(
    'button',
    {
      type: 'button',
      class: 'icon-btn',
      testid,
      'aria-label': label,
      title: label,
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
    },
    icon('menu'),
  );
  const wrap = h('div', { class: 'menu' }, btn, pop);

  const onOutside = (e) => {
    if (!wrap.contains(e.target)) close();
  };
  function close() {
    if (pop.hidden) return;
    pop.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('mousedown', onOutside, true);
    openMenus.delete(close);
  }
  function open() {
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('mousedown', onOutside, true);
    openMenus.add(close);
  }
  btn.addEventListener('click', () => (pop.hidden ? open() : close()));
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) {
      e.stopPropagation();
      close();
      btn.focus();
    }
  });

  for (const item of items) {
    if (!item) continue;
    pop.appendChild(
      h('button', {
        type: 'button',
        class: 'menu__item',
        role: 'menuitem',
        testid: item.testid,
        text: item.label,
        onClick: () => {
          close();
          item.onSelect();
        },
      }),
    );
  }
  return wrap;
}
