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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FypCandidateInput {
    pub id: String,
    pub author_id: String,
    #[serde(default)]
    pub age_hours: f64,
    #[serde(default)]
    pub likes_count: f64,
    #[serde(default)]
    pub comments_count: f64,
    #[serde(default)]
    pub reposts_count: f64,
    #[serde(default)]
    pub views_count: f64,
    #[serde(default)]
    pub author_verified: bool,
    #[serde(default)]
    pub is_followed_source: bool,
    #[serde(default)]
    pub is_liked_author: bool,
    #[serde(default)]
    pub has_media: bool,
    #[serde(default)]
    pub city_match: bool,
    #[serde(default)]
    pub interest_hits: u32,
    #[serde(default)]
    pub less_like_this: bool,
    #[serde(default)]
    pub topic_affinity: f64,
    #[serde(default)]
    pub creator_affinity: f64,
    #[serde(default)]
    pub format_affinity: f64,
    #[serde(default)]
    pub perf_impressions: u32,
    #[serde(default = "default_quality_score")]
    pub perf_quality_score: f64,
    #[serde(default)]
    pub distribution_stage: String,
    #[serde(default)]
    pub primary_topic: String,
}

fn default_quality_score() -> f64 {
    0.5
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FypContextInput {
    #[serde(default = "default_min_sample")]
    pub min_sample_impressions: u32,
    #[serde(default = "default_max_followed_soft")]
    pub max_followed_before_dampen: usize,
    #[serde(default)]
    pub limit: usize,
}

fn default_min_sample() -> u32 {
    10
}

fn default_max_followed_soft() -> usize {
    2
}

impl Default for FypContextInput {
    fn default() -> Self {
        Self {
            min_sample_impressions: 10,
            max_followed_before_dampen: 2,
            limit: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FypRankedItem {
    pub index: u32,
    pub id: String,
    pub score: f64,
}

const FYP_HALF_LIFE_HOURS: f64 = 18.0;

pub fn score_fyp_candidate(item: &FypCandidateInput, min_sample_impressions: u32) -> f64 {
    let age_hours = item.age_hours.max(0.0);
    let recency_score = (0.5_f64).powf(age_hours / FYP_HALF_LIFE_HOURS);

    let weighted_engagement =
        item.likes_count.max(0.0) * 1.5
        + item.comments_count.max(0.0) * 3.0
        + item.reposts_count.max(0.0) * 2.5
        + item.views_count.clamp(0.0, 5000.0) * 0.02;
    let engagement_score = (1.0 + weighted_engagement).log10();

    let trust_boost = if item.author_verified { 0.35 } else { 0.0 };

    // Followed posts, reposts, and collabs appear in FYP with a balanced boost
    let mut affinity_boost = if item.is_followed_source { 0.50 } else { 0.0 };
    if item.is_liked_author {
        affinity_boost += 0.20;
    }

    let learned_topic_boost = (item.topic_affinity * 0.65).clamp(-2.2, 2.8);
    let learned_creator_boost = (item.creator_affinity * 0.45).clamp(-1.8, 2.2);
    let learned_format_boost = (item.format_affinity * 0.15).clamp(-0.4, 0.5);

    // Progressive distribution & new-creator fairness (< min_sample_impressions)
    let distribution_boost = if item.perf_impressions < min_sample_impressions {
        0.35
    } else {
        let q = item.perf_quality_score.clamp(0.0, 1.0);
        match item.distribution_stage.as_str() {
            "VIRAL" => 0.9 + (q - 0.5) * 0.8,
            "EXPANDING" => 0.45 + (q - 0.5) * 0.6,
            "COOLED" => -0.75,
            _ => (q - 0.5) * 0.4,
        }
    };

    let city_boost = if item.city_match { 0.25 } else { 0.0 };
    let media_boost = if item.has_media { 0.15 } else { 0.0 };
    let interest_boost = ((item.interest_hits as f64) * 0.75).min(1.8);
    let less_penalty = if item.less_like_this { 2.5 } else { 0.0 };

    (recency_score * 2.0)
        + (engagement_score * (0.4 + 0.6 * recency_score))
        + trust_boost
        + affinity_boost
        + learned_topic_boost
        + learned_creator_boost
        + learned_format_boost
        + distribution_boost
        + city_boost
        + media_boost
        + interest_boost
        - less_penalty
}

/// Scores and diversifies FYP candidates in Rust without owning DB/auth state.
pub fn rank_fyp_candidates(
    candidates: &[FypCandidateInput],
    ctx: &FypContextInput,
) -> Result<Vec<FypRankedItem>, EngineError> {
    if candidates.len() > MAX_FEED_ITEMS {
        return Err(EngineError::limit_exceeded("FYP candidate batch exceeds MAX_FEED_ITEMS."));
    }
    if candidates.is_empty() {
        return Ok(Vec::new());
    }

    let mut base_scored: Vec<(u32, &FypCandidateInput, f64)> = candidates
        .iter()
        .enumerate()
        .map(|(idx, c)| (idx as u32, c, score_fyp_candidate(c, ctx.min_sample_impressions)))
        .collect();

    base_scored.sort_by(|a, b| b.2.total_cmp(&a.2).then_with(|| a.0.cmp(&b.0)));

    let mut author_seen: HashMap<&str, usize> = HashMap::with_capacity(base_scored.len());
    let mut topic_seen: HashMap<&str, usize> = HashMap::with_capacity(base_scored.len());
    let mut followed_seen: usize = 0;

    let mut diversified: Vec<FypRankedItem> = Vec::with_capacity(base_scored.len());
    for (idx, item, base) in base_scored {
        let a_cnt = author_seen.entry(item.author_id.as_str()).or_insert(0);
        let author_penalty = (*a_cnt as f64) * 0.40;
        *a_cnt += 1;

        let topic_penalty = if item.primary_topic.is_empty() {
            0.0
        } else {
            let t_cnt = topic_seen.entry(item.primary_topic.as_str()).or_insert(0);
            let pen = ((*t_cnt).saturating_sub(1) as f64) * 0.18;
            *t_cnt += 1;
            pen
        };

        // Keep followed posts/reposts/collabs in FYP, but dampen excess beyond soft cap
        let followed_penalty = if item.is_followed_source {
            let excess = followed_seen.saturating_sub(ctx.max_followed_before_dampen);
            followed_seen += 1;
            (excess as f64) * 0.45
        } else {
            0.0
        };

        diversified.push(FypRankedItem {
            index: idx,
            id: item.id.clone(),
            score: base - author_penalty - topic_penalty - followed_penalty,
        });
    }

    diversified.sort_by(|a, b| b.score.total_cmp(&a.score).then_with(|| a.index.cmp(&b.index)));
    if ctx.limit > 0 && diversified.len() > ctx.limit {
        diversified.truncate(ctx.limit);
    }
    Ok(diversified)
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

    #[test]
    fn test_fyp_ranking_personalization_and_followed_moderation() {
        let base_item = FypCandidateInput {
            id: "crypto".into(),
            author_id: "a1".into(),
            age_hours: 1.0,
            likes_count: 2.0,
            comments_count: 1.0,
            reposts_count: 0.0,
            views_count: 40.0,
            author_verified: true,
            is_followed_source: false,
            is_liked_author: false,
            has_media: false,
            city_match: false,
            interest_hits: 0,
            less_like_this: false,
            topic_affinity: 2.5,
            creator_affinity: 1.0,
            format_affinity: 0.2,
            perf_impressions: 20,
            perf_quality_score: 0.72,
            distribution_stage: "EXPANDING".into(),
            primary_topic: "crypto".into(),
        };
        let mut skipped = base_item.clone();
        skipped.id = "fashion".into();
        skipped.author_id = "a2".into();
        skipped.topic_affinity = -1.8;
        skipped.creator_affinity = -1.0;
        skipped.distribution_stage = "COOLED".into();
        skipped.primary_topic = "fashion".into();

        let ranked = rank_fyp_candidates(&[skipped, base_item], &FypContextInput::default()).unwrap();
        assert_eq!(ranked[0].id, "crypto");
        assert_eq!(ranked[1].id, "fashion");
        assert!(ranked[0].score > ranked[1].score);
    }
}
