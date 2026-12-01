// Diyaloglar, bildirim (toast) ve açılır menü. Hepsi sade DOM; geçişler CSS ile.

import { h, icon } from './dom.js';

/** Diyalog açıldıktan sonra bu süre boyunca girdi yok sayılır (çift dokunuş alttaki düğmeye "düşmesin"). */
export const DIALOG_ARM_MS = 400;

let overlayRoot = null;
let toastEl = null;
let toastTimer = 0;
let dialogSeq = 0;
let onOverlayOpen = null;
const openDialogs = new Set();
const openMenus = new Set();
/** Açık katmanlar (diyalog, QR, menü): geri tuşu en üsttekini kapatır. Her kayıt: () => void */
const overlayStack = [];

export function initOverlays({ root, toast: toastNode, onOpen = null }) {
  overlayRoot = root;
  toastEl = toastNode;
  onOverlayOpen = onOpen;
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const top = lastOf(openDialogs);
    if (top && top.dismissable && !top.busy) {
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

/**
 * Geri tuşuyla kapatılabilen bir katman kaydeder (diyalog dışındaki katmanlar için: QR).
 * @param {() => void} close katmanı "vazgeç" olarak kapatır
 * @returns {() => void} kaydı siler (katman başka yoldan kapandığında çağrılır)
 */
export function registerOverlay(close) {
  overlayStack.push(close);
  if (onOverlayOpen) {
    try {
      onOverlayOpen();
    } catch {
      /* yoksay */
    }
  }
  return () => {
    const i = overlayStack.lastIndexOf(close);
    if (i !== -1) overlayStack.splice(i, 1);
  };
}

/** En üstteki katmanı kapatır. @returns {boolean} kapatılacak bir katman var mıydı */
export function closeTopOverlay() {
  const close = overlayStack[overlayStack.length - 1];
  if (!close) return false;
  close();
  // Kapatılamayan (meşgul) katman da geri tuşunu yutar: ekran değişmesin.
  return true;
}

export function hasOpenOverlay() {
  return overlayStack.length > 0;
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
 * actions: [{ label, value, kind, testid, handler? }]
 *   handler(ctrl) verilirse düğme diyaloğu kapatmaz; ctrl ile kendisi yönetir:
 *   ctrl = { close(value), setBusy(bool), setMessage(string | string[]), button }
 * key: aynı anahtarla açık bir diyalog varken ikinci çağrı yeni diyalog AÇMAZ (hemen dismissValue döner).
 * Açıldıktan sonraki DIALOG_ARM_MS boyunca hiçbir düğme / dışarı dokunma işlenmez.
 */
export function showDialog({
  testid,
  key,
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
    const dialogKey = key || testid || `title:${title}`;
    for (const open of openDialogs) {
      if (open.key === dialogKey) {
        resolve(dismissValue);
        return;
      }
    }

    const titleId = `dlg-title-${++dialogSeq}`;
    const previousFocus = document.activeElement;
    const textBox = h('div', { class: 'dialog__body' });
    const setMessage = (value) => {
      const lines = Array.isArray(value) ? value : value ? [value] : [];
      textBox.replaceChildren(...lines.map((line) => h('p', { class: 'dialog__text', text: line })));
      textBox.hidden = lines.length === 0;
    };
    setMessage(message);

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
      textBox,
    );
    if (content) box.appendChild(content);

    const backdrop = h('div', { class: 'overlay is-arming' }, box);
    let armed = false;
    let unregister = () => {};
    const armTimer = setTimeout(() => {
      armed = true;
      backdrop.classList.remove('is-arming');
    }, DIALOG_ARM_MS);

    const buttons = [];
    const entry = {
      key: dialogKey,
      dismissable,
      dismissValue,
      busy: false,
      close(value) {
        if (!openDialogs.has(entry)) return;
        openDialogs.delete(entry);
        clearTimeout(armTimer);
        unregister();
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
    const setBusy = (busy) => {
      entry.busy = !!busy;
      for (const btn of buttons) btn.disabled = entry.busy;
    };

    const actionsEl = h('div', { class: 'dialog__actions' });
    for (const action of actions) {
      const label = h('span', { class: 'btn__label', text: action.label });
      const btn = h(
        'button',
        {
          type: 'button',
          class: `btn btn--block btn--${action.kind || 'secondary'}`,
          testid: action.testid,
          onClick: () => {
            if (!armed || entry.busy || !openDialogs.has(entry)) return;
            if (typeof action.handler === 'function') {
              action.handler({
                close: (value) => entry.close(value),
                setBusy,
                setMessage,
                setLabel: (text) => {
                  label.textContent = text;
                },
                button: btn,
              });
            } else {
              entry.close(action.value);
            }
          },
        },
        label,
      );
      buttons.push(btn);
      actionsEl.appendChild(btn);
    }
    box.appendChild(actionsEl);

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop && dismissable && armed && !entry.busy) entry.close(dismissValue);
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
    // Geri tuşu: kapatılabiliyorsa "vazgeç" olarak kapat.
    unregister = registerOverlay(() => {
      if (dismissable && !entry.busy) entry.close(dismissValue);
    });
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
  key,
  title,
  message,
  yesLabel = 'Evet',
  noLabel = 'Vazgeç',
  yesTestid = 'confirm-yes',
  noTestid = 'confirm-no',
}) {
  return showDialog({
    testid,
    key,
    title,
    message,
    dismissValue: false,
    actions: [
      { label: yesLabel, value: true, kind: 'primary', testid: yesTestid },
      { label: noLabel, value: false, kind: 'ghost', testid: noTestid },
    ],
  });
}

/** Açık tüm diyalog ve menüleri "vazgeç" olarak kapatır (ekran değişimi). */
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
  let unregister = () => {};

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
    unregister();
  }
  function open() {
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('mousedown', onOutside, true);
    openMenus.add(close);
    unregister = registerOverlay(close);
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
