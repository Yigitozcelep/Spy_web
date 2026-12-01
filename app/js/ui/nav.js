// Ekran yönlendirici. Her ekran <section data-screen="..."> öğesidir; aynı anda yalnızca biri görünür.
// Dinamik ekranların içeriği gizlenince boşaltılır (data-testid'ler DOM'da tekil kalsın, rol bilgisi kalmasın).
//
// Tarayıcı geçmişi bilerek basit tutulur: en çok iki kayıt kullanılır — [ana ekran] + [açık ekran].
// Geri tuşu: önce açık katmanı (diyalog / QR / menü) kapatır; yoksa açık ekrandan ana ekrana döner;
// ana ekrandayken uygulamadan çıkar.

import { dismissOverlays, hideToast, closeTopOverlay } from './overlay.js';

const STATIC_SCREENS = new Set(['howto']);

/** Adres çubuğunda payload bırakmayan adres: `%23j=...` ile gelen yol ve `?j=...` sorgusu da temizlenir. */
export function cleanUrl(loc = location) {
  let path = loc.pathname || '/';
  const encodedHash = path.search(/%23/i);
  if (encodedHash !== -1) path = path.slice(0, encodedHash);
  let search = loc.search || '';
  if (/(^\?|&)j=|%23j/i.test(search)) search = '';
  return path + search;
}

export function createNav({ screens, guard, onChange }) {
  const sections = new Map();
  for (const el of document.querySelectorAll('section[data-screen]')) sections.set(el.dataset.screen, el);

  let current = null;
  let currentParams = {};
  let cleanup = null;
  /** Bulunduğumuz geçmiş kaydının durumu (popstate geldiğinde "nereden geldik" bilgisi). */
  let lastState = null;
  /** Bir sonraki popstate bizim history.back() çağrımızdan geliyorsa çözülecek işlev. */
  let pendingPop = null;

  function isOurs(st) {
    return !!st && st.spy === 1 && typeof st.screen === 'string';
  }

  function currentSlot() {
    const st = history.state;
    return isOurs(st) && st.slot === 1 ? 1 : 0;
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

  function makeState(name, params, slot) {
    return { spy: 1, screen: name, params: serializable(params), slot };
  }

  function writeHistory(name, params) {
    try {
      const slot = currentSlot();
      if (name !== 'home' && slot === 0) {
        lastState = makeState(name, params, 1);
        history.pushState(lastState, '', cleanUrl());
      } else {
        lastState = makeState(name, params, slot);
        history.replaceState(lastState, '', cleanUrl());
      }
    } catch {
      /* history kullanılamıyor (ör. kısıtlı gömülü görünüm): yönlendirme yine çalışır */
    }
  }

  /** Ekranı çizer; geçmişe dokunmaz. */
  function show(name, params = {}) {
    let target = guard(name, params);
    if (!sections.has(target) || (!screens[target] && !STATIC_SCREENS.has(target))) target = 'home';
    const shownParams = target === name ? params || {} : {};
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
    const changed = current !== target;
    current = target;
    currentParams = shownParams;
    if (screen) {
      section.replaceChildren();
      cleanup = screen(section, shownParams) || null;
    }
    if (changed) {
      try {
        window.scrollTo(0, 0);
      } catch {
        /* yoksay */
      }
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

  /** Görünen ekranı (durum değişince) yeniden çizer; geçmişe dokunmaz. */
  function refresh() {
    if (current) show(current, currentParams);
  }

  /**
   * Açılış. Geçmiş kaydı son ekranın oyun ekranlarından biri olduğunu söylüyorsa (sayfa yenilendi /
   * tarayıcı arka plandaki sekmeyi yeniden yükledi) ve `resume` izin veriyorsa doğrudan o ekran açılır;
   * yoksa ana ekran. Adres çubuğu her durumda temizlenir.
   */
  function init({ resume = [] } = {}) {
    const st = history.state;
    let name = 'home';
    let params = {};
    if (isOurs(st) && resume.includes(st.screen) && guard(st.screen, st.params || {}) === st.screen) {
      name = st.screen;
      params = st.params || {};
    }
    const shown = show(name, params);
    try {
      // Kayıt yerinde güncellenir (yeni kayıt eklenmez): yenilemeden önceki "geri → ana ekran" düzeni korunur.
      lastState = makeState(shown, shown === name ? params : {}, currentSlot());
      history.replaceState(lastState, '', cleanUrl());
    } catch {
      /* yoksay */
    }
    return shown;
  }

  /**
   * `#j=...` ile gelen (hashchange) geçmiş kaydını temizler ve o kayıttan geri çıkar: aynı sekmede
   * açılan her link geçmişe yeni kayıt biriktirmesin. Geri dönüş bitince (ya da kısa süre sonra) çözülür.
   */
  function absorbHashEntry() {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        pendingPop = null;
        resolve();
      };
      try {
        const st = history.state;
        if (isOurs(st)) {
          // Kayıt bizim (ör. ileri tuşuyla dönülmüş): yalnızca adresi temizle.
          history.replaceState(st, '', cleanUrl());
          lastState = st;
          finish();
          return;
        }
        // Tarayıcının eklediği yeni kayıt: adresini temizle, sonra önceki kayda dön.
        history.replaceState(makeState(current || 'home', currentParams, 1), '', cleanUrl());
        pendingPop = finish;
        history.back();
        setTimeout(finish, 400);
      } catch {
        finish();
      }
    });
  }

  /** Bir katman (diyalog / QR / menü) açılırken: ana kayıttaysak geri tuşu uygulamadan çıkarmasın. */
  function armBack() {
    try {
      if (currentSlot() !== 0 || location.hash.startsWith('#j=')) return;
      lastState = makeState(current || 'home', currentParams, 1);
      history.pushState(lastState, '', cleanUrl());
    } catch {
      /* yoksay */
    }
  }

  window.addEventListener('popstate', (e) => {
    // Link (#j=...) ile gelen gezinmeyi hashchange akışı ele alır.
    if (location.hash.startsWith('#j=')) return;
    const st = e.state;
    if (pendingPop) {
      // Kendi history.back() çağrımız: ekran aynı kalır.
      if (isOurs(st)) lastState = st;
      pendingPop();
      return;
    }
    if (closeTopOverlay()) {
      // Geri tuşu yalnızca katmanı kapattı. Başka bir ekranın kaydına düştüysek bulunduğumuz ekranı geri koy.
      if (!(isOurs(st) && st.screen === current)) {
        try {
          const keep = lastState && lastState.screen === current ? lastState : makeState(current || 'home', currentParams, 1);
          lastState = { ...keep, slot: 1 };
          history.pushState(lastState, '', cleanUrl());
        } catch {
          /* yoksay */
        }
      } else {
        lastState = st;
      }
      return;
    }
    if (isOurs(st)) {
      lastState = st;
      show(st.screen, st.params || {});
    } else {
      lastState = null;
      show('home');
    }
  });

  return {
    show,
    navigate,
    refresh,
    init,
    absorbHashEntry,
    armBack,
    get current() {
      return current;
    },
    get params() {
      return currentParams;
    },
  };
}
