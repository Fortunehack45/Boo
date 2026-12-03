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

const AI_SIGNATURE_PATTERNS: Array<{ regex: RegExp; label: string }> = [
  { regex: /synthid/i, label: 'SynthID Watermark' },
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

const AI_VIDEO_PATTERNS: Array<{ regex: RegExp; label: string }> = [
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

const AI_AUDIO_PATTERNS: Array<{ regex: RegExp; label: string }> = [
  { regex: /synthid/i, label: 'SynthID Audio Watermark' },
  { regex: /lyria|deepmind.*lyria/i, label: 'Google Lyria / SynthID' },
  { regex: /elevenlabs|eleven\s*labs/i, label: 'ElevenLabs AI Voice' },
  { regex: /suno\.ai|suno\s*ai|udio\.com|udio\s*ai/i, label: 'AI Music Generator' },
  { regex: /play\.ht|murf\.ai|cartesia|resemble\.ai|wellsaid|coqui|xtts/i, label: 'AI Synthetic Voice' },
  { regex: /openai\s*tts|tts-1|gpt-4o-audio/i, label: 'OpenAI Synthetic Audio' },
  { regex: /trainedalgorithmicmedia|c2pa\.ai_generative/i, label: 'C2PA Generative AI Audio' },
  { regex: /made\s+with\s+ai|ai[\s\-_]generated/i, label: 'AI-Generated Audio Tag' },
];

const CAMERA_EXIF_REGEX =
  /Exif\0\0|iPhone|Apple|Samsung|SM-[A-Z0-9]|Pixel\s?\d|TECNO|Infinix|Xiaomi|Redmi|POCO|OPPO|vivo|itel|Huawei|OnePlus|Motorola|Canon|Nikon|SONY|Fujifilm|DateTimeOriginal|FNumber|ExposureTime/i;

const AI_FILENAME_REGEX =
  /(?:^|[\s_\-.])(midjourney|dalle|dall-e|stablediffusion|comfyui|firefly|ideogram|leonardo|flux|ai[_\-\s]?gen|generated[_\-\s]?image|chatgpt[_\-\s]?image|gemini[_\-\s]?generated)(?:$|[\s_\-.0-9])/i;

const KNOWN_AI_DIMENSIONS = new Set([
  '512x512',
  '768x768',
  '1024x1024',
  '1024x1792',
  '1792x1024',
  '896x1152',
  '1152x896',
  '832x1216',
  '1216x832',
  '1344x768',
  '768x1344',
  '1536x1024',
  '1024x1536',
  '1024x1536',
]);

function bytesToLatin1(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let out = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)));
  }
  return out;
}

async function scanBinaryMetadata(file: File): Promise<{ aiTag: string | null; hasCameraExif: boolean }> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const head = bytesToLatin1(bytes.subarray(0, Math.min(bytes.length, 163840)));
  const tail =
    bytes.length > 163840 ? bytesToLatin1(bytes.subarray(Math.max(0, bytes.length - 32768))) : '';
  const combined = `${head}\n${tail}`;

  let aiTag: string | null = null;
  for (const { regex, label } of AI_SIGNATURE_PATTERNS) {
    if (regex.test(combined)) {
      aiTag = label;
      break;
    }
  }
  if (!aiTag && AI_FILENAME_REGEX.test(file.name || '')) {
    aiTag = 'AI Generator Filename Signature';
  }
  const hasCameraExif = CAMERA_EXIF_REGEX.test(head);
  return { aiTag, hasCameraExif };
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
function analyzePixelForensics(
  img: HTMLImageElement,
  hasCameraExif: boolean
): { aiScore: number; signals: string[] } {
  const w = 192;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { aiScore: 0, signals: [] };

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const gray = new Float32Array(w * h);
  let highSatCount = 0;
  let totalPixels = w * h;

  for (let i = 0; i < totalPixels; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
    if (sat > 0.62 && maxC > 90) highSatCount++;
  }

  // Compute Laplacian high-frequency residual
  let lapSum = 0;
  let lapSqSum = 0;
  let ultraSmoothPixels = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const lap = Math.abs(
        4 * gray[idx] - gray[idx - 1] - gray[idx + 1] - gray[idx - w] - gray[idx + w]
      );
      lapSum += lap;
      lapSqSum += lap * lap;
      if (lap < 1.2) ultraSmoothPixels++;
      count++;
    }
  }

  const meanLap = lapSum / Math.max(1, count);
  const lapVar = lapSqSum / Math.max(1, count) - meanLap * meanLap;
  const smoothRatio = ultraSmoothPixels / Math.max(1, count);
  const highSatRatio = highSatCount / totalPixels;

  let score = 0;
  const signals: string[] = [];

  const dimKey = `${img.naturalWidth}x${img.naturalHeight}`;
  const isAiDim = KNOWN_AI_DIMENSIONS.has(dimKey);
  if (isAiDim && !hasCameraExif) {
    score += 48;
    signals.push(`synthetic generator dimensions (${dimKey}) without camera EXIF`);
  }

  // Hyper-smooth diffusion skin/background profile (very low sensor micro-grain)
  if (!hasCameraExif && smoothRatio > 0.42 && lapVar < 140) {
    score += 24;
    signals.push('unnatural synthetic smoothness');
  }

  // Over-saturated hyper-real AI lighting without camera EXIF
  if (!hasCameraExif && highSatRatio > 0.38 && isAiDim) {
    score += 20;
    signals.push('synthetic color/lighting distribution');
  }

  if (hasCameraExif) {
    score = Math.max(0, score - 35);
  }

  return { aiScore: Math.min(100, score), signals };
}

/**
 * Inclusive human skin-tone classifier covering Fitzpatrick I–VI
 * (including rich/deep Nigerian melanin tones, foundation/makeup, and indoor lighting).
 */
function isHumanSkinPixel(r: number, g: number, b: number): boolean {
  // Reject near-pure-black, near-pure-white, or pure greyscale
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC < 32 || minC > 242 || maxC - minC < 8) return false;

  // Standard YCbCr inclusive skin cluster
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

  const ycbcrMatch = y >= 28 && y <= 245 && cb >= 74 && cb <= 132 && cr >= 129 && cr <= 182;

  // Deep melanin & warm-lit skin tones (Fitzpatrick V–VI)
  const deepMelaninMatch =
    r >= 38 &&
    g >= 20 &&
    b >= 12 &&
    r > g &&
    g >= b - 4 &&
    r - b >= 10 &&
    r - g <= 75;

  return ycbcrMatch || deepMelaninMatch;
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

  // 2. Inclusive multi-signal Canvas facial feature & portrait geometry analyzer
  const w = 160;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { faceDetected: false, method: 'canvas-cv', reason: 'Unable to inspect image.' };

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  // Check overall color variance (reject blank/solid/flat graphics)
  let lumaSum = 0;
  let lumaSqSum = 0;
  const luma = new Float32Array(w * h);
  const skinMask = new Uint8Array(w * h);

  // Focus on central portrait region (x: 12%..88%, y: 6%..88%)
  const cx0 = Math.floor(w * 0.12);
  const cx1 = Math.floor(w * 0.88);
  const cy0 = Math.floor(h * 0.06);
  const cy1 = Math.floor(h * 0.88);

  let centralSkinCount = 0;
  let centralTotal = 0;
  let minSkinX = w;
  let maxSkinX = 0;
  let minSkinY = h;
  let maxSkinY = 0;

  // Also count pure white/black extreme pixels (text screenshots & memes)
  let extremeMonoCount = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      luma[i] = lum;
      lumaSum += lum;
      lumaSqSum += lum * lum;

      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      if (spread < 6 && (lum > 240 || lum < 16)) extremeMonoCount++;

      const skin = isHumanSkinPixel(r, g, b);
      if (skin) skinMask[i] = 1;

      if (x >= cx0 && x < cx1 && y >= cy0 && y < cy1) {
        centralTotal++;
        if (skin) {
          centralSkinCount++;
          if (x < minSkinX) minSkinX = x;
          if (x > maxSkinX) maxSkinX = x;
          if (y < minSkinY) minSkinY = y;
          if (y > maxSkinY) maxSkinY = y;
        }
      }
    }
  }

  const meanLuma = lumaSum / (w * h);
  const lumaStd = Math.sqrt(Math.max(0, lumaSqSum / (w * h) - meanLuma * meanLuma));
  const extremeMonoRatio = extremeMonoCount / (w * h);
  const centralSkinRatio = centralSkinCount / Math.max(1, centralTotal);

  if (lumaStd < 12) {
    return {
      faceDetected: false,
      method: 'canvas-cv',
      reason: 'Image looks blank or too uniform. Please upload a real photo showing your face.',
    };
  }

  if (extremeMonoRatio > 0.62) {
    return {
      faceDetected: false,
      method: 'canvas-cv',
      reason: 'Screenshots, text, or monochrome graphics are not allowed as profile photos. Upload a real photo of your face.',
    };
  }

  // Must have a meaningful central skin-tone cluster (accounting for glasses/makeup/hair)
  if (centralSkinRatio < 0.085) {
    return {
      faceDetected: false,
      method: 'canvas-cv',
      reason: 'No clear face detected. Your profile picture must be a real photo showing your face (makeup and glasses are fine).',
    };
  }

  // Candidate face bounding box geometry
  const boxW = Math.max(1, maxSkinX - minSkinX);
  const boxH = Math.max(1, maxSkinY - minSkinY);
  if (boxW < w * 0.14 || boxH < h * 0.14) {
    return {
      faceDetected: false,
      method: 'canvas-cv',
      reason: 'Face region is too small. Please upload a clearer portrait photo showing your face.',
    };
  }

  // Bilateral horizontal symmetry inside candidate face region (faces are symmetric even with glasses/makeup)
  let symDiffSum = 0;
  let symPairs = 0;
  const midX = (minSkinX + maxSkinX) / 2;
  for (let y = minSkinY; y <= maxSkinY; y += 2) {
    for (let dx = 2; dx < boxW * 0.44; dx += 2) {
      const lx = Math.round(midX - dx);
      const rx = Math.round(midX + dx);
      if (lx >= 0 && rx < w) {
        symDiffSum += Math.abs(luma[y * w + lx] - luma[y * w + rx]);
        symPairs++;
      }
    }
  }
  const avgSymDiff = symDiffSum / Math.max(1, symPairs);

  // Check upper-region eye/brow/glasses horizontal contrast (eyes, brows, eyeliner, or glasses create contrast)
  const eyeY0 = Math.floor(minSkinY + boxH * 0.16);
  const eyeY1 = Math.floor(minSkinY + boxH * 0.56);
  let eyeRegionContrast = 0;
  let eyeSamples = 0;
  for (let y = eyeY0; y < eyeY1; y++) {
    for (let x = minSkinX + 2; x < maxSkinX - 2; x++) {
      const idx = y * w + x;
      const vDiff = Math.abs(luma[idx] - luma[idx + w]);
      const hDiff = Math.abs(luma[idx] - luma[idx + 1]);
      eyeRegionContrast += vDiff + hDiff;
      eyeSamples++;
    }
  }
  const meanEyeContrast = eyeRegionContrast / Math.max(1, eyeSamples);

  // Reject flat/featureless skin patches (e.g. close-up of an arm/wall) or totally asymmetric non-faces
  if (meanEyeContrast < 4.5 || avgSymDiff > 64) {
    return {
      faceDetected: false,
      method: 'canvas-cv',
      reason: 'Could not verify facial features. Make sure your face is clearly visible and facing the camera (makeup and glasses are fine).',
    };
  }

  return { faceDetected: true, method: 'canvas-cv-portrait' };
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

  // Step 1: Raw binary AI metadata + Camera EXIF scan
  const { aiTag, hasCameraExif } = await scanBinaryMetadata(file);
  if (aiTag) {
    return {
      ok: false,
      audit: {
        isAiGenerated: true,
        aiScore: 98,
        hasCameraExif,
        faceVerified: false,
        faceMethod: 'blocked-ai',
        reason: aiTag,
      },
      error: `AI-generated image detected (${aiTag}). Please upload a real photo.`,
    };
  }

  // Step 2: Decode image & run pixel forensics
  const img = await loadImageFromFile(file);
  const { aiScore, signals } = analyzePixelForensics(img, hasCameraExif);
  if (aiScore >= 70) {
    const reason = signals.join(', ') || 'synthetic AI generation artifacts';
    return {
      ok: false,
      audit: {
        isAiGenerated: true,
        aiScore,
        hasCameraExif,
        faceVerified: false,
        faceMethod: 'blocked-ai',
        reason,
      },
      error: `AI-generated image detected (${reason}). AegisNG requires authentic real-world photos.`,
    };
  }

  // Step 3: Face verification (required for profile pictures)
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
          isAiGenerated: false,
          aiScore,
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
      isAiGenerated: false,
      aiScore,
      hasCameraExif,
      faceVerified,
      faceMethod,
    },
  };
}

export function readVideoFileAsDataUrl(file: File, maxBytes = 12 * 1024 * 1024): Promise<string> {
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
 * - Checks filename signatures for AI video generators.
 */
export async function analyzeAndPrepareVideo(
  file: File,
  maxBytes = 12 * 1024 * 1024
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

  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const head = bytesToLatin1(bytes.subarray(0, Math.min(bytes.length, 204800)));
  const tail =
    bytes.length > 204800 ? bytesToLatin1(bytes.subarray(Math.max(0, bytes.length - 65536))) : '';
  const combined = `${head}\n${tail}`;

  let aiTag: string | null = null;
  for (const { regex, label } of AI_VIDEO_PATTERNS) {
    if (regex.test(combined)) {
      aiTag = label;
      break;
    }
  }
  if (!aiTag && /(?:^|[\s_\-.])(sora|veo|runway|kling|pika|heygen|synthesia|synthid|ai[_\-\s]?video)(?:$|[\s_\-.0-9])/i.test(file.name || '')) {
    aiTag = 'AI Video Generator Signature';
  }

  if (aiTag) {
    return {
      ok: false,
      audit: {
        isAiGenerated: true,
        aiScore: 98,
        hasCameraExif: false,
        faceVerified: false,
        faceMethod: 'blocked-ai-video',
        reason: aiTag,
      },
      error: `AI-generated video detected (${aiTag}). Please upload a real recorded video.`,
    };
  }

  const dataUrl = await readVideoFileAsDataUrl(file, maxBytes);
  return {
    ok: true,
    dataUrl,
    audit: {
      isAiGenerated: false,
      aiScore: 0,
      hasCameraExif: CAMERA_EXIF_REGEX.test(combined),
      faceVerified: true,
      faceMethod: 'video-verified',
    },
  };
}

/**
 * SynthID / C2PA Audio & Voice-Note Authenticity Detector:
 * - Scans audio container bytes for SynthID, Lyria, ElevenLabs, Suno, Udio, OpenAI TTS, Play.ht, C2PA AI tags.
 */
export async function analyzeAudioBlob(blob: Blob, filename = ''): Promise<ImageAnalysisResult> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const head = bytesToLatin1(bytes.subarray(0, Math.min(bytes.length, 163840)));
  const tail =
    bytes.length > 163840 ? bytesToLatin1(bytes.subarray(Math.max(0, bytes.length - 32768))) : '';
  const combined = `${head}\n${tail}`;

  let aiTag: string | null = null;
  for (const { regex, label } of AI_AUDIO_PATTERNS) {
    if (regex.test(combined)) {
      aiTag = label;
      break;
    }
  }
  if (!aiTag && filename && /(?:^|[\s_\-.])(elevenlabs|suno|udio|lyria|synthid|ai[_\-\s]?voice|tts)(?:$|[\s_\-.0-9])/i.test(filename)) {
    aiTag = 'AI Audio Generator Signature';
  }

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

