# Spy

Arkadaş ortamı için Türkçe bir parti oyunu (Spyfall tarzı). Herkes aynı kelimeyi görür, **casus** hariç: o kelimeyi bilmez ve belli etmeden bulmaya çalışır. Diğerleri de sorular sorarak casusu yakalamaya çalışır.

- Android ve iPhone'da tarayıcıdan açılır, ana ekrana uygulama gibi eklenebilir (PWA).
- İlk açılıştan sonra **internetsiz** de çalışır.
- Sunucu, hesap, veritabanı yok. Her şey telefonun içinde çalışır; telefonlar birbiriyle hiç konuşmaz.
- Yaklaşık 1000 kelime, uygulamanın içinde gömülü.

**Oyunun adresi:** <https://yigitozcelep.github.io/Spy_web/>

> Adres farklıysa (Netlify, Cloudflare Pages…) aşağıdaki her yerde o adresi kullan. Oyundaki herkes **aynı adresi** kullanmalı.

---

## Nasıl açılır?

### Oyunu kuran kişi (kurucu)

1. Yukarıdaki adresi telefonun tarayıcısında aç (Android'de Chrome, iPhone'da Safari).
2. İstersen ana ekrana ekle (aşağıda anlatılıyor). Kurucu için **önerilir**: deste ve skorlar telefonda kalıcı olur.
3. **Herkes kendi telefonunda**'ya dokun, oyuncu isimlerini gir, "Ben hangisiyim?" sorusunda kendini seç.

### Oyuncular: kişiye özel linki açmak

Kurucu her oyuncuya **ona özel** bir link verir. Link o oyuncuya bağlıdır; başkasıyla paylaşılmaz. Üç yolu var:

| Yol | Nasıl? |
|---|---|
| **QR kod** | Kurucu oyuncunun kartında **QR göster**'e dokunur. Oyuncu telefonunun **normal kamerasını** açıp QR'ı okutur ve çıkan linke dokunur. Ayrı bir QR uygulaması gerekmez. Sonra kurucu **Okuttu**'ya basar. |
| **WhatsApp linki** | Kurucu **Link gönder**'e dokunur ve linki oyuncuya **özelden** gönderir (gruba değil!). Oyuncu mesajdaki linke dokunur. |
| **Linki yapıştır** | Oyuncu linki (ya da mesajın tamamını) kopyalar, oyunu açar, ana ekranda **Linki yapıştır**'a dokunup yapıştırır. Ana ekrana eklenmiş uygulamada oynamak isteyen iPhone kullanıcıları için gereklidir (aşağıya bak). |

Link açılınca telefon o oyunda o oyuncuya bağlanır ("Bu telefon: Ahmet"). Aynı oyunda başka birinin linki aynı telefonda **açılmaz**. Yeni bir oyunun linki gelirse "Yeni oyun yüklensin mi?" diye sorulur.

Link bozuksa ya da elle değiştirilmişse uygulama açık bir hata mesajı gösterir; kurucudan linki yeniden iste.

---

## Ana ekrana ekleme

### Android (Chrome)

1. Oyunun adresini Chrome'da aç.
2. Ana ekrandaki **Uygulamayı yükle** düğmesine dokun.
   Düğme görünmüyorsa: Chrome'un sağ üstündeki **⋮** menüsü → **Ana ekrana ekle** (ya da **Uygulamayı yükle**).
3. Onayla. Spy ikonu ana ekrana gelir ve tam ekran, uygulama gibi açılır.

Android'de yüklü uygulama ile Chrome aynı veriyi kullanır; link Chrome'da da açılsa uygulamada da açılsa oyun aynıdır.

### iPhone (Safari)

1. Oyunun adresini **Safari**'de aç (Chrome ya da WhatsApp'ın içindeki tarayıcı değil).
2. Alttaki **Paylaş** düğmesine (kareden çıkan ok) dokun.
3. Listeyi kaydırıp **Ana Ekrana Ekle**'yi seç, sonra **Ekle**'ye dokun.

**iPhone'da önemli:** Ana ekrandaki uygulamanın verisi Safari'ninkinden **ayrıdır**. Yani:

- Linke dokununca oyun **Safari'de** açılır ve orada eksiksiz oynanır. En kolayı budur: linki Safari'de aç, Safari'de oyna.
- Oyunu ana ekrandaki uygulamada oynamak istiyorsan linki kopyala, uygulamayı aç ve **Linki yapıştır** ile içeri al.
- Kurucuysan oyunu **her zaman aynı yerden** aç (tercihen ana ekrandaki uygulamadan); deste ve son oyunun sonucu orada saklanır.

---

## Nasıl oynanır?

### Herkes kendi telefonunda (ana mod)

1. **Kurulum:** 3–12 oyuncu (isimler en fazla 12 karakter). Kurucu kendini seçer, casus sayısını ve "Casus kategoriyi görsün" ayarını belirler.
2. **Dağıtım:** Kurucu her oyuncuya kişiye özel linkini verir (QR ya da WhatsApp). Kurucunun telefonu kendi ismine otomatik bağlanır.
3. **Tur:** Herkes kendi telefonunda aynı tur numarasını açar. Rol kartına **basılı tutunca** rol görünür, parmağını kaldırınca gizlenir.
   - Casus değilsen: kelimeyi ve kategorisini görürsün.
   - Casussan: "Sen casussun" yazar; ayar açıksa kategoriyi de görürsün.
   - Ekranda **"İlk soruyu soran: …"** yazar. Bu isim her telefonda aynı olmalı; farklıysa biri yanlış turda ya da yanlış oyundadır.
4. **Konuşma:** İlk soran kişiden başlayarak herkes birbirine kelimeyle ilgili sorular sorar. Casus olmayanlar kelimeyi söylemeden birbirini tanımaya, casus da belli etmeden kelimeyi tahmin etmeye çalışır. Ne zaman oylama yapılacağına, casusun ne zaman tahmin edeceğine siz karar verirsiniz.
5. **Tur sonu:** Sadece kurucunun telefonunda yapılır. Kurucu **Turu bitir**'e basar ve sonucu seçer:
   - **Casus kazandı** → o turun **her casusu +1 puan** alır.
   - **Casus kaybetti** → kimse puan almaz.
   - **Pas** → tur sayılmaz.

   Sonra herkes ileri okuyla sıradaki tura geçer.
6. **Oyunun sonu:** Kurucu **Oyunu bitir**'e basınca skor tablosu açılır: isim, puan, kaç tur casus olduğu, kaç kez kazandığı. Sonuç daha sonra ana ekrandaki **Son oyunun sonucu**'ndan tekrar görülebilir.

Bilmen gerekenler:

- **Uygulama casusları asla açıklamaz.** Tur bitince kimin casus olduğunu oyuncular kendileri söyler. Casuslar birbirini de bilmez.
- **Skor tablosu oyun boyunca hiçbir yerde görünmez**; sadece oyun bitince açılır.
- Tur sayısı kelime sayısı kadardır; istediğiniz an bitirirsiniz. Kelime tekrar etmez. Kurucunun telefonu desteyi hatırlar: yeni oyun kalınan yerden devam eder, kelimeler bitince deste yeniden karışır. İstersen **Ayarlar → Desteyi sıfırla**.
- Oyuncu ya da ayar değişecekse kurucu **Yeni oyun** kurar ve linkleri baştan dağıtır.

### Tek telefon (yedek mod)

Tek telefon elden ele dolaşır. Telefonu alan kendi ismine dokunur, rolünü basılı tutarak görür, **Gizle ve telefonu ver**'e basıp telefonu sıradakine verir. Her isme bir turda yalnızca bir kez dokunulabilir. Herkes bakınca "İlk soruyu X sorar" ekranı gelir. Tur sonu ve skor kuralları ana modla aynıdır.

### Casus sayısı

- **Sabit:** 1 ile (oyuncu sayısı − 1) arasında bir sayı seçilir. Oyun ekranında "Bu turda 2 casus var" gibi yazar.
- **Random:** Her tur 1 ile (oyuncu sayısı − 1) arasında rastgele; sayı arttıkça olasılık azalır. Kaç casus olduğu **kimseye gösterilmez**.
  Örnek, 6 oyuncu: 1 casus ≈ %61, 2 casus ≈ %24, 3 casus ≈ %10, 4 casus ≈ %4, 5 casus ≈ %1,5.

---

## İnternetsiz kullanım ve güncellemeler

- Oyun ilk açılışta tüm dosyalarını telefona indirir. Sonrasında internet olmadan açılır ve oynanır. (Link göndermek için WhatsApp'ın internete ihtiyacı vardır; QR için gerekmez.)
- Yeni sürüm yayınlandığında ekranda **"Güncelleme var, yenile"** bandı çıkar. **Yenile**'ye dokununca yeni sürüm yüklenir. Bant tur sırasında (oyun ekranında) gösterilmez; turun ortasında kimsenin önüne çıkmaz. Elle denetlemek için: **Ayarlar → Güncellemeleri denetle**.
- Güncelleme telefondaki verileri silmez: oyun, deste ve son sonuç yerinde kalır. **Tek istisna:** güncelleme kelime listesini değiştirdiyse süren oyun **devam ettirilemez**, çünkü turlar eski listeye göre hesaplanmıştır. Kurucu o oyunu yine de **Oyunu bitir** ile kapatıp skor tablosunu görebilir; sonra yeni oyun kurulur. Bu yüzden güncellemeyi **oyun aralarında** yapmak en iyisidir.
- Kelime listesi değiştiyse eski sürümdeki telefonlar yeni oyunun linkini açamaz ve **"Uygulamayı güncelle"** uyarısı görür. Çözüm: internete bağlıyken uyarıdaki **Yenile**'ye dokunmak; yeni sürüm indirilir ve sayfa kendiliğinden yenilenir.
- Tüm veriler (oyun, deste, son sonuç) sadece o telefonun tarayıcısında saklanır. Tarayıcı verilerini silersen onlar da silinir.

---

## Geliştirme

Gereken: Node.js 20 ya da üstü (CI 22 kullanır). Uygulama saf HTML + CSS + JavaScript (ES modules); framework, build adımı, CDN yok.

```bash
npm install                                # sadece test araçları (Playwright, jsQR)
npx playwright install chromium webkit     # E2E testleri için tarayıcılar (bir kez)

npm run serve        # http://127.0.0.1:4173/  (PORT=8080 npm run serve ile port değişir)
npm test             # birim + E2E testler
npm run test:unit    # sadece birim testler (node:test)
npm run test:e2e     # sadece E2E testler (Playwright: Chromium + Pixel 7, WebKit + iPhone 14)
npm run sw           # app/ altında bir dosya değiştiyse ZORUNLU (aşağıya bak)
```

### `app/` altında bir dosya değiştirince: `npm run sw`

Service worker (`app/sw.js`) uygulamanın tüm dosyalarının listesini ve içeriklerinden hesaplanan bir sürüm numarasını taşır. `app/` altında herhangi bir dosya eklenir, silinir ya da değişirse:

```bash
npm run sw
```

çalıştır ve değişen `app/sw.js` dosyasını da commit et. Unutursan birim testlerden biri (`node tools/update-sw.mjs --check`) hata verir ve telefonlar güncellemeyi göremez.

Geliştirirken ipucu: service worker dosyaları önbellekten sunar. Değişikliğini görmek için `npm run sw` çalıştırıp sayfayı yenile ve çıkan **Yenile** bandına dokun; ya da tarayıcının geliştirici araçlarında *Application → Service Workers → Update on reload / Bypass for network* seçeneğini aç.

Aynı ağdaki bir telefondan denemek için `HOST=0.0.0.0 npm run serve` kullanabilirsin; ancak `http://192.168…` güvenli bağlam olmadığı için service worker, paylaşım ve pano orada çalışmaz. Bunları denemek için HTTPS'li bir yayın adresi kullan.

### Kelime eklemek

Kelimeler `app/js/words.js` dosyasında `[id, 'Kelime', kategoriId]` biçiminde durur; kategoriler `app/js/categories.js` dosyasındadır.

1. Yeni kelimeyi **listenin en sonuna**, **sıradaki boş ID** ile ekle. Sıradaki ID = listedeki son ID + 1. Örneğin son kayıt `[1054, …]` ise yeni kayıt 1055 olur (üçüncü sayı kategori ID'sidir):
   ```js
   [1055, 'Yeni kelime', 24],
   ```
   Buradaki sayı sadece örnektir; her zaman dosyadaki son ID'ye bak.
2. Var olan bir kaydın **ID'sini ya da kelimesini asla değiştirme**, kayıt silme, araya kelime ekleme, sıralamayı değiştirme. Paylaşılan linkler ve deste sırası kelime ID'lerine dayanır; `tests/fixtures/words-snapshot.json` anlık görüntüsü bu kuralı testlerde denetler.
3. Anlık görüntüyü ve service worker'ı güncelle, testleri çalıştır:
   ```bash
   npm run words:snapshot
   npm run sw
   npm test
   ```

Her kelime iki şartı geçmeli: Türkiye'de yaşayan sıradan bir genç onu **bilir**, ve kelimeyi söylemeden hakkında **en az 3 farklı soru** sorulup cevaplanabilir. Soyut kavramlar (özgürlük, mutluluk…) olmaz.

Liste değişince liste sürümü de değişir; herkesin uygulamayı güncellemesi gerekir (bkz. "Uygulamayı güncelle" uyarısı).

### İkonlar

İkonlar `app/icons/` altında hazır durur. Tasarımı değiştirmek istersen `tools/make-icons.mjs` içindeki SVG'yi düzenle, sonra:

```bash
node tools/make-icons.mjs
npm run sw
```

### Proje yapısı

```
app/                        yayına çıkan tek klasör (statik site)
  index.html                tek sayfa
  css/style.css             tema ve yerleşim
  js/main.js                giriş noktası
  js/ui/                    ekranlar ve bileşenler
  js/core/                  oyun mantığı (DOM'suz; Node'da da çalışır)
    tr.js                   Türkçe büyük/küçük harf, isim temizleme
    prng.js                 tohumlu rastgele sayı üreteci (yalnızca tamsayı aritmetiği)
    wordlist.js             kelime listesi sürümü
    game.js                 deste, casus seçimi, ilk soran, puanlar
    codec.js                link kodlama/çözme ve imza
    store.js                telefonda saklanan durum (localStorage)
    qr.js                   QR kod üretimi (projenin kendi kodu)
  js/words.js               kelime listesi
  js/categories.js          kategoriler
  js/platform.js            tarayıcı API sarmalayıcıları (paylaşım, pano, titreşim, ekranı açık tutma, yükleme, service worker)
  sw.js                     service worker (çevrimdışı çalışma + güncelleme)
  404.html                  "Sayfa bulunamadı"; '#' işareti %23 olarak gelmiş linkleri doğru adrese yönlendirir
  manifest.webmanifest      PWA tanımı
  icons/                    uygulama ikonları
tests/
  unit/                     birim testler (node:test)
  e2e/                      uçtan uca testler (Playwright)
tools/
  serve.mjs                 bağımlılıksız statik sunucu (npm run serve)
  update-sw.mjs             sw.js önbellek listesi + sürümü (npm run sw)
  make-icons.mjs            ikon üretici
  words-snapshot.mjs        kelime ID anlık görüntüsü (npm run words:snapshot)
docs/                       gereksinimler (SPEC.md) ve modül sözleşmesi (CONTRACT.md)
.github/workflows/ci.yml    testler + GitHub Pages yayını
```

Aynı tohum Android'de ve iPhone'da birebir aynı turları üretmek zorundadır. Bu yüzden oyun üretiminde yalnızca tamsayı aritmetiği kullanılır (`Math.random`, `Math.pow`, ondalıklı karşılaştırma yok). Ayrıntılar `docs/CONTRACT.md` dosyasında.

---

## Yayınlama

Yayına sadece **`app/`** klasörü çıkar. Build adımı yoktur; klasör olduğu gibi sunulur. Tüm yollar göreli olduğu için site bir alt klasörde de (`/Spy_web/`) kök adreste de çalışır. Service worker, paylaşım ve pano için adres **HTTPS** olmalıdır (aşağıdaki üç seçenek de HTTPS verir).

### 1. GitHub Pages (GitHub Actions ile)

Site adresi: **<https://yigitozcelep.github.io/Spy_web/>**

`.github/workflows/ci.yml` her push'ta ve her pull request'te testleri çalıştırır. Yayın **yalnızca varsayılan daldan** (main) yapılır: o dala push yapıldığında ya da iş o dalda elle çalıştırıldığında, testler **geçerse** `app/` klasörü GitHub Pages'e yayınlanır. Başka dallar ve pull request'ler yayınlanmaz.

Pages'in **bir kez** açılması gerekir; açılmadan yayın işi hata verir:

1. GitHub'da depo → **Settings → Pages**.
2. **Build and deployment** başlığı altında **Source** olarak **"GitHub Actions"** seç. ("Deploy from a branch" değil.)
3. Varsayılan dala bir push yap ya da **Actions → CI → Run workflow** ile işi varsayılan dalda elle çalıştır.
4. İş bitince site <https://yigitozcelep.github.io/Spy_web/> adresinde açılır. (Depo başka bir hesaba ya da ada taşınırsa adres `https://<kullanıcı-adı>.github.io/<depo-adı>/` olur.)

**Private depo uyarısı:** GitHub Pages, ücretsiz planda private depolarda kullanılamaz. Bu durumda ya depoyu public yap, ya GitHub Pro/Team kullan, ya da aşağıdaki seçeneklerden birine geç. Pages kullanmayacaksan yayın işinin her seferinde hata vermemesi için: **Settings → Secrets and variables → Actions → Variables → New repository variable** ile `DEPLOY_PAGES` = `false` tanımla. Testler çalışmaya devam eder, yayın adımı atlanır.

### 2. Netlify (private depo ile de ücretsiz)

1. <https://app.netlify.com> → GitHub hesabınla giriş yap.
2. **Add new site → Import an existing project → GitHub** ve bu depoya erişim izni ver.
3. Ayarlar:
   - **Branch to deploy:** `main`
   - **Build command:** *(boş bırak)*
   - **Publish directory:** `app`
4. **Deploy** de. Site `https://<isim>.netlify.app/` adresinde açılır; adı *Site configuration → Change site name* ile değiştirebilirsin.

Bundan sonra `main` dalına her push'ta Netlify kendiliğinden yeniden yayınlar.
Git bağlamadan denemek için: `app` klasörünü <https://app.netlify.com/drop> sayfasına sürükleyip bırakman yeterli.

### 3. Cloudflare Pages (private depo ile de ücretsiz)

1. <https://dash.cloudflare.com> → **Workers & Pages → Create → Pages → Connect to Git**.
2. GitHub hesabını bağla, bu depoyu seç.
3. Ayarlar:
   - **Production branch:** `main`
   - **Framework preset:** `None`
   - **Build command:** *(boş bırak)*
   - **Build output directory:** `app`
4. **Save and Deploy** de. Site `https://<proje-adı>.pages.dev/` adresinde açılır.

Git bağlamadan: **Create → Pages → Upload assets** ile `app` klasörünü doğrudan yükleyebilirsin.

> Netlify ve Cloudflare Pages kendi yayınlarını GitHub Actions'taki testleri beklemeden yapar. Testler geçmeden yayın çıkmasın istiyorsan `main` dalını korumaya al (branch protection: "Require status checks to pass") ve değişiklikleri pull request ile birleştir.

**Adres değişirse:** Kişiye özel linkler, kurucunun oyunu açtığı adresle üretilir. Oyunu yeni adrese taşıdıysan herkes yeni adresi kullanmalı; eski adreste kurulmuş oyunların verisi yeni adrese taşınmaz.

---

## Lisans

`package.json` lisansı MIT olarak bildirir.

Uygulamada dışarıdan alınmış (vendored) kod yoktur: QR kod üretici de projenin kendi kodudur (`app/js/core/qr.js`). Playwright ve jsQR yalnızca testlerde kullanılan geliştirme bağımlılıklarıdır; yayına çıkan `app/` klasörüne girmezler.
