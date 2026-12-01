// Küçük DOM yardımcıları. Oyuncu isimleri her zaman textContent ile yazılır (innerHTML yok).

const SVG_NS = 'http://www.w3.org/2000/svg';
const PROPERTY_KEYS = new Set(['value', 'checked', 'disabled', 'hidden', 'readOnly', 'tabIndex']);

/**
 * Öğe üretir.
 * props: class, text, testid, dataset: {...}, onClick/onInput..., boolean özellikler, diğerleri attribute.
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const key of Object.keys(props)) {
      const value = props[key];
      if (value === null || value === undefined) continue;
      if (key === 'class') el.className = value;
      else if (key === 'text') el.textContent = String(value);
      else if (key === 'testid') el.setAttribute('data-testid', value);
      else if (key === 'dataset') {
        for (const dk of Object.keys(value)) {
          if (value[dk] !== null && value[dk] !== undefined) el.dataset[dk] = String(value[dk]);
        }
      } else if (key.length > 2 && key.startsWith('on') && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (PROPERTY_KEYS.has(key)) el[key] = value;
      else if (value === true) el.setAttribute(key, '');
      else if (value !== false) el.setAttribute(key, String(value));
    }
  }
  append(el, children);
  return el;
}

export function append(parent, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(parent, child);
    else if (child instanceof Node) parent.appendChild(child);
    else parent.appendChild(document.createTextNode(String(child)));
  }
  return parent;
}

const ICONS = {
  back: ['M15 5l-7 7 7 7'],
  prev: ['M15 5l-7 7 7 7'],
  next: ['M9 5l7 7-7 7'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  plus: ['M12 5v14', 'M5 12h14'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  menu: ['M5 7h14', 'M5 12h14', 'M5 17h14'],
  settings: ['M4 7h9', 'M19 7h1', 'M4 17h1', 'M11 17h9', 'M16 4.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z', 'M8 14.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z'],
  qr: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h2.5v2.5H14z', 'M17.5 17.5H20V20h-2.5z', 'M20 14v.5', 'M14 20v-.5'],
  send: ['M20.5 3.5L3 10.5l6.5 3 3 6.5z', 'M20.5 3.5l-11 10'],
  lock: ['M6 11h12v9H6z', 'M8.5 11V8a3.5 3.5 0 017 0v3'],
  eye: ['M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z', 'M12 9a3 3 0 100 6 3 3 0 000-6z'],
  finger: [
    'M6.5 18.5C5.6 16.6 5 14.6 5 12a7 7 0 0114 0c0 2.2-.2 4-.7 5.6',
    'M9.3 20.3C8.5 17.9 8 15.3 8 12a4 4 0 018 0c0 3.3-.4 6-1.1 8.3',
    'M12 12c0 3.2-.3 5.9-.9 8.6',
  ],
  phone: ['M8.5 3h7A1.5 1.5 0 0117 4.5v15a1.5 1.5 0 01-1.5 1.5h-7A1.5 1.5 0 017 19.5v-15A1.5 1.5 0 018.5 3z', 'M11 18h2'],
  phones: [
    'M4.5 6h6A1.5 1.5 0 0112 7.5v11a1.5 1.5 0 01-1.5 1.5h-6A1.5 1.5 0 013 18.5v-11A1.5 1.5 0 014.5 6z',
    'M12 4h5.5A1.5 1.5 0 0119 5.5v11a1.5 1.5 0 01-1.5 1.5H15',
  ],
  star: ['M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z'],
  share: ['M12 15V4', 'M8 8l4-4 4 4', 'M6 12H5v8h14v-8h-1'],
};

/** Çizgi ikon (currentColor). Dekoratif: aria-hidden. */
export function icon(name, size = 24) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'icon');
  for (const d of ICONS[name] || []) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

/** Standart düğme. kind: primary | secondary | ghost | quiet */
export function button(label, { kind = 'secondary', testid, onClick, iconName, disabled, dataset, block = true, small = false } = {}) {
  const cls = ['btn', `btn--${kind}`];
  if (block) cls.push('btn--block');
  if (small) cls.push('btn--small');
  return h(
    'button',
    { type: 'button', class: cls.join(' '), testid, onClick, disabled: disabled ? true : undefined, dataset },
    iconName ? icon(iconName, 20) : null,
    h('span', { class: 'btn__label', text: label }),
  );
}

/** Sadece ikonlu düğme (aria-label zorunlu). */
export function iconButton(iconName, label, { testid, onClick, cls = '' } = {}) {
  return h(
    'button',
    { type: 'button', class: `icon-btn ${cls}`.trim(), testid, 'aria-label': label, title: label, onClick },
    icon(iconName),
  );
}

/** Ekran üst çubuğu: solda öğe (geri / menü), ortada başlık, sağda isteğe bağlı öğe. */
export function topBar({ left = null, title = '', titleNode = null, right = null } = {}) {
  return h(
    'header',
    { class: 'bar' },
    h('div', { class: 'bar__side' }, left),
    titleNode || h('h1', { class: 'bar__title', text: title }),
    h('div', { class: 'bar__side bar__side--end' }, right),
  );
}
