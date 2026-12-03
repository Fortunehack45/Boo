import crypto from 'node:crypto';

const TOKEN_SECRET = process.env.AEGIS_TOKEN_SECRET || 'aegis-ng-dev-secret-change-in-production';
const KYC_PEPPER = process.env.AEGIS_KYC_PEPPER || 'aegis-ng-kyc-pepper-change-in-production';

export function hashSecret(value) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(value, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(value, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

/**
 * Privacy-minimized hash for Nigerian ID documents (NIN, Passport, etc.).
 * Raw ID numbers are never persisted in the database.
 */
export function hashDocumentNumber(docType, rawNumber) {
  const normalized = `${docType}:${rawNumber.replace(/[\s-]/g, '').toUpperCase()}`;
  return crypto.createHmac('sha256', KYC_PEPPER).update(normalized).digest('hex');
}

export function signToken(payload, ttlSeconds = 60 * 60 * 24 * 7) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(`${header}.${body}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (parsed.exp && parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function generateId() {
  return crypto.randomUUID();
}

export function generateShareToken() {
  return crypto.randomBytes(12).toString('base64url');
}

export function isAdult18Plus(dobStr) {
  const dob = new Date(dobStr);
  if (Number.isNaN(dob.getTime())) return false;
  const today = new Date();
  let age = today.getUTCFullYear() - dob.getUTCFullYear();
  const m = today.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age >= 18;
}
