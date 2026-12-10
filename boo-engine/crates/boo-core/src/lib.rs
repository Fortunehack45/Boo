#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use std::fmt;

pub const ENGINE_VERSION: &str = "0.1.0";

/// Defensive FFI input limits to protect browser WASM linear memory and Android JNI heap.
pub const MAX_IMAGE_SCAN_BYTES: usize = 32 * 1024 * 1024;
pub const MAX_MEDIA_SCAN_BYTES: usize = 96 * 1024 * 1024;
pub const MAX_RGBA_PIXELS: usize = 4096 * 4096;
pub const MAX_FEED_ITEMS: usize = 20_000;
pub const MAX_SEARCH_DOCS: usize = 50_000;
pub const MAX_CACHE_ENTRIES: usize = 20_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EngineError {
    pub code: &'static str,
    pub message: String,
}

impl EngineError {
    pub fn invalid_input(message: impl Into<String>) -> Self {
        Self {
            code: "INVALID_INPUT",
            message: message.into(),
        }
    }

    pub fn limit_exceeded(message: impl Into<String>) -> Self {
        Self {
            code: "LIMIT_EXCEEDED",
            message: message.into(),
        }
    }
}

impl fmt::Display for EngineError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for EngineError {}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineInfo {
    pub name: &'static str,
    pub version: &'static str,
    pub target: &'static str,
    pub modules: [&'static str; 6],
}

pub fn engine_info(target: &'static str) -> EngineInfo {
    EngineInfo {
        name: "boo-engine",
        version: ENGINE_VERSION,
        target,
        modules: [
            "boo-core",
            "boo-media",
            "boo-feed",
            "boo-search",
            "boo-cache",
            "boo-data",
        ],
    }
}

/// Deterministic 64-bit FNV-1a hash suitable for content keys and quick cache tagging.
#[inline]
pub fn fnv1a_64(bytes: &[u8]) -> u64 {
    const OFFSET_BASIS: u64 = 0xcbf29ce484222325;
    const PRIME: u64 = 0x100000001b3;
    let mut hash = OFFSET_BASIS;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(PRIME);
    }
    hash
}

/// Fast zero-allocation ASCII case-insensitive substring search over raw byte buffers.
/// Expects `needle_lower` to already be lowercase ASCII bytes.
#[inline]
pub fn find_ascii_icase(haystack: &[u8], needle_lower: &[u8]) -> Option<usize> {
    if needle_lower.is_empty() {
        return Some(0);
    }
    if haystack.len() < needle_lower.len() {
        return None;
    }
    let first = needle_lower[0];
    let last_start = haystack.len() - needle_lower.len();
    let mut i = 0;
    while i <= last_start {
        if haystack[i].to_ascii_lowercase() == first {
            let mut matched = true;
            let mut j = 1;
            while j < needle_lower.len() {
                if haystack[i + j].to_ascii_lowercase() != needle_lower[j] {
                    matched = false;
                    break;
                }
                j += 1;
            }
            if matched {
                return Some(i);
            }
        }
        i += 1;
    }
    None
}

#[inline]
pub fn contains_ascii_icase(haystack: &[u8], needle_lower: &[u8]) -> bool {
    find_ascii_icase(haystack, needle_lower).is_some()
}

/// Validates RGBA byte buffer dimensions without overflow.
pub fn validate_rgba_dims(
    rgba: &[u8],
    width: u32,
    height: u32,
) -> Result<usize, EngineError> {
    if width == 0 || height == 0 {
        return Err(EngineError::invalid_input("Image width and height must be non-zero."));
    }
    let pixels = (width as usize)
        .checked_mul(height as usize)
        .ok_or_else(|| EngineError::limit_exceeded("Image pixel dimensions overflowed."))?;
    if pixels > MAX_RGBA_PIXELS {
        return Err(EngineError::limit_exceeded("Image dimensions exceed maximum allowed pixels."));
    }
    let expected_bytes = pixels
        .checked_mul(4)
        .ok_or_else(|| EngineError::limit_exceeded("RGBA byte size overflowed."))?;
    if rgba.len() != expected_bytes {
        return Err(EngineError::invalid_input(format!(
            "RGBA length mismatch: expected {expected_bytes} bytes for {width}x{height}, got {}.",
            rgba.len()
        )));
    }
    Ok(pixels)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_find_ascii_icase() {
        assert_eq!(find_ascii_icase(b"Hello SYNTHID World", b"synthid"), Some(6));
        assert_eq!(find_ascii_icase(b"short", b"longer_needle"), None);
        assert_eq!(find_ascii_icase(b"abc", b""), Some(0));
    }

    #[test]
    fn test_fnv1a_64_deterministic() {
        assert_eq!(fnv1a_64(b"boo-engine"), fnv1a_64(b"boo-engine"));
        assert_ne!(fnv1a_64(b"boo-engine"), fnv1a_64(b"boo-engine-2"));
    }

    #[test]
    fn test_validate_rgba_dims() {
        let buf = vec![0u8; 4 * 4 * 4];
        assert_eq!(validate_rgba_dims(&buf, 4, 4).unwrap(), 16);
        assert!(validate_rgba_dims(&buf, 0, 4).is_err());
        assert!(validate_rgba_dims(&buf, 4, 5).is_err());
    }
}
