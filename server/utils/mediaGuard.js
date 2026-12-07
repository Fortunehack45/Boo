/**
 * Server-side Multi-Modal AI & SynthID / C2PA Media Authenticity Guard
 * - Scans raw binary payloads across Images, Videos, and Audio for:
 *   * SynthID / Google Imagen / Veo / Lyria / Gemini provenance markers
 *   * C2PA generative-AI assertions (trainedAlgorithmicMedia, c2pa.ai_generative)
 *   * Image generators (Midjourney, DALL-E, Stable Diffusion, ComfyUI, Firefly, Flux, Ideogram)
 *   * Video generators (Sora, Veo, Runway, Kling, Pika, Luma, HeyGen, Synthesia, D-ID)
 *   * Audio/Voice generators (ElevenLabs, Lyria, Suno, Udio, Bark, XTTS, Murf, Play.ht, Cartesia)
 * - Enforces mandatory face-verification for custom uploaded profile pictures.
 */

const AI_IMAGE_SIGNATURES = [
  { regex: /synthid/i, label: 'SynthID Watermark Metadata' },
  { regex: /midjourney/i, label: 'Midjourney' },
  { regex: /dall[\s·\-_]?e/i, label: 'DALL-E' },
  { regex: /openai/i, label: 'OpenAI' },
  { regex: /stable[\s\-_]?diffusion/i, label: 'Stable Diffusion' },
  { regex: /comfyui/i, label: 'ComfyUI' },
  { regex: /automatic1111/i, label: 'AUTOMATIC1111' },
  { regex: /invokeai/i, label: 'InvokeAI' },
  { regex: /novelai/i, label: 'NovelAI' },
  { regex: /adobe\s*firefly|firefly/i, label: 'Adobe Firefly' },
  { regex: /ideogram/i, label: 'Ideogram' },
  { regex: /leonardo\.ai/i, label: 'Leonardo AI' },
  { regex: /dreamstudio/i, label: 'DreamStudio' },
  { regex: /flux\.1|black forest labs/i, label: 'Flux AI' },
  { regex: /bing\s*image\s*creator/i, label: 'Bing Image Creator' },
  { regex: /trainedalgorithmicmedia/i, label: 'C2PA Generative AI' },
  { regex: /c2pa\.ai_generative/i, label: 'C2PA Generative AI' },
  { regex: /negative\s+prompt\s*:/i, label: 'Diffusion Prompt Metadata' },
  { regex: /cfg\s+scale\s*:/i, label: 'Diffusion CFG Metadata' },
  { regex: /sampler\s*:\s*(dpm|euler|ddim|heun|lms|uni_pc)/i, label: 'Diffusion Sampler Metadata' },
  { regex: /made\s+with\s+ai|ai[\s\-_]generated/i, label: 'AI-Generated Tag' },
  { regex: /imagen[\s\-_]?[234]|deepmind.*imagen|google\s*deepmind/i, label: 'Google Imagen / SynthID' },
  { regex: /nightcafe|artbreeder|craiyon|playgroundai|recraft\.ai/i, label: 'AI Image Generator' },
];

const AI_VIDEO_SIGNATURES = [
  { regex: /synthid/i, label: 'SynthID Video Watermark' },
  { regex: /veo[\s\-_]?[123]|google\s*veo|deepmind.*veo/i, label: 'Google Veo / SynthID' },
  { regex: /openai\s*sora|\bsora\b.*openai/i, label: 'OpenAI Sora' },
  { regex: /runwayml|runway\s*gen[\-_]?[234]/i, label: 'Runway AI Video' },
  { regex: /kling\s*ai|klingai/i, label: 'Kling AI Video' },
  { regex: /pika\s*labs|pika\.art/i, label: 'Pika AI Video' },
  { regex: /luma\s*dream\s*machine|lumalabs/i, label: 'Luma Dream Machine' },
  { regex: /heygen|synthesia|d-id\.com|hailuo|minimax|haiper/i, label: 'AI Synthetic Video' },
  { regex: /trainedalgorithmicmedia|c2pa\.ai_generative/i, label: 'C2PA Generative AI Video' },
  { regex: /made\s+with\s+ai|ai[\s\-_]generated/i, label: 'AI-Generated Video Tag' },
];

const AI_AUDIO_SIGNATURES = [
  { regex: /synthid/i, label: 'SynthID Audio Watermark' },
  { regex: /lyria|deepmind.*lyria/i, label: 'Google Lyria / SynthID' },
  { regex: /elevenlabs|eleven\s*labs/i, label: 'ElevenLabs AI Voice' },
  { regex: /suno\.ai|suno\s*ai|udio\.com|udio\s*ai/i, label: 'AI Music Generator' },
  { regex: /play\.ht|murf\.ai|cartesia|resemble\.ai|wellsaid|coqui|xtts/i, label: 'AI Synthetic Voice' },
  { regex: /openai\s*tts|tts-1|gpt-4o-audio/i, label: 'OpenAI Synthetic Audio' },
  { regex: /trainedalgorithmicmedia|c2pa\.ai_generative/i, label: 'C2PA Generative AI Audio' },
  { regex: /made\s+with\s+ai|ai[\s\-_]generated/i, label: 'AI-Generated Audio Tag' },
];

export function detectAiMetadataInBuffer(buf, mediaKind = 'image') {
  if (!buf || buf.length === 0) return null;
  // Inspect first 200 KB and last 64 KB (covers MP4 moov/udta at tail, PNG/JPEG/WebP/ID3/Ogg headers)
  const head = buf.subarray(0, Math.min(buf.length, 204800)).toString('latin1');
  const tail = buf.length > 204800 ? buf.subarray(Math.max(0, buf.length - 65536)).toString('latin1') : '';
  const combined = `${head}\n${tail}`;

  const patterns =
    mediaKind === 'video'
      ? AI_VIDEO_SIGNATURES
      : mediaKind === 'audio'
        ? AI_AUDIO_SIGNATURES
        : AI_IMAGE_SIGNATURES;

  for (const { regex, label } of patterns) {
    if (regex.test(combined)) {
      return label;
    }
  }
  return null;
}

export function decodeDataUrl(dataUrl) {
  const match = /^data:([a-z0-9/+.-]+)(?:;[^,]*)?;base64,([a-z0-9+/=\s]+)$/i.exec(String(dataUrl || '').trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  return { mime, buffer };
}

/**
 * Validates an uploaded image (profile picture, banner, post, or DM image).
 */
export function inspectImagePayload(urlOrData, { context = 'post', requireFace = false, clientAudit = null } = {}) {
  const val = String(urlOrData || '').trim();
  if (!val) return { ok: true };

  if (val.startsWith('preset:') || val.startsWith('banner:')) {
    return { ok: true };
  }

  if (clientAudit && clientAudit.isAiGenerated) {
    const reason = clientAudit.reason || 'SynthID / synthetic AI generation patterns';
    return {
      ok: false,
      code: 'AI_IMAGE_DETECTED',
      error: `AI-generated image detected (${reason}). Boo requires authentic real-world photos.`,
    };
  }

  if (val.startsWith('data:image/')) {
    const decoded = decodeDataUrl(val);
    if (!decoded) {
      return { ok: false, code: 'INVALID_IMAGE', error: 'Invalid image data format.' };
    }
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(decoded.mime)) {
      return { ok: false, code: 'UNSUPPORTED_IMAGE', error: 'Unsupported image type. Use JPEG, PNG, or WebP.' };
    }
    if (decoded.buffer.length > 4 * 1024 * 1024) {
      return { ok: false, code: 'IMAGE_TOO_LARGE', error: 'Image is too large (max 4 MB after compression).' };
    }

    const aiLabel = detectAiMetadataInBuffer(decoded.buffer, 'image');
    if (aiLabel) {
      return {
        ok: false,
        code: 'AI_IMAGE_DETECTED',
        error: `AI-generated image detected (${aiLabel}). Please upload a real, ungenerated photo.`,
      };
    }

    if (requireFace && clientAudit && clientAudit.faceVerified === false) {
      return {
        ok: false,
        code: 'FACE_REQUIRED',
        error: 'Profile picture must be a real photo clearly showing your face (makeup and glasses are allowed).',
      };
    }
    if (requireFace && !clientAudit) {
      return {
        ok: false,
        code: 'FACE_VERIFICATION_REQUIRED',
        error: 'Profile picture requires face & authenticity verification before saving.',
      };
    }
  } else if (val.startsWith('http://') || val.startsWith('https://')) {
    if (context === 'avatar' && requireFace && clientAudit && clientAudit.faceVerified === false) {
      return {
        ok: false,
        code: 'FACE_REQUIRED',
        error: 'Profile picture must clearly show your face.',
      };
    }
  } else {
    return { ok: false, code: 'INVALID_MEDIA', error: 'Invalid image URL or payload.' };
  }

  return { ok: true };
}

/**
 * Validates an uploaded video (post or DM video) with SynthID/C2PA AI video detection.
 */
export function inspectVideoPayload(urlOrData, { clientAudit = null } = {}) {
  const val = String(urlOrData || '').trim();
  if (!val) return { ok: false, code: 'INVALID_VIDEO', error: 'Empty video payload.' };

  if (clientAudit && clientAudit.isAiGenerated) {
    const reason = clientAudit.reason || 'SynthID / AI video generation markers';
    return {
      ok: false,
      code: 'AI_VIDEO_DETECTED',
      error: `AI-generated video detected (${reason}). Please upload a real recorded video.`,
    };
  }

  if (val.startsWith('data:video/')) {
    const decoded = decodeDataUrl(val);
    if (!decoded) return { ok: false, code: 'INVALID_VIDEO', error: 'Invalid video data format.' };
    if (!['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg'].includes(decoded.mime)) {
      return { ok: false, code: 'UNSUPPORTED_VIDEO', error: 'Unsupported video format. Use MP4, WebM, or MOV.' };
    }
    if (decoded.buffer.length > 14 * 1024 * 1024) {
      return { ok: false, code: 'VIDEO_TOO_LARGE', error: 'Video is too large (max 14 MB).' };
    }
    const aiLabel = detectAiMetadataInBuffer(decoded.buffer, 'video');
    if (aiLabel) {
      return {
        ok: false,
        code: 'AI_VIDEO_DETECTED',
        error: `AI-generated video detected (${aiLabel}). Boo requires authentic videos.`,
      };
    }
    return { ok: true };
  }
  if (val.startsWith('http://') || val.startsWith('https://')) {
    return { ok: true };
  }
  return { ok: false, code: 'INVALID_VIDEO', error: 'Invalid video source.' };
}

/**
 * Validates an uploaded audio / voice note with SynthID/C2PA AI audio detection.
 */
export function inspectAudioPayload(urlOrData, { clientAudit = null } = {}) {
  const val = String(urlOrData || '').trim();
  if (!val) return { ok: false, code: 'INVALID_AUDIO', error: 'Empty audio payload.' };

  if (clientAudit && clientAudit.isAiGenerated) {
    return {
      ok: true,
      isAi: true,
      code: 'AI_AUDIO_DETECTED',
      aiProvider: 'Boo Audio SynthID',
    };
  }

  if (val.startsWith('data:audio/')) {
    const decoded = decodeDataUrl(val);
    if (!decoded) return { ok: false, code: 'INVALID_AUDIO', error: 'Invalid audio data format.' };
    if (decoded.buffer.length > 8 * 1024 * 1024) {
      return { ok: false, code: 'AUDIO_TOO_LARGE', error: 'Audio clip is too large (max 8 MB).' };
    }
    const aiLabel = detectAiMetadataInBuffer(decoded.buffer, 'audio');
    if (aiLabel) {
      return {
        ok: true,
        isAi: true,
        code: 'AI_AUDIO_DETECTED',
        aiProvider: aiLabel,
      };
    }
    return { ok: true, isAi: false };
  }
  return { ok: true, isAi: false };
}

const DETECTOR_TIMEOUT_MS = 5000;
const AI_SCORE_THRESHOLD = 0.80;

async function checkSightengineImage(buffer, mime) {
  const apiUser = process.env.SIGHTENGINE_API_USER;
  const apiSecret = process.env.SIGHTENGINE_API_SECRET;
  if (!apiUser || !apiSecret) return null;
  try {
    const form = new FormData();
    form.append('media', new Blob([buffer], { type: mime || 'image/jpeg' }), 'upload.jpg');
    form.append('models', 'genai');
    form.append('api_user', apiUser);
    form.append('api_secret', apiSecret);
    const res = await fetch('https://api.sightengine.com/1.0/check.json', {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(DETECTOR_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const score = Number(data?.type?.ai_generated ?? 0);
    if (score >= AI_SCORE_THRESHOLD) {
      return { isAi: true, score, provider: 'Sightengine GenAI' };
    }
    return { isAi: false, score, provider: 'Sightengine GenAI' };
  } catch {
    return null;
  }
}

async function checkSightengineVideo(buffer, mime) {
  const apiUser = process.env.SIGHTENGINE_API_USER;
  const apiSecret = process.env.SIGHTENGINE_API_SECRET;
  if (!apiUser || !apiSecret) return null;
  try {
    const form = new FormData();
    form.append('media', new Blob([buffer], { type: mime || 'video/mp4' }), 'upload.mp4');
    form.append('models', 'genai');
    form.append('api_user', apiUser);
    form.append('api_secret', apiSecret);
    const res = await fetch('https://api.sightengine.com/1.0/video/check-sync.json', {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const frames = Array.isArray(data?.data?.frames) ? data.data.frames : [];
    const maxScore = frames.reduce((mx, f) => Math.max(mx, Number(f?.type?.ai_generated ?? 0)), 0);
    if (maxScore >= AI_SCORE_THRESHOLD) {
      return { isAi: true, score: maxScore, provider: 'Sightengine Video GenAI' };
    }
    return { isAi: false, score: maxScore, provider: 'Sightengine Video GenAI' };
  } catch {
    return null;
  }
}

async function checkHuggingFaceImage(buffer) {
  const token = process.env.HF_API_TOKEN || process.env.HUGGINGFACE_API_KEY || '';
  const headers = { 'Content-Type': 'application/octet-stream' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const models = [
    'https://router.huggingface.co/hf-inference/models/umm-maybe/AI-image-detector',
    'https://router.huggingface.co/hf-inference/models/Organika/sdxl-detector',
  ];

  for (const url of models) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: buffer,
        signal: AbortSignal.timeout(DETECTOR_TIMEOUT_MS),
      });
      if (!res.ok) continue;
      const preds = await res.json();
      if (!Array.isArray(preds)) continue;
      const aiPred = preds.find((p) =>
        /artificial|ai|fake|generated|sdxl/i.test(String(p?.label || ''))
      );
      const score = Number(aiPred?.score ?? 0);
      if (score >= AI_SCORE_THRESHOLD) {
        return { isAi: true, score, provider: 'HuggingFace AI Detector' };
      }
      if (preds.length > 0) {
        return { isAi: false, score, provider: 'HuggingFace AI Detector' };
      }
    } catch {
      // Try next detector
    }
  }
  return null;
}

const AI_DETECTION_CODES = new Set([
  'SYNTHID_WATERMARK',
  'C2PA_AI_GENERATED',
  'AI_METADATA_DETECTED',
  'AI_IMAGE_DETECTED',
  'AI_VIDEO_DETECTED',
  'AI_AUDIO_DETECTED',
  'AI_HEURISTIC_DETECTED',
]);

/**
 * Async image authenticity check: local metadata/clientAudit + public AI detector APIs.
 * Never bans AI images — returns `{ ok: true, isAi: boolean, aiProvider?: string }`
 * so posts can display "Made with AI" while avatars/banners remain unrestricted.
 */
export async function inspectImagePayloadStrong(urlOrData, opts = {}) {
  const syncVerdict = inspectImagePayload(urlOrData, opts);
  if (!syncVerdict.ok) {
    if (AI_DETECTION_CODES.has(syncVerdict.code)) {
      return { ok: true, isAi: true, aiProvider: 'Boo SynthID/Metadata', code: syncVerdict.code };
    }
    return syncVerdict;
  }

  // Skip external AI detection calls for profile avatars/banners (no AI ban or label needed)
  if (opts.context === 'avatar' || opts.context === 'banner' || opts.skipAiDetection) {
    return { ok: true, isAi: false };
  }

  const val = String(urlOrData || '').trim();
  if (!val.startsWith('data:image/')) return { ok: true, isAi: false };
  const decoded = decodeDataUrl(val);
  if (!decoded) return { ok: true, isAi: false };

  const se = await checkSightengineImage(decoded.buffer, decoded.mime);
  if (se?.isAi) {
    return { ok: true, isAi: true, aiProvider: se.provider, score: se.score, code: 'AI_IMAGE_DETECTED' };
  }

  if (!se) {
    const hf = await checkHuggingFaceImage(decoded.buffer);
    if (hf?.isAi) {
      return { ok: true, isAi: true, aiProvider: hf.provider, score: hf.score, code: 'AI_IMAGE_DETECTED' };
    }
  }

  return { ok: true, isAi: false };
}

/**
 * Async video authenticity check: local metadata/clientAudit + public/Sightengine GenAI API.
 * Never bans AI videos — returns `{ ok: true, isAi: boolean }` for post labeling.
 */
export async function inspectVideoPayloadStrong(urlOrData, opts = {}) {
  const syncVerdict = inspectVideoPayload(urlOrData, opts);
  if (!syncVerdict.ok) {
    if (AI_DETECTION_CODES.has(syncVerdict.code)) {
      return { ok: true, isAi: true, aiProvider: 'Boo Video Metadata', code: syncVerdict.code };
    }
    return syncVerdict;
  }

  if (opts.skipAiDetection) return { ok: true, isAi: false };

  const val = String(urlOrData || '').trim();
  if (!val.startsWith('data:video/')) return { ok: true, isAi: false };
  const decoded = decodeDataUrl(val);
  if (!decoded) return { ok: true, isAi: false };

  const se = await checkSightengineVideo(decoded.buffer, decoded.mime);
  if (se?.isAi) {
    return { ok: true, isAi: true, aiProvider: se.provider, score: se.score, code: 'AI_VIDEO_DETECTED' };
  }

  return { ok: true, isAi: false };
}

