/**
 * Client-side AES-256-GCM Vault for API Key unlocking via short passcode.
 * - Uses Web Crypto API: PBKDF2 (120,000 iterations, SHA-256) + AES-256-GCM.
 * - Plaintext API key is never stored in code or sent to any server.
 * - Normalizes passcode so both "2272" and "PW2272" / "pw2272" unlock seamlessly.
 */

const PBKDF2_ITERATIONS = 120000;

export function normalizePasscode(raw) {
  return String(raw || '')
    .trim()
    .replace(/^pw[-_\s]*/i, '')
    .trim();
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(passcode, saltBytes, usages) {
  const norm = normalizePasscode(passcode);
  if (!norm) throw new Error('パスコードを入力してください。');
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(`speakscene100::${norm}`),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages
  );
}

export async function encryptApiKeyToVault(apiKey, passcode) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) throw new Error('APIキーが空です。');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesKey(passcode, salt, ['encrypt']);
  const pt = new TextEncoder().encode(cleanKey);
  const ctBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, pt);

  return {
    v: 1,
    iter: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ctBuf)),
  };
}

export async function decryptApiKeyFromVault(vault, passcode) {
  if (!vault || !vault.salt || !vault.iv || !vault.ct) {
    throw new Error('暗号化キーが見つかりません。');
  }
  const salt = base64ToBytes(vault.salt);
  const iv = base64ToBytes(vault.iv);
  const ct = base64ToBytes(vault.ct);
  const aesKey = await deriveAesKey(passcode, salt, ['decrypt']);

  try {
    const ptBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct);
    const apiKey = new TextDecoder().decode(ptBuf).trim();
    if (!apiKey) throw new Error('empty');
    return apiKey;
  } catch {
    throw new Error('パスワード（合言葉）が正しくありません。');
  }
}
