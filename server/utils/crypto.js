import crypto from 'node:crypto';

const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.VERCEL && process.env.VERCEL_ENV === 'production');

const DEV_TOKEN_SECRET = 'boo-dev-only-token-secret-not-for-production-use';
const DEV_KYC_PEPPER = 'boo-dev-only-kyc-pepper-not-for-production-use';
const DEV_DM_KEY = 'boo-dev-only-dm-key-not-for-production-use';

const KNOWN_INSECURE_SENTINELS = new Set([
  DEV_TOKEN_SECRET,
  DEV_KYC_PEPPER,
  DEV_DM_KEY,
  'aegis-ng-dev-secret-change-in-production',
  'aegis-ng-kyc-pepper-change-in-production',
  'boo-ng-dm-encryption-key-2026-dev',
  'dev-only-insecure-token-secret-change-in-prod',
]);

function validateSecret(name, rawValue, devFallback) {
  const val = String(rawValue || '').trim();
  if (!val) {
    if (IS_PROD) {
      throw new Error(`[BOO SECURITY FATAL] Missing mandatory production secret: ${name}`);
    }
    return devFallback;
  }
  if (IS_PROD && (KNOWN_INSECURE_SENTINELS.has(val) || val.length < 32)) {
    throw new Error(
      `[BOO SECURITY FATAL] Production secret ${name} is too weak or uses an insecure default (minimum 32 characters required).`
    );
  }
  return val;
}

const TOKEN_SECRET = validateSecret(
  'BOO_TOKEN_SECRET',
  process.env.BOO_TOKEN_SECRET || process.env.AEGIS_TOKEN_SECRET,
  DEV_TOKEN_SECRET
);
const KYC_PEPPER = validateSecret(
  'BOO_KYC_PEPPER',
  process.env.BOO_KYC_PEPPER || process.env.AEGIS_KYC_PEPPER,
  DEV_KYC_PEPPER
);
const DEFAULT_DM_KEY = validateSecret(
  'BOO_DM_KEY',
  process.env.BOO_DM_KEY || process.env.AEGIS_DM_KEY,
  DEV_DM_KEY
);

function getConfiguredDmKeyring() {
  const primary = String(process.env.BOO_DM_KEY || process.env.AEGIS_DM_KEY || DEFAULT_DM_KEY).trim();
  const prevRaw = String(process.env.BOO_DM_KEY_PREVIOUS || process.env.BOO_DM_KEYS || '').trim();
  const prevKeys = prevRaw
    ? prevRaw.split(',').map((k) => k.trim()).filter(Boolean)
    : [];
  const all = Array.from(new Set([primary, ...prevKeys]));
  if (!IS_PROD) {
    all.push(DEV_DM_KEY);
  }
  return { primary, all: Array.from(new Set(all)) };
}

export function getProtectedMediaKey(purpose = 'boo-protected-media-v1') {
  return crypto.createHmac('sha256', TOKEN_SECRET).update(String(purpose)).digest();
}

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_DAYS = 30;
export const REFRESH_COOKIE_NAME = 'boo_rt';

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

export function signToken(payload, ttlSeconds = ACCESS_TOKEN_TTL_SECONDS) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + ttlSeconds;
  const jti = payload.jti || crypto.randomBytes(12).toString('base64url');
  const body = Buffer.from(JSON.stringify({ ...payload, jti, iat: nowSec, exp })).toString('base64url');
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

export function generateRefreshToken() {
  return `brt_${crypto.randomBytes(32).toString('base64url')}`;
}

export function hashRefreshToken(rawToken) {
  return crypto.createHmac('sha256', TOKEN_SECRET).update(String(rawToken || '')).digest('hex');
}

export function hashIp(ip) {
  if (!ip) return '';
  return crypto.createHmac('sha256', TOKEN_SECRET).update(String(ip)).digest('hex').slice(0, 24);
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function generateId() {
  return crypto.randomUUID();
}

export function generateShareToken() {
  return crypto.randomBytes(16).toString('base64url');
}

export function isAtLeastAge(dobStr, minAge = 13) {
  const dob = new Date(dobStr);
  if (Number.isNaN(dob.getTime())) return false;
  const today = new Date();
  let age = today.getUTCFullYear() - dob.getUTCFullYear();
  const m = today.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age >= minAge;
}

export function isAtLeast13(dobStr) {
  return isAtLeastAge(dobStr, 13);
}

export function isAdult18Plus(dobStr) {
  return isAtLeastAge(dobStr, 18);
}

function deriveAesKey(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest();
}

function keyFingerprint(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest('hex').slice(0, 8);
}

export function encryptMessage(plaintext, keySecret = null) {
  const text = String(plaintext ?? '');
  if (!text) return '';
  if (text.startsWith('enc:v1:') || text.startsWith('enc:v2:')) return text;
  const activeKey = keySecret ? String(keySecret) : getConfiguredDmKeyring().primary;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveAesKey(activeKey), iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const kid = keyFingerprint(activeKey);
  return `enc:v2:${kid}:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

function tryDecryptParts(ivB64, tagB64, dataB64, candidateKey) {
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const data = Buffer.from(dataB64, 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveAesKey(candidateKey), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function decryptMessage(payload, keySecret = null) {
  const raw = String(payload ?? '');
  if (!raw || (!raw.startsWith('enc:v1:') && !raw.startsWith('enc:v2:'))) return raw;
  const parts = raw.split(':');
  const candidates = keySecret ? [String(keySecret)] : getConfiguredDmKeyring().all;

  if (raw.startsWith('enc:v2:')) {
    if (parts.length !== 6) return '[Encrypted message]';
    const [, , kid, ivB64, tagB64, dataB64] = parts;
    const ordered = [
      ...candidates.filter((k) => keyFingerprint(k) === kid),
      ...candidates.filter((k) => keyFingerprint(k) !== kid),
    ];
    for (const k of ordered) {
      try {
        return tryDecryptParts(ivB64, tagB64, dataB64, k);
      } catch {
        // try next key in keyring
      }
    }
    return '[Unable to decrypt — invalid key]';
  }

  // Legacy enc:v1:<iv>:<tag>:<data>
  if (parts.length !== 5) return '[Encrypted message]';
  const [, , ivB64, tagB64, dataB64] = parts;
  for (const k of candidates) {
    try {
      return tryDecryptParts(ivB64, tagB64, dataB64, k);
    } catch {
      // try next key in keyring
    }
  }
  return '[Unable to decrypt — invalid key]';
}

export function rotateEncryptedMessage(payload, { oldKey = null, newKey = null } = {}) {
  const raw = String(payload ?? '');
  if (!raw || (!raw.startsWith('enc:v1:') && !raw.startsWith('enc:v2:'))) return raw;
  const plain = decryptMessage(raw, oldKey);
  if (plain === '[Unable to decrypt — invalid key]' || plain === '[Encrypted message]') {
    throw new Error('Cannot rotate message: decryption failed with available keys.');
  }
  return encryptMessage(plain, newKey);
}
