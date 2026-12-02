# Spy — modül sözleşmesi (CONTRACT)

Bu dosya tüm ajanların uyduğu tek kaynaktır. Her ajan **sadece kendi dosyalarına** yazar.
Sözleşmede bir çelişki ya da eksik görürsen kendi dosyanda en makul yorumu uygula ve raporunda belirt;
başka ajanın dosyasını düzeltme. `git` ile commit/checkout/stash/reset YAPMA (depoyu orkestra şefi yönetir).

## 0. Genel kurallar

- Saf HTML + CSS + JS (ES modules). Framework, build adımı, CDN, harici font YOK. Uygulama `app/` altında, statik.
- Tüm yollar **göreli** (`./js/...`, `./css/...`). Site `https://<kullanıcı>.github.io/Spy_web/` altında çalışacak. Kökten (`/...`) başlayan yol yasak.
- Türkçe harf dönüşümü her yerde `toLocaleUpperCase('tr-TR')` / `toLocaleLowerCase('tr-TR')` (bkz. `core/tr.js`). CSS `text-transform: uppercase` kullanılacaksa `<html lang="tr">` şart (index.html'de var).
- Her tarayıcı API'si özellik tespitiyle kullanılır (`'wakeLock' in navigator` vb.). Yokluğu hata fırlatmamalı, konsola error yazmamalı.
- **Determinizm:** Oyun üretiminde (deste, casus sayısı, casuslar, ilk soran, hash) sadece tamsayı aritmetiği:
  `Math.imul`, `>>> 0`, `|0`, `%` (uint32 değerler üzerinde), tamsayı toplama/çarpma (< 2^53). `Math.random`, `Math.pow`, `**`,
  ondalıklı bölme/karşılaştırma, `Array.prototype.sort` (karşılaştırıcısız ya da kararsız), `Date`, `Intl` oyun üretiminde YASAK.
  Rastgele tohumlar yalnızca `crypto.getRandomValues` ile alınır.
- Arayüz dili tamamen Türkçe. Kod içi tanımlayıcılar İngilizce, yorumlar Türkçe ya da İngilizce olabilir.
- Hedef tarayıcılar: Android Chrome (V8), iOS Safari 15.4+ (JavaScriptCore), masaüstü Chrome/Safari/Firefox. Modern sözdizimi serbest (optional chaining vb.), ama top-level await kullanma.

## 1. Dosya yapısı ve sahiplik

```
app/                               (yayına çıkan tek klasör)
  index.html                       [UI]
  css/style.css                    [UI]
  js/main.js                       [UI]   giriş noktası (<script type="module" src="./js/main.js">)
  js/ui/*.js                       [UI]   ekranlar, bileşenler
  js/categories.js                 [ŞEF]  kategori listesi (hazır)
  js/words.js                      [ŞEF]  kelime listesi (şimdilik 30 kelimelik geçici liste; sonra ~1000)
  js/core/tr.js                    [LOGIC]
  js/core/prng.js                  [LOGIC]
  js/core/wordlist.js              [LOGIC]
  js/core/game.js                  [LOGIC]
  js/core/codec.js                 [LOGIC]
  js/core/store.js                 [LOGIC]
  js/core/qr.js                    [QR]
  (QR üretici projenin kendi yazımıdır; vendor kodu yok)
  js/platform.js                   [PWA]
  sw.js                            [PWA]
  manifest.webmanifest             [PWA]
  icons/*                          [PWA]
tools/serve.mjs                    [PWA]  bağımlılıksız statik sunucu (app/ kökü), `npm run serve`
tools/update-sw.mjs                [PWA]  sw.js içindeki önbellek listesi + sürüm hash'ini günceller, `npm run sw`
tools/make-icons.mjs               [PWA]
tools/words-snapshot.mjs           [ŞEF]
.github/workflows/*.yml            [PWA]
README.md                          [PWA]
tests/unit/*.test.mjs              [TEST]
tests/e2e/*.spec.mjs               [TEST]
tests/helpers/*                    [TEST]
tests/fixtures/*                   [TEST / ŞEF]
playwright.config.mjs              [TEST]
package.json, .gitignore           [ŞEF]  (değişiklik gerekiyorsa raporunda iste)
docs/CONTRACT.md                   [ŞEF]
```

`core/*` modülleri DOM'a dokunmaz; hem tarayıcıda hem Node 20+'da (`node --test`) çalışır.
`globalThis.crypto` (getRandomValues, subtle) Node 20+'da vardır.

## 2. Veri tipleri

```ts
type Seed64 = [number, number];          // iki uint32: [hi, lo]

interface GameConfig {                   // linkte taşınan ortak oyun tanımı (oyuncudan bağımsız)
  v: 1;                                  // biçim sürümü
  sid: number;                           // oturum kimliği, uint32 (crypto)
  wordsVersion: number;                  // kelime listesi hash'i, uint32 (WORDS_VERSION)
  deckSeed: Seed64;                      // deste tohumu
  deckCycle: number;                     // 0..255, destenin kaçıncı karışımı
  deckStart: number;                     // 0..WORD_COUNT-1, bu oyunun ilk turunun deste sırası
  gameSeed: Seed64;                      // oyun tohumu (casuslar, ilk soran)
  names: string[];                       // 3..12 oyuncu, sırası herkes için aynı
  spyMode: number;                       // 0 = Random, 1..n-1 = sabit casus sayısı
  showCategory: boolean;                 // casus kategoriyi görsün
}

interface Game {                         // telefonda saklanan oyun durumu
  config: GameConfig;
  mode: 'multi' | 'single';
  role: 'host' | 'player';               // kurucu = 'host'. single modda her zaman 'host'
  me: number | null;                     // bu telefonun oyuncu sırası; single modda null
  round: number;                         // şu an gösterilen tur (0 tabanlı; ekranda round+1)
  maxRound: number;                      // ulaşılan en ileri tur; oyun ekranı hiç açılmadıysa -1
  results: Record<number, 'W' | 'L' | 'P'>;   // sadece host: W=casus kazandı, L=kaybetti, P=pas
  dist: Record<number, { sent: boolean; scanned: boolean }>;  // sadece host+multi
  seen: Record<number, number[]>;        // sadece single: tur -> rolüne bakmış oyuncu sıraları
  createdAt: number;
}

interface RoundInfo {
  r: number;
  wordIndex: number;                     // WORDS dizisindeki 0 tabanlı sıra
  wordId: number;
  word: string;
  categoryId: number;
  category: string;                      // kategori adı
  spyCount: number;
  spies: number[];                       // artan sırada oyuncu sıraları
  firstAsker: number;                    // oyuncu sırası
}

interface RoleView {                     // bir oyuncunun bir turda gördüğü
  isSpy: boolean;
  word: string | null;                   // casus için null
  category: string | null;               // casus için: showCategory ? ad : null. Diğerleri için her zaman ad
  spyCountShown: number | null;          // spyMode > 0 ise o sayı; Random modda null (kimseye gösterilmez)
  firstAsker: number;
  firstAskerName: string;
}

interface ScoreRow { index: number; name: string; points: number; spyRounds: number; wins: number; rank: number; winner: boolean; }
interface GameResult { finishedAt: number; mode: 'multi' | 'single'; names: string[]; rounds: number; rows: ScoreRow[]; }
```

Puan kuralı: Sonucu `W` olan her turda o turun her casusu +1 puan (`points` = `wins`). `spyRounds` = sonucu `W` ya da `L` olan
turlardan oyuncunun casus olduğu tur sayısı. `P` (pas) hiçbir şeye sayılmaz. `rounds` = sonucu `W`/`L` olan tur sayısı.
Sıralama: points azalan, eşitlikte spyRounds artan, sonra index artan. `rank` 1'den başlar, eşit puanlılar aynı rank'i alır.
`winner` = points en yüksek olan ve points > 0 olan herkes (kimse puan almadıysa kazanan yok).

## 3. `app/js/core/tr.js` [LOGIC]

```js
export const NAME_MAX = 12;
export function trUpper(s)        // s.toLocaleUpperCase('tr-TR')
export function trLower(s)        // s.toLocaleLowerCase('tr-TR')
export function foldKey(s)        // karşılaştırma anahtarı: NFC, trLower, çğıöşüâîû -> cgiosuaiu, harf/rakam dışı her şey silinir
export function sanitizeName(s)   // NFC; izinli olmayan karakterleri at; boşlukları teke indir; trim; en çok NAME_MAX karakter
export function isNameCharAllowed(ch)
```

İzinli isim karakterleri = ISO-8859-9 (Latin-5) kod sayfasında tek baytla yazılabilenler: U+0020–U+007E ve U+00A1–U+00FF
(Ð Ý Þ ð ý þ hariç) + `Ğ İ Ş ğ ı ş`. Emoji vb. atılır. Bu sayede linkte her karakter 1 bayttır.

## 4. `app/js/core/prng.js` [LOGIC]

```js
export function sfc32(a, b, c, d)          // -> { next(): uint32 }   (Math.imul / >>> 0 / | 0)
export function makeRng(s0, s1, s2, s3)    // sfc32 + 20 adım ısınma
export function boundedInt(rng, n)         // 0..n-1, sapmasız: reddetme örneklemesi (uint32 üzerinde, tamsayı)
export function shuffleInPlace(arr, rng)   // Fisher–Yates (sondan başa), arr'ı döndürür
export function randomU32()                // crypto.getRandomValues
export function randomSeed64()             // [u32, u32]
```

Alan ayrımı sabitleri (LOGIC seçer, sabit kalır): deste karışımı `makeRng(deckSeed[0], deckSeed[1], cycle, DECK_TAG)`,
tur `makeRng(gameSeed[0], gameSeed[1], r, ROUND_TAG)`.

## 5. `app/js/core/wordlist.js` [LOGIC]

```js
export const WORD_COUNT            // WORDS.length
export const WORDS_VERSION         // uint32: liste hash'i (FNV-1a 32, Math.imul; id, kelime (UTF-16 kod birimleri), kategoriId üzerinden)
export function wordByIndex(i)     // -> { id, word, categoryId, category }
export function wordsVersionHex()  // 8 haneli hex
```

`words.js` biçimi: `export const WORDS = [[id, 'Kelime', kategoriId], ...]` — ID 1..N sıralı. Kod kelime sayısını sabit varsaymaz.

## 6. `app/js/core/game.js` [LOGIC]

```js
export const MIN_PLAYERS = 3, MAX_PLAYERS = 12;
export const SPY_RATIO = { num: 2, den: 5 };          // P(k) ∝ (2/5)^(k-1); oran SADECE buradan gelir
export function spyWeights(n)                          // k=1..n-1 için tamsayı ağırlıklar: num^(k-1) * den^(n-1-k) (döngüyle çarpım, Math.pow yok)
export function deckOrder(deckSeed, cycle, wordCount = WORD_COUNT)   // 0..wordCount-1 permütasyonu (önbellekli olabilir)
export function computeRound(config, r)                // -> RoundInfo
export function roleFor(config, r, me)                 // -> RoleView
export function roundsHash(config, count)              // ilk `count` turun (wordIndex, spies, firstAsker) FNV-1a hash'i, 8 haneli hex
export function computeScores(config, results)         // -> ScoreRow[] (sıralı)
export function newGameConfig({ names, spyMode, showCategory, deck })  // deck: { seed: Seed64, cycle, start }; sid ve gameSeed crypto'dan
export function validateSetup({ names, spyMode })      // -> { ok: boolean, errors: { code: string, message: string }[] }  (Türkçe mesaj)
```

`computeRound` tanımı (r ≥ 0):
- Mutlak deste sırası `P = deckStart + r`; `cycle = (deckCycle + floor(P / WORD_COUNT)) & 255`; `idx = P % WORD_COUNT`;
  `wordIndex = deckOrder(deckSeed, cycle)[idx]`. Yani bir karışım içinde kelime tekrar etmez; kelimeler bitince sıradaki karışıma geçilir.
- `rng = makeRng(gameSeed[0], gameSeed[1], r, ROUND_TAG)`; çekiliş sırası sabit: (1) casus sayısı (Random modda ağırlıklı; sabit modda çekiliş yok),
  (2) casuslar (oyuncu sıralarını Fisher–Yates ile karıştır, ilk `spyCount` tanesi; sonra artan sıraya diz — sıralama tamsayı karşılaştırıcıyla),
  (3) ilk soran `boundedInt(rng, n)`.
- `validateSetup`: 3–12 oyuncu; isimler `sanitizeName` sonrası boş olamaz, `foldKey` ile benzersiz; `spyMode` 0 ya da 1..n-1.

## 7. `app/js/core/codec.js` [LOGIC]

Link: `<baseUrl>#j=<payload>`; `baseUrl` örn. `https://yigitozcelep.github.io/Spy_web/index.html`.

```js
export class LinkError extends Error { code }          // code: 'empty' | 'format' | 'version' | 'truncated' | 'signature'; message Türkçe, kullanıcıya gösterilebilir
export async function encodePayload(config, me)        // -> base64url string (dolgusuz)
export async function decodePayload(payload)           // -> { config: GameConfig, me: number }  | LinkError fırlatır
export async function encodeLink(config, me, baseUrl)  // -> `${baseUrl}#j=${payload}`
export function extractPayload(text)                   // tam URL, içinde URL geçen metin (WhatsApp mesajı) ya da çıplak payload -> payload | null
export function baseUrlFor(loc = location)             // origin + pathname; pathname '/' ile bitiyorsa 'index.html' eklenir; query/hash atılır
```

İkili biçim v1 (big-endian), sonra base64url:

```
ofs  boy  alan
0    1    biçim sürümü = 1
1    4    sid
5    4    wordsVersion
9    8    deckSeed hi, lo
17   1    deckCycle
18   2    deckStart
20   8    gameSeed hi, lo
28   1    bayraklar: bit0-3 spyMode (0=Random), bit4 showCategory, bit5-7 = 0
29   1    ((n-1) << 4) | me
30   ...  her isim: 1 bayt uzunluk (1..12) + ISO-8859-9 baytları
son  6    imza: HMAC-SHA256(gömülü anahtar, önceki tüm baytlar) ilk 6 bayt
```

- En büyük boy: 30 + 12×13 + 6 = 192 bayt → 256 base64url karakter. 52 karakterlik baseUrl ile link ≤ 308 karakter → QR sürüm ≤ 12 (ECC L).
- HMAC: `crypto.subtle` varsa onunla; yoksa (güvensiz bağlam: http LAN) aynı sonucu veren saf JS SHA-256/HMAC yedeği. İkisi birim testte karşılaştırılabilsin
  (`export async function hmacTag(bytes, { forceFallback })` gibi bir test kancası bırak).
- Çözmede doğrulama: boş → 'empty'; base64url dışı karakter → 'format'; sürüm ≠ 1 → 'version'; yapı baytların sonunu aşıyor / çok kısa → 'truncated';
  imza tutmuyor → 'signature'; alan aralıkları (n 3..12, me < n, spyMode ≤ n-1, isim boyu 1..12, artık bayt yok) bozuksa 'format'.
  İmza karşılaştırması sabit zamanlı olmak zorunda değil. Tüm hatalar `LinkError`'dır; başka istisna sızmaz.
- `decode(encode(x))` birebir `x` verir (names dahil; `Çağrı, Işıl, Gülşen, İsmail` bozulmaz).

## 8. `app/js/core/store.js` [LOGIC]

Kalıcı durum `localStorage` anahtarı `spy.v1` altında tek JSON. `localStorage` yoksa/fırlatıyorsa (özel sekme) bellek içi yedekle çalışır, hata fırlatmaz.

```js
export function createStore(storage = globalThis.localStorage)   // testlerde sahte storage verilebilir ({getItem,setItem,removeItem})
// dönen nesne:
store.getRecentNames()                    // string[] (son kullanılan isimler, en çok 12)
store.getLastSettings()                   // { spyMode, showCategory }  varsayılan { spyMode: 1, showCategory: true }
store.getDeckInfo()                       // { pos, total, cycle }  pos: bu karışımda kullanılmış kelime sayısı
store.resetDeck()                         // yeni rastgele tohum, pos 0, cycle 0  ("Desteyi sıfırla")
store.createGame({ names, me, spyMode, showCategory, mode })   // -> Game (host). İsimleri sanitize eder, validateSetup başarısızsa Error fırlatır.
store.getGame()                           // -> Game | null
store.importLink(decoded, { confirmNew = false } = {})         // decoded = decodePayload çıktısı
   // -> { status: 'ok', game }            telefon bu oyuna bağlandı (role 'player')
   //    { status: 'same', game }          aynı oyun + aynı oyuncu: mevcut durum korunur (tur vs. sıfırlanmaz)
   //    { status: 'locked', lockedName, attemptedName }   aynı oyun (sid) + başka oyuncu: REDDEDİLİR, hiçbir şey değişmez
   //    { status: 'confirm-new', currentGame, incoming }  telefonda başka bir oyun var ve confirmNew=false: hiçbir şey değişmez
   //    { status: 'update-required' }     config.wordsVersion !== WORDS_VERSION: hiçbir şey değişmez
store.setRound(r)                         // -> Game; r ≥ 0; maxRound'u günceller
store.setResult(r, code)                  // -> Game; code 'W'|'L'|'P'; sadece host
store.setDist(playerIndex, patch)         // -> Game; patch: { sent?, scanned? }
store.markSeen(r, playerIndex)            // -> Game; single mod
store.finishGame()                        // -> GameResult; sadece host. Sonucu lastResult'a yazar, mevcut oyunu kapatır, desteyi ilerletir
store.leaveGame()                         // mevcut oyunu siler (oyuncu telefonu için "Oyundan çık"); host ise desteyi ilerletir
store.getLastResult()                     // -> GameResult | null
```

Deste hafızası (sadece bu telefonda kurulan oyunlar için): `{ seed, cycle, pos, wordsVersion }`.
- `createGame`: önce varsa mevcut host oyununu "tüketir" (aşağıda), sonra `deckStart = pos`, `deckCycle = cycle` ile yeni config üretir.
- Tüketme: `pos += maxRound + 1`; `pos >= WORD_COUNT` oldukça `pos -= WORD_COUNT; cycle = (cycle + 1) & 255`. Böylece yeni oyun kalınan yerden devam eder,
  kelimeler bitince deste yeniden karışır (yeni cycle = yeni sıra). `finishGame` ve host'un `leaveGame`'i de tüketir.
- Kayıtlı `wordsVersion` güncel listeyle uyuşmuyorsa deste sıfırlanır.
- Kayıtlı mevcut oyunun `wordsVersion`'ı uyuşmuyorsa `getGame()` yine döner; UI "Uygulamayı güncelle" uyarısını `config.wordsVersion !== WORDS_VERSION` ile verir.
- `importLink` ile gelen oyun (role 'player') desteye dokunmaz. Telefonda host oyunu varken yeni link onaylanırsa host oyunu tüketilip değiştirilir.
- Her değişiklik anında `localStorage`'a yazılır; sayfa yenilenince hiçbir şey kaybolmaz. Dönen `Game` nesneleri kopyadır (dışarıdan değiştirilse de depo bozulmaz).

## 9. `app/js/core/qr.js` [QR]

```js
export function encodeQr(text, { ecc = 'L', boostEcc = true } = {})   // -> { version, size, isDark(x, y): boolean }  bayt modu (UTF-8), en küçük sürüm
export function qrToSvg(qr, { margin = 4 } = {})        // -> '<svg ...>' metni; siyah modüller, beyaz zemin, shape-rendering="crispEdges", viewBox ile ölçeklenir
export function drawQrToCanvas(canvas, qr, { scale = 8, margin = 4 } = {})
```

DOM'suz kısım (`encodeQr`, `qrToSvg`) Node'da çalışır. Test: jsQR ile çözülünce aynı metin çıkmalı; en büyük link sürüm ≤ 12 olmalı.

## 10. `app/js/platform.js` [PWA]

DOM'a öğe eklemez; sadece tarayıcı API sarmalayıcıları. Hepsi özellik tespitli, hiçbiri fırlatmaz.

```js
export function registerServiceWorker({ onUpdateReady } = {})   // './sw.js' göreli kayıt. Yeni sürüm bekliyorsa onUpdateReady(apply) çağrılır; apply() yeni SW'yi etkinleştirip sayfayı yeniler
export function onInstallAvailable(cb)        // cb(boolean): beforeinstallprompt yakalandı / kullanıldı
export async function promptInstall()         // -> 'accepted' | 'dismissed' | 'unavailable'
export function isStandalone()                // display-mode: standalone ya da navigator.standalone
export function isIOS()                       // iPhone/iPad (iPadOS masaüstü UA dahil)
export function shouldShowIosInstallGuide()   // isIOS() && !isStandalone()
export async function requestPersistentStorage()   // navigator.storage.persist() -> boolean (yoksa false)
export function vibrate(pattern)              // -> boolean (destek yoksa false)
export function createWakeLock()              // -> { enable(): Promise<void>, disable(): Promise<void> }  görünürlük geri gelince yeniden alır
export async function shareOrCopy({ text, url })   // navigator.share varsa paylaş; yoksa panoya `${text}\n${url}` kopyala -> 'shared' | 'copied' | 'cancelled' | 'failed'
export async function copyText(text)          // -> boolean (clipboard API, yoksa textarea + execCommand yedeği)
export async function readClipboardText()     // -> string | null
```

Paylaşım metni (UI verir): `Bu link sadece sana özel, kimseyle paylaşma.`

Service worker: `app/sw.js`, scope `./`. Tüm uygulama dosyalarını önbelleğe alır (liste + sürüm `tools/update-sw.mjs` ile üretilir; birim test güncelliğini doğrular).
`index.html`'e `#j=...` ya da query ile gelen istekler de çevrimdışı çalışmalı (ignoreSearch). Yeni SW `waiting` durumunda bekler; `postMessage({type:'SKIP_WAITING'})` ile etkinleşir.

## 11. Arayüz [UI]

`index.html` `<head>` içinde şunlar ZORUNLU (PWA ajanı manifest ve ikonları bu adlarla üretir):

```html
<html lang="tr">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0A0F1E">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Spy">
<link rel="manifest" href="./manifest.webmanifest">
<link rel="icon" href="./icons/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="./icons/apple-touch-icon.png">
<link rel="stylesheet" href="./css/style.css">
<script type="module" src="./js/main.js"></script>
```

Tasarım belirteçleri: zemin `#0A0F1E` (koyu lacivert/siyah), yüzey `#131B2E`, metin `#F2F5FA`, soluk metin `#93A0B8`, tek vurgu rengi `#FFB000` (kehribar).
Sistem fontu. Dokunma alanı ≥ 48px. `100dvh` (yedek olarak `100vh` satırı önce), `env(safe-area-inset-*)`. Form alanları ≥ 16px. `touch-action: manipulation`.
360px genişlikte yatay taşma yok. Geçişler sadece CSS; `prefers-reduced-motion` saygı.

Ekranlar (her biri `<section data-screen="...">`; aynı anda biri görünür; görünmeyenler `hidden`):

| data-screen | içerik |
|---|---|
| `home` | "Herkes kendi telefonunda", "Tek telefon", "Linki yapıştır", "Nasıl oynanır"; varsa "Oyuna devam et", "Son oyunun sonucu"; yükleme düğmesi / iOS rehberi; ayarlar |
| `setup` | isimler, "Ben hangisiyim?" (multi), casus sayısı, kategori anahtarı |
| `distribute` | kurucu hariç her oyuncu için kart: "QR göster", "Link gönder", işaretler; "Oyuna başla" |
| `game` | tur no, oklar, oyuncu listesi, ilk soran, basılı tut kartı; host: "Turu bitir", "Oyunu bitir" |
| `pass` | single mod: isim listesi → rol → "Gizle ve telefonu ver"; herkes bakınca "İlk soruyu X sorar" |
| `scores` | skor tablosu (sadece oyun bitince ya da "Son oyunun sonucu") |
| `paste` | "Linki yapıştır" |
| `howto` | "Nasıl oynanır" |
| `settings` | "Desteyi sıfırla", "Oyundan çık", sürüm bilgisi |

Açılış akışı (`main.js`): `location.hash` `#j=` ile başlıyorsa → `decodePayload` → `store.importLink` → sonuca göre ekran/diyalog; her durumda
`history.replaceState` ile hash adres çubuğundan temizlenir. `hashchange` de aynı akışı çalıştırır. Hash yoksa: mevcut oyun varsa oyuna devam seçeneğiyle `home`.

E2E testleri için **zorunlu `data-testid`'ler** (metinler değişebilir, bunlar değişmez):

```
home:        home-multi, home-single, home-paste, home-howto, home-continue, home-last-result, home-settings, install-button, ios-install-guide
setup:       setup-name-input (her isim alanı; sırayla), setup-add-player, setup-remove-player (her satırda), setup-me (her seçenek; data-index),
             setup-spy-mode (her seçenek; data-value: "0"=Random, "1".."11"), setup-show-category, setup-submit, setup-error
distribute:  dist-card (data-index, data-name), dist-qr, dist-share (kart içinde), dist-status (kart içinde; data-sent, data-scanned), dist-start
qr katmanı:  qr-overlay, qr-image (data-link = tam link), qr-done ("Okuttu"), qr-confirm-yes, qr-confirm-no (tekrar gösterme onayı)
game:        game-round (metni tur numarası, örn "1"), game-prev, game-next, game-players (içinde game-player öğeleri; data-index),
             game-me ("Bu telefon: Ahmet"), game-first-asker (data-index; metinde isim), game-spy-count (sabit modda "Bu turda 2 casus var"; Random modda DOM'da yok ya da hidden),
             role-card (basılı tutulan alan), role-content (gizliyken hidden / aria-hidden="true" ve içi BOŞ; açıkken data-spy="true|false"),
             role-word, role-category, role-spy-label ("Sen casussun"),
             game-end-round, result-spy-won, result-spy-lost, result-pass, game-finish, game-finish-confirm, game-menu, game-show-links
pass:        pass-player (data-index; bakılmışsa disabled + data-seen="true"), pass-hide ("Gizle ve telefonu ver"), pass-first-asker, pass-end-round
scores:      scores-table, scores-row (data-index, data-points, data-spy-rounds, data-wins, data-winner), scores-home
paste:       paste-input (textarea), paste-submit, paste-clipboard, paste-error
diyaloglar:  dialog-locked (başka oyuncunun linki reddi), dialog-new-game (+ new-game-yes, new-game-no), dialog-link-error, dialog-update-required,
             update-banner (+ update-reload), settings-reset-deck, settings-leave-game, toast
```

Gizlilik kuralları (test edilir):
- `role-content` gizliyken DOM'unda kelime/kategori/casus bilgisi bulunmaz (metin basılıyken yazılır, bırakınca silinir).
- Tur sonu akışında hiçbir ekranda kimin casus olduğu yazmaz. Random modda casus sayısı hiçbir yerde yazmaz.
- Skor tablosu (`scores`) oyun sürerken hiçbir yoldan açılamaz; sadece `store.finishGame()` sonrası ve `home-last-result` ile.
- "Basılı tut ve gör": pointer olayları (`pointerdown` → göster; `pointerup`/`pointercancel`/`pointerleave`/`lostpointercapture`/`touchcancel`/`blur`/`visibilitychange` → gizle),
  `contextmenu`/`selectstart`/`dragstart` engellenir; CSS: `-webkit-touch-callout: none; -webkit-user-select: none; user-select: none; touch-action: none` (kart üzerinde).
  Destek varsa `vibrate(30)`.
- Oyun ekranında `createWakeLock().enable()`, çıkınca `disable()`.

## 12. Testler [TEST]

- Birim: `tests/unit/*.test.mjs`, `node --test`, `node:assert/strict`. Modüller `../../app/js/core/*.js` olarak doğrudan import edilir.
- E2E: `tests/e2e/*.spec.mjs`, `@playwright/test`. İki proje: `chromium-pixel7` (devices['Pixel 7']) ve `webkit-iphone14` (devices['iPhone 14']).
  `webServer`: `node tools/serve.mjs` (PORT ortam değişkeni; varsayılan 4173), `baseURL: http://127.0.0.1:4173/`.
- Kelime ID anlık görüntüsü: `tests/fixtures/words-snapshot.json` = `{ "1": "Kelime", ... }` (şef üretir).

## 13. İnceleme sonrası eklenenler (bağımsız hata avı turu)

- **Kalıcı telefon kilidi** (`store.js`): durumda `locks: [{ sid, me, name }]` (en çok 32). `importLink` 'ok' ve multi modda `createGame` yazar;
  `leaveGame` / `finishGame` / oyun değişimi / `resetDeck` silmez. `importLink` sırası: sürüm uyuşmazlığı → `update-required`;
  bu `sid` için başka `me` kilidi → `locked` (mevcut oyun olmasa da, `confirmNew` ile de); aynı oyun + aynı oyuncu → `same`;
  başka oyun yüklü ve onay yok → `confirm-new`; aksi halde `ok`.
- **Sondaki `-` / `_`** (`codec.js`): `truncated` çıkan payload sonuna `-`, sonra `_` eklenerek yeniden denenir; yalnızca HMAC tutarsa kabul edilir
  (bazı sohbet uygulamaları linkin sonundaki `-` işaretini düşürür).
- **İsim karakterleri** (`tr.js`): U+00AD (yumuşak tire) izinli değildir.
- **`WORDS_VERSION`** (`wordlist.js`): kelimelerden sonra kategori sayısı ve her kategorinin id + adı da hash'e girer.
- **`platform.js`**: `checkForUpdate()` → `'unsupported' | 'none' | 'updated' | 'failed'`.
- **`sw.js`**: önbellekte olmayan ve 404 dönen kapsam içi gezinmelere `index.html` verilir (`…/index.html%23j=…` gibi bozulmuş linkler için);
  `app/404.html` aynı durumu service worker yokken karşılar.
- **Arayüz**: yeniden yüklemede oyun/pass/dağıtım ekranına geri dönülür; diyaloglar açıldıktan sonra ~400 ms girdi almaz;
  güncelleme bandı oyun sırasında gösterilmez; casus ve casus olmayan kartı aynı görünür (yalnızca metin farklı);
  ek test kimlikleri: `confirm-yes`, `confirm-no`, `locked-ok`, `link-error-ok`, `update-required-reload`, `update-required-close`,
  `update-required-finish`, `update-required-leave`.

## 14. Sürüm 1.1 değişiklikleri (ürün sahibinin iki yeni isteği)

### 14.1 İlk soran ardışık turlarda asla aynı kişi olmaz
Amaç: "İlk soruyu soran" senkron kontrolüdür; bir tur geride/ileride kalan telefon hemen fark edilmelidir.
`computeRound` içinde ilk soran artık tur RNG'sinden ÇEKİLMEZ (tur RNG'sinin çekiliş sırası: casus sayısı, casuslar). Yeni tanım (n = oyuncu sayısı):

- `ASKER_TAG` yeni bir alan ayrımı sabitidir (`prng.js`, DECK_TAG ve ROUND_TAG'den farklı).
- Blok `k = floor(r / n)` (tamsayı), blok içi sıra `j = r % n`.
- `raw(k) = shuffleInPlace([0, 1, …, n-1], makeRng(gameSeed[0], gameSeed[1], k, ASKER_TAG))`.
- `perm(k) = raw(k)`; ancak `k > 0` ve `raw(k)[0] === raw(k-1)[n-1]` ise `perm(k)`'nin 0. ve 1. öğeleri yer değiştirir.
  (n ≥ 3 olduğundan son öğe hiç değişmez; bu yüzden `raw(k-1)[n-1]` = `perm(k-1)[n-1]` ve hesap O(1)'dir, özyineleme yoktur.)
- `firstAsker(r) = perm(k)[j]`.

Sonuç: (a) ardışık iki turda ilk soran hiçbir zaman aynı değildir (blok sınırı dahil); (b) her n turluk blokta herkes tam bir kez ilk sorar.
Sadece tamsayı aritmetiği; `roundsHash` girdisi biçimi aynı kalır (wordIndex, casus sayısı, casuslar, firstAsker).

### 14.2 "Casus sayısı gösterilsin" ayarı
- `GameConfig.showSpyCount: boolean` eklendi. Link bayrak baytı: **bit5 = showSpyCount** (bit6-7 = 0 kalır; biçim sürümü 1 değişmez).
- `RoleView.spyCountShown = config.showSpyCount ? o turun gerçek casus sayısı : null` — hem sabit hem Random modda geçerli.
  Yani Random + gösterim açıkken herkes "Bu turda N casus var" görür (N turdan tura değişir); gösterim kapalıyken sabit modda bile sayı hiçbir yerde yazmaz.
- `newGameConfig({ names, spyMode, showCategory, showSpyCount, deck })`, `store.createGame({ names, me, spyMode, showCategory, showSpyCount, mode })`.
  `showSpyCount` verilmezse varsayılan `spyMode > 0` (sabit → açık, Random → kapalı): eski davranış korunur.
- `store.getLastSettings()` → `{ spyMode, showCategory, showSpyCount }`; kayıt yoksa `{ spyMode: 1, showCategory: true, showSpyCount: true }`.
- UI: kurulumda yeni anahtar, `data-testid="setup-show-spy-count"` (rol `switch`, `aria-checked`). Varsayılan: sabit modda açık, Random'da kapalı;
  kullanıcı casus modunu Random ↔ sabit arasında değiştirince anahtar o modun varsayılanına döner, kullanıcı sonra elle değiştirebilir.
  Son kullanılan ayar bir sonraki kurulumda hazır gelir. `game-spy-count` öğesi yalnızca `role.spyCountShown !== null` iken görünür
  (oyun ve pass ekranları); metin: "Bu turda N casus var".
