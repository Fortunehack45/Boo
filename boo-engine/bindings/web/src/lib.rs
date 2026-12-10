use boo_cache::{plan_cache_eviction, CacheEntryMeta};
use boo_core::engine_info;
use boo_data::{dedupe_strings, diff_id_sets, serialize_csv};
use boo_feed::{order_comment_tree, rank_feed_indices, CommentNodeInput, FeedRankInput, FeedRankOptions};
use boo_media::{
    analyze_pixel_forensics, analyze_portrait_face, resize_rgba_bilinear as core_resize_rgba,
    scan_media_metadata, MediaKind,
};
use boo_search::{search_documents, tokenize_post_text};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct WasmResponse<T> {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<T>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn ok_json<T: Serialize>(data: T) -> String {
    serde_json::to_string(&WasmResponse {
        ok: true,
        data: Some(data),
        error: None,
    })
    .unwrap_or_else(|e| format!("{{\"ok\":false,\"error\":\"Serialization error: {e}\"}}"))
}

fn err_json(msg: impl ToString) -> String {
    serde_json::to_string(&WasmResponse::<()> {
        ok: false,
        data: None,
        error: Some(msg.to_string()),
    })
    .unwrap_or_else(|_| "{\"ok\":false,\"error\":\"Engine error\"}".to_string())
}

#[wasm_bindgen]
pub fn engine_info_json() -> String {
    ok_json(engine_info("wasm32-unknown-unknown"))
}

#[wasm_bindgen]
pub fn scan_media_metadata_json(bytes: &[u8], kind: u8, filename: &str) -> String {
    match scan_media_metadata(bytes, MediaKind::from_u8(kind), filename) {
        Ok(res) => ok_json(res),
        Err(e) => err_json(e),
    }
}

#[wasm_bindgen]
pub fn analyze_pixel_forensics_json(
    rgba: &[u8],
    width: u32,
    height: u32,
    natural_width: u32,
    natural_height: u32,
    has_camera_exif: bool,
) -> String {
    match analyze_pixel_forensics(rgba, width, height, natural_width, natural_height, has_camera_exif) {
        Ok(res) => ok_json(res),
        Err(e) => err_json(e),
    }
}

#[wasm_bindgen]
pub fn analyze_portrait_face_json(rgba: &[u8], width: u32, height: u32) -> String {
    match analyze_portrait_face(rgba, width, height) {
        Ok(res) => ok_json(res),
        Err(e) => err_json(e),
    }
}

#[wasm_bindgen]
pub fn resize_rgba_bilinear(
    rgba: &[u8],
    src_w: u32,
    src_h: u32,
    dst_w: u32,
    dst_h: u32,
) -> Result<Vec<u8>, JsValue> {
    core_resize_rgba(rgba, src_w, src_h, dst_w, dst_h).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[derive(Deserialize)]
struct RankFeedPayload {
    items: Vec<FeedRankInput>,
    #[serde(default)]
    options: FeedRankOptions,
}

#[wasm_bindgen]
pub fn rank_feed_json(payload_json: &str) -> String {
    let payload: RankFeedPayload = match serde_json::from_str(payload_json) {
        Ok(p) => p,
        Err(e) => return err_json(format!("Invalid feed payload: {e}")),
    };
    match rank_feed_indices(&payload.items, &payload.options) {
        Ok(indices) => ok_json(indices),
        Err(e) => err_json(e),
    }
}

#[wasm_bindgen]
pub fn order_comment_tree_json(nodes_json: &str) -> String {
    let nodes: Vec<CommentNodeInput> = match serde_json::from_str(nodes_json) {
        Ok(n) => n,
        Err(e) => return err_json(format!("Invalid comment nodes payload: {e}")),
    };
    match order_comment_tree(&nodes) {
        Ok(ordered) => ok_json(ordered),
        Err(e) => err_json(e),
    }
}

#[wasm_bindgen]
pub fn search_documents_json(query: &str, docs_json: &str, limit: u32) -> String {
    let docs: Vec<String> = match serde_json::from_str(docs_json) {
        Ok(d) => d,
        Err(e) => return err_json(format!("Invalid documents JSON: {e}")),
    };
    match search_documents(query, &docs, limit as usize) {
        Ok(matches) => ok_json(matches),
        Err(e) => err_json(e),
    }
}

#[wasm_bindgen]
pub fn tokenize_post_text_json(text: &str) -> String {
    ok_json(tokenize_post_text(text))
}

#[derive(Deserialize)]
struct CacheEvictionPayload {
    entries: Vec<CacheEntryMeta>,
    max_total_bytes: usize,
    max_entries: usize,
    now_ms: i64,
}

#[wasm_bindgen]
pub fn plan_cache_eviction_json(payload_json: &str) -> String {
    let payload: CacheEvictionPayload = match serde_json::from_str(payload_json) {
        Ok(p) => p,
        Err(e) => return err_json(format!("Invalid cache eviction payload: {e}")),
    };
    match plan_cache_eviction(
        &payload.entries,
        payload.max_total_bytes,
        payload.max_entries,
        payload.now_ms,
    ) {
        Ok(plan) => ok_json(plan),
        Err(e) => err_json(e),
    }
}

#[derive(Deserialize)]
struct DiffSetsPayload {
    prev: Vec<String>,
    next: Vec<String>,
}

#[wasm_bindgen]
pub fn diff_id_sets_json(payload_json: &str) -> String {
    let payload: DiffSetsPayload = match serde_json::from_str(payload_json) {
        Ok(p) => p,
        Err(e) => return err_json(format!("Invalid diff sets payload: {e}")),
    };
    match diff_id_sets(&payload.prev, &payload.next) {
        Ok(diff) => ok_json(diff),
        Err(e) => err_json(e),
    }
}

#[derive(Deserialize)]
struct DedupeStringsPayload {
    items: Vec<String>,
    #[serde(default)]
    case_insensitive: bool,
}

#[wasm_bindgen]
pub fn dedupe_strings_json(payload_json: &str) -> String {
    let payload: DedupeStringsPayload = match serde_json::from_str(payload_json) {
        Ok(p) => p,
        Err(e) => return err_json(format!("Invalid dedupe payload: {e}")),
    };
    match dedupe_strings(&payload.items, payload.case_insensitive) {
        Ok(kept) => ok_json(kept),
        Err(e) => err_json(e),
    }
}

#[derive(Deserialize)]
struct CsvPayload {
    headers: Vec<String>,
    rows: Vec<Vec<String>>,
}

#[wasm_bindgen]
pub fn serialize_csv_json(payload_json: &str) -> String {
    let payload: CsvPayload = match serde_json::from_str(payload_json) {
        Ok(p) => p,
        Err(e) => return err_json(format!("Invalid CSV payload: {e}")),
    };
    match serialize_csv(&payload.headers, &payload.rows) {
        Ok(csv) => ok_json(csv),
        Err(e) => err_json(e),
    }
}
