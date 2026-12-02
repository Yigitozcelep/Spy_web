// store.js: genel davranış — son isimler/ayarlar, kopya döndürme, bellek içi yedek, kurulum hataları (CONTRACT §8).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../app/js/core/store.js';
import { WORDS_VERSION, WORD_COUNT } from '../../app/js/core/wordlist.js';
import { createFakeStorage, createThrowingStorage, createReadOnlyStorage } from '../helpers/fake-storage.mjs';
import { namesOf, STORAGE_KEY, isU32, tryCall, MAX_NAMES } from '../helpers/fixtures.mjs';

const multi = (extra = {}) => ({ names: namesOf(5), me: 0, spyMode: 1, showCategory: true, mode: 'multi', ...extra });

describe('boş telefon', () => {
  test('varsayılanlar', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    assert.equal(store.getGame(), null);
    assert.equal(store.getLastResult(), null);
    assert.deepEqual(store.getRecentNames(), []);
    assert.deepEqual(store.getLastSettings(), { spyMode: 1, showCategory: true, showSpyCount: true });
    assert.deepEqual(store.getDeckInfo(), { pos: 0, total: WORD_COUNT, cycle: 0 });
  });

  test('store arayüzü sözleşmedeki tüm fonksiyonları içerir', () => {
    const store = createStore(createFakeStorage());
    for (const fn of [
      'getRecentNames', 'getLastSettings', 'getDeckInfo', 'resetDeck', 'createGame', 'getGame', 'importLink',
      'setRound', 'setResult', 'setDist', 'markSeen', 'finishGame', 'leaveGame', 'getLastResult',
    ]) {
      assert.equal(typeof store[fn], 'function', `store.${fn}`);
    }
  });
});

describe('createGame', () => {
  test('kurucu oyunu: Game alanları sözleşmeye uygun', () => {
    const store = createStore(createFakeStorage());
    const t0 = Date.now();
    const g = store.createGame(multi({ me: 2, spyMode: 3, showCategory: false }));
    assert.deepEqual(Object.keys(g).sort(), ['config', 'createdAt', 'dist', 'maxRound', 'me', 'mode', 'results', 'role', 'round', 'seen']);
    assert.equal(g.mode, 'multi');
    assert.equal(g.role, 'host');
    assert.equal(g.me, 2);
    assert.equal(g.round, 0);
    assert.equal(g.maxRound, -1);
    assert.deepEqual(g.results, {});
    assert.deepEqual(g.seen, {});
    assert.ok(Math.abs(g.createdAt - t0) < 60_000);
    const c = g.config;
    assert.equal(c.v, 1);
    assert.ok(isU32(c.sid));
    assert.equal(c.wordsVersion, WORDS_VERSION);
    assert.ok(Array.isArray(c.deckSeed) && c.deckSeed.length === 2 && c.deckSeed.every(isU32));
    assert.ok(Array.isArray(c.gameSeed) && c.gameSeed.length === 2 && c.gameSeed.every(isU32));
    assert.equal(c.deckCycle, 0);
    assert.equal(c.deckStart, 0);
    assert.deepEqual(c.names, namesOf(5));
    assert.equal(c.spyMode, 3);
    assert.equal(c.showCategory, false);
    assert.strictEqual(c.showSpyCount, true, 'verilmezse sabit modda açık');
    assert.deepEqual(Object.keys(c).sort(), ['deckCycle', 'deckSeed', 'deckStart', 'gameSeed', 'names', 'showCategory', 'showSpyCount', 'sid', 'spyMode', 'v', 'wordsVersion']);
    assert.deepStrictEqual(store.getGame(), g);
    // Dağıtım işaretleri: kurucunun kendisi için kart yok; diğerleri işaretsiz başlar.
    for (const i of [0, 1, 3, 4]) {
      const d = g.dist[i];
      assert.ok(d === undefined || (d.sent === false && d.scanned === false), `oyuncu ${i} dağıtım işareti`);
    }
  });

  test('tek telefon modu: role host, me null', () => {
    const store = createStore(createFakeStorage());
    const g = store.createGame({ names: namesOf(4), me: null, spyMode: 0, showCategory: true, mode: 'single' });
    assert.equal(g.mode, 'single');
    assert.equal(g.role, 'host');
    assert.equal(g.me, null);
    assert.equal(g.config.spyMode, 0);
  });

  test('isimleri temizler (boşluk, emoji, 12 karakter)', () => {
    const store = createStore(createFakeStorage());
    const g = store.createGame(multi({ names: ['  Ali  ', 'Ay  şe', 'Mehmet😀', 'Abdurrahmangazi', 'I\u0307smail'] }));
    assert.deepEqual(g.config.names, ['Ali', 'Ay şe', 'Mehmet', 'Abdurrahmang', 'İsmail']);
  });

  test('geçersiz kurulum Error fırlatır ve hiçbir şey değişmez', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    const existing = store.createGame(multi());
    store.setRound(0);
    const before = store.getGame();
    const raw = storage.getItem(STORAGE_KEY);
    const bad = [
      multi({ names: ['Ali', 'Veli'] }), // 2 oyuncu
      multi({ names: Array.from({ length: 13 }, (_, i) => `Oyuncu${i}`) }), // 13 oyuncu
      multi({ names: ['Ali', '   ', 'Can'] }), // boş isim
      multi({ names: ['Ali', '😀', 'Can'] }), // temizlenince boş
      multi({ names: ['Ali', 'ALİ', 'Can'] }), // Türkçe büyük/küçük harfle aynı
      multi({ names: ['Işıl', 'ISIL', 'Can'] }),
      multi({ names: ['Çağrı', 'cagri', 'Can'] }), // Türkçe karakter farkı gözetmeden aynı
      multi({ names: namesOf(4), spyMode: 4 }), // casus sayısı = oyuncu sayısı
      multi({ names: namesOf(4), spyMode: -1 }),
      multi({ names: namesOf(4), spyMode: 1.5 }),
    ];
    for (const setup of bad) {
      assert.throws(() => store.createGame(setup), Error, JSON.stringify(setup));
      assert.deepStrictEqual(store.getGame(), before);
      assert.equal(storage.getItem(STORAGE_KEY), raw, 'başarısız kurulum depoyu değiştirmemeli');
    }
    assert.equal(existing.config.sid, store.getGame().config.sid);
  });

  test('fırlatılan hatanın mesajı Türkçe ve kullanıcıya gösterilebilir', () => {
    const store = createStore(createFakeStorage());
    let err;
    try {
      store.createGame(multi({ names: ['Ali', 'Veli'] }));
    } catch (e) {
      err = e;
    }
    assert.ok(err instanceof Error);
    assert.ok(err.message.trim().length > 5);
  });

  test('son kullanılan isimler ve ayarlar hatırlanır (yenilemeden sonra da)', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    store.createGame(multi({ names: ['Çağrı', 'Işıl', 'Gülşen', 'İsmail'], spyMode: 0, showCategory: false }));
    assert.deepEqual(store.getRecentNames(), ['Çağrı', 'Işıl', 'Gülşen', 'İsmail']);
    assert.deepEqual(store.getLastSettings(), { spyMode: 0, showCategory: false, showSpyCount: false });
    const reloaded = createStore(storage);
    assert.deepEqual(reloaded.getRecentNames(), ['Çağrı', 'Işıl', 'Gülşen', 'İsmail']);
    assert.deepEqual(reloaded.getLastSettings(), { spyMode: 0, showCategory: false, showSpyCount: false });
    // Oyun bitse de hatırlanır.
    reloaded.finishGame();
    assert.deepEqual(createStore(storage).getRecentNames(), ['Çağrı', 'Işıl', 'Gülşen', 'İsmail']);
    // 12 oyunculu oyun: en çok 12 isim.
    reloaded.createGame(multi({ names: MAX_NAMES, spyMode: 11 }));
    assert.deepEqual(reloaded.getRecentNames(), MAX_NAMES);
    assert.deepEqual(reloaded.getLastSettings(), { spyMode: 11, showCategory: true, showSpyCount: true });
  });

  test('linkle gelen oyun son isimleri / ayarları değiştirmez', () => {
    const host = createStore(createFakeStorage()).createGame(multi({ names: ['Zeynep', 'Ömer', 'Şule'], spyMode: 2, showCategory: false }));
    const phone = createStore(createFakeStorage());
    phone.importLink({ config: host.config, me: 1 });
    assert.deepEqual(phone.getRecentNames(), []);
    assert.deepEqual(phone.getLastSettings(), { spyMode: 1, showCategory: true, showSpyCount: true });
  });
});

describe('"casus sayısı gösterilsin" ayarı (showSpyCount)', () => {
  test('verilmezse varsayılan spyMode > 0: sabit → açık, Random → kapalı (multi ve tek telefon)', () => {
    for (const mode of ['multi', 'single']) {
      const base = { names: namesOf(5), me: mode === 'multi' ? 0 : null, showCategory: true, mode };
      for (let k = 1; k <= 4; k++) {
        const g = createStore(createFakeStorage()).createGame({ ...base, spyMode: k });
        assert.strictEqual(g.config.showSpyCount, true, `${mode}, sabit ${k}`);
      }
      const random = createStore(createFakeStorage()).createGame({ ...base, spyMode: 0 });
      assert.strictEqual(random.config.showSpyCount, false, `${mode}, Random`);
    }
  });

  test('açıkça verilen değer aynen kullanılır (dört birleşim) ve yenilemeden sonra da durur', () => {
    for (const spyMode of [0, 2]) {
      for (const showSpyCount of [true, false]) {
        const storage = createFakeStorage();
        const store = createStore(storage);
        const g = store.createGame(multi({ spyMode, showSpyCount }));
        const ctx = `spyMode=${spyMode}, showSpyCount=${showSpyCount}`;
        assert.strictEqual(g.config.showSpyCount, showSpyCount, ctx);
        assert.deepEqual(store.getLastSettings(), { spyMode, showCategory: true, showSpyCount }, ctx);
        const reloaded = createStore(storage);
        assert.strictEqual(reloaded.getGame().config.showSpyCount, showSpyCount, ctx);
        assert.deepEqual(reloaded.getLastSettings(), { spyMode, showCategory: true, showSpyCount }, ctx);
        // Oyun bitince de son ayar hatırlanır.
        reloaded.finishGame();
        assert.deepEqual(createStore(storage).getLastSettings(), { spyMode, showCategory: true, showSpyCount }, ctx);
      }
    }
  });

  test('linkle gelen oyun kurucunun ayarını taşır; bu telefonun son ayarlarını değiştirmez', () => {
    for (const [spyMode, showSpyCount] of [[0, true], [3, false]]) {
      const host = createStore(createFakeStorage()).createGame(multi({ spyMode, showSpyCount }));
      const storage = createFakeStorage();
      const phone = createStore(storage);
      const res = phone.importLink({ config: host.config, me: 2 });
      assert.equal(res.status, 'ok');
      assert.strictEqual(res.game.config.showSpyCount, showSpyCount);
      assert.strictEqual(createStore(storage).getGame().config.showSpyCount, showSpyCount);
      assert.deepEqual(phone.getLastSettings(), { spyMode: 1, showCategory: true, showSpyCount: true });
    }
  });

  test('alanı olmayan eski kayıt (1.0 ile yazılmış depo) hatasız yüklenir; varsayılan spyMode > 0 uygulanır', () => {
    for (const spyMode of [0, 2]) {
      const storage = createFakeStorage();
      const s1 = createStore(storage);
      const created = s1.createGame(multi({ spyMode }));
      s1.setRound(0);
      s1.setResult(0, 'W');
      // 1.0 biçimi: showSpyCount hiçbir yerde yok.
      const state = JSON.parse(storage.getItem(STORAGE_KEY));
      const strip = (node) => {
        if (!node || typeof node !== 'object') return 0;
        let count = 0;
        if (!Array.isArray(node) && 'showSpyCount' in node) {
          delete node.showSpyCount;
          count++;
        }
        for (const v of Object.values(node)) count += strip(v);
        return count;
      };
      assert.ok(strip(state) >= 1, 'depoda showSpyCount alanı bulunmalıydı');
      storage.setItem(STORAGE_KEY, JSON.stringify(state));

      let s2;
      assert.doesNotThrow(() => {
        s2 = createStore(storage);
      });
      const g = s2.getGame();
      assert.ok(g, `spyMode=${spyMode}: eski kayıtlı oyun kaybolmamalı`);
      assert.equal(g.config.sid, created.config.sid);
      assert.deepEqual(g.results, { 0: 'W' });
      assert.strictEqual(g.config.showSpyCount, spyMode > 0, `spyMode=${spyMode}: eski davranış korunur`);
      const settings = s2.getLastSettings();
      assert.equal(settings.spyMode, spyMode);
      assert.equal(typeof settings.showSpyCount, 'boolean');
      assert.strictEqual(settings.showSpyCount, spyMode > 0);
      // Oyun sürdürülebilir ve bitirilebilir.
      assert.doesNotThrow(() => s2.setRound(1));
      assert.doesNotThrow(() => s2.finishGame());
    }
  });
});

describe('dönen nesneler kopyadır', () => {
  test('dışarıda değiştirilen Game / isim listesi / ayar depoyu bozmaz', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    const g = store.createGame(multi());
    const snapshot = JSON.parse(JSON.stringify(g));
    g.round = 99;
    g.role = 'player';
    g.results[0] = 'W';
    g.config.names.push('fazla');
    g.config.names[0] = 'HACK';
    g.config.gameSeed[0] = 0;
    g.config.spyMode = 4;
    const g2 = store.getGame();
    g2.me = 4;
    g2.dist[1] = { sent: true, scanned: true };
    assert.deepStrictEqual(store.getGame(), snapshot);
    assert.deepStrictEqual(createStore(storage).getGame(), snapshot);

    const names = store.getRecentNames();
    names.push('x');
    names[0] = 'y';
    assert.deepEqual(store.getRecentNames(), namesOf(5));
    const settings = store.getLastSettings();
    settings.spyMode = 9;
    settings.showSpyCount = false;
    assert.deepEqual(store.getLastSettings(), { spyMode: 1, showCategory: true, showSpyCount: true });
    const deck = store.getDeckInfo();
    deck.pos = 500;
    assert.equal(store.getDeckInfo().pos, 0);

    const r1 = store.setRound(0);
    r1.round = 50;
    assert.equal(store.getGame().round, 0);
  });

  test('createGame girdisindeki dizi sonradan değişse de oyun etkilenmez', () => {
    const store = createStore(createFakeStorage());
    const names = namesOf(4);
    store.createGame(multi({ names }));
    names[0] = 'HACK';
    names.push('fazla');
    assert.deepEqual(store.getGame().config.names, namesOf(4));
  });
});

describe('setRound / setDist / markSeen', () => {
  test('setRound: geçerli tur kaydedilir; negatif / kesirli tur kaydedilmez', () => {
    const store = createStore(createFakeStorage());
    store.createGame(multi());
    assert.equal(store.setRound(0).round, 0);
    assert.equal(store.setRound(1).maxRound, 1);
    for (const bad of [-1, 1.5, NaN, '2', null, undefined]) tryCall(() => store.setRound(bad));
    const g = store.getGame();
    assert.equal(g.round, 1);
    assert.equal(g.maxRound, 1);
  });

  test('oyuncu telefonu da tur değiştirebilir (ileri/geri okları)', () => {
    const host = createStore(createFakeStorage()).createGame(multi());
    const storage = createFakeStorage();
    const phone = createStore(storage);
    phone.importLink({ config: host.config, me: 2 });
    phone.setRound(0);
    phone.setRound(1);
    phone.setRound(2);
    const g = phone.setRound(1);
    assert.equal(g.round, 1);
    assert.equal(g.maxRound, 2);
    assert.deepStrictEqual(createStore(storage).getGame(), g);
  });

  test('setDist: yalnızca verilen alan değişir', () => {
    const store = createStore(createFakeStorage());
    store.createGame(multi());
    assert.deepEqual(store.setDist(1, { sent: true }).dist[1], { sent: true, scanned: false });
    assert.deepEqual(store.setDist(1, { scanned: true }).dist[1], { sent: true, scanned: true });
    assert.deepEqual(store.setDist(1, { sent: false }).dist[1], { sent: false, scanned: true });
    assert.deepEqual(store.setDist(1, {}).dist[1], { sent: false, scanned: true });
    const d2 = store.getGame().dist[2];
    assert.ok(d2 === undefined || (d2.sent === false && d2.scanned === false), 'diğer oyuncular etkilenmemeli');
  });

  test('markSeen: tur başına bakan oyuncular; başka turlar etkilenmez', () => {
    const store = createStore(createFakeStorage());
    store.createGame({ names: namesOf(4), me: null, spyMode: 1, showCategory: true, mode: 'single' });
    store.setRound(0);
    for (const p of [3, 1, 0, 2]) store.markSeen(0, p);
    const g = store.getGame();
    assert.deepEqual([...g.seen[0]].sort(), [0, 1, 2, 3]);
    assert.ok(g.seen[1] === undefined || g.seen[1].length === 0);
    for (const bad of [-1, 4, 1.5]) tryCall(() => store.markSeen(0, bad));
    assert.deepEqual([...store.getGame().seen[0]].sort(), [0, 1, 2, 3]);
  });
});

describe('leaveGame', () => {
  test('oyunu siler; son sonuç ve son isimler kalır', () => {
    const storage = createFakeStorage();
    const store = createStore(storage);
    store.createGame(multi());
    store.setRound(0);
    store.setResult(0, 'W');
    const result = store.finishGame();
    store.createGame(multi());
    store.leaveGame();
    assert.equal(store.getGame(), null);
    assert.deepStrictEqual(store.getLastResult(), result, '"Oyundan çık" skor tablosu üretmez / eskisini silmez');
    assert.deepEqual(store.getRecentNames(), namesOf(5));
    assert.equal(createStore(storage).getGame(), null);
    assert.doesNotThrow(() => store.leaveGame(), 'oyun yokken leaveGame hata vermemeli');
  });
});

describe('localStorage yoksa / bozuksa', () => {
  test('her çağrıda fırlatan storage: hata vermez, bellekte çalışır', () => {
    let store;
    assert.doesNotThrow(() => {
      store = createStore(createThrowingStorage());
    });
    assert.equal(store.getGame(), null);
    const g = store.createGame(multi());
    store.setRound(0);
    store.setResult(0, 'W');
    assert.deepEqual(store.getGame().results, { 0: 'W' });
    assert.equal(store.getGame().config.sid, g.config.sid);
    const result = store.finishGame();
    assert.equal(result.rounds, 1);
    assert.deepStrictEqual(store.getLastResult(), result);
    assert.equal(store.getGame(), null);
    assert.doesNotThrow(() => store.resetDeck());
    assert.doesNotThrow(() => store.leaveGame());
  });

  test('yazması fırlatan storage (kota dolu): hata vermez, oturum boyunca bellekte tutar', () => {
    const store = createStore(createReadOnlyStorage());
    const g = store.createGame(multi());
    store.setRound(0);
    store.setRound(1);
    assert.equal(store.getGame().round, 1);
    assert.equal(store.getGame().config.sid, g.config.sid);
  });

  test('storage hiç yokken (Node: globalThis.localStorage tanımsız / null) bellekte çalışır', () => {
    for (const arg of [undefined, null]) {
      let store;
      assert.doesNotThrow(() => {
        store = arg === undefined ? createStore() : createStore(arg);
      });
      store.createGame(multi());
      store.setRound(0);
      assert.equal(store.getGame().round, 0);
      store.leaveGame();
      assert.equal(store.getGame(), null);
    }
  });

  test('depoda bozuk veri varsa hata vermez, boş telefon gibi başlar', () => {
    for (const junk of ['{bozuk json', '', 'null', '42', '"metin"', '[]', '{"game":"x","deck":7,"lastResult":[1,2]}', '{"v":999}']) {
      const storage = createFakeStorage({ [STORAGE_KEY]: junk });
      let store;
      assert.doesNotThrow(() => {
        store = createStore(storage);
      }, `depo: ${junk}`);
      assert.equal(store.getGame(), null, `depo: ${junk}`);
      assert.equal(store.getLastResult(), null, `depo: ${junk}`);
      assert.deepEqual(store.getRecentNames(), [], `depo: ${junk}`);
      assert.deepEqual(store.getLastSettings(), { spyMode: 1, showCategory: true, showSpyCount: true }, `depo: ${junk}`);
      assert.deepEqual(store.getDeckInfo(), { pos: 0, total: WORD_COUNT, cycle: 0 }, `depo: ${junk}`);
      // Sonra normal çalışır ve depoyu onarır.
      const g = store.createGame(multi());
      assert.deepStrictEqual(createStore(storage).getGame(), g);
    }
  });

  test('başka anahtarlara dokunmaz', () => {
    const storage = createFakeStorage({ baska: 'veri', 'spy.v0': 'eski' });
    const store = createStore(storage);
    store.createGame(multi());
    store.finishGame();
    store.resetDeck();
    assert.equal(storage.getItem('baska'), 'veri');
    assert.equal(storage.getItem('spy.v0'), 'eski');
    assert.deepEqual(storage.keys().sort(), ['baska', 'spy.v0', STORAGE_KEY].sort());
  });
});
