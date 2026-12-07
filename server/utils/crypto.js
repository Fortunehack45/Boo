import crypto from 'node:crypto';

const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.VERCEL && process.env.VERCEL_ENV === 'production');

const DEV_TOKEN_SECRET = 'aegis-ng-dev-secret-change-in-production';
const DEV_KYC_PEPPER = 'aegis-ng-kyc-pepper-change-in-production';
const DEV_DM_KEY = 'boo-ng-dm-encryption-key-2026-dev';

const TOKEN_SECRET = process.env.BOO_TOKEN_SECRET || process.env.AEGIS_TOKEN_SECRET || DEV_TOKEN_SECRET;
const KYC_PEPPER = process.env.BOO_KYC_PEPPER || process.env.AEGIS_KYC_PEPPER || DEV_KYC_PEPPER;
const DEFAULT_DM_KEY = process.env.BOO_DM_KEY || process.env.AEGIS_DM_KEY || DEV_DM_KEY;

// Warn loudly (or fail fast if STRICT_PROD_SECRETS=1) when dev defaults are used in production
if (IS_PROD && (TOKEN_SECRET === DEV_TOKEN_SECRET || KYC_PEPPER === DEV_KYC_PEPPER || DEFAULT_DM_KEY === DEV_DM_KEY)) {
  const msg = '[BOO SECURITY] Production deployment is missing BOO_TOKEN_SECRET / BOO_KYC_PEPPER / BOO_DM_KEY env vars.';
  if (process.env.STRICT_PROD_SECRETS === '1') {
    throw new Error(msg);
  } else {
    console.error(msg);
  }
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

export function encryptMessage(plaintext, keySecret = DEFAULT_DM_KEY) {
  const text = String(plaintext ?? '');
  if (!text) return '';
  if (text.startsWith('enc:v1:')) return text;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveAesKey(keySecret), iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptMessage(payload, keySecret = DEFAULT_DM_KEY) {
  const raw = String(payload ?? '');
  if (!raw || !raw.startsWith('enc:v1:')) return raw;
  const parts = raw.split(':');
  if (parts.length !== 5) return '[Encrypted message]';
  try {
    const iv = Buffer.from(parts[2], 'base64url');
    const tag = Buffer.from(parts[3], 'base64url');
    const data = Buffer.from(parts[4], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveAesKey(keySecret), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '[Unable to decrypt — invalid key]';
  }
}
