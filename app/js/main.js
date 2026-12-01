// Spy — giriş noktası: depo, yönlendirici, link içe aktarma, PWA bağlantıları.

import { createStore } from './core/store.js';
import { WORDS_VERSION } from './core/wordlist.js';
import { extractPayload } from './core/codec.js';
import { registerServiceWorker, onInstallAvailable, createWakeLock } from './platform.js';
import { initOverlays, toast, hasOpenDialog } from './ui/overlay.js';
import { createNav } from './ui/nav.js';
import { createImporter, updateRequiredDialog } from './ui/importflow.js';
import { homeScreen } from './ui/home.js';
import { setupScreen } from './ui/setup.js';
import { distributeScreen } from './ui/distribute.js';
import { gameScreen } from './ui/game.js';
import { passScreen } from './ui/pass.js';
import { scoresScreen } from './ui/scores.js';
import { pasteScreen } from './ui/paste.js';
import { settingsScreen } from './ui/settings.js';

const HASH_PREFIX = '#j=';

function boot() {
  const store = createStore();
  const overlayRoot = document.getElementById('overlay-root');
  initOverlays({ root: overlayRoot, toast: document.querySelector('[data-testid="toast"]') });

  // --- PWA: yükleme düğmesi durumu ---------------------------------------
  const installListeners = new Set();
  const install = {
    available: false,
    subscribe(cb) {
      installListeners.add(cb);
      return () => installListeners.delete(cb);
    },
  };
  onInstallAvailable((available) => {
    install.available = !!available;
    for (const cb of installListeners) cb(install.available);
  });

  // --- PWA: güncelleme bandı ----------------------------------------------
  let applyUpdate = null;
  const banner = document.querySelector('[data-testid="update-banner"]');
  const bannerReload = document.querySelector('[data-testid="update-reload"]');
  function reloadApp() {
    if (typeof applyUpdate === 'function') {
      try {
        applyUpdate();
        return;
      } catch {
        /* düz yenilemeye düş */
      }
    }
    location.reload();
  }
  if (bannerReload) bannerReload.addEventListener('click', reloadApp);
  registerServiceWorker({
    onUpdateReady(apply) {
      applyUpdate = apply;
      if (banner) banner.hidden = false;
    },
  });

  // --- Ekranı açık tutma ----------------------------------------------------
  const wakeLock = createWakeLock();
  function setWake(on) {
    try {
      const p = on ? wakeLock.enable() : wakeLock.disable();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      /* destek yok */
    }
  }

  // --- Yönlendirme ----------------------------------------------------------
  function versionOk(game) {
    return !!game && game.config.wordsVersion === WORDS_VERSION;
  }

  /** İstenen ekran şu anki durumda açılabilir mi? Açılamıyorsa 'home'. */
  function guard(name, params) {
    const game = store.getGame();
    switch (name) {
      case 'game':
        return versionOk(game) && game.mode === 'multi' ? 'game' : 'home';
      case 'pass':
        return versionOk(game) && game.mode === 'single' ? 'pass' : 'home';
      case 'distribute':
        return versionOk(game) && game.mode === 'multi' && game.role === 'host' ? 'distribute' : 'home';
      case 'scores':
        // Skor tablosu yalnızca bitmiş bir oyunun sonucu elde varken açılır (geçmişten geri gelinemez).
        return params && params.result && Array.isArray(params.result.rows) ? 'scores' : 'home';
      case 'setup':
      case 'paste':
      case 'howto':
      case 'settings':
      case 'home':
        return name;
      default:
        return 'home';
    }
  }

  const ctx = {
    store,
    overlayRoot,
    install,
    toast,
    reloadApp,
    navigate: (name, params) => nav.navigate(name, params),
    get current() {
      return nav.current;
    },
    /** Telefondaki oyunun ekranına gider (devam et / link açıldı). */
    enterGame() {
      const game = store.getGame();
      if (!game) {
        nav.navigate('home');
        return;
      }
      if (!versionOk(game)) {
        if (nav.current !== 'home') nav.navigate('home');
        updateRequiredDialog(ctx, { storedGame: true });
        return;
      }
      if (game.mode === 'single') nav.navigate('pass');
      else if (game.role === 'host' && game.maxRound < 0) nav.navigate('distribute');
      else nav.navigate('game');
    },
    showUpdateRequired: (options) => updateRequiredDialog(ctx, options),
    importPayload: (payload, options) => importer.importPayload(payload, options),
  };

  const nav = createNav({
    guard,
    screens: {
      home: homeScreen(ctx),
      setup: setupScreen(ctx),
      distribute: distributeScreen(ctx),
      game: gameScreen(ctx),
      pass: passScreen(ctx),
      scores: scoresScreen(ctx),
      paste: pasteScreen(ctx),
      settings: settingsScreen(ctx),
    },
    onChange(screen) {
      setWake(screen === 'game' || screen === 'pass');
      document.documentElement.dataset.screen = screen;
    },
  });
  const importer = createImporter(ctx);

  // "Nasıl oynanır" durağan bir ekrandır; geri düğmesi geldiği ekrana döner.
  const howtoBack = document.querySelector('[data-action="howto-back"]');
  if (howtoBack) {
    howtoBack.addEventListener('click', () => {
      const params = (history.state && history.state.spy === 1 && history.state.params) || {};
      nav.navigate(typeof params.from === 'string' && params.from !== 'howto' ? params.from : 'home');
    });
  }

  // --- Link içe aktarma -----------------------------------------------------
  /** Adres çubuğundaki #j=... yükünü alır ve hash'i hemen temizler. */
  function takeHashPayload() {
    const hash = location.hash || '';
    if (!hash.startsWith(HASH_PREFIX)) return null;
    const href = location.href;
    nav.scrubHash();
    const extracted = extractPayload(href);
    return extracted !== null ? extracted : hash.slice(HASH_PREFIX.length);
  }

  window.addEventListener('hashchange', () => {
    const payload = takeHashPayload();
    if (payload !== null) importer.importPayload(payload);
  });

  // Başka sekmede / ana ekran uygulamasında oyun değiştiyse ana ekran güncel kalsın.
  window.addEventListener('storage', () => {
    if (nav.current === 'home' && !hasOpenDialog()) nav.refresh();
  });

  // --- Açılış -----------------------------------------------------------------
  const bootEl = document.getElementById('boot');
  if (bootEl) bootEl.remove();

  const initialPayload = (location.hash || '').startsWith(HASH_PREFIX) ? location.hash : null;
  nav.init('home');
  if (initialPayload !== null) {
    // nav.init adresi temizledi; yük açılıştaki hash'ten alınır.
    const extracted = extractPayload(initialPayload);
    importer.importPayload(extracted !== null ? extracted : initialPayload.slice(HASH_PREFIX.length));
  } else {
    const game = store.getGame();
    if (game && !versionOk(game)) updateRequiredDialog(ctx, { storedGame: true });
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
