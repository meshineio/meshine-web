#!/bin/sh
# Build the same Rust revision as the installed TypeScript bindings.
set -eu
cd "$(dirname "$0")/.."
target="$PWD/node_modules/.cache/meshine-runtime"
cargo build --locked --release --target wasm32-unknown-unknown \
  --manifest-path node_modules/@xconnio/app-engine/runtime/Cargo.toml --target-dir "$target"
wasm-bindgen "$target/wasm32-unknown-unknown/release/meshine_runtime.wasm" \
  --target web --out-dir public/meshine-runtime
