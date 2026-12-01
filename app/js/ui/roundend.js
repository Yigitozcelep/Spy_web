// Tur sonu ve oyun sonu akışları (yalnızca kurucu). Casuslar hiçbir yerde açıklanmaz.

import { showDialog } from './overlay.js';

export const RESULT_LABELS = { W: 'Casus kazandı', L: 'Casus kaybetti', P: 'Pas' };

/** "Turu bitir": sonucu sorar, kaydeder, sıradaki tura geçer. @returns {Promise<boolean>} kaydedildi mi */
export async function endRoundFlow(ctx, r) {
  const code = await showDialog({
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
export async function finishGameFlow(ctx) {
  const yes = await showDialog({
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
    result = ctx.store.finishGame();
  } catch {
    ctx.toast('Oyun bitirilemedi.');
    return false;
  }
  ctx.navigate('scores', { result, celebrate: true });
  return true;
}
