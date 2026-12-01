// Spy — giriş noktası: depo, yönlendirici, link içe aktarma, PWA bağlantıları.

import { createStore } from './core/store.js';
import { WORDS_VERSION } from './core/wordlist.js';
import { extractPayload } from './core/codec.js';
import * as platform from './platform.js';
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

/**
 * Sayfa yenilenince (iOS Safari arka plandaki sekmeleri sık sık yeniden yükler) oyun ekranına doğrudan
 * dönülsün mü? false yapılırsa her açılış ana ekranda ("Oyuna devam et" ile) başlar.
 */
const RESUME_ON_RELOAD = true;

/** Oyunun sürdüğü ekranlar: ekran açık tutulur, güncelleme bandı gösterilmez, yenilemede buraya dönülür. */
const GAME_SCREENS = ['game', 'pass', 'distribute'];

/** Depoyu değiştiren çağrılar: her birinden sonra "bu sekmenin bildiği durum" imzası güncellenir. */
const STORE_MUTATORS = ['createGame', 'importLink', 'setRound', 'setResult', 'setDist', 'markSeen', 'finishGame', 'leaveGame', 'resetDeck'];

function boot() {
  const rawStore = createStore();

  /** Başka sekmenin (ya da ana ekran uygulamasının) yaptığı değişikliği fark etmek için durum imzası. */
  function snapshot() {
    try {
      const g = rawStore.getGame();
      const last = rawStore.getLastResult();
      return JSON.stringify([
        g ? [g.config.sid, g.me, g.mode, g.role, g.round, g.results, g.seen, g.dist, g.config.wordsVersion] : null,
        last ? last.finishedAt : null,
      ]);
    } catch {
      return '';
    }
  }
  let knownState = snapshot();
  const store = { ...rawStore };
  for (const method of STORE_MUTATORS) {
    if (typeof rawStore[method] !== 'function') continue;
    store[method] = (...args) => {
      try {
        return rawStore[method](...args);
      } finally {
        knownState = snapshot();
      }
    };
  }

  const overlayRoot = document.getElementById('overlay-root');
  initOverlays({
    root: overlayRoot,
    toast: document.querySelector('[data-testid="toast"]'),
    onOpen: () => nav.armBack(),
  });

  // --- PWA: yükleme düğmesi durumu ---------------------------------------
  const installListeners = new Set();
  const install = {
    available: false,
    subscribe(cb) {
      installListeners.add(cb);
      return () => installListeners.delete(cb);
    },
  };
  platform.onInstallAvailable((available) => {
    install.available = !!available;
    for (const cb of installListeners) cb(install.available);
  });

  // --- PWA: güncelleme ------------------------------------------------------
  let applyUpdate = null;
  const banner = document.querySelector('[data-testid="update-banner"]');
  const bannerReload = document.querySelector('[data-testid="update-reload"]');

  /** Bant oyun ekranlarında çıkmaz (tur ortasında kimse güncellemesin); bekler, diğer ekranlarda görünür. */
  function updateBanner() {
    if (!banner) return;
    banner.hidden = !(typeof applyUpdate === 'function' && !GAME_SCREENS.includes(nav.current));
  }

  /** Bekleyen sürümü uygular; yoksa sayfayı düz yeniler. */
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

  /**
   * Güncelleme arar ve bulursa uygular.
   * @returns {Promise<'updated'|'none'|'reloading'>} 'updated' / 'reloading': sayfa yenileniyor; 'none': zaten güncel
   */
  async function runUpdate() {
    if (typeof applyUpdate === 'function') {
      try {
        applyUpdate();
        return 'updated';
      } catch {
        /* aşağıdaki yola düş */
      }
    }
    let outcome = 'unsupported';
    if (typeof platform.checkForUpdate === 'function') {
      try {
        outcome = await platform.checkForUpdate();
      } catch {
        outcome = 'failed';
      }
    }
    if (outcome === 'updated' || outcome === 'none') return outcome;
    location.reload();
    return 'reloading';
  }

  if (bannerReload) bannerReload.addEventListener('click', reloadApp);
  platform.registerServiceWorker({
    onUpdateReady(apply) {
      applyUpdate = apply;
      updateBanner();
    },
  });

  // --- Ekranı açık tutma ----------------------------------------------------
  const wakeLock = platform.createWakeLock();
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

  function gameIdentity(game) {
    return game ? `${game.config.sid}:${game.me}:${game.mode}:${game.role}` : '';
  }
  /** Oyun ekranı hangi oyun için çizildi (başka sekmede oyun değişirse ekran terk edilir). */
  let shownGame = '';

  const ctx = {
    store,
    overlayRoot,
    install,
    toast,
    reloadApp,
    runUpdate,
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
      shownGame = GAME_SCREENS.includes(screen) ? gameIdentity(store.getGame()) : '';
      updateBanner();
    },
  });
  const importer = createImporter(ctx);

  // "Nasıl oynanır" durağan bir ekrandır; geri düğmesi geldiği ekrana döner.
  const howtoBack = document.querySelector('[data-action="howto-back"]');
  if (howtoBack) {
    howtoBack.addEventListener('click', () => {
      const from = nav.params && nav.params.from;
      nav.navigate(typeof from === 'string' && from !== 'howto' ? from : 'home');
    });
  }

  // --- Başka sekmede değişen durum -------------------------------------------
  // iOS, WhatsApp'tan her dokunuşta linki yeni bir Safari sekmesinde açar; eski sekme geride kalır.
  // Depo başka yerden değiştiyse görünen ekran depodan yeniden çizilir; oyun gitmiş / değişmişse ana ekrana dönülür.
  function resync() {
    try {
      if (document.visibilityState === 'hidden') return;
    } catch {
      /* yoksay */
    }
    const now = snapshot();
    if (now === knownState) return;
    const screen = nav.current;
    if (GAME_SCREENS.includes(screen)) {
      knownState = now;
      const game = store.getGame();
      if (guard(screen) !== screen || gameIdentity(game) !== shownGame) {
        nav.navigate('home');
        toast(game ? 'Bu telefondaki oyun değişti.' : 'Bu oyun bu telefonda kapatıldı.');
      } else {
        nav.refresh();
      }
    } else if (screen === 'home' || screen === 'settings') {
      if (hasOpenDialog()) return; // açık onayı bozma; bir sonraki olayda yeniden denenir
      knownState = now;
      nav.refresh();
    } else {
      knownState = now;
    }
  }
  window.addEventListener('storage', resync);
  window.addEventListener('pageshow', resync);
  window.addEventListener('focus', resync);
  document.addEventListener('visibilitychange', resync);

  // --- Link içe aktarma -----------------------------------------------------
  /** Adresteki yük: `#j=...`, ya da `#` işareti %23 olarak kodlanmış / `?j=` biçiminde gelmiş link. Yoksa null. */
  function payloadFromLocation() {
    const hash = location.hash || '';
    let extracted = null;
    try {
      extracted = extractPayload(location.href);
    } catch {
      extracted = null;
    }
    if (hash.startsWith(HASH_PREFIX)) return extracted !== null ? extracted : hash.slice(HASH_PREFIX.length);
    return extracted;
  }

  window.addEventListener('hashchange', () => {
    if (!(location.hash || '').startsWith(HASH_PREFIX)) return;
    const payload = payloadFromLocation();
    // Adres hemen temizlenir; tarayıcının eklediği geçmiş kaydından geri çıkılınca içe aktarma başlar.
    const settled = nav.absorbHashEntry();
    importer.importPayload(payload, { ready: settled });
  });

  // --- Açılış -----------------------------------------------------------------
  const bootEl = document.getElementById('boot');
  if (bootEl) bootEl.remove();

  const initialPayload = payloadFromLocation();
  if (initialPayload !== null) {
    // nav.init adresi temizler (replaceState); link ana ekranın üzerinde işlenir.
    nav.init();
    importer.importPayload(initialPayload);
  } else {
    nav.init({ resume: RESUME_ON_RELOAD ? GAME_SCREENS : [] });
    const game = store.getGame();
    if (game && !versionOk(game)) updateRequiredDialog(ctx, { storedGame: true });
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
