import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Resolve or generate a persistent HMAC signing secret for session tokens.
 */
export function loadServerSecret(dataDir) {
  if (process.env.SERVER_SECRET && process.env.SERVER_SECRET.length >= 32) {
    return process.env.SERVER_SECRET;
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const secretPath = path.join(dataDir, '.server_secret');
  if (fs.existsSync(secretPath)) {
    const saved = fs.readFileSync(secretPath, 'utf8').trim();
    if (saved.length >= 32) return saved;
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(secretPath, generated, { mode: 0o600 });
  return generated;
}

/**
 * Resolve or generate the one-time Owner Setup Key so strangers cannot
 * hijack an uninitialized public server before the developer claims it.
 */
export function loadOwnerSetupKey(dataDir) {
  if (process.env.OWNER_SETUP_KEY && process.env.OWNER_SETUP_KEY.trim().length >= 6) {
    return process.env.OWNER_SETUP_KEY.trim();
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const setupPath = path.join(dataDir, '.owner_setup_key');
  if (fs.existsSync(setupPath)) {
    const saved = fs.readFileSync(setupPath, 'utf8').trim();
    if (saved.length >= 6) return saved;
  }
  const generated = `WN-DEV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  fs.writeFileSync(setupPath, generated, { mode: 0o600 });
  return generated;
}

export function hashAuthVerifier(authVerifier) {
  return crypto.createHash('sha256').update(String(authVerifier), 'utf8').digest('hex');
}

export function verifyAuthVerifier(candidateVerifier, storedHashHex) {
  if (typeof candidateVerifier !== 'string' || candidateVerifier.length < 16 || !storedHashHex) {
    return false;
  }
  const candidateHash = Buffer.from(hashAuthVerifier(candidateVerifier), 'hex');
  const storedHash = Buffer.from(storedHashHex, 'hex');
  if (candidateHash.length !== storedHash.length) return false;
  return crypto.timingSafeEqual(candidateHash, storedHash);
}

/**
 * Issue a signed HMAC-SHA256 session token bound to (username, role, sessionVersion).
 * Incrementing sessionVersion on password reset or suspension instantly invalidates old tokens.
 */
export function signSessionToken(
  { username, role, sessionVersion = 1 },
  secret,
  ttlSeconds = 60 * 60 * 24 * 7
) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'WNT2' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({ username, role, sv: sessionVersion, iat: now, exp: now + ttlSeconds })
  ).toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function verifySessionToken(token, secret) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest();
  let actualSig;
  try {
    actualSig = Buffer.from(sig, 'base64url');
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!decoded.username || (decoded.role !== 'owner' && decoded.role !== 'contact')) {
      return null;
    }
    if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      username: decoded.username,
      role: decoded.role,
      sessionVersion: Number(decoded.sv || 1),
    };
  } catch {
    return null;
  }
}
