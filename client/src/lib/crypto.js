const PBKDF2_ITERATIONS = 310_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function toBase64(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function fromBase64(str) {
  if (!str || typeof str !== 'string') {
    return new Uint8Array(0);
  }
  const normalized = str
    .trim()
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .replace(/\s+/g, '');
  if (!normalized) return new Uint8Array(0);
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateSaltBase64() {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return toBase64(salt);
}

export function generateRawThreadKey() {
  const key = new Uint8Array(32);
  crypto.getRandomValues(key);
  return key;
}

export function generateId() {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = toHex(bytes);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Derive an unextractable AES-256-GCM wrapping key and an authVerifier
 * from a user's unlock phrase + account salt.
 */
export async function deriveLoginKeys(passphrase, saltBase64) {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Secure WebCrypto context is unavailable on this device.');
  }
  const cleanPass = String(passphrase || '').trim();
  if (!cleanPass) {
    throw new Error('Passkey cannot be empty');
  }
  const saltBytes = fromBase64(saltBase64);
  if (saltBytes.byteLength < 8) {
    throw new Error('Account cryptographic salt is missing or invalid.');
  }
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(cleanPass),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    512
  );

  const raw = new Uint8Array(derivedBits);
  const wrapKeyBytes = raw.slice(0, 32);
  const authBytes = raw.slice(32, 64);

  const wrapKey = await crypto.subtle.importKey(
    'raw',
    wrapKeyBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  const authVerifier = toHex(authBytes);
  wrapKeyBytes.fill(0);
  authBytes.fill(0);

  return { wrapKey, authVerifier };
}

/**
 * Wrap a raw 256-bit thread key using a user's or developer's wrapKey.
 */
export async function wrapThreadKey(rawThreadKeyBytes, wrapKey) {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    wrapKey,
    rawThreadKeyBytes
  );
  return {
    wrappedB64: toBase64(encrypted),
    ivB64: toBase64(iv),
  };
}

/**
 * Unwrap a thread key and return an unextractable AES-GCM CryptoKey + safety fingerprint.
 * Note: Returns rawBytes only when keepRaw=true (used solely during owner password reset).
 */
export async function unwrapThreadKey(wrappedB64, ivB64, wrapKey, contactUsername, keepRaw = false) {
  const cipherBytes = fromBase64(wrappedB64);
  const ivBytes = fromBase64(ivB64);
  if (cipherBytes.byteLength < 16 || ivBytes.byteLength < 12) {
    throw new Error('Encrypted thread key is missing or invalid.');
  }
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes },
    wrapKey,
    cipherBytes
  );
  const rawBytes = new Uint8Array(plainBuf);

  const threadAesKey = await crypto.subtle.importKey(
    'raw',
    rawBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  const fpDigest = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`${contactUsername.toLowerCase()}:${toHex(rawBytes)}`)
  );
  const fpHex = toHex(fpDigest).toUpperCase();
  const safetyFingerprint = `${fpHex.slice(0, 4)}-${fpHex.slice(4, 8)}-${fpHex.slice(8, 12)}`;

  if (!keepRaw) {
    rawBytes.fill(0);
    return { threadAesKey, safetyFingerprint, rawBytes: null };
  }
  return { threadAesKey, safetyFingerprint, rawBytes };
}

/**
 * Import raw thread key bytes directly (used immediately after Owner creates a contact).
 */
export async function importThreadKeyAndFingerprint(rawBytes, contactUsername) {
  const threadAesKey = await crypto.subtle.importKey(
    'raw',
    rawBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  const fpDigest = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`${contactUsername.toLowerCase()}:${toHex(rawBytes)}`)
  );
  const fpHex = toHex(fpDigest).toUpperCase();
  const safetyFingerprint = `${fpHex.slice(0, 4)}-${fpHex.slice(4, 8)}-${fpHex.slice(8, 12)}`;
  return { threadAesKey, safetyFingerprint };
}

export async function encryptThreadMessage({
  threadAesKey,
  contactUsername,
  senderRole,
  msgId,
  payload,
}) {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const aad = encoder.encode(`whispernote:v2|${contactUsername}|${senderRole}|${msgId}`);
  const plaintextBytes = encoder.encode(JSON.stringify(payload));

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    threadAesKey,
    plaintextBytes
  );

  return {
    ciphertext: toBase64(encrypted),
    iv: toBase64(iv),
  };
}

export async function decryptThreadMessage({
  threadAesKey,
  contactUsername,
  senderRole,
  msgId,
  ciphertext,
  iv,
}) {
  const aad = encoder.encode(`whispernote:v2|${contactUsername}|${senderRole}|${msgId}`);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(iv), additionalData: aad },
    threadAesKey,
    fromBase64(ciphertext)
  );
  return JSON.parse(decoder.decode(decrypted));
}
