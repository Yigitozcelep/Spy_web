// base64url <-> bayt dönüşümleri (testlerde payload'ı bayt düzeyinde bozmak için).
// Uygulamanın kendi kodlayıcısından bağımsızdır (Node Buffer kullanır).

export function b64urlToBytes(s) {
  return new Uint8Array(Buffer.from(s, 'base64url'));
}

export function bytesToB64url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

/** Payload'ın baytlarını değiştirip yeniden base64url'e çevirir. fn(bytes) yerinde değiştirir ya da yeni dizi döndürür. */
export function mutatePayload(payload, fn) {
  const bytes = b64urlToBytes(payload);
  const out = fn(bytes);
  return bytesToB64url(out ?? bytes);
}

export const B64URL_RE = /^[A-Za-z0-9_-]+$/;
