#!/bin/bash
# 首次推送到 GitHub 并启用 Pages（需已安装 gh 且已 gh auth login）
set -e
cd "$(dirname "$0")/.."

REPO_NAME="${1:-FileTrans}"
VISIBILITY="${2:-public}"

if ! command -v gh &>/dev/null; then
  echo "请先安装 GitHub CLI: brew install gh"
  echo "然后登录: gh auth login"
  exit 1
fi

if ! git rev-parse --git-dir &>/dev/null; then
  git init -b main
  git add -A
  git commit -m "Initial commit" || true
fi

if ! gh repo view "$REPO_NAME" &>/dev/null 2>&1; then
  echo "创建仓库 $REPO_NAME ..."
  gh repo create "$REPO_NAME" --public --source=. --remote=origin --push
else
  git remote remove origin 2>/dev/null || true
  git remote add origin "$(gh repo view "$REPO_NAME" --json url -q .url).git"
  git push -u origin main
fi

echo ""
echo "启用 GitHub Pages（GitHub Actions）..."
gh api -X PUT "repos/$(gh api user -q .login)/$REPO_NAME/pages" \
  -f build_type=workflow \
  -f source[branch]=main \
  -f source[path]=/docs 2>/dev/null || \
gh api -X POST "repos/$(gh api user -q .login)/$REPO_NAME/pages" \
  -f build_type=workflow

echo ""
echo "完成！"
echo "仓库: https://github.com/$(gh api user -q .login)/$REPO_NAME"
echo "Pages 约 1–2 分钟后: https://$(gh api user -q .login).github.io/$REPO_NAME/"
