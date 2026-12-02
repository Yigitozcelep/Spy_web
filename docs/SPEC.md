# Spy — gereksinimler (ürün sahibinin isteği)

Türkçe bir parti oyunu, adı "Spy" (Spyfall tarzı). Android ve iPhone'da tarayıcıdan açılan, ana ekrana uygulama gibi eklenebilen (PWA), internetsiz de çalışan statik bir web sitesi. Sunucu, veritabanı, Firebase ya da Google Sheets YOK. Her şey tarayıcıda çalışır.

## Teknik kurallar
- Saf HTML + CSS + JavaScript (ES modules). Framework, build adımı, CDN ve harici font yok.
- Uygulama dosyaları app/ klasöründe, testler tests/ klasöründe dursun. Yayına sadece app/ çıksın.
- Tek istisna QR üretici: ya kendin yaz ya da Nayuki'nin tek dosyalık MIT lisanslı QR generator'ını app/js/vendor/ altına lisans başlığıyla kopyala.
- Sadece testlerde dev bağımlılığı serbest: Playwright ve jsQR. Birim testler Node'un kendi node:test modülüyle yazılsın.
- Tüm yollar göreli olsun (site GitHub Pages'te /<repo-adı>/ altında çalışacak). Service worker ve manifest scope'unu buna göre ayarla.
- Türkçe büyük/küçük harf için her yerde toLocaleUpperCase('tr-TR') / toLocaleLowerCase('tr-TR') kullan.
- Her tarayıcı API'si özellik tespitiyle kullanılsın. Sadece Chrome'da olan bir şeye bağımlı kalma.
- Determinizm çok önemli: Aynı tohum Android (V8) ve iPhone (JavaScriptCore) üzerinde birebir aynı turları üretmeli. Bunun için oyun üretiminde sadece tamsayı aritmetiği kullan:
  - Seed'li PRNG (Math.imul / >>> 0 tabanlı, örneğin sfc32)
  - Sapmasız sınırlı sayı için reddetme örneklemesi
  - Fisher–Yates karıştırma
  Math.random, Math.pow ve ondalıklı karşılaştırma kullanma. Tohumlar crypto.getRandomValues ile alınsın.

## Ana ekran
"Herkes kendi telefonunda" (ana mod), "Tek telefon" (yedek mod), "Linki yapıştır" ve "Nasıl oynanır".

## Ana mod: Herkes kendi telefonunda
Mantık: Kurucu oyunu kurar ve her oyuncuya kişiye özel bir link verir. Link o oyuncuya bağlıdır. Her tur, linkteki ortak tohumdan hesaplanır, telefonlar birbiriyle hiç konuşmaz. Uygulama her telefonda sadece o oyuncunun rolünü gösterir.

1. Kurulum (kurucu):
   - Oyuncu isimleri: 3–12 kişi, isim en fazla 12 karakter, son kullanılanlar hatırlansın.
   - "Ben hangisiyim?" seçimi.
   - Casus sayısı: sabit (1…n-1) ya da Random.
   - "Casus kategoriyi görsün" anahtarı, varsayılan açık.
2. Tur sayısı kelime sayısı kadar (yaklaşık 1000). Oyun tüm kelimeleri rastgele sıralar ve her tur sıradaki kelimeyi kullanır. Kelime tekrar etmez. Oyunu istediğiniz an bitirirsiniz. Kurucunun telefonu desteyi hatırlasın: yeni oyun kalınan yerden devam etsin, kelimeler bitince deste yeniden karışsın. Ayarlarda "Desteyi sıfırla" seçeneği olsun.
3. Dağıtım ekranında kurucu hariç her oyuncu için bir kart olsun:
   - "QR göster": QR tam ekran açılır. Oyuncu kendi telefonunun normal kamerasıyla okutur (Android ve iPhone). "Okuttu" deyince QR kapanır. Tekrar göstermek onay ister ("Sadece Ahmet baksın").
   - "Link gönder": navigator.share ile WhatsApp'tan özelden gönderilir. Paylaşım yoksa panoya kopyalanır. Paylaşım metni: "Bu link sadece sana özel, kimseyle paylaşma."
   - Her kartta gönderildi/okutuldu işareti olsun.
   Kurucunun telefonu otomatik olarak kurucunun ismine bağlanır.
4. Link biçimi: .../index.html#j=<payload>
   - Payload # kısmında dursun ki sunucuya gitmesin. İçe aktarılınca adres çubuğundan temizlensin.
   - İçeriği: oturum kimliği, kelime listesi sürümü, deste tohumu ve başlangıç sırası, oyun tohumu, oyuncu isimleri (herkes aynı listeyi görsün), bu oyuncunun sırası ve ayarlar.
   - Kompakt ikili kod + base64url kullan.
   - Uygulamaya gömülü bir anahtarla kısaltılmış HMAC-SHA256 imza ekle (Web Crypto). Link elle değiştirilirse (örneğin sıra numarası) geçersiz sayılsın.
   - Bozuk link açık bir hata mesajı göstersin.
   - 12 oyuncu ve 12 karakterlik isimlerle bile QR sürümü 12'yi geçmesin.
5. Telefon kilidi: Link açılınca telefon o oyunda o oyuncuya bağlanır ("Bu telefon: Ahmet"). Aynı oyundan başka bir oyuncunun linki açılırsa reddedilir. Yeni bir oyunun linki gelirse "Yeni oyun yüklensin mi?" diye sorulur.
6. Oyun ekranı her telefonda aynı yapıda olsun:
   - Büyük tur numarası ve ileri/geri okları.
   - Oyuncu listesi her telefonda aynı sırayla görünsün.
   - "İlk soruyu soran: X" tohumdan hesaplansın. Her telefonda aynı çıktığı için senkron kontrolü işini de görür.
   - Rol kartı "basılı tut ve gör" şeklinde çalışsın, parmak kalkınca gizlensin. Cihaz destekliyorsa titreşsin.
   - Casus olmayan kelimeyi ve kategorisini görür. Casus "Sen casussun" yazısını ve (ayar açıksa) kategoriyi görür.
   - Casuslar birbirini bilmez. Random modda casus sayısı kimseye gösterilmez. Sabit modda "Bu turda 2 casus var" yazar.
   - Wake Lock destekleniyorsa oyun sırasında ekran açık kalsın.
7. Tur sonu sadece kurucunun telefonunda yapılır. Kurucu "Turu bitir" der ve "Casus kazandı", "Casus kaybetti" ya da "Pas" seçer.
   - Casuslar AÇIKLANMAZ. Kimin casus olduğunu oyuncular kendileri söyler.
   - Uygulama sonucu sessizce kaydeder. Casus kazandıysa o turun her casusu +1 puan alır, başka kimse puan almaz.
   - Sonra sıradaki tura geçilir.
8. Skor tablosu oyun boyunca hiçbir yerde görünmez. Sadece kurucu "Oyunu bitir" deyince açılır.
   - Sıralı tablo: isim, puan, kaç tur casus olduğu, kaç kez kazandığı.
   - Kazanan vurgulansın, küçük bir kutlama animasyonu olsun.
   - Biten oyunların sonucu ana ekranda "Son oyunun sonucu" olarak tekrar görülebilsin.
9. Ayar ya da oyuncu değişirse "Yeni oyun" ile dağıtım baştan yapılır.

## Yedek mod: Tek telefon (elden ele)
Ayarlar ve deste ana modla aynı. İsim listesi çıkar. Telefonu alan kendi ismine dokunur, rolünü basılı tutarak görür, sonra "Gizle ve telefonu ver" der. Her isme bir turda yalnızca bir kez dokunulabilir, dokunulan isim kilitlenir. Herkes bakınca "İlk soruyu X sorar" ekranı gelir. Tur sonu ve skor kuralları ana modla aynı: casuslar açıklanmaz, skor sadece oyun bitince görünür.

## Casus sayısı
- Sabit: 1 ile (oyuncu - 1) arası.
- Random: 1 ile (oyuncu - 1) arası, sayı arttıkça olasılık azalsın: P(k) ∝ 0,4^(k-1).
  - Ağırlıkları tamsayı tablo olarak tut (2^(k-1) · 5^(n-1-k)). Oran tek bir sabitten gelsin.
  - Örnek: 6 oyuncuda yaklaşık 1 casus %61, 2 casus %24, 3 casus %10, 4 casus %4, 5 casus %1,5.

## Kelime listesi (yaklaşık 1000, uygulamanın içinde)
Liste app/js/words.js dosyasında olsun. Her kaydın sabit bir ID'si, kelimesi ve kategorisi olsun. ID'ler asla değişmesin, listeye sadece sona ekleme yapılsın. Liste sürümü (hash) linke yazılsın. Telefondaki sürüm farklıysa "Uygulamayı güncelle" uyarısı çıksın.

Her kelime iki şartı birden geçmeli:
1. Bilinirlik: Türkiye'de yaşayan, 24 yaşında, sıradan biri bunu bilir.
2. Konuşulabilirlik: Kelimeyi söylemeden hakkında en az 3 farklı soru sorulup cevaplanabilir. Örnek: Eyfel Kulesi geçer (Nerede? Ne renk? Gece nasıl görünür?). Lihtenştayn geçmez, çünkü adını bilen bile hakkında bir şey söyleyemez.

Diğer kurallar:
- Soyut kavram olmasın (özgürlük, mutluluk gibi). Siyasetçiler ve dini figürler olabilir. Kelimeler kısa ve net yazılsın.
- İstenen seviyeye örnekler: Uzay üssü, Mars, Atom, Pizza, Çekiç, Ofis, Eyfel Kulesi, Gözlük, Kol, Usain Bolt, Dambıl, Paris, İstanbul, Diyarbakır, Lise, Üniversite, Uçak.
- Hedef yaklaşık 1000 kelime. Şartları geçmeyen kelimeyle sayı doldurma.
- Ülke ve şehirlerde özellikle seçici ol. Sadece herkesin hakkında bir şey söyleyebileceği yerleri al (Japonya, Brezilya, Mısır gibi).

Kategoriler ve hedefler: bkz. app/js/categories.js. Casusa ipucu olarak kategori adı görünür (örneğin "Sporcular" ya da "Taşıtlar").

## Tasarım
- Koyu "gizli ajan" teması: koyu lacivert/siyah zemin, tek vurgu rengi, büyük ve okunaklı yazılar.
- Dokunma alanları en az 48px olsun, tek elle rahat kullanılsın.
- Kart çevirme ve geçişler sadece CSS ile yapılsın. Akıcı olsun ama abartılmasın.
- Arayüz tamamen Türkçe olsun. Dikey ekranda çalışsın, 360px genişlikte bile taşma olmasın.

## PWA, iPhone ve yayın
- Gerekenler: manifest.webmanifest, ikonlar (192/512 maskable + 180×180 apple-touch-icon), apple-mobile-web-app-capable, status-bar-style ve viewport-fit=cover. Çentik için env(safe-area-inset-*) kullan. 100vh yerine 100dvh kullan.
- Service worker ile tam çevrimdışı çalışsın. Yeni sürüm gelince "Güncelleme var, yenile" bandı çıksın.
- Android'de beforeinstallprompt ile "Uygulamayı yükle" düğmesi olsun. iPhone'da bunun yerine "Safari'de Paylaş → Ana Ekrana Ekle" rehberi gösterilsin. Uygulama zaten ana ekrandan açılmışsa rehber çıkmasın.
- iOS'ta ana ekran uygulamasının verisi Safari'ninkinden ayrı tutulur. Bu yüzden:
  - "Linki yapıştır" ile link uygulamanın içine de aktarılabilsin.
  - Linkle açılan Safari sekmesinde oyun eksiksiz oynanabilsin.
  - Kurucuya verilerin kalıcı olması için ana ekrandan açmasını öner ve navigator.storage.persist() iste.
- "Basılı tut ve gör" iOS'ta metin seçimi, büyüteç ya da uzun basma menüsü açmasın:
  - -webkit-touch-callout: none ve user-select: none kullan (-webkit- önekiyle birlikte).
  - contextmenu engellensin, pointer olaylarıyla çalışsın.
  - pointercancel/touchcancel gelince kart gizlensin.
- Form alanlarında yazı boyutu en az 16px olsun. touch-action: manipulation kullan.
- GitHub Actions her push'ta testleri çalıştırsın. Testler geçerse app/ GitHub Pages'e yayınlansın. Repo private olduğu için Pages açılamazsa README'ye Netlify ya da Cloudflare Pages adımlarını yaz.
- README Türkçe olsun: linkin nasıl açılacağı, Android ve iPhone'da ana ekrana nasıl ekleneceği ve oyunun nasıl oynanacağı yazsın.

## Testler
Birim testler (node:test):
- Kelime listesi:
  - 900–1100 kayıt olsun.
  - ID'ler benzersiz ve sıralı olsun.
  - Kelimeler benzersiz olsun (harf büyüklüğü ve Türkçe karakter farkı gözetmeden), yakın tekrar olmasın.
  - Boş kayıt olmasın, kategoriler geçerli olsun, her kategoride en az 10 kelime olsun.
  - Seviye örneklerinin hepsi (Pizza, Eyfel Kulesi, Usain Bolt, Diyarbakır…) listede bulunsun.
  - Commit edilmiş ID→kelime eşlemesi sadece ekleme yapılarak değişebilsin.
- Deste: Tüm turlar her kelimeyi tam bir kez kullansın. Yeni oyun kalınan yerden devam etsin. Kelimeler bitince deste yeniden karışsın.
- Casus sayısı: Sabit modda sayı tam istenen kadar olsun. Random modda her zaman 1…n-1 arasında kalsın. Seed'li 100.000 denemede dağılım beklenen oranlara yakın ve azalan olsun.
- Roller: Her turda casus olmayanların hepsi aynı kelimeyi görsün. Casuslar sadece kategoriyi (ya da hiçbir şeyi) görsün.
- Kodlama:
  - 1000 rastgele oyunda kodlayıp çözmek birebir aynı sonucu versin.
  - Türkçe isimler (Çağrı, Işıl, Gülşen, İsmail) bozulmasın.
  - Sıra numarası değiştirilmiş link imza yüzünden reddedilsin.
  - Bozuk ya da kısaltılmış link yakalansın.
- Tüm oyuncuların linklerinden aynı isim listesi çıksın ve her turda "ilk soran" aynı olsun.
- Telefon kilidi: Aynı oyunda ikinci bir oyuncu linki reddedilsin. Yeni oyun ancak onayla yüklensin.
- QR: Üretilen QR jsQR ile çözülünce aynı linki versin (en büyük payload dahil).
- Puan: "Casus kazandı" o turun casuslarına +1 versin. "Kaybetti" ve "Pas" kimseye puan vermesin. Sayfa yenilenince veri kaybolmasın.
- Türkçe büyük harf: "istanbul" → "İSTANBUL", "ılık" → "ILIK".

E2E testler (Playwright; her senaryo iki profilde koşsun: Chromium + Pixel 7 ve WebKit + iPhone 14):
- Determinizm: Aynı tohumdan üretilen tüm turların hash'i Node, Chromium ve WebKit'te aynı olsun.
- Karışık oyun: Kurucu 5 oyunculu bir oyun açar. 4 oyuncunun linki ayrı tarayıcı bağlamlarında açılır, bir kısmı iPhone profilinde. Hepsinde aynı isimler ve aynı ilk soran görünür. Birkaç turda casus sayısı doğru, casus olmayanların kelimesi aynı olur.
- Bir telefonda başka bir oyuncunun linki açılınca reddedilsin. "Linki yapıştır" ile içe aktarma, linkle açmakla aynı sonucu versin.
- Turu bitirince hiçbir ekranda casus açıklanmasın. Oyun sırasında skor tablosuna hiçbir yoldan ulaşılamasın. "Oyunu bitir" sonrası tablo doğru çıksın.
- Tek telefon modu baştan sona çalışsın. Dokunulmuş bir isim aynı turda ikinci kez açılamasın.
- "Basılı tut ve gör": Basınca kart görünsün, bırakınca ya da iptal olunca gizlensin, metin seçimi oluşmasın.
- navigator.vibrate ve wakeLock yokken hiçbir hata çıkmasın.
- İlk yüklemeden sonra internetsiz yenileme çalışsın.
- 360px, 375×667 ve çentikli iPhone boyutlarında yatay kaydırma olmasın, konsolda hata çıkmasın.

## Sonradan eklenen istekler
- İlk soruyu ardışık turlarda aynı kişi sormasın: bir telefon farklı turdaysa "ilk soran" farkından anlaşılabilsin.
- "Casus sayısı gösterilsin" kurulumda seçilebilsin: istenirse her turda casus sayısı görünsün (Random modda da), istenirse hiç görünmesin (sabit modda da).
