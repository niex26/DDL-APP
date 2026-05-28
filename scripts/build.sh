#!/bin/bash
set -Eeuo pipefail

COZE_WORKSPACE_PATH="${COZE_WORKSPACE_PATH:-$(pwd)}"

cd "${COZE_WORKSPACE_PATH}"

echo "Installing dependencies..."
pnpm install --frozen-lockfile 2>/dev/null || pnpm install

echo "Building Next.js application..."
pnpm next build

echo "Compiling custom server..."
pnpm tsup src/server.ts --format cjs --outDir dist --clean

echo "Build complete!"
