import { booEngine } from '../engine';

export interface MediaAudit {
  isAiGenerated: boolean;
  aiScore: number;
  hasCameraExif: boolean;
  faceVerified: boolean;
  faceMethod: string;
  reason?: string;
}

export interface ImageAnalysisResult {
  ok: boolean;
  dataUrl?: string;
  audit: MediaAudit;
  error?: string;
}

async function readHeadTailBytes(blob: Blob, kind: 'image' | 'video' | 'audio'): Promise<Uint8Array> {
  const headCap = kind === 'video' ? 204_800 : 163_840;
  const tailCap = kind === 'video' ? 65_536 : 32_768;
  if (blob.size <= headCap + tailCap) {
    return new Uint8Array(await blob.arrayBuffer());
  }
  const [headBuf, tailBuf] = await Promise.all([
    blob.slice(0, headCap).arrayBuffer(),
    blob.slice(blob.size - tailCap).arrayBuffer(),
  ]);
  const out = new Uint8Array(headBuf.byteLength + 1 + tailBuf.byteLength);
  out.set(new Uint8Array(headBuf), 0);
  out[headBuf.byteLength] = 0x0a;
  out.set(new Uint8Array(tailBuf), headBuf.byteLength + 1);
  return out;
}

async function scanBinaryMetadata(file: File): Promise<{ aiTag: string | null; hasCameraExif: boolean }> {
  const bytes = await readHeadTailBytes(file, 'image');
  const scan = await booEngine.scanMediaMetadata(bytes, 'image', file.name || '');
  return { aiTag: scan.ai_tag, hasCameraExif: scan.has_camera_exif };
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}

/**
 * Pixel & spectral forensics on a 256px normalized canvas:
 * - Checks exact diffusion output dimensions + missing camera EXIF
 * - Computes Laplacian noise variance and hyper-smooth flat-region ratio
 * - Computes color saturation & natural sensor grain profile
 */
async function analyzePixelForensics(
  img: HTMLImageElement,
  hasCameraExif: boolean
): Promise<{ aiScore: number; signals: string[] }> {
  const w = 192;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { aiScore: 0, signals: [] };

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const res = await booEngine.analyzePixelForensics(
    data,
    w,
    h,
    img.naturalWidth,
    img.naturalHeight,
    hasCameraExif
  );
  return { aiScore: res.ai_score, signals: res.signals };
}

/**
 * Verifies that the image clearly shows a human face.
 * - Tolerates makeup (lipstick, eyeshadow, foundation, lashes) and eyeglasses/sunglasses.
 * - Rejects solid colors, text screenshots, landscapes, cartoons/flat graphics, and non-face photos.
 */
async function verifyHumanFace(
  img: HTMLImageElement
): Promise<{ faceDetected: boolean; method: string; reason?: string }> {
  // 1. Try native Chromium Shape Detection FaceDetector API when available
  const NativeFaceDetector = (window as unknown as {
    FaceDetector?: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => {
      detect: (source: HTMLImageElement) => Promise<Array<{ boundingBox: DOMRectReadOnly }>>;
    };
  }).FaceDetector;

  if (NativeFaceDetector) {
    try {
      const detector = new NativeFaceDetector({ fastMode: false, maxDetectedFaces: 3 });
      const faces = await detector.detect(img);
      if (faces.length > 0) {
        const largest = faces.reduce((best, f) => {
          const area = f.boundingBox.width * f.boundingBox.height;
          const bestArea = best.boundingBox.width * best.boundingBox.height;
          return area > bestArea ? f : best;
        }, faces[0]);
        const faceAreaRatio =
          (largest.boundingBox.width * largest.boundingBox.height) /
          Math.max(1, img.naturalWidth * img.naturalHeight);
        if (faceAreaRatio >= 0.03) {
          return { faceDetected: true, method: 'native-face-detector' };
        }
        return {
          faceDetected: false,
          method: 'native-face-detector',
          reason: 'Your face is too far away. Please use a clearer close-up photo showing your face.',
        };
      }
      // If native detector returns 0 (e.g. heavy sunglasses or side angle), fall through to inclusive CV check
    } catch {
      // Fall through to canvas CV check
    }
  }

  // 2. Inclusive multi-signal Canvas facial feature & portrait geometry analyzer (Boo Engine Rust/WASM or Native)
  const w = 160;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { faceDetected: false, method: 'canvas-cv', reason: 'Unable to inspect image.' };

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const portraitRes = await booEngine.analyzePortraitFace(data, w, h);
  return {
    faceDetected: portraitRes.face_detected,
    method: portraitRes.method,
    ...(portraitRes.reason ? { reason: portraitRes.reason } : {}),
  };
}

function compressImageToDataUrl(img: HTMLImageElement, maxDim: number, quality = 0.84): string {
  const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const outW = Math.max(1, Math.round(img.naturalWidth * ratio));
  const outH = Math.max(1, Math.round(img.naturalHeight * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to process image.');
  ctx.drawImage(img, 0, 0, outW, outH);
  return canvas.toDataURL('image/jpeg', quality);
}

export async function analyzeAndPrepareImage(
  file: File,
  options: { requireFace: boolean; maxDim?: number }
): Promise<ImageAnalysisResult> {
  if (!file.type.startsWith('image/')) {
    return {
      ok: false,
      audit: { isAiGenerated: false, aiScore: 0, hasCameraExif: false, faceVerified: false, faceMethod: 'none' },
      error: 'Please select a valid image file (JPEG, PNG, or WebP).',
    };
  }

  if (file.size > 15 * 1024 * 1024) {
    return {
      ok: false,
      audit: { isAiGenerated: false, aiScore: 0, hasCameraExif: false, faceVerified: false, faceMethod: 'none' },
      error: 'Image file is too large (max 15 MB).',
    };
  }

  // Step 1: Raw binary AI metadata + Camera EXIF scan (allow upload; flag for "Made with AI" label on posts)
  const { aiTag, hasCameraExif } = await scanBinaryMetadata(file);

  // Step 2: Decode image & run pixel forensics
  const img = await loadImageFromFile(file);
  const { aiScore, signals } = await analyzePixelForensics(img, hasCameraExif);
  const detectedAi = Boolean(aiTag) || aiScore >= 70;
  const aiReason = aiTag || (aiScore >= 70 ? signals.join(', ') || 'synthetic AI generation artifacts' : undefined);

  // Step 3: Face verification (only when explicitly requested)
  let faceVerified = !options.requireFace;
  let faceMethod = 'not-required';
  if (options.requireFace) {
    const faceResult = await verifyHumanFace(img);
    faceVerified = faceResult.faceDetected;
    faceMethod = faceResult.method;
    if (!faceResult.faceDetected) {
      return {
        ok: false,
        audit: {
          isAiGenerated: detectedAi,
          aiScore: aiTag ? 98 : aiScore,
          hasCameraExif,
          faceVerified: false,
          faceMethod,
          reason: faceResult.reason,
        },
        error: faceResult.reason || 'Profile picture must clearly show your face.',
      };
    }
  }

  // Step 4: Compress to crisp JPEG data URL
  const dataUrl = compressImageToDataUrl(img, options.maxDim || 1080, 0.84);
  return {
    ok: true,
    dataUrl,
    audit: {
      isAiGenerated: detectedAi,
      aiScore: aiTag ? 98 : aiScore,
      hasCameraExif,
      faceVerified,
      faceMethod,
      ...(aiReason ? { reason: aiReason } : {}),
    },
  };
}

export function readVideoFileAsDataUrl(file: File, maxBytes = 75 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('video/')) {
      reject(new Error('Please select a valid video file (MP4, WebM, or MOV).'));
      return;
    }
    if (file.size > maxBytes) {
      reject(new Error(`Video must be under ${Math.round(maxBytes / (1024 * 1024))} MB.`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read video file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * SynthID / C2PA Video Authenticity Detector:
 * - Scans MP4/WebM/MOV container head & tail atoms for SynthID, Veo, Sora, Runway, Kling, Pika, Luma, HeyGen, C2PA AI tags.
 * - Allows AI video uploads and flags `audit.isAiGenerated = true` so posts display "Made with AI".
 */
export async function analyzeAndPrepareVideo(
  file: File,
  maxBytes = 75 * 1024 * 1024
): Promise<ImageAnalysisResult> {
  if (!file.type.startsWith('video/')) {
    return {
      ok: false,
      audit: { isAiGenerated: false, aiScore: 0, hasCameraExif: false, faceVerified: false, faceMethod: 'video' },
      error: 'Please select a valid video file (MP4, WebM, or MOV).',
    };
  }
  if (file.size > maxBytes) {
    return {
      ok: false,
      audit: { isAiGenerated: false, aiScore: 0, hasCameraExif: false, faceVerified: false, faceMethod: 'video' },
      error: `Video must be under ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    };
  }

  const bytes = await readHeadTailBytes(file, 'video');
  const scan = await booEngine.scanMediaMetadata(bytes, 'video', file.name || '');
  const aiTag = scan.ai_tag;

  const dataUrl = await readVideoFileAsDataUrl(file, maxBytes);
  return {
    ok: true,
    dataUrl,
    audit: {
      isAiGenerated: Boolean(aiTag),
      aiScore: aiTag ? 98 : 0,
      hasCameraExif: scan.has_camera_exif,
      faceVerified: true,
      faceMethod: 'video-verified',
      ...(aiTag ? { reason: aiTag } : {}),
    },
  };
}

/**
 * SynthID / C2PA Audio & Voice-Note Authenticity Detector:
 * - Scans audio container bytes for SynthID, Lyria, ElevenLabs, Suno, Udio, OpenAI TTS, Play.ht, C2PA AI tags.
 */
export async function analyzeAudioBlob(blob: Blob, filename = ''): Promise<ImageAnalysisResult> {
  const bytes = await readHeadTailBytes(blob, 'audio');
  const scan = await booEngine.scanMediaMetadata(bytes, 'audio', filename);
  const aiTag = scan.ai_tag;

  if (aiTag) {
    return {
      ok: false,
      audit: {
        isAiGenerated: true,
        aiScore: 98,
        hasCameraExif: false,
        faceVerified: false,
        faceMethod: 'blocked-ai-audio',
        reason: aiTag,
      },
      error: `AI-generated audio detected (${aiTag}). Please send an authentic voice note.`,
    };
  }

  return {
    ok: true,
    audit: {
      isAiGenerated: false,
      aiScore: 0,
      hasCameraExif: false,
      faceVerified: true,
      faceMethod: 'audio-verified',
    },
  };
}

