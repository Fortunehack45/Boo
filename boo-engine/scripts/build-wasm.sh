#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MANIFEST="$ROOT_DIR/boo-engine/Cargo.toml"
WASM_TARGET="wasm32-unknown-unknown"
CLIENT_OUT="$ROOT_DIR/client/src/engine/wasm-pkg"
ADMIN_OUT="$ROOT_DIR/admin/src/engine/wasm-pkg"
DEV_OUT="$ROOT_DIR/developer-portal/src/engine/wasm-pkg"

echo "[boo-engine] Building WebAssembly release binary..."
cargo build \
  --manifest-path "$MANIFEST" \
  -p boo-engine-web \
  --target "$WASM_TARGET" \
  --release

WASM_INPUT="$ROOT_DIR/boo-engine/target/$WASM_TARGET/release/boo_engine_web.wasm"
if [ ! -f "$WASM_INPUT" ]; then
  echo "ERROR: Expected WASM artifact not found at $WASM_INPUT" >&2
  exit 1
fi

mkdir -p "$CLIENT_OUT" "$ADMIN_OUT" "$DEV_OUT"

echo "[boo-engine] Running wasm-bindgen..."
wasm-bindgen \
  --target web \
  --out-dir "$CLIENT_OUT" \
  --out-name boo_engine_web \
  "$WASM_INPUT"

# Remove wasm-bindgen's generated .gitignore so Vercel/Render Node-only builds always include wasm-pkg
rm -f "$CLIENT_OUT/.gitignore"

# Optional wasm-opt pass if installed
if command -v wasm-opt >/dev/null 2>&1; then
  echo "[boo-engine] Optimizing WASM binary with wasm-opt -O3..."
  wasm-opt -O3 "$CLIENT_OUT/boo_engine_web_bg.wasm" -o "$CLIENT_OUT/boo_engine_web_bg.wasm"
fi

# Sync identical WASM package into Admin Console and Developer Portal
for DEST in "$ADMIN_OUT" "$DEV_OUT"; do
  rm -rf "$DEST"
  mkdir -p "$DEST"
  cp -R "$CLIENT_OUT/." "$DEST/"
done

WASM_FILE="$CLIENT_OUT/boo_engine_web_bg.wasm"
RAW_BYTES=$(wc -c < "$WASM_FILE" | tr -d ' ')
GZIP_BYTES=$(gzip -9 -c "$WASM_FILE" | wc -c | tr -d ' ')
echo "[boo-engine] Built WASM package cleanly:"
echo "  - $CLIENT_OUT/boo_engine_web_bg.wasm (${RAW_BYTES} bytes raw, ${GZIP_BYTES} bytes gzip)"
echo "  - Synced to $ADMIN_OUT"
echo "  - Synced to $DEV_OUT"
