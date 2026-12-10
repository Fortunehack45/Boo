#![forbid(unsafe_code)]

use boo_core::{EngineError, MAX_CACHE_ENTRIES};
use serde::{Deserialize, Serialize};

/// Pure metadata entry describing a cached client payload (no auth secrets or values).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CacheEntryMeta {
    pub key: String,
    pub timestamp_ms: i64,
    pub byte_size: usize,
    #[serde(default)]
    pub ttl_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CacheEvictionPlan {
    pub evict_keys: Vec<String>,
    pub kept_count: usize,
    pub projected_bytes: usize,
}

/// Computes which cache keys should be evicted due to TTL expiry, max_entries, or max_total_bytes.
pub fn plan_cache_eviction(
    entries: &[CacheEntryMeta],
    max_total_bytes: usize,
    max_entries: usize,
    now_ms: i64,
) -> Result<CacheEvictionPlan, EngineError> {
    if entries.len() > MAX_CACHE_ENTRIES {
        return Err(EngineError::limit_exceeded("Cache metadata list exceeds limit."));
    }

    let mut evict_keys: Vec<String> = Vec::new();
    let mut survivors: Vec<&CacheEntryMeta> = Vec::with_capacity(entries.len());

    for entry in entries {
        let expired = entry.ttl_ms > 0 && now_ms.saturating_sub(entry.timestamp_ms) > entry.ttl_ms;
        if expired {
            evict_keys.push(entry.key.clone());
        } else {
            survivors.push(entry);
        }
    }

    // Oldest timestamps evicted first when budget exceeded
    survivors.sort_by(|a, b| a.timestamp_ms.cmp(&b.timestamp_ms).then_with(|| a.key.cmp(&b.key)));

    let mut total_bytes: usize = survivors.iter().map(|e| e.byte_size).sum();
    let mut start = 0usize;

    while start < survivors.len() {
        let count_ok = max_entries == 0 || (survivors.len() - start) <= max_entries;
        let bytes_ok = max_total_bytes == 0 || total_bytes <= max_total_bytes;
        if count_ok && bytes_ok {
            break;
        }
        let victim = survivors[start];
        total_bytes = total_bytes.saturating_sub(victim.byte_size);
        evict_keys.push(victim.key.clone());
        start += 1;
    }

    Ok(CacheEvictionPlan {
        evict_keys,
        kept_count: survivors.len().saturating_sub(start),
        projected_bytes: total_bytes,
    })
}

/// Filters cache keys matching a user/app isolation prefix (returning kept indices).
pub fn filter_keys_by_scope(keys: &[String], scope_prefix: &str) -> Result<Vec<u32>, EngineError> {
    if keys.len() > MAX_CACHE_ENTRIES {
        return Err(EngineError::limit_exceeded("Key batch exceeds limit."));
    }
    let mut out = Vec::new();
    for (idx, k) in keys.iter().enumerate() {
        if k.starts_with(scope_prefix) {
            out.push(idx as u32);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_plan_cache_eviction_expiry_and_budget() {
        let entries = vec![
            CacheEntryMeta { key: "expired".into(), timestamp_ms: 100, byte_size: 500, ttl_ms: 50 },
            CacheEntryMeta { key: "old".into(), timestamp_ms: 190, byte_size: 800, ttl_ms: 1000 },
            CacheEntryMeta { key: "mid".into(), timestamp_ms: 195, byte_size: 700, ttl_ms: 1000 },
            CacheEntryMeta { key: "new".into(), timestamp_ms: 200, byte_size: 600, ttl_ms: 1000 },
        ];
        let plan = plan_cache_eviction(&entries, 1400, 3, 210).unwrap();
        assert_eq!(plan.evict_keys, vec!["expired".to_string(), "old".to_string()]);
        assert_eq!(plan.kept_count, 2);
        assert_eq!(plan.projected_bytes, 1300);
    }

    #[test]
    fn test_filter_keys_by_scope() {
        let keys = vec![
            "boo_cache:u1:feed".into(),
            "boo_cache:u2:feed".into(),
            "boo_cache:u1:profile".into(),
        ];
        assert_eq!(filter_keys_by_scope(&keys, "boo_cache:u1:").unwrap(), vec![0, 2]);
    }
}
