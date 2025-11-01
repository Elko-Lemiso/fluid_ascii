#!/bin/bash
set -e

echo "Building WASM..."
wasm-pack build --target web --out-dir www/pkg

echo "Build complete!"
