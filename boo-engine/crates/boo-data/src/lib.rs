#![forbid(unsafe_code)]

use boo_core::{EngineError, MAX_FEED_ITEMS};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IdSetDiff {
    pub added_indices: Vec<u32>,
    pub removed_indices: Vec<u32>,
    pub unchanged_count: usize,
}

pub fn dedupe_strings(items: &[String], case_insensitive: bool) -> Result<Vec<u32>, EngineError> {
    if items.len() > MAX_FEED_ITEMS {
        return Err(EngineError::limit_exceeded("String list exceeds limit."));
    }
    let mut kept = Vec::with_capacity(items.len());
    if case_insensitive {
        let mut seen: HashSet<String> = HashSet::with_capacity(items.len());
        for (idx, s) in items.iter().enumerate() {
            if seen.insert(s.to_ascii_lowercase()) {
                kept.push(idx as u32);
            }
        }
    } else {
        let mut seen: HashSet<&str> = HashSet::with_capacity(items.len());
        for (idx, s) in items.iter().enumerate() {
            if seen.insert(s.as_str()) {
                kept.push(idx as u32);
            }
        }
    }
    Ok(kept)
}

pub fn diff_id_sets(prev: &[String], next: &[String]) -> Result<IdSetDiff, EngineError> {
    if prev.len() > MAX_FEED_ITEMS || next.len() > MAX_FEED_ITEMS {
        return Err(EngineError::limit_exceeded("ID set exceeds limit."));
    }
    let prev_set: HashSet<&str> = prev.iter().map(|s| s.as_str()).collect();
    let next_set: HashSet<&str> = next.iter().map(|s| s.as_str()).collect();

    let mut added_indices = Vec::new();
    let mut unchanged_count = 0usize;
    for (idx, id) in next.iter().enumerate() {
        if prev_set.contains(id.as_str()) {
            unchanged_count += 1;
        } else {
            added_indices.push(idx as u32);
        }
    }

    let mut removed_indices = Vec::new();
    for (idx, id) in prev.iter().enumerate() {
        if !next_set.contains(id.as_str()) {
            removed_indices.push(idx as u32);
        }
    }

    Ok(IdSetDiff {
        added_indices,
        removed_indices,
        unchanged_count,
    })
}

pub fn normalize_handles(handles: &[String]) -> Result<Vec<String>, EngineError> {
    if handles.len() > MAX_FEED_ITEMS {
        return Err(EngineError::limit_exceeded("Handles batch exceeds limit."));
    }
    let mut seen: HashSet<String> = HashSet::with_capacity(handles.len());
    let mut out = Vec::with_capacity(handles.len());
    for raw in handles {
        let trimmed = raw.trim().trim_start_matches('@').to_ascii_lowercase();
        if !trimmed.is_empty() && seen.insert(trimmed.clone()) {
            out.push(trimmed);
        }
    }
    Ok(out)
}

#[inline]
fn write_csv_cell(out: &mut String, val: &str) {
    out.push('"');
    for ch in val.chars() {
        if ch == '"' {
            out.push_str("\"\"");
        } else {
            out.push(ch);
        }
    }
    out.push('"');
}

/// Fast RFC-4180 CSV serializer preserving exact double-quoted cell escaping for Admin table exports.
pub fn serialize_csv(headers: &[String], rows: &[Vec<String>]) -> Result<String, EngineError> {
    if headers.is_empty() || rows.len() > MAX_FEED_ITEMS {
        if rows.len() > MAX_FEED_ITEMS {
            return Err(EngineError::limit_exceeded("CSV row count exceeds limit."));
        }
        return Ok(String::new());
    }
    let est = (rows.len() + 1) * headers.len() * 16;
    let mut out = String::with_capacity(est);
    for (i, h) in headers.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        write_csv_cell(&mut out, h);
    }
    for row in rows {
        out.push('\n');
        for (i, _) in headers.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            let cell = row.get(i).map(|s| s.as_str()).unwrap_or("");
            write_csv_cell(&mut out, cell);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_diff_and_csv() {
        let prev = vec!["a".into(), "b".into(), "c".into()];
        let next = vec!["b".into(), "c".into(), "d".into()];
        let d = diff_id_sets(&prev, &next).unwrap();
        assert_eq!(d.added_indices, vec![2]);
        assert_eq!(d.removed_indices, vec![0]);
        assert_eq!(d.unchanged_count, 2);

        let csv = serialize_csv(
            &["user".into(), "bio".into()],
            &[vec!["alice".into(), "hello \"world\"".into()]],
        )
        .unwrap();
        assert_eq!(csv, "\"user\",\"bio\"\n\"alice\",\"hello \"\"world\"\"\"");
    }
}
