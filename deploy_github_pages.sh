#!/usr/bin/env bash
set -euo pipefail

REPO_NAME="${1:-speakscene-100}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "============================================================"
echo "  SpeakScene 100 — GitHub Pages 自動デプロイ"
echo "============================================================"

if ! command -v gh >/dev/null 2>&1; then
  export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "エラー: GitHub CLI (gh) が見つかりません。'brew install gh' でインストールしてください。"
  exit 1
fi

# 1. GitHub 認証チェック（期限切れならブラウザ認証を実行）
if ! gh auth status -h github.com >/dev/null 2>&1; then
  echo "🔑 GitHub へのログインが必要です。ブラウザが開いたら承認してください..."
  gh auth login -h github.com -p https --web
fi

GH_USER="$(gh api user --jq '.login')"
echo "✅ GitHub アカウント: ${GH_USER}"

# 2. 未コミットの変更があればコミット
if [ -n "$(git status --porcelain)" ]; then
  git add -A
  git commit -m "Update SpeakScene 100 for GitHub Pages"
fi

# 3. リポジトリ作成＆プッシュ
if gh repo view "${GH_USER}/${REPO_NAME}" >/dev/null 2>&1; then
  echo "📦 既存リポジトリ ${GH_USER}/${REPO_NAME} にプッシュしています..."
  if ! git remote get-url origin >/dev/null 2>&1; then
    git remote add origin "https://github.com/${GH_USER}/${REPO_NAME}.git"
  fi
  git push -u origin main
else
  echo "📦 公開リポジトリ ${GH_USER}/${REPO_NAME} を新規作成してプッシュしています..."
  gh repo create "${REPO_NAME}" --public --source=. --remote=origin --push
fi

# 4. GitHub Pages を有効化 (main ブランチ / ルート)
echo "🌐 GitHub Pages を有効化しています..."
if gh api "repos/${GH_USER}/${REPO_NAME}/pages" >/dev/null 2>&1; then
  echo "ℹ️ GitHub Pages はすでに有効です。"
else
  gh api -X POST "repos/${GH_USER}/${REPO_NAME}/pages" \
    -f "build_type=legacy" \
    -f "source[branch]=main" \
    -f "source[path]=/" >/dev/null
  echo "✅ GitHub Pages を有効化しました！"
fi

PAGES_URL="https://${GH_USER}.github.io/${REPO_NAME}/"
echo ""
echo "============================================================"
echo "🎉 デプロイ完了！（初回公開の反映まで約 30〜60 秒かかります）"
echo "📱 永続 URL (Macを閉じていても24時間アクセス可能):"
echo "   ${PAGES_URL}"
echo "============================================================"
