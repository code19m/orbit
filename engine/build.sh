#!/usr/bin/env bash
# Builds the speech engine into dist/: TinyASR at a pinned commit with tinyasr.patch, behind src/lib.rs.
# Two files: relaxed SIMD is faster, and plain SIMD is for browsers without it. They hear the same but for the odd word.
# Needs git and rustup, which installs the Rust version that rust-toolchain.toml names.
set -euo pipefail
cd "$(dirname "$0")"

COMMIT=39021c5372df3d311c9968583c60331e03ab097b
SOURCE=target/tinyasr

if [ ! -d "$SOURCE/.git" ]; then
  # Without the models, which take more than 1 GB.
  git clone --quiet --filter=blob:none --no-checkout https://github.com/dkaraush/tinyasr "$SOURCE"
fi
rm -rf "$SOURCE/src" # with what the patch added the last time
git -C "$SOURCE" checkout --quiet "$COMMIT" -- src Cargo.toml README.md LICENSE
git -C "$SOURCE" apply "$PWD/tinyasr.patch"

build() { # name, target features
  # Paths of this machine stay out of the files, so every machine builds the same ones.
  local flags="-C target-feature=$2"
  flags="$flags --remap-path-prefix=$PWD=/engine --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo"
  RUSTFLAGS="$flags" cargo build --locked --release --target wasm32-unknown-unknown --target-dir "target/$1"
  mkdir -p dist
  cp "target/$1/wasm32-unknown-unknown/release/orbit_engine.wasm" "dist/$1.wasm"
}
build engine +simd128
build engine-relaxed +simd128,+relaxed-simd
chmod 644 dist/*
ls -l dist
