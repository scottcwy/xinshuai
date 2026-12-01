#!/usr/bin/env bash
# 本地 CI 等价发布：在 GitHub Actions 额度不可用时，用本机 Docker 构建/校验/推送
# amd64 生产镜像到 GHCR（等价 .github/workflows/backend-quality.yml 的 image-publish job）。
#
# 用法：
#   scripts/local-image-publish.sh                 # 推送 main 当前提交
#   scripts/local-image-publish.sh <full-sha>      # 推送指定提交（必须等于 main）
#   scripts/local-image-publish.sh --verify        # 推送前先跑 amd64 逻辑验证（build + test）
set -euo pipefail

cd "$(dirname "$0")/.."

VERIFY=0
if [ "${1:-}" = "--verify" ]; then VERIFY=1; shift; fi

REV="${1:-$(git rev-parse main)}"
FULL_SHA="$(git rev-parse main)"
if [ "$FULL_SHA" != "$REV" ]; then
  echo "ERROR: BUILD_REVISION ($REV) != main ($FULL_SHA)" >&2
  exit 1
fi

REGISTRY="ghcr.io"
REPO="scottcwy/xinshuai"
NODE_IMAGE="node:22.22.0-alpine3.22@sha256:7aa86fa052f6e4b101557ccb56717cb4311be1334381f526fe013418fe157384"
PNPM_VERSION="10.30.0"
PNPM_REGISTRY="https://registry.npmjs.org"
VITE_APP_URL="https://sseeaai.com"
TARGETS=(runner worker tools)
# GHCR package suffix per Dockerfile target (matches .github/workflows/backend-quality.yml image-publish matrix).
image_suffix() {
  case "$1" in
    runner) echo app ;;
    *) echo "$1" ;;
  esac
}

echo "==> 发布目标: $REGISTRY/$REPO-{app,worker,tools}:sha-$FULL_SHA + main"
echo "==> BUILD_REVISION=$REV (main=$FULL_SHA)"

# 1) 可选：amd64 逻辑验证（quality 镜像内跑 build + test；该镜像含源码，不发布）
if [ "$VERIFY" = "1" ]; then
  echo "==> 构建 quality 镜像（amd64）用于验证..."
  docker build --platform linux/amd64 \
    --build-arg NODE_IMAGE="$NODE_IMAGE" \
    --build-arg PNPM_VERSION="$PNPM_VERSION" \
    --build-arg DATABASE_PROVIDER=postgres \
    --build-arg PNPM_REGISTRY="$PNPM_REGISTRY" \
    --build-arg BUILD_REVISION="$REV" \
    --build-arg VITE_APP_URL="$VITE_APP_URL" \
    --target quality -t "staraigc-quality:amd64-$REV" .
  echo "==> 在 amd64 quality 镜像内跑 pnpm build + pnpm test ..."
  docker run --platform linux/amd64 --rm \
    -v "$(pwd)/.github:/app/.github:ro" \
    -v "$(pwd)/docs:/app/docs:ro" \
    -v "$(pwd)/deploy:/app/deploy:ro" \
    -v "$(pwd)/.claude:/app/.claude:ro" \
    -v "$(pwd)/.env.example:/app/.env.example:ro" \
    -v "$(pwd)/src/paraglide:/app/src/paraglide:ro" \
    "staraigc-quality:amd64-$REV" sh -c 'cd /app && pnpm build >/dev/null && pnpm test 2>&1 | grep -E "^# (tests|pass|fail)"'
fi

# 2) 构建三个 amd64 生产镜像（CI image-publish 同参数）
for target in "${TARGETS[@]}"; do
  echo "==> build target=$target (linux/amd64)"
  docker build --platform linux/amd64 \
    --build-arg NODE_IMAGE="$NODE_IMAGE" \
    --build-arg PNPM_VERSION="$PNPM_VERSION" \
    --build-arg DATABASE_PROVIDER=postgres \
    --build-arg PNPM_REGISTRY="$PNPM_REGISTRY" \
    --build-arg BUILD_REVISION="$REV" \
    --build-arg VITE_APP_URL="$VITE_APP_URL" \
    --target "$target" -t "staraigc-$target:amd64-$REV" .
done

# 3) 冒烟：架构必须是 x64
for target in "${TARGETS[@]}"; do
  docker run --platform linux/amd64 --rm "staraigc-$target:amd64-$REV" \
    sh -c 'test "$(node -p process.arch)" = "x64"'
  echo "==> smoke OK: $target arch=x64"
done

# 3.5) 发布门禁：镜像不得携带可还原源码
echo "==> 验证镜像不含源码..."
node scripts/verify-image-no-source.mjs \
  "staraigc-runner:amd64-$REV" \
  "staraigc-worker:amd64-$REV" \
  "staraigc-tools:amd64-$REV"

# 4) tag + push（CI metadata: sha-<full> + main）
for target in "${TARGETS[@]}"; do
  suffix="$(image_suffix "$target")"
  docker tag "staraigc-$target:amd64-$REV" "$REGISTRY/$REPO-$suffix:sha-$FULL_SHA"
  docker tag "staraigc-$target:amd64-$REV" "$REGISTRY/$REPO-$suffix:main"
  echo "==> push $REGISTRY/$REPO-$suffix (sha-$FULL_SHA + main)"
  docker push "$REGISTRY/$REPO-$suffix" --all-tags
done

echo "==> 完成: $REGISTRY/$REPO-{app,worker,tools}:sha-$FULL_SHA + main"
