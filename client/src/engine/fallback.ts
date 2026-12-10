import type {
  CacheEntryMeta,
  CacheEvictionPlan,
  CommentNodeInput,
  FeedRankInput,
  FeedRankOptions,
  IdSetDiff,
  MediaKind,
  MediaMetadataScan,
  OrderedCommentNode,
  PixelForensicsResult,
  PortraitFaceResult,
  PostToken,
  SearchMatch,
} from './types';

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

const AI_IMAGE_FILENAME_REGEX =
  /(?:^|[\s_\-.])(midjourney|dalle|dall-e|stablediffusion|comfyui|firefly|ideogram|leonardo|flux|ai[_\-\s]?gen|generated[_\-\s]?image|chatgpt[_\-\s]?image|gemini[_\-\s]?generated)(?:$|[\s_\-.0-9])/i;
const AI_VIDEO_FILENAME_REGEX =
  /(?:^|[\s_\-.])(sora|veo|runway|kling|pika|heygen|synthesia|synthid|ai[_\-\s]?video)(?:$|[\s_\-.0-9])/i;
const AI_AUDIO_FILENAME_REGEX =
  /(?:^|[\s_\-.])(elevenlabs|suno|udio|lyria|synthid|ai[_\-\s]?voice|tts)(?:$|[\s_\-.0-9])/i;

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
]);

function bytesToLatin1(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let out = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)));
  }
  return out;
}

export function scanMediaMetadataFallback(
  bytes: Uint8Array,
  kind: MediaKind,
  filename: string
): MediaMetadataScan {
  const headCap = kind === 'video' ? 204_800 : 163_840;
  const tailCap = kind === 'video' ? 65_536 : 32_768;
  const head = bytesToLatin1(bytes.subarray(0, Math.min(bytes.length, headCap)));
  const tail =
    bytes.length > headCap ? bytesToLatin1(bytes.subarray(Math.max(0, bytes.length - tailCap))) : '';
  const combined = tail ? `${head}\n${tail}` : head;

  const patterns =
    kind === 'video'
      ? AI_VIDEO_PATTERNS
      : kind === 'audio'
        ? AI_AUDIO_PATTERNS
        : AI_SIGNATURE_PATTERNS;

  let aiTag: string | null = null;
  for (const { regex, label } of patterns) {
    if (regex.test(combined)) {
      aiTag = label;
      break;
    }
  }
  if (!aiTag && filename) {
    if (kind === 'image' && AI_IMAGE_FILENAME_REGEX.test(filename)) {
      aiTag = 'AI Generator Filename Signature';
    } else if (kind === 'video' && AI_VIDEO_FILENAME_REGEX.test(filename)) {
      aiTag = 'AI Video Generator Signature';
    } else if (kind === 'audio' && AI_AUDIO_FILENAME_REGEX.test(filename)) {
      aiTag = 'AI Audio Generator Signature';
    }
  }

  const hasCameraExif =
    kind === 'video' ? CAMERA_EXIF_REGEX.test(combined) : CAMERA_EXIF_REGEX.test(head);
  return { ai_tag: aiTag, has_camera_exif: hasCameraExif };
}

export function analyzePixelForensicsFallback(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  naturalWidth: number,
  naturalHeight: number,
  hasCameraExif: boolean
): PixelForensicsResult {
  const totalPixels = w * h;
  const gray = new Float32Array(totalPixels);
  let highSatCount = 0;

  for (let i = 0; i < totalPixels; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
    if (sat > 0.62 && maxC > 90) highSatCount++;
  }

  let lapSum = 0;
  let lapSqSum = 0;
  let ultraSmoothPixels = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const lap = Math.abs(4 * gray[idx] - gray[idx - 1] - gray[idx + 1] - gray[idx - w] - gray[idx + w]);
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

  const dimKey = `${naturalWidth}x${naturalHeight}`;
  const isAiDim = KNOWN_AI_DIMENSIONS.has(dimKey);
  if (isAiDim && !hasCameraExif) {
    score += 48;
    signals.push(`synthetic generator dimensions (${dimKey}) without camera EXIF`);
  }
  if (!hasCameraExif && smoothRatio > 0.42 && lapVar < 140) {
    score += 24;
    signals.push('unnatural synthetic smoothness');
  }
  if (!hasCameraExif && highSatRatio > 0.38 && isAiDim) {
    score += 20;
    signals.push('synthetic color/lighting distribution');
  }
  if (hasCameraExif) {
    score = Math.max(0, score - 35);
  }

  return { ai_score: Math.min(100, score), signals };
}

function isHumanSkinPixel(r: number, g: number, b: number): boolean {
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC < 32 || minC > 242 || maxC - minC < 8) return false;

  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  const ycbcrMatch = y >= 28 && y <= 245 && cb >= 74 && cb <= 132 && cr >= 129 && cr <= 182;

  const deepMelaninMatch =
    r >= 38 && g >= 20 && b >= 12 && r > g && g >= b - 4 && r - b >= 10 && r - g <= 75;
  return ycbcrMatch || deepMelaninMatch;
}

export function analyzePortraitFaceFallback(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number
): PortraitFaceResult {
  let lumaSum = 0;
  let lumaSqSum = 0;
  const luma = new Float32Array(w * h);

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
  let extremeMonoCount = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const r = rgba[i * 4];
      const g = rgba[i * 4 + 1];
      const b = rgba[i * 4 + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      luma[i] = lum;
      lumaSum += lum;
      lumaSqSum += lum * lum;

      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      if (spread < 6 && (lum > 240 || lum < 16)) extremeMonoCount++;

      const skin = isHumanSkinPixel(r, g, b);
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
      face_detected: false,
      method: 'canvas-cv',
      reason: 'Image looks blank or too uniform. Please upload a real photo showing your face.',
    };
  }
  if (extremeMonoRatio > 0.62) {
    return {
      face_detected: false,
      method: 'canvas-cv',
      reason:
        'Screenshots, text, or monochrome graphics are not allowed as profile photos. Upload a real photo of your face.',
    };
  }
  if (centralSkinRatio < 0.085) {
    return {
      face_detected: false,
      method: 'canvas-cv',
      reason:
        'No clear face detected. Your profile picture must be a real photo showing your face (makeup and glasses are fine).',
    };
  }

  const boxW = Math.max(1, maxSkinX - minSkinX);
  const boxH = Math.max(1, maxSkinY - minSkinY);
  if (boxW < w * 0.14 || boxH < h * 0.14) {
    return {
      face_detected: false,
      method: 'canvas-cv',
      reason: 'Face region is too small. Please upload a clearer portrait photo showing your face.',
    };
  }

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

  if (meanEyeContrast < 4.5 || avgSymDiff > 64) {
    return {
      face_detected: false,
      method: 'canvas-cv',
      reason:
        'Could not verify facial features. Make sure your face is clearly visible and facing the camera (makeup and glasses are fine).',
    };
  }
  return { face_detected: true, method: 'canvas-cv-portrait', reason: null };
}

export function resizeRgbaFallback(
  rgba: Uint8Array | Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8Array {
  if (srcW === dstW && srcH === dstH) {
    return new Uint8Array(rgba);
  }
  const out = new Uint8Array(dstW * dstH * 4);
  const xScale = dstW > 1 ? (srcW - 1) / (dstW - 1) : 0;
  const yScale = dstH > 1 ? (srcH - 1) / (dstH - 1) : 0;

  for (let dy = 0; dy < dstH; dy++) {
    const syF = dy * yScale;
    const y0 = Math.min(srcH - 1, Math.floor(syF));
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = syF - y0;
    const wyInv = 1 - wy;

    for (let dx = 0; dx < dstW; dx++) {
      const sxF = dx * xScale;
      const x0 = Math.min(srcW - 1, Math.floor(sxF));
      const x1 = Math.min(srcW - 1, x0 + 1);
      const wx = sxF - x0;
      const wxInv = 1 - wx;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const outIdx = (dy * dstW + dx) * 4;

      for (let c = 0; c < 4; c++) {
        const top = rgba[i00 + c] * wxInv + rgba[i10 + c] * wx;
        const bot = rgba[i01 + c] * wxInv + rgba[i11 + c] * wx;
        out[outIdx + c] = Math.max(0, Math.min(255, Math.round(top * wyInv + bot * wy)));
      }
    }
  }
  return out;
}

export function rankFeedFallback(
  items: FeedRankInput[],
  options: FeedRankOptions = {}
): number[] {
  const mode = options.mode || 'trending';
  const dedupe = Boolean(options.dedupe);
  const verifiedOnly = Boolean(options.verified_only);
  const excludeSubscribersOnly = Boolean(options.exclude_subscribers_only);
  const limit = options.limit || 0;

  const seen = dedupe ? new Set<string>() : null;
  const scored: Array<{ idx: number; score: number; ts: number }> = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (verifiedOnly && !item.author_verified) continue;
    if (excludeSubscribersOnly && item.subscribers_only) continue;
    if (seen) {
      const canonical = item.original_post_id || item.id;
      if (seen.has(canonical)) continue;
      seen.add(canonical);
    }
    const views = item.views_count || 0;
    const likes = item.likes_count || 0;
    const reposts = item.reposts_count || 0;
    const comments = item.comments_count || 0;
    const score =
      mode === 'recent'
        ? item.created_at_ms
        : mode === 'engagement'
          ? views + likes * 3 + reposts * 4 + comments * 2
          : views + likes * 3;
    scored.push({ idx: i, score, ts: item.created_at_ms || 0 });
  }

  scored.sort((a, b) => b.score - a.score || b.ts - a.ts || a.idx - b.idx);
  if (limit > 0 && scored.length > limit) scored.length = limit;
  return scored.map((s) => s.idx);
}

export function orderCommentTreeFallback(nodes: CommentNodeInput[]): OrderedCommentNode[] {
  const idToIdx = new Map<string, number>();
  for (let i = 0; i < nodes.length; i++) {
    if (!idToIdx.has(nodes[i].id)) idToIdx.set(nodes[i].id, i);
  }
  const children: number[][] = Array.from({ length: nodes.length }, () => []);
  const roots: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const pid = nodes[i].parent_comment_id;
    const pIdx = pid ? idToIdx.get(pid) : undefined;
    if (pIdx !== undefined && pIdx !== i) {
      children[pIdx].push(i);
    } else {
      roots.push(i);
    }
  }
  const result: OrderedCommentNode[] = [];
  const visited = new Uint8Array(nodes.length);
  const stack: Array<{ idx: number; depth: number }> = [];
  for (let i = roots.length - 1; i >= 0; i--) {
    stack.push({ idx: roots[i], depth: 0 });
  }
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (visited[cur.idx]) continue;
    visited[cur.idx] = 1;
    result.push({ index: cur.idx, depth: cur.depth });
    const kids = children[cur.idx];
    for (let j = kids.length - 1; j >= 0; j--) {
      if (!visited[kids[j]]) stack.push({ idx: kids[j], depth: cur.depth + 1 });
    }
  }
  for (let i = 0; i < nodes.length; i++) {
    if (!visited[i]) result.push({ index: i, depth: 0 });
  }
  return result;
}

export function searchDocumentsFallback(
  query: string,
  documents: string[],
  limit = 0
): SearchMatch[] {
  const norm = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!norm) {
    const cap = limit === 0 ? documents.length : Math.min(limit, documents.length);
    const all: SearchMatch[] = [];
    for (let i = 0; i < cap; i++) all.push({ index: i, score: 1 });
    return all;
  }
  const terms = norm.split(' ').filter(Boolean);
  const hits: SearchMatch[] = [];
  for (let i = 0; i < documents.length; i++) {
    const doc = documents[i].toLowerCase();
    let score = 0;
    if (doc === norm) score += 200;
    else if (doc.startsWith(norm)) score += 120;
    else if (doc.includes(norm)) score += 60;

    let allMatch = true;
    for (const t of terms) {
      const pos = doc.indexOf(t);
      if (pos === -1) {
        allMatch = false;
        break;
      }
      if (pos === 0) score += 40;
      else {
        const prev = doc[pos - 1];
        score += ' _-./@#:'.includes(prev) ? 25 : 10;
      }
    }
    if (allMatch) hits.push({ index: i, score });
  }
  hits.sort((a, b) => b.score - a.score || a.index - b.index);
  if (limit > 0 && hits.length > limit) hits.length = limit;
  return hits;
}

const TOKEN_REGEX =
  /(https?:\/\/[^\s<>"{}|\\^`[\]]+|@[a-zA-Z0-9_]{3,24}|#[a-zA-Z0-9_]{2,32}|\$[a-zA-Z]{1,10}\b|:[a-zA-Z0-9_]{2,24}:)/g;

export function tokenizePostTextFallback(text: string): PostToken[] {
  if (!text) return [];
  const parts = text.split(TOKEN_REGEX);
  const out: PostToken[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (/^https?:\/\//i.test(part)) {
      const clean = part.replace(/[),.!?;:'"]+$/, '');
      out.push({ kind: 'url', raw: part, value: clean, trailing: part.slice(clean.length) });
    } else if (part.startsWith('@') && part.length >= 4 && /^@[a-zA-Z0-9_]{3,24}$/.test(part)) {
      out.push({ kind: 'mention', raw: part, value: part.slice(1).toLowerCase(), trailing: '' });
    } else if (part.startsWith('#') && part.length >= 3 && /^#[a-zA-Z0-9_]{2,32}$/.test(part)) {
      out.push({ kind: 'hashtag', raw: part, value: part.slice(1).toLowerCase(), trailing: '' });
    } else if (part.startsWith('$') && /^\$[a-zA-Z]{1,10}$/.test(part)) {
      out.push({ kind: 'cashtag', raw: part, value: part.slice(1).toUpperCase(), trailing: '' });
    } else if (/^:[a-zA-Z0-9_]{2,24}:$/.test(part)) {
      out.push({ kind: 'custom_emoji', raw: part, value: part.slice(1, -1).toLowerCase(), trailing: '' });
    } else {
      const prev = out[out.length - 1];
      if (prev && prev.kind === 'text') {
        prev.raw += part;
        prev.value += part;
      } else {
        out.push({ kind: 'text', raw: part, value: part, trailing: '' });
      }
    }
  }
  return out;
}

export function planCacheEvictionFallback(
  entries: CacheEntryMeta[],
  maxTotalBytes: number,
  maxEntries: number,
  nowMs = Date.now()
): CacheEvictionPlan {
  const evictKeys: string[] = [];
  const survivors: CacheEntryMeta[] = [];

  for (const e of entries) {
    const ttl = e.ttl_ms || 0;
    if (ttl > 0 && nowMs - e.timestamp_ms > ttl) {
      evictKeys.push(e.key);
    } else {
      survivors.push(e);
    }
  }
  survivors.sort((a, b) => a.timestamp_ms - b.timestamp_ms || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  let totalBytes = survivors.reduce((acc, s) => acc + s.byte_size, 0);
  let start = 0;
  while (start < survivors.length) {
    const countOk = maxEntries === 0 || survivors.length - start <= maxEntries;
    const bytesOk = maxTotalBytes === 0 || totalBytes <= maxTotalBytes;
    if (countOk && bytesOk) break;
    totalBytes = Math.max(0, totalBytes - survivors[start].byte_size);
    evictKeys.push(survivors[start].key);
    start++;
  }
  return {
    evict_keys: evictKeys,
    kept_count: survivors.length - start,
    projected_bytes: totalBytes,
  };
}

export function diffIdSetsFallback(prev: string[], next: string[]): IdSetDiff {
  const prevSet = new Set(prev);
  const nextSet = new Set(next);
  const added_indices: number[] = [];
  let unchanged_count = 0;
  for (let i = 0; i < next.length; i++) {
    if (prevSet.has(next[i])) unchanged_count++;
    else added_indices.push(i);
  }
  const removed_indices: number[] = [];
  for (let i = 0; i < prev.length; i++) {
    if (!nextSet.has(prev[i])) removed_indices.push(i);
  }
  return { added_indices, removed_indices, unchanged_count };
}

export function serializeCsvFallback(headers: string[], rows: string[][]): string {
  if (!headers.length) return '';
  const escapeCell = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(escapeCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((_, idx) => escapeCell(row[idx] ?? '')).join(','));
  }
  return lines.join('\n');
}
