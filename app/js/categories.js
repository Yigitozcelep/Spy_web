// Kategori listesi. ID'ler sabittir, asla değişmez; yeni kategori sadece sona eklenir.
// `name` casusa ipucu olarak gösterilen addır. `target` yaklaşık kelime hedefidir.

export const CATEGORY_GROUPS = ['Kişiler', 'Yerler', 'Diğer'];

export const CATEGORIES = [
  // Kişiler
  { id: 1, group: 'Kişiler', name: 'Oyuncular', target: 40 },
  { id: 2, group: 'Kişiler', name: 'Şarkıcılar', target: 30 },
  { id: 3, group: 'Kişiler', name: 'Sporcular', target: 40 },
  { id: 4, group: 'Kişiler', name: 'Siyasetçiler ve liderler', target: 20 },
  { id: 5, group: 'Kişiler', name: 'Tarihi kişiler', target: 15 },
  { id: 6, group: 'Kişiler', name: 'Bilim insanları ve mucitler', target: 15 },
  { id: 7, group: 'Kişiler', name: 'Dini ve mitolojik figürler', target: 15 },
  { id: 8, group: 'Kişiler', name: 'Çizgi film, masal ve film karakterleri', target: 30 },
  { id: 9, group: 'Kişiler', name: 'Meslekler', target: 40 },
  // Yerler
  { id: 10, group: 'Yerler', name: 'Ülkeler', target: 35 },
  { id: 11, group: 'Yerler', name: 'Türkiye şehirleri', target: 30 },
  { id: 12, group: 'Yerler', name: 'Dünya şehirleri', target: 25 },
  { id: 13, group: 'Yerler', name: 'Ünlü yapılar ve simgeler', target: 30 },
  { id: 14, group: 'Yerler', name: 'Okul ve iş yerleri', target: 30 },
  { id: 15, group: 'Yerler', name: 'Dükkanlar ve yeme-içme yerleri', target: 30 },
  { id: 16, group: 'Yerler', name: 'Eğlence ve tatil yerleri', target: 30 },
  { id: 17, group: 'Yerler', name: 'Kamu ve sağlık yerleri', target: 20 },
  // Diğer
  { id: 18, group: 'Diğer', name: 'Hayvanlar', target: 60 },
  { id: 19, group: 'Diğer', name: 'Ev eşyaları', target: 50 },
  { id: 20, group: 'Diğer', name: 'Aletler', target: 25 },
  { id: 21, group: 'Diğer', name: 'Elektronik ve teknoloji', target: 30 },
  { id: 22, group: 'Diğer', name: 'Giysi ve aksesuar', target: 30 },
  { id: 23, group: 'Diğer', name: 'Vücut parçaları', target: 25 },
  { id: 24, group: 'Diğer', name: 'Yiyecekler', target: 50 },
  { id: 25, group: 'Diğer', name: 'İçecek ve atıştırmalık', target: 20 },
  { id: 26, group: 'Diğer', name: 'Meyve ve sebze', target: 30 },
  { id: 27, group: 'Diğer', name: 'Taşıtlar', target: 30 },
  { id: 28, group: 'Diğer', name: 'Spor dalları', target: 25 },
  { id: 29, group: 'Diğer', name: 'Spor ve fitness ekipmanı', target: 15 },
  { id: 30, group: 'Diğer', name: 'Müzik aletleri', target: 15 },
  { id: 31, group: 'Diğer', name: 'Markalar', target: 20 },
  { id: 32, group: 'Diğer', name: 'Uygulamalar ve oyunlar', target: 15 },
  { id: 33, group: 'Diğer', name: 'Oyuncaklar ve sokak oyunları', target: 15 },
  { id: 34, group: 'Diğer', name: 'Doğa ve hava olayları', target: 20 },
  { id: 35, group: 'Diğer', name: 'Filmler ve diziler', target: 20 },
  { id: 36, group: 'Diğer', name: 'Uzay ve bilim', target: 30 },
];

const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));

/** Kategori adını döndürür; bilinmeyen ID için boş metin. */
export function categoryName(id) {
  const c = BY_ID.get(id);
  return c ? c.name : '';
}
