// Telefon kilidi (SPEC madde 5, CONTRACT §8 importLink).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../app/js/core/store.js';
import { encodeLink, decodePayload, extractPayload } from '../../app/js/core/codec.js';
import { WORDS_VERSION, WORD_COUNT } from '../../app/js/core/wordlist.js';
import { createFakeStorage } from '../helpers/fake-storage.mjs';
import { BASE_URL, STORAGE_KEY, clone } from '../helpers/fixtures.mjs';

const NAMES = ['Ahmet', 'Ayşe', 'Çağrı', 'Işıl', 'Gülşen'];

/** Kurucu telefonu + her oyuncunun çözülmüş linki. */
async function hostWithLinks(names = NAMES, hostIndex = 0, extra = {}) {
  const storage = createFakeStorage();
  const store = createStore(storage);
  const game = store.createGame({ names, me: hostIndex, spyMode: 1, showCategory: true, mode: 'multi', ...extra });
  const decoded = [];
  for (let i = 0; i < names.length; i++) {
    const link = await encodeLink(game.config, i, BASE_URL);
    decoded.push(await decodePayload(extractPayload(link)));
  }
  return { storage, store, game, decoded };
}

describe('oyuncu telefonu', () => {
  test("ilk link → 'ok', telefon o oyuncuya bağlanır (role 'player')", async () => {
    const host = await hostWithLinks();
    const storage = createFakeStorage();
    const phone = createStore(storage);
    assert.equal(phone.getGame(), null);

    const res = phone.importLink(host.decoded[1]);
    assert.equal(res.status, 'ok');
    assert.equal(res.game.role, 'player');
    assert.equal(res.game.mode, 'multi');
    assert.equal(res.game.me, 1);
    assert.equal(res.game.config.names[res.game.me], 'Ayşe');
    assert.deepStrictEqual(res.game.config, host.game.config);
    assert.equal(res.game.round, 0);
    assert.deepEqual(res.game.results, {});
    assert.deepStrictEqual(phone.getGame(), res.game);
    // Kalıcı: sayfa yenilenince de bağlı.
    assert.deepStrictEqual(createStore(storage).getGame(), res.game);
    assert.deepEqual(storage.keys(), [STORAGE_KEY]);
  });

  test("aynı link tekrar açılırsa → 'same'; tur ilerlemesi korunur", async () => {
    const host = await hostWithLinks();
    const storage = createFakeStorage();
    const phone = createStore(storage);
    phone.importLink(host.decoded[2]);
    for (let r = 0; r <= 3; r++) phone.setRound(r);
    phone.setRound(2);
    const before = phone.getGame();
    assert.equal(before.round, 2);
    assert.equal(before.maxRound, 3);

    const res = phone.importLink(host.decoded[2]);
    assert.equal(res.status, 'same');
    assert.deepStrictEqual(res.game, before);
    assert.deepStrictEqual(phone.getGame(), before);
    // confirmNew verilse de aynı oyun sıfırlanmaz.
    const res2 = phone.importLink(host.decoded[2], { confirmNew: true });
    assert.equal(res2.status, 'same');
    assert.deepStrictEqual(phone.getGame(), before);
    // Yenilemeden sonra da.
    const reloaded = createStore(storage);
    assert.equal(reloaded.importLink(host.decoded[2]).status, 'same');
    assert.deepStrictEqual(reloaded.getGame(), before);
  });

  test("aynı oyundan başka bir oyuncunun linki → 'locked'; hiçbir şey değişmez", async () => {
    const host = await hostWithLinks();
    const storage = createFakeStorage();
    const phone = createStore(storage);
    phone.importLink(host.decoded[1]);
    phone.setRound(0);
    phone.setRound(1);
    const before = phone.getGame();
    const rawBefore = storage.getItem(STORAGE_KEY);

    for (const other of [0, 2, 3, 4]) {
      const res = phone.importLink(host.decoded[other]);
      assert.equal(res.status, 'locked', `oyuncu ${other} linki`);
      assert.equal(res.lockedName, 'Ayşe');
      assert.equal(res.attemptedName, NAMES[other]);
      assert.equal(res.game, undefined, 'reddedilen linkte oyun döndürülmemeli');
      assert.deepStrictEqual(phone.getGame(), before);
      assert.equal(storage.getItem(STORAGE_KEY), rawBefore, 'depo değişmemeli');
    }
  });

  test('kilit onayla da aşılamaz (confirmNew: true aynı oyunda işe yaramaz)', async () => {
    const host = await hostWithLinks();
    const storage = createFakeStorage();
    const phone = createStore(storage);
    phone.importLink(host.decoded[1]);
    const before = phone.getGame();
    const rawBefore = storage.getItem(STORAGE_KEY);
    const res = phone.importLink(host.decoded[3], { confirmNew: true });
    assert.equal(res.status, 'locked');
    assert.equal(res.lockedName, 'Ayşe');
    assert.equal(res.attemptedName, 'Işıl');
    assert.deepStrictEqual(phone.getGame(), before);
    assert.equal(storage.getItem(STORAGE_KEY), rawBefore);
  });

  test('kilit sayfa yenilenince de sürer', async () => {
    const host = await hostWithLinks();
    const storage = createFakeStorage();
    createStore(storage).importLink(host.decoded[4]);
    const reloaded = createStore(storage);
    const res = reloaded.importLink(host.decoded[0]);
    assert.equal(res.status, 'locked');
    assert.equal(res.lockedName, 'Gülşen');
    assert.equal(res.attemptedName, 'Ahmet');
    assert.equal(reloaded.getGame().me, 4);
  });

  test("başka bir oyunun linki → 'confirm-new'; onaylanana kadar hiçbir şey değişmez", async () => {
    const first = await hostWithLinks();
    const second = await hostWithLinks(['Zeynep', 'Ömer', 'Şule', 'Ümit'], 0, { spyMode: 0, showCategory: false });
    assert.notEqual(first.game.config.sid, second.game.config.sid);

    const storage = createFakeStorage();
    const phone = createStore(storage);
    phone.importLink(first.decoded[1]);
    for (let r = 0; r <= 2; r++) phone.setRound(r);
    const before = phone.getGame();
    const rawBefore = storage.getItem(STORAGE_KEY);

    const res = phone.importLink(second.decoded[2]);
    assert.equal(res.status, 'confirm-new');
    assert.deepStrictEqual(res.currentGame, before);
    assert.ok(res.incoming, 'incoming (gelen oyunun bilgisi) dönmeli');
    assert.deepStrictEqual(phone.getGame(), before, 'onaysız hiçbir şey değişmemeli');
    assert.equal(storage.getItem(STORAGE_KEY), rawBefore);

    // Açıkça confirmNew: false da aynı.
    assert.equal(phone.importLink(second.decoded[2], { confirmNew: false }).status, 'confirm-new');
    assert.equal(storage.getItem(STORAGE_KEY), rawBefore);

    // Onayla → yeni oyun yüklenir, tur baştan.
    const ok = phone.importLink(second.decoded[2], { confirmNew: true });
    assert.equal(ok.status, 'ok');
    assert.equal(ok.game.role, 'player');
    assert.equal(ok.game.me, 2);
    assert.equal(ok.game.config.names[2], 'Şule');
    assert.deepStrictEqual(ok.game.config, second.game.config);
    assert.equal(ok.game.round, 0);
    assert.equal(ok.game.maxRound, -1);
    assert.deepStrictEqual(phone.getGame(), ok.game);
    assert.deepStrictEqual(createStore(storage).getGame(), ok.game);

    // Artık yeni oyuna kilitli; eski oyunun linki yine onay ister.
    assert.equal(phone.importLink(second.decoded[1]).status, 'locked');
    assert.equal(phone.importLink(first.decoded[1]).status, 'confirm-new');
  });

  test('incoming, gelen oyunu tanıtmaya yeter (isimler + sıra)', async () => {
    const first = await hostWithLinks();
    const second = await hostWithLinks(['Zeynep', 'Ömer', 'Şule']);
    const phone = createStore(createFakeStorage());
    phone.importLink(first.decoded[0 + 1]);
    const res = phone.importLink(second.decoded[1]);
    assert.equal(res.status, 'confirm-new');
    const text = JSON.stringify(res.incoming);
    assert.ok(text.includes('Ömer'), 'incoming içinde gelen oyunun isimleri bulunmalı');
  });

  test("kelime listesi sürümü farklı link → 'update-required'; hiçbir şey değişmez", async () => {
    const host = await hostWithLinks();
    const stale = clone(host.decoded[1]);
    stale.config.wordsVersion = (WORDS_VERSION ^ 0x00010000) >>> 0;

    // Boş telefonda
    const storageA = createFakeStorage();
    const fresh = createStore(storageA);
    assert.deepStrictEqual(fresh.importLink(stale), { status: 'update-required' });
    assert.equal(fresh.getGame(), null);
    assert.deepStrictEqual(fresh.importLink(stale, { confirmNew: true }), { status: 'update-required' });
    assert.equal(fresh.getGame(), null);
    assert.equal(createStore(storageA).getGame(), null);

    // Oyunu olan telefonda
    const other = await hostWithLinks(['Zeynep', 'Ömer', 'Şule']);
    const storageB = createFakeStorage();
    const busy = createStore(storageB);
    busy.importLink(other.decoded[1]);
    const before = busy.getGame();
    const rawBefore = storageB.getItem(STORAGE_KEY);
    assert.equal(busy.importLink(stale).status, 'update-required');
    assert.equal(busy.importLink(stale, { confirmNew: true }).status, 'update-required');
    assert.deepStrictEqual(busy.getGame(), before);
    assert.equal(storageB.getItem(STORAGE_KEY), rawBefore);
  });

  test('"Oyundan çık" kilidi kaldırmaz: aynı oyunun başka oyuncusunun linki yine reddedilir; kendi linki yeniden kabul edilir', async () => {
    const host = await hostWithLinks();
    const storage = createFakeStorage();
    const phone = createStore(storage);
    phone.importLink(host.decoded[1]); // bu telefon: Ayşe
    for (let r = 0; r <= 2; r++) phone.setRound(r);
    assert.equal(phone.importLink(host.decoded[2]).status, 'locked');
    phone.leaveGame();
    assert.equal(phone.getGame(), null);

    // Çıktıktan sonra başka oyuncunun linki: yine kilitli, hiçbir şey değişmez.
    const rawBefore = storage.getItem(STORAGE_KEY);
    for (const opts of [undefined, { confirmNew: true }]) {
      const res = phone.importLink(host.decoded[2], opts);
      assert.deepStrictEqual(res, { status: 'locked', lockedName: 'Ayşe', attemptedName: 'Çağrı' });
      assert.equal(phone.getGame(), null);
      assert.equal(storage.getItem(STORAGE_KEY), rawBefore);
    }
    for (const other of [0, 3, 4]) {
      const res = phone.importLink(host.decoded[other]);
      assert.equal(res.status, 'locked');
      assert.equal(res.lockedName, 'Ayşe');
      assert.equal(res.attemptedName, NAMES[other]);
    }
    assert.equal(phone.getGame(), null);

    // Kendi linki: yeniden katılır (oyuncu olarak, tur baştan).
    const again = phone.importLink(host.decoded[1]);
    assert.equal(again.status, 'ok');
    assert.equal(again.game.me, 1);
    assert.equal(again.game.role, 'player');
    assert.equal(again.game.round, 0);
    assert.equal(again.game.maxRound, -1);
    assert.deepStrictEqual(again.game.config, host.game.config);
    assert.equal(phone.importLink(host.decoded[1]).status, 'same');
    assert.equal(phone.importLink(host.decoded[2]).status, 'locked');
  });

  test('kilit başka bir oyun yüklenince de sürer; eski oyunun başka oyuncu linki "yeni oyun" onayına bile düşmez', async () => {
    const first = await hostWithLinks();
    const second = await hostWithLinks(['Zeynep', 'Ömer', 'Şule', 'Ümit']);
    const storage = createFakeStorage();
    const phone = createStore(storage);
    phone.importLink(first.decoded[3]); // 1. oyunda Işıl
    assert.equal(phone.importLink(second.decoded[0], { confirmNew: true }).status, 'ok'); // 2. oyunda Zeynep
    const before = phone.getGame();
    const rawBefore = storage.getItem(STORAGE_KEY);

    // 1. oyunun başka oyuncusu: kilit 'confirm-new'den önce gelir (onaylı da olsa).
    for (const opts of [undefined, { confirmNew: false }, { confirmNew: true }]) {
      const res = phone.importLink(first.decoded[0], opts);
      assert.deepStrictEqual(res, { status: 'locked', lockedName: 'Işıl', attemptedName: 'Ahmet' }, JSON.stringify(opts));
      assert.deepStrictEqual(phone.getGame(), before);
      assert.equal(storage.getItem(STORAGE_KEY), rawBefore);
    }
    // 2. oyunun başka oyuncusu: o da kilitli.
    assert.deepStrictEqual(phone.importLink(second.decoded[2]), { status: 'locked', lockedName: 'Zeynep', attemptedName: 'Şule' });

    // 1. oyundaki KENDİ linki: başka oyun yüklü olduğu için onay ister; onaylanınca geri döner.
    const ask = phone.importLink(first.decoded[3]);
    assert.equal(ask.status, 'confirm-new');
    assert.deepStrictEqual(phone.getGame(), before);
    const back = phone.importLink(first.decoded[3], { confirmNew: true });
    assert.equal(back.status, 'ok');
    assert.equal(back.game.me, 3);
    // İki oyunun kilidi de duruyor.
    assert.equal(phone.importLink(second.decoded[1]).status, 'locked');
    assert.equal(phone.importLink(first.decoded[1]).status, 'locked');
    assert.equal(phone.importLink(second.decoded[0]).status, 'confirm-new');
  });

  test('kilit yenilemeden, "Desteyi sıfırla"dan ve yeni oyun kurmaktan sonra da sürer', async () => {
    const host = await hostWithLinks();
    const storage = createFakeStorage();
    const phone = createStore(storage);
    phone.importLink(host.decoded[4]); // Gülşen
    phone.leaveGame();
    phone.resetDeck();
    const locked = { status: 'locked', lockedName: 'Gülşen', attemptedName: 'Ahmet' };
    assert.deepStrictEqual(phone.importLink(host.decoded[0]), locked);
    // Yenileme
    const reloaded = createStore(storage);
    assert.deepStrictEqual(reloaded.importLink(host.decoded[0]), locked);
    assert.equal(reloaded.getGame(), null);
    // Bu telefonda yeni oyun kurulur (kurucu olur), biter; eski oyunun kilidi yine durur.
    reloaded.createGame({ names: ['Zeynep', 'Ömer', 'Şule'], me: 0, spyMode: 1, showCategory: true, mode: 'multi' });
    assert.deepStrictEqual(reloaded.importLink(host.decoded[0], { confirmNew: true }), locked);
    assert.equal(reloaded.getGame().role, 'host');
    reloaded.setRound(0);
    reloaded.finishGame();
    assert.deepStrictEqual(createStore(storage).importLink(host.decoded[0]), locked);
    // Kendi linki her zaman kabul edilir.
    const own = createStore(storage).importLink(host.decoded[4]);
    assert.equal(own.status, 'ok');
    assert.equal(own.game.me, 4);
  });

  test('kilit kaydı depoda { sid, me, name } olarak durur; aynı oyun için tek kayıt; en çok 32 oyun hatırlanır', async () => {
    const host = await hostWithLinks();
    const storage = createFakeStorage();
    const phone = createStore(storage);
    phone.importLink(host.decoded[2]);
    phone.leaveGame();
    phone.importLink(host.decoded[2]);
    let state = JSON.parse(storage.getItem(STORAGE_KEY));
    assert.deepStrictEqual(state.locks, [{ sid: host.game.config.sid, me: 2, name: 'Çağrı' }]);

    // 40 oyuna daha girilir: liste 32'yi geçmez, en yeniler kalır.
    const others = [];
    for (let i = 0; i < 40; i++) {
      const config = { ...host.game.config, sid: (host.game.config.sid + 1 + i) >>> 0, names: ['Zeynep', 'Ömer', 'Şule'], spyMode: 1 };
      others.push(config);
      assert.equal(phone.importLink({ config, me: i % 3 }, { confirmNew: true }).status, 'ok', `oyun ${i}`);
    }
    state = JSON.parse(storage.getItem(STORAGE_KEY));
    assert.equal(state.locks.length, 32);
    assert.equal(new Set(state.locks.map((l) => l.sid)).size, 32);
    assert.equal(state.locks[31].sid, others[39].sid, 'en yeni kilit sonda');
    // En yeni 32 oyunun kilidi geçerli.
    const recent = others[20];
    assert.equal(phone.importLink({ config: recent, me: (20 % 3 + 1) % 3 }, { confirmNew: true }).status, 'locked');
    for (const l of state.locks) {
      assert.deepEqual(Object.keys(l).sort(), ['me', 'name', 'sid']);
    }
  });

  test('sürüm uyuşmazlığı kilitten önce denetlenir', async () => {
    const host = await hostWithLinks();
    const phone = createStore(createFakeStorage());
    phone.importLink(host.decoded[1]);
    const stale = clone(host.decoded[2]);
    stale.config.wordsVersion = (WORDS_VERSION ^ 0x10) >>> 0;
    assert.deepStrictEqual(phone.importLink(stale), { status: 'update-required' });
    assert.deepStrictEqual(phone.importLink(stale, { confirmNew: true }), { status: 'update-required' });
  });

  test('importLink girdiyi kopyalar: sonradan değiştirilen nesne depoyu bozmaz', async () => {
    const host = await hostWithLinks();
    const phone = createStore(createFakeStorage());
    const decoded = clone(host.decoded[3]);
    const res = phone.importLink(decoded);
    decoded.config.names[3] = 'HACK';
    decoded.me = 0;
    res.game.me = 0;
    res.game.config.names.push('fazla');
    const stored = phone.getGame();
    assert.equal(stored.me, 3);
    assert.deepStrictEqual(stored.config.names, NAMES);
  });
});

describe('kurucu telefonu', () => {
  test('kurucu kendi oyununun diğer oyuncularının linkini açamaz', async () => {
    const host = await hostWithLinks(NAMES, 2); // kurucu: Çağrı
    for (let r = 0; r <= 1; r++) host.store.setRound(r);
    host.store.setResult(0, 'W');
    const before = host.store.getGame();
    const rawBefore = host.storage.getItem(STORAGE_KEY);
    assert.equal(before.role, 'host');
    assert.equal(before.me, 2);

    for (const other of [0, 1, 3, 4]) {
      for (const opts of [undefined, { confirmNew: true }]) {
        const res = host.store.importLink(host.decoded[other], opts);
        assert.equal(res.status, 'locked', `oyuncu ${other}`);
        assert.equal(res.lockedName, 'Çağrı');
        assert.equal(res.attemptedName, NAMES[other]);
      }
    }
    assert.deepStrictEqual(host.store.getGame(), before);
    assert.equal(host.storage.getItem(STORAGE_KEY), rawBefore);
  });

  test("kurucu kendi linkini açarsa → 'same'; kurucu olmaya devam eder", async () => {
    const host = await hostWithLinks(NAMES, 2);
    host.store.setRound(0);
    host.store.setResult(0, 'L');
    const before = host.store.getGame();
    const res = host.store.importLink(host.decoded[2]);
    assert.equal(res.status, 'same');
    assert.equal(res.game.role, 'host');
    assert.deepStrictEqual(res.game, before);
    assert.deepStrictEqual(host.store.getGame(), before);
  });

  test('kurucu telefonuna başka oyunun linki: onay ister; onaylanınca eski oyunun kelimeleri desteden düşer', async () => {
    const host = await hostWithLinks();
    const played = Math.min(4, WORD_COUNT - 1);
    for (let r = 0; r < played; r++) host.store.setRound(r);
    const before = host.store.getGame();
    const other = await hostWithLinks(['Zeynep', 'Ömer', 'Şule']);

    const ask = host.store.importLink(other.decoded[1]);
    assert.equal(ask.status, 'confirm-new');
    assert.deepStrictEqual(ask.currentGame, before);
    assert.deepStrictEqual(host.store.getGame(), before);

    const ok = host.store.importLink(other.decoded[1], { confirmNew: true });
    assert.equal(ok.status, 'ok');
    assert.equal(ok.game.role, 'player');
    assert.equal(ok.game.me, 1);
    assert.deepEqual(ok.game.results, {});
    // Kurucunun destesi kalınan yerden devam eder.
    assert.equal(host.store.getDeckInfo().pos, played);
    host.store.leaveGame();
    assert.equal(host.store.getDeckInfo().pos, played, 'oyuncu olarak girilen oyun desteyi ilerletmez');
    const next = host.store.createGame({ names: NAMES, me: 0, spyMode: 1, showCategory: true, mode: 'multi' });
    assert.equal(next.config.deckStart, played);
    assert.deepEqual(next.config.deckSeed, before.config.deckSeed);
  });

  test('kurucu telefonu kurucunun sırasına kilitlenir: oyun bitse / bırakılsa da diğer linkler açılamaz', async () => {
    const host = await hostWithLinks(NAMES, 2); // kurucu: Çağrı
    const state = JSON.parse(host.storage.getItem(STORAGE_KEY));
    assert.deepStrictEqual(state.locks, [{ sid: host.game.config.sid, me: 2, name: 'Çağrı' }]);
    host.store.setRound(0);
    host.store.setResult(0, 'W');
    host.store.finishGame();
    assert.equal(host.store.getGame(), null);
    for (const other of [0, 1, 3, 4]) {
      assert.deepStrictEqual(host.store.importLink(host.decoded[other], { confirmNew: true }), {
        status: 'locked', lockedName: 'Çağrı', attemptedName: NAMES[other],
      });
    }
    assert.equal(host.store.getGame(), null);
    assert.ok(host.store.getLastResult(), 'skor tablosu yerinde');

    // Bıraktığı (bitirmediği) oyunda da aynı.
    const second = await hostWithLinks(NAMES, 0);
    second.store.leaveGame();
    assert.equal(second.store.importLink(second.decoded[3]).status, 'locked');
    assert.equal(second.store.getGame(), null);
    // Kurucu kendi linkiyle yeniden girerse artık oyuncudur (sonuç giremez); bu kabul edilir.
    const own = second.store.importLink(second.decoded[0]);
    assert.equal(own.status, 'ok');
    assert.equal(own.game.me, 0);
    assert.equal(own.game.role, 'player');
  });

  test('tek telefon modu kilit yazmaz', async () => {
    const storage = createFakeStorage();
    const phone = createStore(storage);
    phone.createGame({ names: ['Zeynep', 'Ömer', 'Şule'], me: null, spyMode: 1, showCategory: true, mode: 'single' });
    const state = JSON.parse(storage.getItem(STORAGE_KEY));
    assert.deepStrictEqual(state.locks ?? [], []);
    phone.setRound(0);
    phone.finishGame();
    assert.deepStrictEqual(JSON.parse(storage.getItem(STORAGE_KEY)).locks ?? [], []);
    // Sonradan gelen herhangi bir oyunun herhangi bir linki serbestçe açılır.
    const host = await hostWithLinks();
    assert.equal(phone.importLink(host.decoded[3]).status, 'ok');
  });

  test('tek telefon oyunu varken link gelirse onay ister', async () => {
    const host = await hostWithLinks();
    const storage = createFakeStorage();
    const phone = createStore(storage);
    const single = phone.createGame({ names: ['Zeynep', 'Ömer', 'Şule'], me: null, spyMode: 1, showCategory: true, mode: 'single' });
    const res = phone.importLink(host.decoded[1]);
    assert.equal(res.status, 'confirm-new');
    assert.deepStrictEqual(phone.getGame(), single);
    const ok = phone.importLink(host.decoded[1], { confirmNew: true });
    assert.equal(ok.status, 'ok');
    assert.equal(ok.game.mode, 'multi');
    assert.equal(ok.game.role, 'player');
  });
});
