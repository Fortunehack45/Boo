use boo_cache::{plan_cache_eviction, CacheEntryMeta};
use boo_data::{diff_id_sets, serialize_csv};
use boo_feed::{rank_feed_indices, FeedRankInput, FeedRankOptions};
use boo_media::{analyze_pixel_forensics, analyze_portrait_face, scan_media_metadata, MediaKind};
use boo_search::{search_documents, tokenize_post_text};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MetadataFixture {
    kind: u8,
    filename: String,
    ascii_payload: String,
    expected_ai_tag: Option<String>,
    expected_has_exif: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FeedFixture {
    items: Vec<FeedRankInput>,
    options: FeedRankOptions,
    expected_indices: Vec<u32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchFixture {
    query: String,
    documents: Vec<String>,
    limit: usize,
    expected_indices: Vec<u32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TokenizeFixture {
    text: String,
    expected_kinds: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CacheFixture {
    now_ms: i64,
    max_total_bytes: usize,
    max_entries: usize,
    entries: Vec<CacheEntryMeta>,
    expected_evict_keys: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiffFixture {
    prev: Vec<String>,
    next: Vec<String>,
    expected_added: Vec<u32>,
    expected_removed: Vec<u32>,
    expected_unchanged: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CsvFixture {
    headers: Vec<String>,
    rows: Vec<Vec<String>>,
    expected: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ContractFixtures {
    metadata_scans: Vec<MetadataFixture>,
    feed_ranking: FeedFixture,
    search: SearchFixture,
    tokenize: TokenizeFixture,
    cache_eviction: CacheFixture,
    diff_sets: DiffFixture,
    csv: CsvFixture,
}

#[test]
fn test_shared_contract_fixtures_native_rust() {
    let raw = include_str!("../../../fixtures/contract_fixtures.json");
    let fixtures: ContractFixtures = serde_json::from_str(raw).expect("valid fixtures JSON");

    for mf in &fixtures.metadata_scans {
        let res = scan_media_metadata(
            mf.ascii_payload.as_bytes(),
            MediaKind::from_u8(mf.kind),
            &mf.filename,
        )
        .unwrap();
        assert_eq!(res.ai_tag, mf.expected_ai_tag);
        assert_eq!(res.has_camera_exif, mf.expected_has_exif);
    }

    let feed_indices =
        rank_feed_indices(&fixtures.feed_ranking.items, &fixtures.feed_ranking.options).unwrap();
    assert_eq!(feed_indices, fixtures.feed_ranking.expected_indices);

    let search_hits = search_documents(
        &fixtures.search.query,
        &fixtures.search.documents,
        fixtures.search.limit,
    )
    .unwrap();
    let hit_indices: Vec<u32> = search_hits.into_iter().map(|h| h.index).collect();
    assert_eq!(hit_indices, fixtures.search.expected_indices);

    let tokens = tokenize_post_text(&fixtures.tokenize.text);
    let token_kinds: Vec<String> = tokens
        .into_iter()
        .map(|t| serde_json::to_value(t.kind).unwrap().as_str().unwrap().to_string())
        .collect();
    assert_eq!(token_kinds, fixtures.tokenize.expected_kinds);

    let plan = plan_cache_eviction(
        &fixtures.cache_eviction.entries,
        fixtures.cache_eviction.max_total_bytes,
        fixtures.cache_eviction.max_entries,
        fixtures.cache_eviction.now_ms,
    )
    .unwrap();
    assert_eq!(plan.evict_keys, fixtures.cache_eviction.expected_evict_keys);

    let diff = diff_id_sets(&fixtures.diff_sets.prev, &fixtures.diff_sets.next).unwrap();
    assert_eq!(diff.added_indices, fixtures.diff_sets.expected_added);
    assert_eq!(diff.removed_indices, fixtures.diff_sets.expected_removed);
    assert_eq!(diff.unchanged_count, fixtures.diff_sets.expected_unchanged);

    let csv = serialize_csv(&fixtures.csv.headers, &fixtures.csv.rows).unwrap();
    assert_eq!(csv, fixtures.csv.expected);

    // Verify synthetic pixel & portrait routines handle valid boundaries cleanly
    let rgba = vec![140u8; 64 * 64 * 4];
    let forensics = analyze_pixel_forensics(&rgba, 64, 64, 1024, 1024, false).unwrap();
    assert!(forensics.ai_score >= 70);
    let portrait = analyze_portrait_face(&rgba, 64, 64).unwrap();
    assert!(!portrait.face_detected);
}
