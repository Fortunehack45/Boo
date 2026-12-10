#![forbid(unsafe_code)]

use boo_feed::{rank_fyp_candidates, FypCandidateInput, FypContextInput};
use serde::Deserialize;
use wasm_bindgen::prelude::*;

#[derive(Deserialize)]
struct FypRankRequest {
    candidates: Vec<FypCandidateInput>,
    #[serde(default)]
    context: FypContextInput,
}

#[wasm_bindgen(js_name = rankFypCandidates)]
pub fn rank_fyp_candidates_wasm(payload_json: &str) -> Result<String, JsValue> {
    let req: FypRankRequest = serde_json::from_str(payload_json)
        .map_err(|e| JsValue::from_str(&format!("Invalid FYP payload JSON: {e}")))?;
    let ranked = rank_fyp_candidates(&req.candidates, &req.context)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_json::to_string(&ranked)
        .map_err(|e| JsValue::from_str(&format!("Failed to serialize FYP output: {e}")))
}
