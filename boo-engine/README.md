# Boo Engine (`boo-engine`)

**Boo Engine** is a shared, memory-safe Rust performance core compiled once and deployed across both:

- **Boo Web (`client/`, `admin/`, `developer-portal/`)** via **WebAssembly** (`wasm32-unknown-unknown` + `wasm-bindgen` + off-main-thread Web Workers), and
- **Boo Android (`client/android/`, `ng.boo.app`)** via **Native Android JNI shared libraries** (`arm64-v8a` & `armeabi-v7a`, 16 KB page-size aligned, via `cargo-ndk` + `BooEnginePlugin`).

Rust is an **additive performance acceleration layer** — React 19, TypeScript 7, Vite 8, Java 21, Capacitor 9, and Node.js 22 / Express 5 remain completely unchanged, and every Rust-powered path automatically degrades to a TypeScript/JavaScript fallback if WASM or JNI native loading is unavailable.

---

## Architecture Overview

```text
+-------------------------------------------------------------------------+
|                    React 19 / TypeScript UI & Hooks                     |
|         (client/            admin/             developer-portal/)       |
+-------------------------------+-----------------------------------------+
                                |
                                v
+-------------------------------------------------------------------------+
|              Boo Engine TypeScript Facade & Capability Router           |
|              src/engine/index.ts (Native JNI -> WASM -> JS)             |
+------------------+----------------------------------+-------------------+
                   | (Web Browser)                    | (Android Capacitor)
                   v                                  v
+----------------------------------+    +---------------------------------+
|   ES Web Worker + Transferable   |    |    BooEnginePlugin.java         |
|   ArrayBuffer RPC (engine.worker)|    |    (2-thread background pool)   |
+------------------+---------------+    +----------------+----------------+
                   |                                     |
                   v                                     v
+----------------------------------+    +---------------------------------+
|   boo-engine-web (wasm-bindgen)  |    |   BooEngineNative.java (JNI)    |
|   boo_engine_web_bg.wasm         |    |   libboo_engine_android.so      |
+------------------+---------------+    +----------------+----------------+
                   |                                     |
                   +------------------+------------------+
                                      |
                                      v
+-------------------------------------------------------------------------+
|                       Shared Portable Rust Workspace                    |
| boo-core | boo-media | boo-feed | boo-search | boo-cache | boo-data     |
+-------------------------------------------------------------------------+
```

---

## Cargo Workspace Structure

| Crate / Path | Role |
|---|---|
| `crates/boo-core` | Shared error types (`EngineError`), deterministic FNV-1a 64 hashing, ASCII case-insensitive scanner, buffer/dimension validation (`#![forbid(unsafe_code)]`) |
| `crates/boo-media` | Binary SynthID / C2PA / AI generator metadata & camera EXIF scanner (`image`, `video`, `audio`), Laplacian & saturation pixel forensics, portrait skin/symmetry/contrast CV analyzer, bilinear RGBA scaler (`#![forbid(unsafe_code)]`) |
| `crates/boo-feed` | Feed index ranking (`trending` = `views + likes * 3`, `engagement`, `recent`), deduplication, and iterative DFS comment thread tree flattening |
| `crates/boo-search` | Query whitespace/case normalization, multi-term scored search matching, Unicode-safe post text tokenizer (`url`, `mention`, `hashtag`, `cashtag`, `custom_emoji`, `text`) |
| `crates/boo-cache` | TTL expiry and LRU byte/entry budget eviction planner (`plan_cache_eviction`) and key prefix filtering |
| `crates/boo-data` | Order-preserving string deduplication (`dedupe_strings`), O(n) ID set diffing (`diff_id_sets`), `@handle` normalization, RFC-4180 CSV serializer (`serialize_csv`) |
| `bindings/web` | `wasm-bindgen` cdylib exporting JSON & typed-array entrypoints to Vite ES Web Workers (`boo-engine-web`) |
| `bindings/android` | `jni` (`0.21`) cdylib exporting `Java_ng_boo_app_BooEngineNative_*` wrapped in `std::panic::catch_unwind` (`boo-engine-android`) |
| `fixtures/contract_fixtures.json` | Single source of truth test fixtures shared across Native Rust tests and Node/WASM parity tests |
| `tests/cross_platform_test.mjs` | Cross-platform contract parity & malformed-input test suite running against the compiled `.wasm` binary |
| `benches/engine_bench.mjs` | Identical-dataset JavaScript vs WebAssembly benchmark runner |

---

## Prerequisites & Toolchain

Pinned toolchain in [`boo-engine/rust-toolchain.toml`](./rust-toolchain.toml):

- **Rust**: `1.100.0` (channel `1.100.0`, profile `minimal`)
- **Targets**:
  - `wasm32-unknown-unknown`
  - `aarch64-linux-android`
  - `armv7-linux-androideabi`
  - `x86_64-linux-android` (optional emulator testing)
- **CLI Tools**:
  - `wasm-bindgen-cli` **0.2.130** (must match `wasm-bindgen = "=0.2.130"` in `bindings/web/Cargo.toml`)
  - `cargo-ndk` **4.1.2**
- **Android NDK**: `28.2.13676358` (minimum Android SDK API level **24**, compiled with `-C link-arg=-Wl,-z,max-page-size=16384` for 16 KB ELF alignment)

Install prerequisites locally:

```bash
rustup toolchain install 1.100.0
rustup target add --toolchain 1.100.0 wasm32-unknown-unknown aarch64-linux-android armv7-linux-androideabi
cargo install wasm-bindgen-cli --version 0.2.130 --locked
cargo install cargo-ndk --version 4.1.2 --locked
```

---

## Build, Test & Benchmark Commands

All commands work from the repository root (`OS/`):

```bash
# 1. Build WebAssembly release package and sync into client/, admin/, developer-portal/
./boo-engine/scripts/build-wasm.sh
# or: npm run engine:wasm

# 2. Build Android native .so libraries (arm64-v8a & armeabi-v7a) into client/android/app/src/main/jniLibs/
./boo-engine/scripts/build-android.sh
# Optional emulator ABI: ./boo-engine/scripts/build-android.sh --with-x86_64
# or: npm run engine:android

# 3. Run all Rust unit + native contract tests AND Node/WASM cross-platform parity tests
npm run engine:test

# 4. Run JS vs WebAssembly benchmark comparison
npm run engine:bench

# 5. Run native Rust release benchmarks
cargo test --manifest-path boo-engine/Cargo.toml -p boo-engine-web --release --test native_bench -- --ignored --nocapture
```

---

## Benchmark Summary & Dispatch Thresholds

Measured on identical datasets in this workspace (`Node v22.23.5` V8 for JS/WASM; `rustc 1.100.0 --release` x86_64 for Native proxy):

| Operation | JS Baseline | WASM (`wasm32`) | Native Rust (`--release`) | Production Routing Decision |
|---|---:|---:|---:|---|
| `scanMediaMetadata` (270 KB) | `23.725 ms` | `11.005 ms` (**2.16x**) | `7.242 ms` (**3.28x**) | **Active (WASM Worker / Android JNI)** — off main thread & 2–3x faster |
| `analyzePixelForensics` (192x192) | `1.092 ms` | `0.802 ms` (**1.36x**) | `0.468 ms` (**2.33x**) | **Active (WASM Worker / Android JNI)** — off main thread & 1.3–2.3x faster |
| `analyzePortraitFace` (160x160) | `0.513 ms` | `0.710 ms` (0.72x) | `0.459 ms` (**1.12x**) | **Active (WASM Worker / Android JNI)** — faster natively & eliminates UI frame drops |
| `resizeRgba` (1080->320) | `6.549 ms` | `10.171 ms` (0.64x) | `5.859 ms` (**1.12x**) | Canvas `drawImage` remains primary; exposed for non-Canvas raw buffer helpers |
| `rankFeed` (n=50 / 500 / 2000) | `0.012 / 0.195 / 0.561 ms` | `0.170 / 0.918 / 3.485 ms` | `0.001 / 0.021 / 0.107 ms` | **Retain JS `< 5,000` items** (avoids JSON serde cost); offload huge batches |
| `searchDocuments` (n=100 / 500 / 2000) | `0.058 / 0.082 / 0.271 ms` | `0.251 / 1.035 / 3.902 ms` | `0.033 / 0.169 / 0.712 ms` | **Retain JS `< 2,500` docs** (instant keystrokes); offload large corpora |
| `planCacheEviction` (200 entries) | `0.020 ms` | `0.226 ms` | `0.007 ms` | **Retain JS `< 500` entries**; reserve WASM/Native for bulk stores |
| `serializeCsv` (2000 rows) | `3.235 ms` | `6.052 ms` | `0.826 ms` (**3.92x**) | **Retain JS `< 1,500` rows**; offload huge Admin CSV exports to Web Worker |

### Why `panic = "unwind"` in `[profile.release]`?

`bindings/android` guards every JNI entry point with `std::panic::catch_unwind(...)` so no unexpected panic can unwind across the C/JNI ABI boundary into Android's ART VM. Setting `panic = "abort"` would bypass `catch_unwind` and abort the Android process. Binary footprint remains compact (`269.76 kB` raw / `103.60 kB` gzip WASM; `579 KB` `arm64-v8a` & `420 KB` `armeabi-v7a` `.so`).

---

## Security & Fallback Guarantees

- **Zero Secrets in Rust/WASM:** Access tokens, refresh tokens, Android Keystore keys, E2EE passphrases, webhook secrets, and API keys stay strictly inside TypeScript session managers and Java Android Keystore (`BooSecureStoragePlugin`).
- **Safe Media Slicing:** `client/src/utils/mediaAuthenticity.ts` reads only head (`160–200 KB`) and tail (`32–64 KB`) slices via `Blob.slice()` instead of loading full multi-megabyte video files before scanning.
- **No Single Point of Failure:** If `WebAssembly`, `Web Worker`, `.wasm` fetch, or `System.loadLibrary("boo_engine_android")` fails on any browser or OEM device, `BooPerformanceEngine` logs zero unhandled rejections and switches transparently to pure JS fallbacks.
