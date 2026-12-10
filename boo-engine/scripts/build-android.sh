#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MANIFEST="$ROOT_DIR/boo-engine/Cargo.toml"
OUT_DIR="$ROOT_DIR/client/android/app/src/main/jniLibs"

WITH_X86_64=0
for arg in "$@"; do
  if [ "$arg" = "--with-x86_64" ]; then
    WITH_X86_64=1
  fi
done

if [ -z "${ANDROID_NDK_HOME:-}" ]; then
  SDK_DIR="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/opt/android-sdk}}"
  if [ -d "$SDK_DIR/ndk" ]; then
    LATEST_NDK="$(ls -1d "$SDK_DIR/ndk/"* 2>/dev/null | sort -V | tail -n 1 || true)"
    if [ -n "$LATEST_NDK" ]; then
      export ANDROID_NDK_HOME="$LATEST_NDK"
    fi
  fi
fi

if [ -z "${ANDROID_NDK_HOME:-}" ] || [ ! -d "$ANDROID_NDK_HOME" ]; then
  echo "ERROR: ANDROID_NDK_HOME is not set and no NDK was found under \$ANDROID_HOME/ndk." >&2
  exit 1
fi

echo "[boo-engine] Using ANDROID_NDK_HOME=$ANDROID_NDK_HOME"
mkdir -p "$OUT_DIR"

NDK_TARGETS=(-t arm64-v8a -t armeabi-v7a)
if [ "$WITH_X86_64" -eq 1 ]; then
  NDK_TARGETS+=(-t x86_64)
fi

export RUSTFLAGS="${RUSTFLAGS:-} -C link-arg=-Wl,-z,max-page-size=16384"

(
  cd "$ROOT_DIR/boo-engine"
  cargo ndk \
    "${NDK_TARGETS[@]}" \
    -P 24 \
    -o "$OUT_DIR" \
    build \
    -p boo-engine-android \
    --release
)

echo "[boo-engine] Built Android native shared libraries:"
find "$OUT_DIR" -name "*.so" -exec ls -lh {} +
