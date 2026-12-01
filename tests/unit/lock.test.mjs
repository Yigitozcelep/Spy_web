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

  test('"Oyundan çık" sonrası telefon serbest: başka oyuncunun linki kabul edilir', async () => {
    const host = await hostWithLinks();
    const phone = createStore(createFakeStorage());
    phone.importLink(host.decoded[1]);
    assert.equal(phone.importLink(host.decoded[2]).status, 'locked');
    phone.leaveGame();
    assert.equal(phone.getGame(), null);
    const res = phone.importLink(host.decoded[2]);
    assert.equal(res.status, 'ok');
    assert.equal(res.game.me, 2);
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
