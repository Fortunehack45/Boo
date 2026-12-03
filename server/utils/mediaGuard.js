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
      error: `AI-generated image detected (${reason}). AegisNG requires authentic real-world photos.`,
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
        error: `AI-generated video detected (${aiLabel}). AegisNG requires authentic videos.`,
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
    const reason = clientAudit.reason || 'SynthID / AI voice synthesis markers';
    return {
      ok: false,
      code: 'AI_AUDIO_DETECTED',
      error: `AI-generated audio detected (${reason}). Please send a real voice recording.`,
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
        ok: false,
        code: 'AI_AUDIO_DETECTED',
        error: `AI-generated audio detected (${aiLabel}). Please send an authentic voice note.`,
      };
    }
    return { ok: true };
  }
  return { ok: true };
}
