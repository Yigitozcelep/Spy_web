// Türkçe metin yardımcıları: büyük/küçük harf, karşılaştırma anahtarı, isim temizleme.
// DOM'a dokunmaz; tarayıcıda ve Node'da aynı çalışır.
//
// Büyük/küçük harf dönüşümü HER YERDE buradaki trUpper / trLower ile yapılır
// (toLocaleUpperCase('tr-TR') / toLocaleLowerCase('tr-TR')): i → İ, ı → I, I → ı, İ → i.

/** Bir oyuncu isminin en fazla karakter sayısı. */
export const NAME_MAX = 12;

const LOCALE = 'tr-TR';

/** Türkçe kurallarıyla büyük harf: 'istanbul' → 'İSTANBUL', 'ılık' → 'ILIK'. */
export function trUpper(s) {
  return String(s ?? '').toLocaleUpperCase(LOCALE);
}

/** Türkçe kurallarıyla küçük harf: 'ISPARTA' → 'ısparta', 'İZMİR' → 'izmir'. */
export function trLower(s) {
  return String(s ?? '').toLocaleLowerCase(LOCALE);
}

// --- ISO-8859-9 (Latin-5) --------------------------------------------------
// Latin-5, Latin-1 ile aynıdır; yalnızca altı kod noktası Türkçe harflerle değiştirilmiştir.
// İsimler linkte bu kod sayfasıyla, karakter başına 1 bayt olarak taşınır (bkz. codec.js).

/** Latin-5 baytı → Unicode kod noktası (Latin-1'den farklı olan altı konum). */
const LATIN5_SPECIAL = [
  [0xd0, 0x011e], // Ğ
  [0xdd, 0x0130], // İ
  [0xde, 0x015e], // Ş
  [0xf0, 0x011f], // ğ
  [0xfd, 0x0131], // ı
  [0xfe, 0x015f], // ş
];

const BYTE_TO_CODE = new Map(LATIN5_SPECIAL);
const CODE_TO_BYTE = new Map(LATIN5_SPECIAL.map(([byte, code]) => [code, byte]));

/** Latin-5'te bulunan ama isimlerde izinli olmayan görünmez karakter: yumuşak tire (U+00AD). */
const SOFT_HYPHEN = 0xad;

/**
 * Tek bir karakterin (UTF-16 kod birimi) Latin-5 baytını döndürür; isimlerde izinli değilse -1.
 * İzinli küme: U+0020–U+007E ve U+00A1–U+00FF (Ð Ý Þ ð ý þ ve yumuşak tire U+00AD hariç) + Ğ İ Ş ğ ı ş.
 * Görünmeyen karakterler (bölünmez boşluk U+00A0, yumuşak tire U+00AD, denetim karakterleri) izinli değildir;
 * böylece "boş görünen" bir isim yazılamaz.
 */
export function latin5ByteOf(ch) {
  if (typeof ch !== 'string' || ch.length !== 1) return -1;
  const code = ch.charCodeAt(0);
  if (code >= 0x20 && code <= 0x7e) return code;
  const special = CODE_TO_BYTE.get(code);
  if (special !== undefined) return special;
  // Latin-1'deki Ð Ý Þ ð ý þ, Latin-5'te yoktur (yerlerinde Türkçe harfler durur).
  if (code >= 0xa1 && code <= 0xff && code !== SOFT_HYPHEN && !BYTE_TO_CODE.has(code)) return code;
  return -1;
}

/** Latin-5 baytının karakterini döndürür; isimlerde izinli olmayan bayt için boş metin. */
export function latin5CharOf(byte) {
  if (!Number.isInteger(byte)) return '';
  const special = BYTE_TO_CODE.get(byte);
  if (special !== undefined) return String.fromCharCode(special);
  if (byte === SOFT_HYPHEN) return '';
  if ((byte >= 0x20 && byte <= 0x7e) || (byte >= 0xa1 && byte <= 0xff)) return String.fromCharCode(byte);
  return '';
}

/** İsimde kullanılabilen (linkte tek baytla yazılabilen) bir karakter mi? */
export function isNameCharAllowed(ch) {
  return latin5ByteOf(ch) >= 0;
}

// --- Karşılaştırma anahtarı ------------------------------------------------

/** Türkçe'ye özgü ve şapkalı harflerin sade karşılıkları. */
const FOLD_MAP = {
  'ç': 'c',
  'ğ': 'g',
  'ı': 'i',
  'ö': 'o',
  'ş': 's',
  'ü': 'u',
  'â': 'a',
  'î': 'i',
  'û': 'u',
};

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * Karşılaştırma anahtarı: harf büyüklüğü, Türkçe karakter farkı, boşluk ve noktalama gözetmez.
 * 'Işıl' ile 'ISIL', 'Çağrı' ile 'cagri', 'Eyfel Kulesi' ile 'eyfelkulesi' aynı anahtarı verir.
 * (NFC → trLower → çğıöşüâîû sadeleştirme → harf/rakam dışı her şey silinir.)
 */
export function foldKey(s) {
  const lower = trLower(String(s ?? '').normalize('NFC'));
  let out = '';
  for (const ch of lower) {
    const mapped = FOLD_MAP[ch] ?? ch;
    if (LETTER_OR_DIGIT.test(mapped)) out += mapped;
  }
  return out;
}

// --- İsim temizleme --------------------------------------------------------

const WHITESPACE = /\s/;

/**
 * Oyuncu ismini linkte taşınabilir hale getirir:
 * NFC; her tür boşluk (sekme, satır sonu, bölünmez boşluk U+00A0…) normal boşluk sayılır; izinli olmayan
 * karakterler (emoji, yumuşak tire U+00AD, sıfır genişlikli karakterler vb.) atılır; art arda boşluklar teke iner; baştaki/sondaki boşluk silinir;
 * en çok NAME_MAX karakter kalır. Sonuç boş olabilir.
 */
export function sanitizeName(s) {
  const src = String(s ?? '').normalize('NFC');
  let out = '';
  let pendingSpace = false;
  for (const ch of src) {
    if (WHITESPACE.test(ch)) {
      // Baştaki boşluklar yok sayılır; aradakiler tek boşluğa iner.
      if (out.length > 0) pendingSpace = true;
      continue;
    }
    if (!isNameCharAllowed(ch)) continue;
    if (pendingSpace) {
      out += ' ';
      pendingSpace = false;
    }
    out += ch;
  }
  // İzinli karakterlerin hepsi tek UTF-16 kod birimidir; length = karakter sayısı.
  if (out.length > NAME_MAX) out = out.slice(0, NAME_MAX).replace(/ +$/, '');
  return out;
}
