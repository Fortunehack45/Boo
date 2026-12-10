#![forbid(unsafe_code)]

use boo_core::{EngineError, MAX_FEED_ITEMS};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum FeedRankMode {
    #[default]
    Trending,
    Engagement,
    Recent,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FeedRankInput {
    pub id: String,
    #[serde(default)]
    pub original_post_id: Option<String>,
    #[serde(default)]
    pub created_at_ms: i64,
    #[serde(default)]
    pub views_count: i64,
    #[serde(default)]
    pub likes_count: i64,
    #[serde(default)]
    pub reposts_count: i64,
    #[serde(default)]
    pub comments_count: i64,
    #[serde(default)]
    pub author_verified: bool,
    #[serde(default)]
    pub subscribers_only: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct FeedRankOptions {
    #[serde(default)]
    pub mode: FeedRankMode,
    #[serde(default)]
    pub dedupe: bool,
    #[serde(default)]
    pub verified_only: bool,
    #[serde(default)]
    pub exclude_subscribers_only: bool,
    #[serde(default)]
    pub limit: usize,
}

/// Returns ordered original indices into `items` without mutating or cloning full post payloads.
pub fn rank_feed_indices(
    items: &[FeedRankInput],
    opts: &FeedRankOptions,
) -> Result<Vec<u32>, EngineError> {
    if items.len() > MAX_FEED_ITEMS {
        return Err(EngineError::limit_exceeded("Feed batch exceeds MAX_FEED_ITEMS."));
    }

    let mut seen_ids: HashSet<&str> = if opts.dedupe {
        HashSet::with_capacity(items.len())
    } else {
        HashSet::new()
    };

    let mut scored: Vec<(u32, i64, i64)> = Vec::with_capacity(items.len());
    for (idx, item) in items.iter().enumerate() {
        if opts.verified_only && !item.author_verified {
            continue;
        }
        if opts.exclude_subscribers_only && item.subscribers_only {
            continue;
        }
        if opts.dedupe {
            let canonical = item.original_post_id.as_deref().unwrap_or(item.id.as_str());
            if !seen_ids.insert(canonical) {
                continue;
            }
        }

        let primary_score = match opts.mode {
            // Exact parity with SearchPanel.tsx trending posts sort:
            // (views_count ?? 0) + likes_count * 3
            FeedRankMode::Trending => item.views_count.saturating_add(item.likes_count.saturating_mul(3)),
            FeedRankMode::Engagement => item
                .views_count
                .saturating_add(item.likes_count.saturating_mul(3))
                .saturating_add(item.reposts_count.saturating_mul(4))
                .saturating_add(item.comments_count.saturating_mul(2)),
            FeedRankMode::Recent => item.created_at_ms,
        };
        scored.push((idx as u32, primary_score, item.created_at_ms));
    }

    scored.sort_by(|a, b| {
        b.1.cmp(&a.1)
            .then_with(|| b.2.cmp(&a.2))
            .then_with(|| a.0.cmp(&b.0))
    });

    if opts.limit > 0 && scored.len() > opts.limit {
        scored.truncate(opts.limit);
    }

    Ok(scored.into_iter().map(|(i, _, _)| i).collect())
}

pub fn dedupe_post_ids(ids: &[String]) -> Result<Vec<u32>, EngineError> {
    if ids.len() > MAX_FEED_ITEMS {
        return Err(EngineError::limit_exceeded("ID batch exceeds MAX_FEED_ITEMS."));
    }
    let mut seen = HashSet::with_capacity(ids.len());
    let mut kept = Vec::with_capacity(ids.len());
    for (idx, id) in ids.iter().enumerate() {
        if seen.insert(id.as_str()) {
            kept.push(idx as u32);
        }
    }
    Ok(kept)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentNodeInput {
    pub id: String,
    #[serde(default)]
    pub parent_comment_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrderedCommentNode {
    pub index: u32,
    pub depth: u16,
}

/// Flattens a comment tree iteratively in DFS pre-order so large nested threads never overflow JS/Java stacks.
pub fn order_comment_tree(nodes: &[CommentNodeInput]) -> Result<Vec<OrderedCommentNode>, EngineError> {
    if nodes.len() > MAX_FEED_ITEMS {
        return Err(EngineError::limit_exceeded("Comment batch exceeds limit."));
    }
    let mut id_to_idx: HashMap<&str, usize> = HashMap::with_capacity(nodes.len());
    for (idx, n) in nodes.iter().enumerate() {
        id_to_idx.entry(n.id.as_str()).or_insert(idx);
    }

    let mut children: Vec<Vec<usize>> = vec![Vec::new(); nodes.len()];
    let mut roots: Vec<usize> = Vec::new();
    for (idx, n) in nodes.iter().enumerate() {
        if let Some(pid) = n.parent_comment_id.as_deref() {
            if let Some(&p_idx) = id_to_idx.get(pid) {
                if p_idx != idx {
                    children[p_idx].push(idx);
                    continue;
                }
            }
        }
        roots.push(idx);
    }

    let mut result = Vec::with_capacity(nodes.len());
    let mut visited = vec![false; nodes.len()];
    let mut stack: Vec<(usize, u16)> = Vec::with_capacity(nodes.len());

    for &r in roots.iter().rev() {
        stack.push((r, 0));
    }

    while let Some((idx, depth)) = stack.pop() {
        if visited[idx] {
            continue;
        }
        visited[idx] = true;
        result.push(OrderedCommentNode {
            index: idx as u32,
            depth,
        });
        for &ch in children[idx].iter().rev() {
            if !visited[ch] {
                stack.push((ch, depth.saturating_add(1)));
            }
        }
    }

    // Include any cycle-broken leftovers cleanly
    for idx in 0..nodes.len() {
        if !visited[idx] {
            result.push(OrderedCommentNode {
                index: idx as u32,
                depth: 0,
            });
        }
    }

    let _ = Ordering::Equal;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_trending_ranking_and_dedupe() {
        let items = vec![
            FeedRankInput {
                id: "p1".into(),
                original_post_id: None,
                created_at_ms: 100,
                views_count: 10,
                likes_count: 2, // score 16
                reposts_count: 0,
                comments_count: 0,
                author_verified: false,
                subscribers_only: false,
            },
            FeedRankInput {
                id: "p2".into(),
                original_post_id: None,
                created_at_ms: 90,
                views_count: 5,
                likes_count: 10, // score 35
                reposts_count: 0,
                comments_count: 0,
                author_verified: true,
                subscribers_only: false,
            },
            FeedRankInput {
                id: "p2-repost".into(),
                original_post_id: Some("p2".into()),
                created_at_ms: 200,
                views_count: 5,
                likes_count: 10,
                reposts_count: 0,
                comments_count: 0,
                author_verified: true,
                subscribers_only: false,
            },
        ];
        let opts = FeedRankOptions {
            mode: FeedRankMode::Trending,
            dedupe: true,
            ..Default::default()
        };
        assert_eq!(rank_feed_indices(&items, &opts).unwrap(), vec![1, 0]);
    }

    #[test]
    fn test_comment_tree_order() {
        let nodes = vec![
            CommentNodeInput { id: "c1".into(), parent_comment_id: None },
            CommentNodeInput { id: "c2".into(), parent_comment_id: Some("c1".into()) },
            CommentNodeInput { id: "c3".into(), parent_comment_id: None },
            CommentNodeInput { id: "c4".into(), parent_comment_id: Some("c2".into()) },
        ];
        let ordered = order_comment_tree(&nodes).unwrap();
        let ids_and_depths: Vec<(u32, u16)> = ordered.into_iter().map(|n| (n.index, n.depth)).collect();
        assert_eq!(ids_and_depths, vec![(0, 0), (1, 1), (3, 2), (2, 0)]);
    }
}
