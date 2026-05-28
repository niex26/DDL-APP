#!/bin/bash
set -Eeuo pipefail

COZE_WORKSPACE_PATH="${COZE_WORKSPACE_PATH:-$(pwd)}"

PORT=5000
DEPLOY_RUN_PORT="${DEPLOY_RUN_PORT:-$PORT}"

cd "${COZE_WORKSPACE_PATH}"

echo "Starting HTTP service on port ${DEPLOY_RUN_PORT} for deploy..."

# Start server (foreground)
PORT=${DEPLOY_RUN_PORT} node dist/server.js
