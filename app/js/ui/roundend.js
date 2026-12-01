// Tur sonu ve oyun sonu akışları (yalnızca kurucu). Casuslar hiçbir yerde açıklanmaz.

import { showDialog } from './overlay.js';

export const RESULT_LABELS = { W: 'Casus kazandı', L: 'Casus kaybetti', P: 'Pas' };

/** İkisi aynı anahtarı paylaşır: tur sonu ve oyun sonu diyalogları üst üste açılamaz. */
const FLOW_KEY = 'round-flow';

/**
 * "Turu bitir": sonucu sorar, kaydeder, sıradaki tura geçer.
 * Diyalog açıkken oyun / tur değiştiyse (çift dokunuş, başka sekme) hiçbir şey yazılmaz.
 * @param {{ sid: number, round: number }} at diyaloğun açıldığı oyun ve tur
 * @returns {Promise<boolean>} kaydedildi mi
 */
export async function endRoundFlow(ctx, at) {
  const r = at.round;
  const code = await showDialog({
    key: FLOW_KEY,
    title: `${r + 1}. tur nasıl bitti?`,
    message: 'Casuslar kendilerini söylesin; uygulama kimin casus olduğunu açıklamaz.',
    dismissValue: null,
    actions: [
      { label: RESULT_LABELS.W, value: 'W', kind: 'secondary', testid: 'result-spy-won' },
      { label: RESULT_LABELS.L, value: 'L', kind: 'secondary', testid: 'result-spy-lost' },
      { label: RESULT_LABELS.P, value: 'P', kind: 'secondary', testid: 'result-pass' },
      { label: 'Vazgeç', value: null, kind: 'ghost' },
    ],
  });
  if (!code) return false;
  try {
    const current = ctx.store.getGame();
    // Eskimiş diyalog: oyun ya da gösterilen tur artık aynı değil → sonuç yazılmaz.
    if (!current || current.role !== 'host' || current.config.sid !== at.sid || current.round !== r) return false;
    ctx.store.setResult(r, code);
    ctx.store.setRound(r + 1);
  } catch {
    ctx.toast('Sonuç kaydedilemedi.');
    return false;
  }
  ctx.toast(`Sonuç kaydedildi · ${r + 2}. tur`);
  return true;
}

/** "Oyunu bitir": onay ister, oyunu kapatır, skor tablosunu açar. */
export async function finishGameFlow(ctx, at) {
  const yes = await showDialog({
    key: FLOW_KEY,
    title: 'Oyun bitsin mi?',
    message: 'Skor tablosu açılır ve bu oyun kapanır. Geri alınamaz.',
    dismissValue: false,
    actions: [
      { label: 'Oyunu bitir ve skoru göster', value: true, kind: 'primary', testid: 'game-finish-confirm' },
      { label: 'Vazgeç', value: false, kind: 'ghost' },
    ],
  });
  if (!yes) return false;
  let result = null;
  try {
    const current = ctx.store.getGame();
    if (!current || current.role !== 'host' || (at && current.config.sid !== at.sid)) return false;
    result = ctx.store.finishGame();
  } catch {
    ctx.toast('Oyun bitirilemedi.');
    return false;
  }
  ctx.navigate('scores', { result, celebrate: true });
  return true;
}
