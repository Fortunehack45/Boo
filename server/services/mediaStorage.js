import crypto from 'node:crypto';

/**
 * Direct-to-Object-Storage Presigned Media Upload Service (Cloudflare R2 / S3)
 * -----------------------------------------------------------------------------
 * Zero-dependency AWS SigV4 presigner.
 * Falls back gracefully to { configured: false, fallbackMode: 'inline' } when
 * R2_ENDPOINT / R2_BUCKET / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY are absent.
 */

const ALLOWED_MEDIA_MIME = new Map([
  ['image/jpeg', { kind: 'image', ext: 'jpg', maxBytes: 12 * 1024 * 1024 }],
  ['image/png', { kind: 'image', ext: 'png', maxBytes: 12 * 1024 * 1024 }],
  ['image/webp', { kind: 'image', ext: 'webp', maxBytes: 12 * 1024 * 1024 }],
  ['image/gif', { kind: 'image', ext: 'gif', maxBytes: 15 * 1024 * 1024 }],
  ['video/mp4', { kind: 'video', ext: 'mp4', maxBytes: 100 * 1024 * 1024 }],
  ['video/webm', { kind: 'video', ext: 'webm', maxBytes: 100 * 1024 * 1024 }],
  ['video/quicktime', { kind: 'video', ext: 'mov', maxBytes: 100 * 1024 * 1024 }],
  ['audio/webm', { kind: 'audio', ext: 'webm', maxBytes: 25 * 1024 * 1024 }],
  ['audio/mp4', { kind: 'audio', ext: 'm4a', maxBytes: 25 * 1024 * 1024 }],
  ['audio/mpeg', { kind: 'audio', ext: 'mp3', maxBytes: 25 * 1024 * 1024 }],
]);

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function getObjectStorageConfig() {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const endpointRaw = (process.env.R2_ENDPOINT || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '')).trim();
  const bucket = (process.env.R2_BUCKET || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const publicBaseUrl = (process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  const region = (process.env.R2_REGION || 'auto').trim();

  const configured = Boolean(endpointRaw && bucket && accessKeyId && secretAccessKey);
  return {
    configured,
    endpoint: endpointRaw.replace(/\/+$/, ''),
    bucket,
    accessKeyId,
    secretAccessKey,
    publicBaseUrl,
    region,
  };
}

export function validateMediaUploadRequest({ contentType, sizeBytes }) {
  const mime = String(contentType || '').split(';')[0].trim().toLowerCase();
  const spec = ALLOWED_MEDIA_MIME.get(mime);
  if (!spec) {
    return {
      ok: false,
      error: `Unsupported or unsafe media type "${mime}". SVG and executable uploads are blocked.`,
    };
  }
  const size = Number(sizeBytes || 0);
  if (!Number.isFinite(size) || size <= 0 || size > spec.maxBytes) {
    return {
      ok: false,
      error: `File size exceeds limit (${Math.round(spec.maxBytes / (1024 * 1024))}MB max for ${spec.kind}).`,
    };
  }
  return { ok: true, mime, spec };
}

export function createPresignedUploadUrl({ userId, contentType, sizeBytes, expiresInSec = 300 }) {
  const validation = validateMediaUploadRequest({ contentType, sizeBytes });
  if (!validation.ok) {
    return { ok: false, status: 400, error: validation.error };
  }

  const cfg = getObjectStorageConfig();
  if (!cfg.configured) {
    return {
      ok: true,
      configured: false,
      fallbackMode: 'inline',
    };
  }

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const objectKey = `uploads/${String(userId).replace(/[^a-zA-Z0-9_-]/g, '')}/${dateStamp}/${crypto.randomUUID()}.${validation.spec.ext}`;

  const endpointUrl = new URL(cfg.endpoint);
  const host = endpointUrl.host;
  const canonicalUri = `/${cfg.bucket}/${objectKey}`;
  const credentialScope = `${dateStamp}/${cfg.region}/s3/aws4_request`;

  const queryParams = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${cfg.accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(Math.min(900, Math.max(60, expiresInSec))),
    'X-Amz-SignedHeaders': 'host',
  });
  queryParams.sort();

  const canonicalRequest = [
    'PUT',
    canonicalUri,
    queryParams.toString(),
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmac(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, cfg.region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  queryParams.append('X-Amz-Signature', signature);
  const uploadUrl = `${cfg.endpoint}${canonicalUri}?${queryParams.toString()}`;
  const publicUrl = cfg.publicBaseUrl
    ? `${cfg.publicBaseUrl}/${objectKey}`
    : `${cfg.endpoint}/${cfg.bucket}/${objectKey}`;

  return {
    ok: true,
    configured: true,
    fallbackMode: 'direct',
    method: 'PUT',
    uploadUrl,
    publicUrl,
    objectKey,
    contentType: validation.mime,
    expiresInSec,
  };
}
