/**
 * Password-protected AES-GCM vault encryption for cross-browser (.igvault) sync.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(passphrase, salt, usage) {
  const keyMat = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    keyMat,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  );
}

export async function encryptVault(stateObj, passphrase) {
  const pass = String(passphrase || '');
  if (pass.length < 4) throw new Error('Passphrase must be at least 4 characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, 'encrypt');
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode(JSON.stringify(stateObj))
  );
  return JSON.stringify({
    format: 'ig-insights-vault-v1',
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(cipher)),
    createdAt: Date.now(),
  });
}

export async function decryptVault(vaultJson, passphrase) {
  const pass = String(passphrase || '');
  if (!pass) throw new Error('Passphrase is required.');
  const parsed = typeof vaultJson === 'string' ? JSON.parse(vaultJson) : vaultJson;
  if (!parsed || parsed.format !== 'ig-insights-vault-v1' || !parsed.salt || !parsed.iv || !parsed.data) {
    throw new Error('Invalid .igvault file format.');
  }
  const key = await deriveKey(pass, fromBase64(parsed.salt), 'decrypt');
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(parsed.iv) },
    key,
    fromBase64(parsed.data)
  );
  return JSON.parse(dec.decode(plain));
}
