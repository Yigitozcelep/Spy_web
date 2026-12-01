// Sahte localStorage: createStore(storage) için { getItem, setItem, removeItem } arayüzü.
// "Sayfa yenileme" = aynı sahte storage üzerinde yeni bir createStore çağrısı.

export function createFakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [String(k), String(v)]));
  const stats = { reads: 0, writes: 0, removes: 0 };
  return {
    getItem(key) {
      stats.reads++;
      const k = String(key);
      return map.has(k) ? map.get(k) : null;
    },
    setItem(key, value) {
      stats.writes++;
      map.set(String(key), String(value));
    },
    removeItem(key) {
      stats.removes++;
      map.delete(String(key));
    },
    clear() {
      map.clear();
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    get length() {
      return map.size;
    },
    // --- test yardımcıları (Storage arayüzünde yok) ---
    /** Tüm içeriğin düz kopyası: { anahtar: metin } */
    dump() {
      return Object.fromEntries(map);
    },
    keys() {
      return [...map.keys()];
    },
    stats,
  };
}

/** Her çağrıda fırlatan storage (Safari özel sekme / kota dolu benzetimi). */
export function createThrowingStorage() {
  const boom = () => {
    const e = new Error('QuotaExceededError (test)');
    e.name = 'QuotaExceededError';
    throw e;
  };
  return { getItem: boom, setItem: boom, removeItem: boom, clear: boom, key: boom, get length() { return boom(); } };
}

/** Okuması çalışan ama yazması fırlatan storage (kota dolu). */
export function createReadOnlyStorage(initial = {}) {
  const inner = createFakeStorage(initial);
  return {
    getItem: (k) => inner.getItem(k),
    setItem() {
      const e = new Error('QuotaExceededError (test)');
      e.name = 'QuotaExceededError';
      throw e;
    },
    removeItem() {
      throw new Error('SecurityError (test)');
    },
  };
}
