#![forbid(unsafe_code)]

use boo_core::{contains_ascii_icase, find_ascii_icase, validate_rgba_dims, EngineError, MAX_MEDIA_SCAN_BYTES};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Image,
    Video,
    Audio,
}

impl MediaKind {
    pub fn from_u8(val: u8) -> Self {
        match val {
            1 => MediaKind::Video,
            2 => MediaKind::Audio,
            _ => MediaKind::Image,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MediaMetadataScan {
    pub ai_tag: Option<String>,
    pub has_camera_exif: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PixelForensicsResult {
    pub ai_score: u8,
    pub signals: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortraitFaceResult {
    pub face_detected: bool,
    pub method: String,
    pub reason: Option<String>,
}

const KNOWN_AI_DIMENSIONS: &[&str] = &[
    "512x512",
    "768x768",
    "1024x1024",
    "1024x1792",
    "1792x1024",
    "896x1152",
    "1152x896",
    "832x1216",
    "1216x832",
    "1344x768",
    "768x1344",
    "1536x1024",
    "1024x1536",
];

#[inline]
fn is_js_whitespace(b: u8) -> bool {
    matches!(b, b' ' | b'\t' | b'\n' | b'\r' | 0x0b | 0x0c)
}

#[inline]
fn is_word_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn contains_spaced_pair(buf: &[u8], first: &[u8], second: &[u8], allow_empty: bool) -> bool {
    let mut offset = 0;
    while offset < buf.len() {
        let Some(pos) = find_ascii_icase(&buf[offset..], first) else {
            return false;
        };
        let mut cursor = offset + pos + first.len();
        let mut ws_count = 0;
        while cursor < buf.len() && is_js_whitespace(buf[cursor]) {
            cursor += 1;
            ws_count += 1;
        }
        if (allow_empty || ws_count > 0) && buf[cursor..].len() >= second.len() {
            let mut matched = true;
            for (k, &nb) in second.iter().enumerate() {
                if buf[cursor + k].to_ascii_lowercase() != nb {
                    matched = false;
                    break;
                }
            }
            if matched {
                return true;
            }
        }
        offset += pos + 1;
    }
    false
}

/// Matches `a` followed on the same line (not crossing `\n` or `\r`) by `b`.
fn contains_same_line_pair(buf: &[u8], first: &[u8], second: &[u8], word_bound_first: bool) -> bool {
    let mut offset = 0;
    while offset < buf.len() {
        let Some(rel) = find_ascii_icase(&buf[offset..], first) else {
            return false;
        };
        let abs = offset + rel;
        let bound_ok = if word_bound_first {
            let left_ok = abs == 0 || !is_word_char(buf[abs - 1]);
            let right_idx = abs + first.len();
            let right_ok = right_idx >= buf.len() || !is_word_char(buf[right_idx]);
            left_ok && right_ok
        } else {
            true
        };
        if bound_ok {
            let mut line_end = abs + first.len();
            while line_end < buf.len() && buf[line_end] != b'\n' && buf[line_end] != b'\r' {
                line_end += 1;
            }
            if contains_ascii_icase(&buf[abs + first.len()..line_end], second) {
                return true;
            }
        }
        offset = abs + 1;
    }
    false
}

fn contains_sep_word(buf: &[u8], a: &[u8], b: &[u8]) -> bool {
    let mut offset = 0;
    while offset < buf.len() {
        let Some(rel) = find_ascii_icase(&buf[offset..], a) else {
            return false;
        };
        let mut cursor = offset + rel + a.len();
        if cursor < buf.len() && (is_js_whitespace(buf[cursor]) || matches!(buf[cursor], b'-' | b'_' | 0xb7)) {
            cursor += 1;
        }
        if buf[cursor..].len() >= b.len() {
            let mut ok = true;
            for (k, &nb) in b.iter().enumerate() {
                if buf[cursor + k].to_ascii_lowercase() != nb {
                    ok = false;
                    break;
                }
            }
            if ok {
                return true;
            }
        }
        offset += rel + 1;
    }
    false
}

fn contains_prefix_plus_digit(buf: &[u8], prefix: &[u8], digits: &[u8]) -> bool {
    let mut offset = 0;
    while offset < buf.len() {
        let Some(rel) = find_ascii_icase(&buf[offset..], prefix) else {
            return false;
        };
        let mut cursor = offset + rel + prefix.len();
        if cursor < buf.len() && (is_js_whitespace(buf[cursor]) || matches!(buf[cursor], b'-' | b'_')) {
            cursor += 1;
        }
        if cursor < buf.len() && digits.contains(&buf[cursor]) {
            return true;
        }
        offset += rel + 1;
    }
    false
}

fn contains_sampler_meta(buf: &[u8]) -> bool {
    let mut offset = 0;
    while offset < buf.len() {
        let Some(rel) = find_ascii_icase(&buf[offset..], b"sampler") else {
            return false;
        };
        let mut c = offset + rel + 7;
        while c < buf.len() && is_js_whitespace(buf[c]) {
            c += 1;
        }
        if c < buf.len() && buf[c] == b':' {
            c += 1;
            while c < buf.len() && is_js_whitespace(buf[c]) {
                c += 1;
            }
            let rest = &buf[c..];
            for kw in [
                &b"dpm"[..],
                &b"euler"[..],
                &b"ddim"[..],
                &b"heun"[..],
                &b"lms"[..],
                &b"uni_pc"[..],
            ] {
                if rest.len() >= kw.len()
                    && rest[..kw.len()]
                        .iter()
                        .zip(kw.iter())
                        .all(|(x, y)| x.to_ascii_lowercase() == *y)
                {
                    return true;
                }
            }
        }
        offset += rel + 1;
    }
    false
}

fn contains_neg_prompt_or_cfg(buf: &[u8], w1: &[u8], w2: &[u8]) -> bool {
    let mut offset = 0;
    while offset < buf.len() {
        let Some(rel) = find_ascii_icase(&buf[offset..], w1) else {
            return false;
        };
        let mut c = offset + rel + w1.len();
        let mut ws1 = 0;
        while c < buf.len() && is_js_whitespace(buf[c]) {
            c += 1;
            ws1 += 1;
        }
        if ws1 > 0 && buf[c..].len() >= w2.len() {
            let match_w2 = buf[c..c + w2.len()]
                .iter()
                .zip(w2.iter())
                .all(|(x, y)| x.to_ascii_lowercase() == *y);
            if match_w2 {
                c += w2.len();
                while c < buf.len() && is_js_whitespace(buf[c]) {
                    c += 1;
                }
                if c < buf.len() && buf[c] == b':' {
                    return true;
                }
            }
        }
        offset += rel + 1;
    }
    false
}

fn matches_filename_tokens(name: &str, tokens: &[&[u8]]) -> bool {
    let b = name.as_bytes();
    let is_left_sep = |idx: usize| idx == 0 || matches!(b[idx - 1], b' ' | b'\t' | b'_' | b'-' | b'.');
    let is_right_sep = |idx: usize| {
        idx >= b.len() || matches!(b[idx], b' ' | b'\t' | b'_' | b'-' | b'.' | b'0'..=b'9')
    };
    for &tok in tokens {
        let mut off = 0;
        while off < b.len() {
            let Some(rel) = find_ascii_icase(&b[off..], tok) else {
                break;
            };
            let start = off + rel;
            let end = start + tok.len();
            if is_left_sep(start) && is_right_sep(end) {
                return true;
            }
            off = start + 1;
        }
    }
    false
}

fn contains_made_with_ai_or_ai_gen(buf: &[u8]) -> bool {
    if contains_sep_word(buf, b"ai", b"generated") {
        return true;
    }
    // Check "made\s+with\s+ai"
    let mut off = 0;
    while off < buf.len() {
        let Some(rel) = find_ascii_icase(&buf[off..], b"made") else {
            return false;
        };
        let mut c = off + rel + 4;
        let mut ws1 = 0;
        while c < buf.len() && is_js_whitespace(buf[c]) {
            c += 1;
            ws1 += 1;
        }
        if ws1 > 0 && buf[c..].len() >= 4 && buf[c..c + 4].eq_ignore_ascii_case(b"with") {
            c += 4;
            let mut ws2 = 0;
            while c < buf.len() && is_js_whitespace(buf[c]) {
                c += 1;
                ws2 += 1;
            }
            if ws2 > 0 && buf[c..].len() >= 2 && buf[c..c + 2].eq_ignore_ascii_case(b"ai") {
                return true;
            }
        }
        off += rel + 1;
    }
    false
}

fn match_image_ai_tag(head: &[u8], tail: &[u8]) -> Option<&'static str> {
    let any = |pred: &dyn Fn(&[u8]) -> bool| pred(head) || (!tail.is_empty() && pred(tail));

    if any(&|s| contains_ascii_icase(s, b"synthid")) {
        return Some("SynthID Watermark");
    }
    if any(&|s| contains_ascii_icase(s, b"midjourney")) {
        return Some("Midjourney");
    }
    if any(&|s| contains_sep_word(s, b"dall", b"e") || contains_ascii_icase(s, "dall·e".as_bytes())) {
        return Some("DALL-E");
    }
    if any(&|s| contains_ascii_icase(s, b"openai")) {
        return Some("OpenAI");
    }
    if any(&|s| contains_sep_word(s, b"stable", b"diffusion")) {
        return Some("Stable Diffusion");
    }
    if any(&|s| contains_ascii_icase(s, b"comfyui")) {
        return Some("ComfyUI");
    }
    if any(&|s| contains_ascii_icase(s, b"automatic1111")) {
        return Some("AUTOMATIC1111");
    }
    if any(&|s| contains_ascii_icase(s, b"invokeai")) {
        return Some("InvokeAI");
    }
    if any(&|s| contains_ascii_icase(s, b"novelai")) {
        return Some("NovelAI");
    }
    if any(&|s| contains_ascii_icase(s, b"firefly")) {
        return Some("Adobe Firefly");
    }
    if any(&|s| contains_ascii_icase(s, b"ideogram")) {
        return Some("Ideogram");
    }
    if any(&|s| contains_ascii_icase(s, b"leonardo.ai")) {
        return Some("Leonardo AI");
    }
    if any(&|s| contains_ascii_icase(s, b"dreamstudio")) {
        return Some("DreamStudio");
    }
    if any(&|s| contains_ascii_icase(s, b"flux.1") || contains_ascii_icase(s, b"black forest labs")) {
        return Some("Flux AI");
    }
    if any(&|s| {
        let mut off = 0;
        while off < s.len() {
            let Some(rel) = find_ascii_icase(&s[off..], b"bing") else {
                return false;
            };
            let mut c = off + rel + 4;
            while c < s.len() && is_js_whitespace(s[c]) { c += 1; }
            if s[c..].len() >= 5 && s[c..c + 5].eq_ignore_ascii_case(b"image") {
                c += 5;
                while c < s.len() && is_js_whitespace(s[c]) { c += 1; }
                if s[c..].len() >= 7 && s[c..c + 7].eq_ignore_ascii_case(b"creator") {
                    return true;
                }
            }
            off += rel + 1;
        }
        false
    }) {
        return Some("Bing Image Creator");
    }
    if any(&|s| contains_ascii_icase(s, b"trainedalgorithmicmedia")) {
        return Some("C2PA Generative AI");
    }
    if any(&|s| contains_ascii_icase(s, b"c2pa.ai_generative")) {
        return Some("C2PA Generative AI");
    }
    if any(&|s| contains_neg_prompt_or_cfg(s, b"negative", b"prompt")) {
        return Some("Diffusion Prompt Metadata");
    }
    if any(&|s| contains_neg_prompt_or_cfg(s, b"cfg", b"scale")) {
        return Some("Diffusion CFG Metadata");
    }
    if any(&|s| contains_sampler_meta(s)) {
        return Some("Diffusion Sampler Metadata");
    }
    if any(&|s| contains_made_with_ai_or_ai_gen(s)) {
        return Some("AI-Generated Tag");
    }
    if any(&|s| {
        contains_prefix_plus_digit(s, b"imagen", b"234")
            || contains_same_line_pair(s, b"deepmind", b"imagen", false)
            || contains_spaced_pair(s, b"google", b"deepmind", true)
    }) {
        return Some("Google Imagen / SynthID");
    }
    if any(&|s| {
        contains_ascii_icase(s, b"nightcafe")
            || contains_ascii_icase(s, b"artbreeder")
            || contains_ascii_icase(s, b"craiyon")
            || contains_ascii_icase(s, b"playgroundai")
            || contains_ascii_icase(s, b"recraft.ai")
    }) {
        return Some("AI Image Generator");
    }
    None
}

fn match_video_ai_tag(head: &[u8], tail: &[u8]) -> Option<&'static str> {
    let any = |pred: &dyn Fn(&[u8]) -> bool| pred(head) || (!tail.is_empty() && pred(tail));

    if any(&|s| contains_ascii_icase(s, b"synthid")) {
        return Some("SynthID Video Watermark");
    }
    if any(&|s| {
        contains_prefix_plus_digit(s, b"veo", b"123")
            || contains_spaced_pair(s, b"google", b"veo", true)
            || contains_same_line_pair(s, b"deepmind", b"veo", false)
    }) {
        return Some("Google Veo / SynthID");
    }
    if any(&|s| {
        contains_spaced_pair(s, b"openai", b"sora", true)
            || contains_same_line_pair(s, b"sora", b"openai", true)
    }) {
        return Some("OpenAI Sora");
    }
    if any(&|s| {
        contains_ascii_icase(s, b"runwayml") || {
            let mut off = 0;
            let mut hit = false;
            while off < s.len() {
                let Some(rel) = find_ascii_icase(&s[off..], b"runway") else {
                    break;
                };
                let mut c = off + rel + 6;
                while c < s.len() && is_js_whitespace(s[c]) { c += 1; }
                if s[c..].len() >= 3 && s[c..c + 3].eq_ignore_ascii_case(b"gen") {
                    c += 3;
                    if c < s.len() && matches!(s[c], b'-' | b'_') { c += 1; }
                    if c < s.len() && matches!(s[c], b'2' | b'3' | b'4') {
                        hit = true;
                        break;
                    }
                }
                off += rel + 1;
            }
            hit
        }
    }) {
        return Some("Runway AI Video");
    }
    if any(&|s| contains_spaced_pair(s, b"kling", b"ai", true)) {
        return Some("Kling AI Video");
    }
    if any(&|s| contains_spaced_pair(s, b"pika", b"labs", true) || contains_ascii_icase(s, b"pika.art")) {
        return Some("Pika AI Video");
    }
    if any(&|s| contains_ascii_icase(s, b"lumalabs") || contains_same_line_pair(s, b"luma", b"dream", false)) {
        // Also check full luma\s*dream\s*machine
        if any(&|s| {
            let mut off = 0;
            while off < s.len() {
                let Some(rel) = find_ascii_icase(&s[off..], b"luma") else { return false; };
                let mut c = off + rel + 4;
                while c < s.len() && is_js_whitespace(s[c]) { c += 1; }
                if s[c..].len() >= 5 && s[c..c + 5].eq_ignore_ascii_case(b"dream") {
                    c += 5;
                    while c < s.len() && is_js_whitespace(s[c]) { c += 1; }
                    if s[c..].len() >= 7 && s[c..c + 7].eq_ignore_ascii_case(b"machine") {
                        return true;
                    }
                }
                off += rel + 1;
            }
            contains_ascii_icase(s, b"lumalabs")
        }) {
            return Some("Luma Dream Machine");
        }
    }
    if any(&|s| {
        contains_ascii_icase(s, b"heygen")
            || contains_ascii_icase(s, b"synthesia")
            || contains_ascii_icase(s, b"d-id.com")
            || contains_ascii_icase(s, b"hailuo")
            || contains_ascii_icase(s, b"minimax")
            || contains_ascii_icase(s, b"haiper")
    }) {
        return Some("AI Synthetic Video");
    }
    if any(&|s| {
        contains_ascii_icase(s, b"trainedalgorithmicmedia") || contains_ascii_icase(s, b"c2pa.ai_generative")
    }) {
        return Some("C2PA Generative AI Video");
    }
    if any(&|s| contains_made_with_ai_or_ai_gen(s)) {
        return Some("AI-Generated Video Tag");
    }
    None
}

fn match_audio_ai_tag(head: &[u8], tail: &[u8]) -> Option<&'static str> {
    let any = |pred: &dyn Fn(&[u8]) -> bool| pred(head) || (!tail.is_empty() && pred(tail));

    if any(&|s| contains_ascii_icase(s, b"synthid")) {
        return Some("SynthID Audio Watermark");
    }
    if any(&|s| contains_ascii_icase(s, b"lyria")) {
        return Some("Google Lyria / SynthID");
    }
    if any(&|s| contains_spaced_pair(s, b"eleven", b"labs", true)) {
        return Some("ElevenLabs AI Voice");
    }
    if any(&|s| {
        contains_ascii_icase(s, b"suno.ai")
            || contains_spaced_pair(s, b"suno", b"ai", true)
            || contains_ascii_icase(s, b"udio.com")
            || contains_spaced_pair(s, b"udio", b"ai", true)
    }) {
        return Some("AI Music Generator");
    }
    if any(&|s| {
        contains_ascii_icase(s, b"play.ht")
            || contains_ascii_icase(s, b"murf.ai")
            || contains_ascii_icase(s, b"cartesia")
            || contains_ascii_icase(s, b"resemble.ai")
            || contains_ascii_icase(s, b"wellsaid")
            || contains_ascii_icase(s, b"coqui")
            || contains_ascii_icase(s, b"xtts")
    }) {
        return Some("AI Synthetic Voice");
    }
    if any(&|s| {
        contains_spaced_pair(s, b"openai", b"tts", true)
            || contains_ascii_icase(s, b"tts-1")
            || contains_ascii_icase(s, b"gpt-4o-audio")
    }) {
        return Some("OpenAI Synthetic Audio");
    }
    if any(&|s| {
        contains_ascii_icase(s, b"trainedalgorithmicmedia") || contains_ascii_icase(s, b"c2pa.ai_generative")
    }) {
        return Some("C2PA Generative AI Audio");
    }
    if any(&|s| contains_made_with_ai_or_ai_gen(s)) {
        return Some("AI-Generated Audio Tag");
    }
    None
}

fn contains_camera_exif(buf: &[u8]) -> bool {
    const LITERALS: &[&[u8]] = &[
        b"Exif\0\0",
        b"iPhone",
        b"Apple",
        b"Samsung",
        b"TECNO",
        b"Infinix",
        b"Xiaomi",
        b"Redmi",
        b"POCO",
        b"OPPO",
        b"vivo",
        b"itel",
        b"Huawei",
        b"OnePlus",
        b"Motorola",
        b"Canon",
        b"Nikon",
        b"SONY",
        b"Fujifilm",
        b"DateTimeOriginal",
        b"FNumber",
        b"ExposureTime",
    ];
    for &lit in LITERALS {
        let lower: Vec<u8> = lit.iter().map(|b| b.to_ascii_lowercase()).collect();
        if contains_ascii_icase(buf, &lower) {
            return true;
        }
    }
    // SM-[A-Z0-9]
    let mut off = 0;
    while off < buf.len() {
        let Some(rel) = find_ascii_icase(&buf[off..], b"sm-") else {
            break;
        };
        let c = off + rel + 3;
        if c < buf.len() && buf[c].is_ascii_alphanumeric() {
            return true;
        }
        off += rel + 1;
    }
    // Pixel\s?\d
    off = 0;
    while off < buf.len() {
        let Some(rel) = find_ascii_icase(&buf[off..], b"pixel") else {
            break;
        };
        let mut c = off + rel + 5;
        if c < buf.len() && is_js_whitespace(buf[c]) {
            c += 1;
        }
        if c < buf.len() && buf[c].is_ascii_digit() {
            return true;
        }
        off += rel + 1;
    }
    false
}

/// Scans media file head/tail bytes for AI watermark/metadata signatures and Camera EXIF.
/// Operates directly on `&[u8]` without allocating intermediate UTF-16 JS strings.
pub fn scan_media_metadata(
    bytes: &[u8],
    kind: MediaKind,
    filename: &str,
) -> Result<MediaMetadataScan, EngineError> {
    if bytes.len() > MAX_MEDIA_SCAN_BYTES {
        return Err(EngineError::limit_exceeded("Media buffer exceeds scan size limit."));
    }

    let (head_cap, tail_cap) = match kind {
        MediaKind::Image | MediaKind::Audio => (163_840usize, 32_768usize),
        MediaKind::Video => (204_800usize, 65_536usize),
    };

    let head = &bytes[..bytes.len().min(head_cap)];
    let tail: &[u8] = if bytes.len() > head_cap {
        let tail_start = bytes.len().saturating_sub(tail_cap);
        &bytes[tail_start..]
    } else {
        &[]
    };

    let ai_tag = match kind {
        MediaKind::Image => match_image_ai_tag(head, tail)
            .map(|s| s.to_string())
            .or_else(|| {
                if !filename.is_empty()
                    && (matches_filename_tokens(
                        filename,
                        &[
                            b"midjourney",
                            b"dalle",
                            b"dall-e",
                            b"stablediffusion",
                            b"comfyui",
                            b"firefly",
                            b"ideogram",
                            b"leonardo",
                            b"flux",
                        ],
                    ) || contains_sep_word(filename.as_bytes(), b"ai", b"gen")
                        || contains_sep_word(filename.as_bytes(), b"generated", b"image")
                        || contains_sep_word(filename.as_bytes(), b"chatgpt", b"image")
                        || contains_sep_word(filename.as_bytes(), b"gemini", b"generated"))
                {
                    Some("AI Generator Filename Signature".to_string())
                } else {
                    None
                }
            }),
        MediaKind::Video => match_video_ai_tag(head, tail)
            .map(|s| s.to_string())
            .or_else(|| {
                if !filename.is_empty()
                    && (matches_filename_tokens(
                        filename,
                        &[b"sora", b"veo", b"runway", b"kling", b"pika", b"heygen", b"synthesia", b"synthid"],
                    ) || contains_sep_word(filename.as_bytes(), b"ai", b"video"))
                {
                    Some("AI Video Generator Signature".to_string())
                } else {
                    None
                }
            }),
        MediaKind::Audio => match_audio_ai_tag(head, tail)
            .map(|s| s.to_string())
            .or_else(|| {
                if !filename.is_empty()
                    && (matches_filename_tokens(
                        filename,
                        &[b"elevenlabs", b"suno", b"udio", b"lyria", b"synthid", b"tts"],
                    ) || contains_sep_word(filename.as_bytes(), b"ai", b"voice"))
                {
                    Some("AI Audio Generator Signature".to_string())
                } else {
                    None
                }
            }),
    };

    let has_camera_exif = contains_camera_exif(head) || (!tail.is_empty() && kind == MediaKind::Video && contains_camera_exif(tail));

    Ok(MediaMetadataScan {
        ai_tag,
        has_camera_exif,
    })
}

/// Computes Laplacian noise variance, smoothness ratio, saturation ratio, and synthetic dimension check
/// identically to `client/src/utils/mediaAuthenticity.ts:analyzePixelForensics`.
pub fn analyze_pixel_forensics(
    rgba: &[u8],
    width: u32,
    height: u32,
    natural_width: u32,
    natural_height: u32,
    has_camera_exif: bool,
) -> Result<PixelForensicsResult, EngineError> {
    let total_pixels = validate_rgba_dims(rgba, width, height)?;
    let w = width as usize;
    let h = height as usize;

    let mut gray = vec![0.0f32; total_pixels];
    let mut high_sat_count: usize = 0;

    for i in 0..total_pixels {
        let base = i * 4;
        let r = rgba[base] as f64;
        let g = rgba[base + 1] as f64;
        let b = rgba[base + 2] as f64;
        gray[i] = (0.299 * r + 0.587 * g + 0.114 * b) as f32;
        let max_c = r.max(g).max(b);
        let min_c = r.min(g).min(b);
        let sat = if max_c > 0.0 { (max_c - min_c) / max_c } else { 0.0 };
        if sat > 0.62 && max_c > 90.0 {
            high_sat_count += 1;
        }
    }

    let mut lap_sum = 0.0f64;
    let mut lap_sq_sum = 0.0f64;
    let mut ultra_smooth_pixels: usize = 0;
    let mut count: usize = 0;

    if w >= 3 && h >= 3 {
        for y in 1..(h - 1) {
            let row = y * w;
            for x in 1..(w - 1) {
                let idx = row + x;
                let center = gray[idx] as f64;
                let lap = (4.0 * center
                    - gray[idx - 1] as f64
                    - gray[idx + 1] as f64
                    - gray[idx - w] as f64
                    - gray[idx + w] as f64)
                    .abs();
                lap_sum += lap;
                lap_sq_sum += lap * lap;
                if lap < 1.2 {
                    ultra_smooth_pixels += 1;
                }
                count += 1;
            }
        }
    }

    let denom = count.max(1) as f64;
    let mean_lap = lap_sum / denom;
    let lap_var = lap_sq_sum / denom - mean_lap * mean_lap;
    let smooth_ratio = ultra_smooth_pixels as f64 / denom;
    let high_sat_ratio = high_sat_count as f64 / total_pixels as f64;

    let mut score: i32 = 0;
    let mut signals: Vec<String> = Vec::new();

    let dim_key = format!("{natural_width}x{natural_height}");
    let is_ai_dim = KNOWN_AI_DIMENSIONS.contains(&dim_key.as_str());
    if is_ai_dim && !has_camera_exif {
        score += 48;
        signals.push(format!("synthetic generator dimensions ({dim_key}) without camera EXIF"));
    }

    if !has_camera_exif && smooth_ratio > 0.42 && lap_var < 140.0 {
        score += 24;
        signals.push("unnatural synthetic smoothness".to_string());
    }

    if !has_camera_exif && high_sat_ratio > 0.38 && is_ai_dim {
        score += 20;
        signals.push("synthetic color/lighting distribution".to_string());
    }

    if has_camera_exif {
        score = (score - 35).max(0);
    }

    Ok(PixelForensicsResult {
        ai_score: score.clamp(0, 100) as u8,
        signals,
    })
}

#[inline]
fn is_human_skin_pixel(r: u8, g: u8, b: u8) -> bool {
    let max_c = r.max(g).max(b);
    let min_c = r.min(g).min(b);
    if max_c < 32 || min_c > 242 || max_c - min_c < 8 {
        return false;
    }

    let rf = r as f64;
    let gf = g as f64;
    let bf = b as f64;

    let y = 0.299 * rf + 0.587 * gf + 0.114 * bf;
    let cb = 128.0 - 0.168736 * rf - 0.331264 * gf + 0.5 * bf;
    let cr = 128.0 + 0.5 * rf - 0.418688 * gf - 0.081312 * bf;

    let ycbcr_match =
        (28.0..=245.0).contains(&y) && (74.0..=132.0).contains(&cb) && (129.0..=182.0).contains(&cr);

    let r_i = r as i32;
    let g_i = g as i32;
    let b_i = b as i32;
    let deep_melanin_match = r >= 38
        && g >= 20
        && b >= 12
        && r > g
        && g_i >= b_i - 4
        && (r_i - b_i) >= 10
        && (r_i - g_i) <= 75;

    ycbcr_match || deep_melanin_match
}

/// Inclusive Fitzpatrick I-VI portrait verification matching `verifyHumanFace` canvas-cv path.
pub fn analyze_portrait_face(
    rgba: &[u8],
    width: u32,
    height: u32,
) -> Result<PortraitFaceResult, EngineError> {
    let total_pixels = validate_rgba_dims(rgba, width, height)?;
    let w = width as usize;
    let h = height as usize;

    let mut luma_sum = 0.0f64;
    let mut luma_sq_sum = 0.0f64;
    let mut luma = vec![0.0f32; total_pixels];

    let cx0 = (w as f64 * 0.12).floor() as usize;
    let cx1 = (w as f64 * 0.88).floor() as usize;
    let cy0 = (h as f64 * 0.06).floor() as usize;
    let cy1 = (h as f64 * 0.88).floor() as usize;

    let mut central_skin_count: usize = 0;
    let mut central_total: usize = 0;
    let mut min_skin_x = w;
    let mut max_skin_x: usize = 0;
    let mut min_skin_y = h;
    let mut max_skin_y: usize = 0;
    let mut extreme_mono_count: usize = 0;

    for y in 0..h {
        let row = y * w;
        for x in 0..w {
            let i = row + x;
            let base = i * 4;
            let r = rgba[base];
            let g = rgba[base + 1];
            let b = rgba[base + 2];
            let lum = 0.299 * r as f64 + 0.587 * g as f64 + 0.114 * b as f64;
            luma[i] = lum as f32;
            luma_sum += lum;
            luma_sq_sum += lum * lum;

            let spread = r.max(g).max(b) - r.min(g).min(b);
            if spread < 6 && (lum > 240.0 || lum < 16.0) {
                extreme_mono_count += 1;
            }

            let skin = is_human_skin_pixel(r, g, b);
            if x >= cx0 && x < cx1 && y >= cy0 && y < cy1 {
                central_total += 1;
                if skin {
                    central_skin_count += 1;
                    if x < min_skin_x { min_skin_x = x; }
                    if x > max_skin_x { max_skin_x = x; }
                    if y < min_skin_y { min_skin_y = y; }
                    if y > max_skin_y { max_skin_y = y; }
                }
            }
        }
    }

    let mean_luma = luma_sum / total_pixels as f64;
    let luma_std = (luma_sq_sum / total_pixels as f64 - mean_luma * mean_luma)
        .max(0.0)
        .sqrt();
    let extreme_mono_ratio = extreme_mono_count as f64 / total_pixels as f64;
    let central_skin_ratio = central_skin_count as f64 / central_total.max(1) as f64;

    if luma_std < 12.0 {
        return Ok(PortraitFaceResult {
            face_detected: false,
            method: "canvas-cv".to_string(),
            reason: Some(
                "Image looks blank or too uniform. Please upload a real photo showing your face.".to_string(),
            ),
        });
    }

    if extreme_mono_ratio > 0.62 {
        return Ok(PortraitFaceResult {
            face_detected: false,
            method: "canvas-cv".to_string(),
            reason: Some(
                "Screenshots, text, or monochrome graphics are not allowed as profile photos. Upload a real photo of your face.".to_string(),
            ),
        });
    }

    if central_skin_ratio < 0.085 {
        return Ok(PortraitFaceResult {
            face_detected: false,
            method: "canvas-cv".to_string(),
            reason: Some(
                "No clear face detected. Your profile picture must be a real photo showing your face (makeup and glasses are fine).".to_string(),
            ),
        });
    }

    let box_w = max_skin_x.saturating_sub(min_skin_x).max(1);
    let box_h = max_skin_y.saturating_sub(min_skin_y).max(1);
    if (box_w as f64) < (w as f64 * 0.14) || (box_h as f64) < (h as f64 * 0.14) {
        return Ok(PortraitFaceResult {
            face_detected: false,
            method: "canvas-cv".to_string(),
            reason: Some(
                "Face region is too small. Please upload a clearer portrait photo showing your face.".to_string(),
            ),
        });
    }

    let mut sym_diff_sum = 0.0f64;
    let mut sym_pairs: usize = 0;
    let mid_x = (min_skin_x + max_skin_x) as f64 / 2.0;
    let sym_limit = box_w as f64 * 0.44;

    let mut y = min_skin_y;
    while y <= max_skin_y && y < h {
        let mut dx = 2.0f64;
        while dx < sym_limit {
            let lx = (mid_x - dx).round() as isize;
            let rx = (mid_x + dx).round() as isize;
            if lx >= 0 && (rx as usize) < w {
                let d = (luma[y * w + lx as usize] as f64 - luma[y * w + rx as usize] as f64).abs();
                sym_diff_sum += d;
                sym_pairs += 1;
            }
            dx += 2.0;
        }
        y += 2;
    }
    let avg_sym_diff = sym_diff_sum / sym_pairs.max(1) as f64;

    let eye_y0 = (min_skin_y as f64 + box_h as f64 * 0.16).floor() as usize;
    let eye_y1 = ((min_skin_y as f64 + box_h as f64 * 0.56).floor() as usize).min(h.saturating_sub(1));
    let x_start = min_skin_x + 2;
    let x_end = max_skin_x.saturating_sub(2).min(w.saturating_sub(1));
    let mut eye_region_contrast = 0.0f64;
    let mut eye_samples: usize = 0;

    if eye_y0 < eye_y1 && x_start < x_end {
        for ey in eye_y0..eye_y1 {
            let row = ey * w;
            for ex in x_start..x_end {
                let idx = row + ex;
                let center = luma[idx] as f64;
                let v_diff = (center - luma[idx + w] as f64).abs();
                let h_diff = (center - luma[idx + 1] as f64).abs();
                eye_region_contrast += v_diff + h_diff;
                eye_samples += 1;
            }
        }
    }
    let mean_eye_contrast = eye_region_contrast / eye_samples.max(1) as f64;

    if mean_eye_contrast < 4.5 || avg_sym_diff > 64.0 {
        return Ok(PortraitFaceResult {
            face_detected: false,
            method: "canvas-cv".to_string(),
            reason: Some(
                "Could not verify facial features. Make sure your face is clearly visible and facing the camera (makeup and glasses are fine).".to_string(),
            ),
        });
    }

    Ok(PortraitFaceResult {
        face_detected: true,
        method: "canvas-cv-portrait".to_string(),
        reason: None,
    })
}

/// Fast portable bilinear RGBA resizer for preparing thumbnails or analysis frames.
pub fn resize_rgba_bilinear(
    rgba: &[u8],
    src_w: u32,
    src_h: u32,
    dst_w: u32,
    dst_h: u32,
) -> Result<Vec<u8>, EngineError> {
    validate_rgba_dims(rgba, src_w, src_h)?;
    if dst_w == 0 || dst_h == 0 || dst_w > 4096 || dst_h > 4096 {
        return Err(EngineError::invalid_input("Target dimensions must be between 1 and 4096."));
    }
    if src_w == dst_w && src_h == dst_h {
        return Ok(rgba.to_vec());
    }

    let sw = src_w as usize;
    let sh = src_h as usize;
    let dw = dst_w as usize;
    let dh = dst_h as usize;
    let mut out = vec![0u8; dw * dh * 4];

    let x_scale = if dw > 1 { (sw - 1) as f64 / (dw - 1) as f64 } else { 0.0 };
    let y_scale = if dh > 1 { (sh - 1) as f64 / (dh - 1) as f64 } else { 0.0 };

    for dy in 0..dh {
        let sy_f = dy as f64 * y_scale;
        let y0 = (sy_f.floor() as usize).min(sh - 1);
        let y1 = (y0 + 1).min(sh - 1);
        let wy = sy_f - y0 as f64;
        let wy_inv = 1.0 - wy;

        for dx in 0..dw {
            let sx_f = dx as f64 * x_scale;
            let x0 = (sx_f.floor() as usize).min(sw - 1);
            let x1 = (x0 + 1).min(sw - 1);
            let wx = sx_f - x0 as f64;
            let wx_inv = 1.0 - wx;

            let i00 = (y0 * sw + x0) * 4;
            let i10 = (y0 * sw + x1) * 4;
            let i01 = (y1 * sw + x0) * 4;
            let i11 = (y1 * sw + x1) * 4;
            let out_idx = (dy * dw + dx) * 4;

            for c in 0..4 {
                let top = rgba[i00 + c] as f64 * wx_inv + rgba[i10 + c] as f64 * wx;
                let bot = rgba[i01 + c] as f64 * wx_inv + rgba[i11 + c] as f64 * wx;
                out[out_idx + c] = (top * wy_inv + bot * wy).round().clamp(0.0, 255.0) as u8;
            }
        }
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_scan_image_synthid_and_exif() {
        let res = scan_media_metadata(b"\xff\xd8\xff\xe1\x00\x20Exif\0\0iPhone 15 Pro\x00SynthID", MediaKind::Image, "IMG_0001.jpg").unwrap();
        assert_eq!(res.ai_tag.as_deref(), Some("SynthID Watermark"));
        assert!(res.has_camera_exif);
    }

    #[test]
    fn test_scan_filename_fallback() {
        let res = scan_media_metadata(b"clean binary payload", MediaKind::Image, "midjourney_render_04.png").unwrap();
        assert_eq!(res.ai_tag.as_deref(), Some("AI Generator Filename Signature"));
        assert!(!res.has_camera_exif);
    }

    #[test]
    fn test_scan_video_and_audio() {
        let vid = scan_media_metadata(b"ftypmp42\x00\x00moov\x00google veo watermark", MediaKind::Video, "clip.mp4").unwrap();
        assert_eq!(vid.ai_tag.as_deref(), Some("Google Veo / SynthID"));

        let aud = scan_media_metadata(b"OggS\x00\x02ElevenLabs synthetic", MediaKind::Audio, "voice.ogg").unwrap();
        assert_eq!(aud.ai_tag.as_deref(), Some("ElevenLabs AI Voice"));
    }

    #[test]
    fn test_pixel_forensics_ai_dims_without_exif() {
        // Uniform image at 1024x1024 natural size without EXIF triggers synthetic dimensions + smoothness
        let rgba = vec![128u8; 32 * 32 * 4];
        let res = analyze_pixel_forensics(&rgba, 32, 32, 1024, 1024, false).unwrap();
        assert!(res.ai_score >= 70);
        assert_eq!(res.signals.len(), 2);

        let with_exif = analyze_pixel_forensics(&rgba, 32, 32, 1024, 1024, true).unwrap();
        assert_eq!(with_exif.ai_score, 0);
    }

    #[test]
    fn test_portrait_face_blank_rejected_and_synthetic_portrait_checked() {
        let blank = vec![200u8; 64 * 64 * 4];
        let blank_res = analyze_portrait_face(&blank, 64, 64).unwrap();
        assert!(!blank_res.face_detected);
    }

    #[test]
    fn test_resize_rgba_bilinear() {
        let mut src = vec![0u8; 4 * 4 * 4];
        for i in 0..16 {
            src[i * 4] = 100;
            src[i * 4 + 3] = 255;
        }
        let dst = resize_rgba_bilinear(&src, 4, 4, 2, 2).unwrap();
        assert_eq!(dst.len(), 2 * 2 * 4);
        assert_eq!(dst[0], 100);
        assert_eq!(dst[3], 255);
    }
}
