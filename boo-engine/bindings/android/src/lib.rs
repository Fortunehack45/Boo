use boo_cache::{plan_cache_eviction, CacheEntryMeta};
use boo_core::engine_info;
use boo_data::{diff_id_sets, serialize_csv};
use boo_feed::{order_comment_tree, rank_feed_indices, CommentNodeInput, FeedRankInput, FeedRankOptions};
use boo_media::{
    analyze_pixel_forensics, analyze_portrait_face, resize_rgba_bilinear, scan_media_metadata,
    MediaKind,
};
use boo_search::{search_documents, tokenize_post_text};
use jni::objects::{JByteArray, JClass, JString};
use jni::sys::{jboolean, jint, jstring, JNI_TRUE};
use jni::JNIEnv;
use serde::{Deserialize, Serialize};
use std::panic::{catch_unwind, AssertUnwindSafe};

#[derive(Serialize)]
struct JniResponse<T> {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<T>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn ok_json<T: Serialize>(data: T) -> String {
    serde_json::to_string(&JniResponse {
        ok: true,
        data: Some(data),
        error: None,
    })
    .unwrap_or_else(|e| format!("{{\"ok\":false,\"error\":\"Serialization error: {e}\"}}"))
}

fn err_json(msg: impl ToString) -> String {
    serde_json::to_string(&JniResponse::<()> {
        ok: false,
        data: None,
        error: Some(msg.to_string()),
    })
    .unwrap_or_else(|_| "{\"ok\":false,\"error\":\"Native engine error\"}".to_string())
}

fn make_jstring(env: &mut JNIEnv, value: &str) -> jstring {
    match env.new_string(value) {
        Ok(s) => s.into_raw(),
        Err(_) => std::ptr::null_mut(),
    }
}

fn run_jni_string<F>(env: &mut JNIEnv, f: F) -> jstring
where
    F: FnOnce(&mut JNIEnv) -> Result<String, String>,
{
    let result_json = match catch_unwind(AssertUnwindSafe(|| f(env))) {
        Ok(Ok(json)) => json,
        Ok(Err(msg)) => err_json(msg),
        Err(_) => err_json("Native engine panic recovered safely."),
    };
    make_jstring(env, &result_json)
}

fn read_jstring(env: &mut JNIEnv, input: &JString) -> Result<String, String> {
    if input.is_null() {
        return Ok(String::new());
    }
    env.get_string(input)
        .map(|s| s.into())
        .map_err(|e| format!("Invalid JNI string argument: {e}"))
}

fn read_jbytes(env: &JNIEnv, arr: &JByteArray) -> Result<Vec<u8>, String> {
    if arr.is_null() {
        return Err("Null byte array provided to native engine.".to_string());
    }
    env.convert_byte_array(arr)
        .map_err(|e| format!("Failed to read byte array from JNI: {e}"))
}

// SAFETY: Exported symbol matches ng.boo.app.BooEngineNative#nativeGetEngineInfo() via JNI C ABI.
#[unsafe(no_mangle)]
pub extern "system" fn Java_ng_boo_app_BooEngineNative_nativeGetEngineInfo<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
) -> jstring {
    run_jni_string(&mut env, |_| {
        let target = if cfg!(target_arch = "aarch64") {
            "aarch64-linux-android"
        } else if cfg!(target_arch = "arm") {
            "armv7-linux-androideabi"
        } else if cfg!(target_arch = "x86_64") {
            "x86_64-linux-android"
        } else {
            "android-native"
        };
        Ok(ok_json(engine_info(target)))
    })
}

// SAFETY: Exported symbol matches ng.boo.app.BooEngineNative#nativeScanMediaMetadata(byte[], int, String).
#[unsafe(no_mangle)]
pub extern "system" fn Java_ng_boo_app_BooEngineNative_nativeScanMediaMetadata<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    data: JByteArray<'local>,
    kind: jint,
    filename: JString<'local>,
) -> jstring {
    run_jni_string(&mut env, |env| {
        let bytes = read_jbytes(env, &data)?;
        let fname = read_jstring(env, &filename)?;
        let k = MediaKind::from_u8(kind.clamp(0, 2) as u8);
        let res = scan_media_metadata(&bytes, k, &fname).map_err(|e| e.to_string())?;
        Ok(ok_json(res))
    })
}

// SAFETY: Exported symbol matches ng.boo.app.BooEngineNative#nativeAnalyzePixelForensics(byte[], int, int, int, int, boolean).
#[unsafe(no_mangle)]
pub extern "system" fn Java_ng_boo_app_BooEngineNative_nativeAnalyzePixelForensics<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    rgba: JByteArray<'local>,
    width: jint,
    height: jint,
    natural_width: jint,
    natural_height: jint,
    has_camera_exif: jboolean,
) -> jstring {
    run_jni_string(&mut env, |env| {
        let bytes = read_jbytes(env, &rgba)?;
        if width <= 0 || height <= 0 || natural_width < 0 || natural_height < 0 {
            return Err("Image dimensions must be positive.".to_string());
        }
        let res = analyze_pixel_forensics(
            &bytes,
            width as u32,
            height as u32,
            natural_width as u32,
            natural_height as u32,
            has_camera_exif == JNI_TRUE,
        )
        .map_err(|e| e.to_string())?;
        Ok(ok_json(res))
    })
}

// SAFETY: Exported symbol matches ng.boo.app.BooEngineNative#nativeAnalyzePortraitFace(byte[], int, int).
#[unsafe(no_mangle)]
pub extern "system" fn Java_ng_boo_app_BooEngineNative_nativeAnalyzePortraitFace<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    rgba: JByteArray<'local>,
    width: jint,
    height: jint,
) -> jstring {
    run_jni_string(&mut env, |env| {
        let bytes = read_jbytes(env, &rgba)?;
        if width <= 0 || height <= 0 {
            return Err("Image dimensions must be positive.".to_string());
        }
        let res = analyze_portrait_face(&bytes, width as u32, height as u32)
            .map_err(|e| e.to_string())?;
        Ok(ok_json(res))
    })
}

// SAFETY: Exported symbol matches ng.boo.app.BooEngineNative#nativeResizeRgbaBilinear(byte[], int, int, int, int).
#[unsafe(no_mangle)]
pub extern "system" fn Java_ng_boo_app_BooEngineNative_nativeResizeRgbaBilinear<'local>(
    env: JNIEnv<'local>,
    _class: JClass<'local>,
    rgba: JByteArray<'local>,
    src_w: jint,
    src_h: jint,
    dst_w: jint,
    dst_h: jint,
) -> jni::sys::jbyteArray {
    let res = catch_unwind(AssertUnwindSafe(|| -> Result<jni::sys::jbyteArray, String> {
        let bytes = read_jbytes(&env, &rgba)?;
        if src_w <= 0 || src_h <= 0 || dst_w <= 0 || dst_h <= 0 {
            return Err("Dimensions must be positive.".to_string());
        }
        let out = resize_rgba_bilinear(
            &bytes,
            src_w as u32,
            src_h as u32,
            dst_w as u32,
            dst_h as u32,
        )
        .map_err(|e| e.to_string())?;
        let arr = env
            .byte_array_from_slice(&out)
            .map_err(|e| format!("Failed to allocate return byte array: {e}"))?;
        Ok(arr.into_raw())
    }));
    match res {
        Ok(Ok(arr)) => arr,
        _ => std::ptr::null_mut(),
    }
}

#[derive(Deserialize)]
struct RankFeedPayload {
    items: Vec<FeedRankInput>,
    #[serde(default)]
    options: FeedRankOptions,
}

// SAFETY: Exported symbol matches ng.boo.app.BooEngineNative#nativeRankFeed(String).
#[unsafe(no_mangle)]
pub extern "system" fn Java_ng_boo_app_BooEngineNative_nativeRankFeed<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    payload_json: JString<'local>,
) -> jstring {
    run_jni_string(&mut env, |env| {
        let json_str = read_jstring(env, &payload_json)?;
        let payload: RankFeedPayload =
            serde_json::from_str(&json_str).map_err(|e| format!("Invalid feed JSON: {e}"))?;
        let indices =
            rank_feed_indices(&payload.items, &payload.options).map_err(|e| e.to_string())?;
        Ok(ok_json(indices))
    })
}

// SAFETY: Exported symbol matches ng.boo.app.BooEngineNative#nativeOrderCommentTree(String).
#[unsafe(no_mangle)]
pub extern "system" fn Java_ng_boo_app_BooEngineNative_nativeOrderCommentTree<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    nodes_json: JString<'local>,
) -> jstring {
    run_jni_string(&mut env, |env| {
        let json_str = read_jstring(env, &nodes_json)?;
        let nodes: Vec<CommentNodeInput> =
            serde_json::from_str(&json_str).map_err(|e| format!("Invalid comment tree JSON: {e}"))?;
        let ordered = order_comment_tree(&nodes).map_err(|e| e.to_string())?;
        Ok(ok_json(ordered))
    })
}

// SAFETY: Exported symbol matches ng.boo.app.BooEngineNative#nativeSearchDocuments(String, String, int).
#[unsafe(no_mangle)]
pub extern "system" fn Java_ng_boo_app_BooEngineNative_nativeSearchDocuments<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    query: JString<'local>,
    docs_json: JString<'local>,
    limit: jint,
) -> jstring {
    run_jni_string(&mut env, |env| {
        let q = read_jstring(env, &query)?;
        let d_str = read_jstring(env, &docs_json)?;
        let docs: Vec<String> =
            serde_json::from_str(&d_str).map_err(|e| format!("Invalid documents JSON: {e}"))?;
        let matches =
            search_documents(&q, &docs, limit.max(0) as usize).map_err(|e| e.to_string())?;
        Ok(ok_json(matches))
    })
}

// SAFETY: Exported symbol matches ng.boo.app.BooEngineNative#nativeTokenizePostText(String).
#[unsafe(no_mangle)]
pub extern "system" fn Java_ng_boo_app_BooEngineNative_nativeTokenizePostText<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    text: JString<'local>,
) -> jstring {
    run_jni_string(&mut env, |env| {
        let txt = read_jstring(env, &text)?;
        Ok(ok_json(tokenize_post_text(&txt)))
    })
}

#[derive(Deserialize)]
struct CacheEvictionPayload {
    entries: Vec<CacheEntryMeta>,
    max_total_bytes: usize,
    max_entries: usize,
    now_ms: i64,
}

// SAFETY: Exported symbol matches ng.boo.app.BooEngineNative#nativePlanCacheEviction(String).
#[unsafe(no_mangle)]
pub extern "system" fn Java_ng_boo_app_BooEngineNative_nativePlanCacheEviction<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    payload_json: JString<'local>,
) -> jstring {
    run_jni_string(&mut env, |env| {
        let json_str = read_jstring(env, &payload_json)?;
        let payload: CacheEvictionPayload = serde_json::from_str(&json_str)
            .map_err(|e| format!("Invalid cache eviction JSON: {e}"))?;
        let plan = plan_cache_eviction(
            &payload.entries,
            payload.max_total_bytes,
            payload.max_entries,
            payload.now_ms,
        )
        .map_err(|e| e.to_string())?;
        Ok(ok_json(plan))
    })
}

#[derive(Deserialize)]
struct DiffSetsPayload {
    prev: Vec<String>,
    next: Vec<String>,
}

// SAFETY: Exported symbol matches ng.boo.app.BooEngineNative#nativeDiffIdSets(String).
#[unsafe(no_mangle)]
pub extern "system" fn Java_ng_boo_app_BooEngineNative_nativeDiffIdSets<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    payload_json: JString<'local>,
) -> jstring {
    run_jni_string(&mut env, |env| {
        let json_str = read_jstring(env, &payload_json)?;
        let payload: DiffSetsPayload =
            serde_json::from_str(&json_str).map_err(|e| format!("Invalid diff sets JSON: {e}"))?;
        let diff = diff_id_sets(&payload.prev, &payload.next).map_err(|e| e.to_string())?;
        Ok(ok_json(diff))
    })
}

#[derive(Deserialize)]
struct CsvPayload {
    headers: Vec<String>,
    rows: Vec<Vec<String>>,
}

// SAFETY: Exported symbol matches ng.boo.app.BooEngineNative#nativeSerializeCsv(String).
#[unsafe(no_mangle)]
pub extern "system" fn Java_ng_boo_app_BooEngineNative_nativeSerializeCsv<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    payload_json: JString<'local>,
) -> jstring {
    run_jni_string(&mut env, |env| {
        let json_str = read_jstring(env, &payload_json)?;
        let payload: CsvPayload =
            serde_json::from_str(&json_str).map_err(|e| format!("Invalid CSV JSON: {e}"))?;
        let csv = serialize_csv(&payload.headers, &payload.rows).map_err(|e| e.to_string())?;
        Ok(ok_json(csv))
    })
}
