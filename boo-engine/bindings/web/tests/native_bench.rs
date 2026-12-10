use boo_cache::{plan_cache_eviction, CacheEntryMeta};
use boo_data::serialize_csv;
use boo_feed::{rank_feed_indices, FeedRankInput, FeedRankMode, FeedRankOptions};
use boo_media::{
    analyze_pixel_forensics, analyze_portrait_face, resize_rgba_bilinear, scan_media_metadata,
    MediaKind,
};
use boo_search::search_documents;
use std::hint::black_box;
use std::time::Instant;

fn bench<F: FnMut()>(label: &str, iterations: u32, warmup: u32, mut f: F) {
    for _ in 0..warmup {
        f();
    }
    let start = Instant::now();
    for _ in 0..iterations {
        f();
    }
    let elapsed = start.elapsed();
    let avg_ms = (elapsed.as_secs_f64() * 1000.0) / f64::from(iterations);
    println!("{label:<38} | {avg_ms:.3} ms avg ({iterations} iters)");
}

#[test]
#[ignore]
fn native_rust_release_benchmark() {
    let mut media_buf = vec![65u8; 270_336];
    let tag = b"Google Veo encoder SynthID";
    media_buf[250_000..250_000 + tag.len()].copy_from_slice(tag);

    let mut rgba_192 = vec![0u8; 192 * 192 * 4];
    for i in 0..(192 * 192) {
        rgba_192[i * 4] = ((i * 13) & 255) as u8;
        rgba_192[i * 4 + 1] = ((i * 29) & 255) as u8;
        rgba_192[i * 4 + 2] = ((i * 47) & 255) as u8;
        rgba_192[i * 4 + 3] = 255;
    }

    let rgba_160 = rgba_192[..(160 * 160 * 4)].to_vec();

    let mut rgba_1080 = vec![0u8; 1080 * 1080 * 4];
    for chunk in rgba_1080.chunks_exact_mut(4) {
        chunk[0] = 200;
        chunk[1] = 140;
        chunk[2] = 110;
        chunk[3] = 255;
    }

    let make_feed = |n: usize| -> Vec<FeedRankInput> {
        (0..n)
            .map(|i| FeedRankInput {
                id: format!("post_{i}"),
                original_post_id: None,
                created_at_ms: 1_700_000_000_000 + (i as i64) * 1000,
                views_count: ((i * 37) % 10000) as i64,
                likes_count: ((i * 11) % 500) as i64,
                reposts_count: (i % 20) as i64,
                comments_count: (i % 35) as i64,
                author_verified: i % 4 == 0,
                subscribers_only: false,
            })
            .collect()
    };

    let make_docs = |n: usize| -> Vec<String> {
        (0..n)
            .map(|i| {
                if i % 7 == 0 {
                    format!("Lagos Nigeria tech community creator #{i} building @boo_app")
                } else {
                    format!("Post {i} sharing daily updates from Abuja and Port Harcourt")
                }
            })
            .collect()
    };

    println!("\n=== Boo Engine Native Rust (--release) Benchmark ===");
    bench("scan_media_metadata (270KB)", 40, 5, || {
        black_box(scan_media_metadata(&media_buf, MediaKind::Video, "video.mp4").unwrap());
    });
    bench("analyze_pixel_forensics (192x192)", 40, 5, || {
        black_box(analyze_pixel_forensics(&rgba_192, 192, 192, 1024, 1024, false).unwrap());
    });
    bench("analyze_portrait_face (160x160)", 40, 5, || {
        black_box(analyze_portrait_face(&rgba_160, 160, 160).unwrap());
    });
    bench("resize_rgba_bilinear (1080->320)", 15, 3, || {
        black_box(resize_rgba_bilinear(&rgba_1080, 1080, 1080, 320, 320).unwrap());
    });

    for n in [50usize, 500, 2000] {
        let feed = make_feed(n);
        let opts = FeedRankOptions {
            mode: FeedRankMode::Trending,
            dedupe: false,
            verified_only: false,
            exclude_subscribers_only: false,
            limit: 50,
        };
        bench(&format!("rank_feed_indices (n={n})"), if n >= 1000 { 15 } else { 40 }, 3, || {
            black_box(rank_feed_indices(&feed, &opts).unwrap());
        });
    }

    for n in [100usize, 500, 2000] {
        let docs = make_docs(n);
        bench(&format!("search_documents (n={n})"), if n >= 1000 { 15 } else { 40 }, 3, || {
            black_box(search_documents("lagos nigeria", &docs, 50).unwrap());
        });
    }

    let csv_headers = vec![
        "id".to_string(),
        "username".to_string(),
        "email".to_string(),
        "bio".to_string(),
        "created_at".to_string(),
    ];
    let csv_rows: Vec<Vec<String>> = (0..2000)
        .map(|i| {
            vec![
                format!("u_{i}"),
                format!("user_{i}"),
                format!("user_{i}@boo.ng"),
                format!("Hello \"Boo\" community from Lagos #{i}, writing safe CSV"),
                "2026-12-10T00:00:00Z".to_string(),
            ]
        })
        .collect();
    bench("serialize_csv (2000 rows)", 15, 2, || {
        black_box(serialize_csv(&csv_headers, &csv_rows).unwrap());
    });

    let cache_entries: Vec<CacheEntryMeta> = (0..200)
        .map(|i| CacheEntryMeta {
            key: format!("boo_cache:v1:k_{i}"),
            timestamp_ms: 1_700_000_000_000 + i * 100,
            byte_size: 4096,
            ttl_ms: 600_000,
        })
        .collect();
    bench("plan_cache_eviction (200 entries)", 40, 5, || {
        black_box(
            plan_cache_eviction(&cache_entries, 500_000, 120, 1_700_000_050_000).unwrap(),
        );
    });
}
