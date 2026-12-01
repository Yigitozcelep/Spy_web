// Ekran yönlendirici. Her ekran <section data-screen="..."> öğesidir; aynı anda yalnızca biri görünür.
// Dinamik ekranların içeriği gizlenince boşaltılır (data-testid'ler DOM'da tekil kalsın, rol bilgisi kalmasın).
//
// Tarayıcı geçmişi bilerek basit tutulur: en çok iki kayıt kullanılır — [ana ekran] + [açık ekran].
// Geri tuşu açık ekrandan ana ekrana döner; ana ekrandayken uygulamadan çıkar.

import { dismissOverlays, hideToast } from './overlay.js';

const STATIC_SCREENS = new Set(['howto']);

export function createNav({ screens, guard, onChange }) {
  const sections = new Map();
  for (const el of document.querySelectorAll('[data-screen]')) sections.set(el.dataset.screen, el);

  let current = null;
  let cleanup = null;

  function cleanUrl() {
    return location.pathname + location.search;
  }

  function currentSlot() {
    const st = history.state;
    return st && st.spy === 1 && st.slot === 1 ? 1 : 0;
  }

  function writeHistory(name, params, { forceSlot } = {}) {
    try {
      const slot = forceSlot ?? currentSlot();
      const state = { spy: 1, screen: name, params: serializable(params), slot };
      if (name !== 'home' && slot === 0) {
        state.slot = 1;
        history.pushState(state, '', cleanUrl());
      } else {
        history.replaceState(state, '', cleanUrl());
      }
    } catch {
      /* history kullanılamıyor (ör. kısıtlı gömülü görünüm): yönlendirme yine çalışır */
    }
  }

  function serializable(params) {
    if (!params) return null;
    const out = {};
    for (const key of Object.keys(params)) {
      const v = params[key];
      if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) out[key] = v;
    }
    return out;
  }

  /** Ekranı çizer; geçmişe dokunmaz. */
  function show(name, params = {}) {
    let target = guard(name, params);
    if (!sections.has(target) || (!screens[target] && !STATIC_SCREENS.has(target))) target = 'home';
    dismissOverlays();
    if (current !== null && current !== target) hideToast();
    if (cleanup) {
      try {
        cleanup();
      } catch {
        /* yoksay */
      }
      cleanup = null;
    }
    for (const [key, el] of sections) {
      const visible = key === target;
      if (!visible && !STATIC_SCREENS.has(key) && el.firstChild) el.replaceChildren();
      el.hidden = !visible;
    }
    const section = sections.get(target);
    const screen = screens[target];
    current = target;
    if (screen) {
      section.replaceChildren();
      cleanup = screen(section, target === name ? params : {}) || null;
    }
    try {
      window.scrollTo(0, 0);
    } catch {
      /* yoksay */
    }
    if (onChange) onChange(target);
    return target;
  }

  /** Kullanıcı eylemiyle ekran değişimi: çizer ve geçmişi günceller. */
  function navigate(name, params = {}) {
    const shown = show(name, params);
    writeHistory(shown, shown === name ? params : {});
    return shown;
  }

  /** Görünen ekranı (durum değişince) yeniden çizer. */
  function refresh() {
    if (current) show(current, (history.state && history.state.spy === 1 && history.state.params) || {});
  }

  /** Açılışta: adres çubuğunu temizler, ilk geçmiş kaydını işaretler. */
  function init(name = 'home') {
    const shown = show(name);
    writeHistory(shown, {}, { forceSlot: currentSlot() === 1 ? 1 : undefined });
  }

  /** `#j=...` ile gelen (hashchange) kaydı temizler; ekran aynı kalır. */
  function scrubHash() {
    try {
      const st = history.state;
      if (st && st.spy === 1) history.replaceState(st, '', cleanUrl());
      else history.replaceState({ spy: 1, screen: current || 'home', params: null, slot: 1 }, '', cleanUrl());
    } catch {
      /* yoksay */
    }
  }

  window.addEventListener('popstate', (e) => {
    // Link (#j=...) ile gelen gezinmeyi hashchange akışı ele alır.
    if (location.hash.startsWith('#j=')) return;
    const st = e.state;
    if (st && st.spy === 1 && typeof st.screen === 'string') show(st.screen, st.params || {});
    else show('home');
  });

  return {
    show,
    navigate,
    refresh,
    init,
    scrubHash,
    get current() {
      return current;
    },
  };
}
