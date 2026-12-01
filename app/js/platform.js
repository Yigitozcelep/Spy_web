// Spy — tarayıcı API sarmalayıcıları (CONTRACT §10).
// Kalıcı DOM öğesi eklemez. Her işlev özellik tespiti yapar; API yoksa sessizce "desteklenmiyor" sonucu döner,
// hiçbir işlev hata fırlatmaz ve konsola error yazmaz.

const hasWindow = typeof window !== 'undefined';
const hasDocument = typeof document !== 'undefined';
// Her çağrıda yeniden bakılır: API'ler sonradan kaldırılmış / değiştirilmiş olabilir (testler, eski tarayıcılar).
const getNav = () => (typeof navigator !== 'undefined' && navigator ? navigator : null);

const noop = () => {};

function safeCall(fn, ...args) {
  if (typeof fn !== 'function') return undefined;
  try {
    return fn(...args);
  } catch (err) {
    return undefined;
  }
}

/* ------------------------------------------------------------------ */
/* Service worker                                                      */
/* ------------------------------------------------------------------ */

// Sayfa öne geldiğinde güncelleme en sık bu aralıkla aranır. (Her sayfa açılışında tarayıcı zaten kendisi arar;
// oyun sırasında WhatsApp ↔ oyun arasında gidip gelirken her seferinde ağa çıkmaya gerek yok.)
const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
// checkForUpdate(): yeni sürümün inip kurulması için beklenen en uzun süre.
const UPDATE_INSTALL_TIMEOUT_MS = 15 * 1000;
// checkForUpdate(): "sunucuya ulaşılıyor mu?" yoklamasının yanıtı için beklenen en uzun süre.
const PROBE_TIMEOUT_MS = 10 * 1000;

let swRegistration = null; // registerServiceWorker() doldurur
let swReloaded = false;
let swActivatingWorker = null; // SKIP_WAITING gönderilmiş worker

function getSwContainer() {
  try {
    const nav = getNav();
    if (!hasWindow || !hasDocument || !nav || !('serviceWorker' in nav) || !nav.serviceWorker) return null;
    return nav.serviceWorker;
  } catch (err) {
    return null;
  }
}

function reloadOnce() {
  if (swReloaded) return;
  swReloaded = true;
  try {
    window.location.reload();
  } catch (err) {
    /* yoksay */
  }
}

/**
 * Bekleyen ("waiting") worker'a SKIP_WAITING gönderir ve sayfayı controllerchange gelince bir kez yeniler.
 * Bekleyen worker yoksa (bu arada kendiliğinden etkinleşmişse) yalnızca yeniler.
 */
function activateWaitingAndReload(registration) {
  try {
    const container = getSwContainer();
    const waiting = registration && registration.waiting;
    if (!container || !waiting) {
      reloadOnce();
      return;
    }
    if (waiting === swActivatingWorker) return; // zaten istendi (çift dokunma)
    swActivatingWorker = waiting;
    container.addEventListener('controllerchange', reloadOnce);
    waiting.postMessage({ type: 'SKIP_WAITING' });
    // Emniyet: controllerchange herhangi bir nedenle gelmezse yine de yenile.
    setTimeout(reloadOnce, 4000);
  } catch (err) {
    reloadOnce();
  }
}

/**
 * './sw.js' dosyasını sayfaya göre göreli kaydeder (scope './').
 * Yeni bir sürüm kurulup "waiting" durumunda bekliyorsa onUpdateReady(apply) çağrılır;
 * apply() yeni service worker'ı etkinleştirir ve sayfayı bir kez yeniler.
 * İlk kurulumda (henüz sayfayı yöneten bir worker yokken) onUpdateReady çağrılmaz.
 * @returns {Promise<ServiceWorkerRegistration|null>} hiçbir zaman reddedilmez
 */
export function registerServiceWorker({ onUpdateReady } = {}) {
  try {
    const container = getSwContainer();
    if (!container || typeof container.register !== 'function') return Promise.resolve(null);
    if (window.isSecureContext === false) return Promise.resolve(null);

    let registration = null;
    let lastUpdateCheck = 0;
    let notifiedWorker = null;
    const tracked = typeof WeakSet === 'function' ? new WeakSet() : null;

    const apply = () => activateWaitingAndReload(registration);

    const notifyIfWaiting = () => {
      try {
        const waiting = registration && registration.waiting;
        // Sayfayı yöneten worker yoksa bu ilk kurulumdur (ya da zorla yenileme): bant gösterilmez.
        if (!waiting || !container.controller || waiting === notifiedWorker) return;
        notifiedWorker = waiting;
        safeCall(onUpdateReady, apply);
      } catch (err) {
        /* yoksay */
      }
    };

    const trackInstalling = (worker, isUpdate) => {
      if (!worker || (tracked && tracked.has(worker))) return;
      if (tracked) tracked.add(worker);
      const check = () => {
        if (worker.state === 'installed' && isUpdate) notifyIfWaiting();
      };
      worker.addEventListener('statechange', check);
      check();
    };

    const checkWhenVisible = () => {
      try {
        if (!registration || document.visibilityState !== 'visible') return;
        const nav = getNav();
        if (!nav || nav.onLine === false) return; // çevrimdışıyken boşuna ağ hatası üretme
        const now = Date.now();
        if (now - lastUpdateCheck < UPDATE_CHECK_INTERVAL_MS) return;
        lastUpdateCheck = now;
        const p = registration.update();
        if (p && typeof p.catch === 'function') p.catch(noop);
      } catch (err) {
        /* yoksay */
      }
    };

    return container
      .register('./sw.js', { scope: './' })
      .then((reg) => {
        registration = reg;
        swRegistration = reg;
        lastUpdateCheck = Date.now(); // sayfa açılışında tarayıcı güncellemeyi kendisi arar
        // Önceki oturumdan bekleyen bir sürüm olabilir.
        notifyIfWaiting();
        // "Güncelleme" = yeni worker bulunduğunda zaten etkin bir worker var.
        trackInstalling(reg.installing, !!reg.active);
        reg.addEventListener('updatefound', () => trackInstalling(reg.installing, !!reg.active));
        // Ana ekrana eklenmiş uygulama günlerce açık kalabilir (sayfa hiç yeniden yüklenmez):
        // öne geldiğinde, son denetimin üzerinden yeterince zaman geçtiyse güncelleme ara.
        document.addEventListener('visibilitychange', checkWhenVisible);
        return reg;
      })
      .catch(() => null);
  } catch (err) {
    return Promise.resolve(null);
  }
}

/**
 * Etkin service worker'a "sunucuya ulaşılıyor mu?" diye sorar (sw.js → PROBE).
 * İstek worker'ın içinde yapılır; böylece ağ yoksa sayfanın konsoluna hata düşmez
 * (registration.update() ağ hatasında bazı tarayıcılarda konsola error yazar).
 */
function probeServer(registration) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      const worker = registration && registration.active;
      if (!worker || typeof MessageChannel !== 'function') {
        finish(true); // yoklanamıyor: doğrudan güncellemeyi dene
        return;
      }
      const channel = new MessageChannel();
      channel.port1.onmessage = (event) => finish(!!(event && event.data && event.data.ok === true));
      setTimeout(() => finish(false), PROBE_TIMEOUT_MS);
      worker.postMessage({ type: 'PROBE' }, [channel.port2]);
    } catch (err) {
      finish(false);
    }
  });
}

/** Worker kurulana ("installed" ya da sonrası) kadar bekler. @returns {Promise<boolean>} kuruldu mu */
function waitUntilInstalled(worker, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = 0;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        worker.removeEventListener('statechange', check);
      } catch (err) {
        /* yoksay */
      }
      resolve(value);
    };
    const check = () => {
      const state = worker.state;
      if (state === 'installed' || state === 'activating' || state === 'activated') finish(true);
      else if (state === 'redundant') finish(false); // kurulum başarısız (bir dosya inemedi)
    };
    try {
      timer = setTimeout(() => finish(false), timeoutMs);
      worker.addEventListener('statechange', check);
      check();
    } catch (err) {
      finish(false);
    }
  });
}

/**
 * Yeni sürümü şimdi arar ve varsa hemen uygular ("Güncellemeleri denetle", "Uygulamayı güncelle → Yenile").
 * - 'unsupported': service worker yok / kayıt yok (ör. güvensiz bağlam)
 * - 'none'       : sunucudaki sürüm kurulu olanla aynı
 * - 'updated'    : yeni sürüm kuruldu ve etkinleştiriliyor; sayfa birazdan kendiliğinden bir kez yenilenecek
 * - 'failed'     : sunucuya ulaşılamadı ya da yeni sürüm ~15 sn içinde kurulamadı
 * Hata fırlatmaz, konsola error yazmaz.
 * @returns {Promise<'unsupported'|'none'|'updated'|'failed'>}
 */
export async function checkForUpdate() {
  try {
    const container = getSwContainer();
    if (!container) return 'unsupported';
    let registration = swRegistration;
    if (!registration && typeof container.getRegistration === 'function') {
      try {
        registration = (await container.getRegistration()) || null;
      } catch (err) {
        registration = null;
      }
    }
    if (!registration) return 'unsupported';

    // Zaten inmiş, bekleyen bir sürüm varsa ağa gerek yok.
    if (registration.waiting) {
      activateWaitingAndReload(registration);
      return 'updated';
    }

    // Etkin worker yoksa ilk kurulum sürüyordur: sayfa zaten sunucudaki sürümdür.
    const hadActive = !!registration.active;
    let found = null;

    if (!registration.installing) {
      const nav = getNav();
      if (nav && nav.onLine === false) return 'failed';
      if (!(await probeServer(registration))) return 'failed';
      if (typeof registration.update !== 'function') return 'failed';
      const onFound = () => {
        found = registration.installing || found;
      };
      registration.addEventListener('updatefound', onFound);
      try {
        await registration.update();
        // Bazı tarayıcılar "installing" alanını update() çözüldükten hemen sonra doldurur.
        if (!registration.installing && !registration.waiting && !found) {
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
      } catch (err) {
        return 'failed';
      } finally {
        registration.removeEventListener('updatefound', onFound);
      }
    }

    const incoming = registration.installing || registration.waiting || found;
    if (!incoming || !hadActive) return 'none';
    if (!(await waitUntilInstalled(incoming, UPDATE_INSTALL_TIMEOUT_MS))) return 'failed';
    // Bekliyorsa SKIP_WAITING gönderir; kendiliğinden etkinleştiyse yalnızca yeniler.
    activateWaitingAndReload(registration);
    return 'updated';
  } catch (err) {
    return 'failed';
  }
}

/* ------------------------------------------------------------------ */
/* Yükleme (Android / masaüstü Chromium: beforeinstallprompt)          */
/* ------------------------------------------------------------------ */

let deferredInstallPrompt = null;
const installListeners = new Set();

function emitInstallAvailability() {
  const available = !!deferredInstallPrompt;
  for (const cb of [...installListeners]) safeCall(cb, available);
}

// Olay sayfa açılır açılmaz gelebilir; bu yüzden modül yüklenirken dinlemeye başlanır.
if (hasWindow && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeinstallprompt', (event) => {
    safeCall(() => event.preventDefault()); // tarayıcının kendi mini bandını bastır; düğmeyi biz gösteririz
    deferredInstallPrompt = event;
    emitInstallAvailability();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    emitInstallAvailability();
  });
}

/**
 * cb(true): yükleme istemi hazır ("Uygulamayı yükle" düğmesi gösterilebilir).
 * cb(false): istem kullanıldı / uygulama yüklendi / hiç gelmedi.
 * Kayıttan hemen sonra (mikro görev olarak) güncel durumla bir kez çağrılır.
 * @returns {() => void} dinlemeyi bırakma işlevi
 */
export function onInstallAvailable(cb) {
  if (typeof cb !== 'function') return noop;
  installListeners.add(cb);
  Promise.resolve().then(() => {
    if (installListeners.has(cb)) safeCall(cb, !!deferredInstallPrompt);
  });
  return () => {
    installListeners.delete(cb);
  };
}

/** @returns {Promise<'accepted'|'dismissed'|'unavailable'>} */
export async function promptInstall() {
  const event = deferredInstallPrompt;
  if (!event || typeof event.prompt !== 'function') return 'unavailable';
  // Bir istem yalnızca bir kez kullanılabilir.
  deferredInstallPrompt = null;
  emitInstallAvailability();
  try {
    const shown = await event.prompt();
    const choice = (await event.userChoice) || shown;
    return choice && choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
  } catch (err) {
    return 'unavailable';
  }
}

/* ------------------------------------------------------------------ */
/* Ortam tespiti                                                       */
/* ------------------------------------------------------------------ */

/** Uygulama ana ekrandan (PWA olarak) mı açıldı? */
export function isStandalone() {
  try {
    const nav = getNav();
    if (nav && nav.standalone === true) return true; // iOS Safari
    if (hasWindow && typeof window.matchMedia === 'function') {
      return window.matchMedia('(display-mode: standalone)').matches === true;
    }
  } catch (err) {
    /* yoksay */
  }
  return false;
}

/** iPhone / iPad / iPod (masaüstü kullanıcı aracısı gönderen iPadOS dahil). */
export function isIOS() {
  try {
    const nav = getNav();
    if (!nav) return false;
    const ua = String(nav.userAgent || '');
    if (/iPhone|iPad|iPod/.test(ua)) return true;
    // iPadOS 13+ kendini "Macintosh" olarak tanıtır; gerçek Mac'lerde dokunmatik nokta yoktur.
    const platform = String(nav.platform || '');
    return platform === 'MacIntel' && Number(nav.maxTouchPoints) > 1;
  } catch (err) {
    return false;
  }
}

/** iPhone'da "Safari'de Paylaş → Ana Ekrana Ekle" rehberi gösterilsin mi? */
export function shouldShowIosInstallGuide() {
  return isIOS() && !isStandalone();
}

/* ------------------------------------------------------------------ */
/* Kalıcı depolama                                                     */
/* ------------------------------------------------------------------ */

/** navigator.storage.persist() ister. @returns {Promise<boolean>} destek yoksa ya da reddedilirse false */
export async function requestPersistentStorage() {
  try {
    const nav = getNav();
    const storage = nav && nav.storage;
    if (!storage || typeof storage.persist !== 'function') return false;
    if (typeof storage.persisted === 'function' && (await storage.persisted()) === true) return true;
    return (await storage.persist()) === true;
  } catch (err) {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Titreşim                                                            */
/* ------------------------------------------------------------------ */

/** @returns {boolean} titreşim istendi mi (destek yoksa false; iOS Safari desteklemez) */
export function vibrate(pattern) {
  try {
    const nav = getNav();
    if (!nav || !('vibrate' in nav) || typeof nav.vibrate !== 'function') return false;
    return nav.vibrate(pattern) !== false;
  } catch (err) {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Ekranı açık tutma (Screen Wake Lock)                                */
/* ------------------------------------------------------------------ */

/**
 * enable(): ekranı açık tutmayı dener; sayfa arka plana gidince tarayıcı kilidi bırakır,
 * sayfa yeniden görünür olunca kilit otomatik geri alınır. disable(): bırakır.
 * Destek yoksa ya da istek reddedilirse (düşük pil vb.) sessizce hiçbir şey yapmaz.
 * @returns {{ enable(): Promise<void>, disable(): Promise<void> }}
 */
export function createWakeLock() {
  let enabled = false;
  let sentinel = null;
  let pending = null;
  let listening = false;

  const supported = () => {
    try {
      const nav = getNav();
      return !!nav && 'wakeLock' in nav && !!nav.wakeLock && typeof nav.wakeLock.request === 'function';
    } catch (err) {
      return false;
    }
  };

  const acquire = async () => {
    if (!enabled || sentinel || pending || !supported()) return;
    if (hasDocument && document.visibilityState !== 'visible') return;
    try {
      pending = getNav().wakeLock.request('screen');
      const lock = await pending;
      pending = null;
      if (!lock) return;
      if (!enabled) {
        // Beklerken disable() çağrılmış.
        await lock.release();
        return;
      }
      sentinel = lock;
      if (typeof lock.addEventListener === 'function') {
        lock.addEventListener('release', () => {
          if (sentinel === lock) sentinel = null;
        });
      }
    } catch (err) {
      pending = null;
    }
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') acquire();
  };

  return {
    async enable() {
      try {
        enabled = true;
        if (!supported()) return;
        if (!listening && hasDocument) {
          document.addEventListener('visibilitychange', onVisibilityChange);
          listening = true;
        }
        await acquire();
      } catch (err) {
        /* yoksay */
      }
    },
    async disable() {
      try {
        enabled = false;
        if (listening && hasDocument) {
          document.removeEventListener('visibilitychange', onVisibilityChange);
          listening = false;
        }
        const lock = sentinel;
        sentinel = null;
        if (lock && typeof lock.release === 'function') await lock.release();
      } catch (err) {
        /* yoksay */
      }
    },
  };
}

/* ------------------------------------------------------------------ */
/* Paylaşım ve pano                                                    */
/* ------------------------------------------------------------------ */

function joinShareText(text, url) {
  return [text, url]
    .filter((part) => typeof part === 'string' && part !== '')
    .join('\n');
}

/**
 * navigator.share varsa sistem paylaşım sayfasını açar; yoksa (ya da paylaşım başarısız olursa)
 * `${text}\n${url}` metnini panoya kopyalar.
 * Paylaşılan içerik tek bir metindir (mesaj + alt satırda link): bazı uygulamalar (ör. iOS'ta WhatsApp)
 * `url` alanı ayrı verildiğinde `text` alanını atar; tek metin her yerde eksiksiz gider.
 * @returns {Promise<'shared'|'copied'|'cancelled'|'failed'>}
 */
export async function shareOrCopy({ text, url } = {}) {
  const combined = joinShareText(text, url);
  if (combined === '') return 'failed';
  try {
    const nav = getNav();
    if (nav && typeof nav.share === 'function') {
      const data = { text: combined };
      let allowed = true;
      if (typeof nav.canShare === 'function') {
        try {
          allowed = nav.canShare(data) !== false;
        } catch (err) {
          allowed = true;
        }
      }
      if (allowed) {
        try {
          await nav.share(data);
          return 'shared';
        } catch (err) {
          // Kullanıcı paylaşım sayfasını kapattı.
          if (err && err.name === 'AbortError') return 'cancelled';
          // Başka bir neden (izin, desteklenmeyen veri…): panoya kopyalamayı dene.
        }
      }
    }
  } catch (err) {
    /* panoya düş */
  }
  return (await copyText(combined)) ? 'copied' : 'failed';
}

function legacyCopy(text) {
  if (!hasDocument || !document.body || typeof document.execCommand !== 'function') return false;
  let area = null;
  const previous = document.activeElement;
  try {
    area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.setAttribute('aria-hidden', 'true');
    area.setAttribute('tabindex', '-1');
    // 16px: iOS Safari odaklanınca yakınlaştırmasın. Ekran dışına değil, görünmez olarak yerleştir
    // (ekran dışı öğe odaklanınca sayfa kayabilir).
    area.style.cssText =
      'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;margin:0;outline:0;' +
      'opacity:0;font-size:16px;pointer-events:none;';
    document.body.appendChild(area);
    try {
      area.focus({ preventScroll: true });
    } catch (err) {
      area.focus();
    }
    area.select();
    try {
      area.setSelectionRange(0, text.length); // iOS için gerekli
    } catch (err) {
      /* yoksay */
    }
    return document.execCommand('copy') === true;
  } catch (err) {
    return false;
  } finally {
    try {
      if (area && area.parentNode) area.parentNode.removeChild(area);
      if (previous && typeof previous.focus === 'function' && previous !== document.body) {
        try {
          previous.focus({ preventScroll: true });
        } catch (err) {
          /* yoksay */
        }
      }
    } catch (err) {
      /* yoksay */
    }
  }
}

/** Metni panoya kopyalar. @returns {Promise<boolean>} */
export async function copyText(text) {
  const value = String(text ?? '');
  try {
    const nav = getNav();
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      await nav.clipboard.writeText(value);
      return true;
    }
  } catch (err) {
    /* izin yok / güvensiz bağlam → eski yönteme düş */
  }
  return legacyCopy(value);
}

/** Panodaki metni okur. @returns {Promise<string|null>} destek/izin yoksa null */
export async function readClipboardText() {
  try {
    const nav = getNav();
    if (nav && nav.clipboard && typeof nav.clipboard.readText === 'function') {
      const text = await nav.clipboard.readText();
      return typeof text === 'string' ? text : null;
    }
  } catch (err) {
    /* izin verilmedi */
  }
  return null;
}
