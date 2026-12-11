#!/usr/bin/env bash
set -euo pipefail

REPO_NAME="${1:-speakscene-100}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

echo "============================================================"
echo "  SpeakScene 100 — GitHub Pages 自動デプロイ"
echo "============================================================"

if ! command -v gh >/dev/null 2>&1; then
  echo "エラー: GitHub CLI (gh) が見つかりません。'brew install gh' でインストールしてください。"
  exit 1
fi

# 1. GitHub 認証チェック（期限切れ・未ログインならブラウザ認証を実行）
if ! gh auth status -h github.com >/dev/null 2>&1; then
  echo ""
  echo "🔑 GitHub の再ログインが必要です。"
  echo "   表示される 8桁のワンタイムコード をコピーして Enter を押し、"
  echo "   開いたブラウザに貼り付けて Authorize を押してください。"
  echo ""
  gh auth login -h github.com -p https --web
fi

GH_USER="$(gh api user --jq '.login')"
echo "✅ GitHub アカウント確認完了: ${GH_USER}"

# 2. 未コミットの変更があればコミット
if [ -n "$(git status --porcelain)" ]; then
  git add -A
  git -c user.name="${GH_USER}" -c user.email="${GH_USER}@users.noreply.github.com" \
    commit -m "Update SpeakScene 100 for GitHub Pages"
fi

# 3. リポジトリ作成＆プッシュ
if gh repo view "${GH_USER}/${REPO_NAME}" >/dev/null 2>&1; then
  echo "📦 既存リポジトリ ${GH_USER}/${REPO_NAME} にプッシュしています..."
  if ! git remote get-url origin >/dev/null 2>&1; then
    git remote add origin "https://github.com/${GH_USER}/${REPO_NAME}.git"
  fi
  gh auth setup-git -h github.com >/dev/null 2>&1 || true
  git push -u origin main
else
  echo "📦 公開リポジトリ ${GH_USER}/${REPO_NAME} を新規作成してプッシュしています..."
  gh auth setup-git -h github.com >/dev/null 2>&1 || true
  gh repo create "${REPO_NAME}" --public --source=. --remote=origin --push
fi

# 4. GitHub Pages を確実な JSON ペイロードで有効化
echo "🌐 GitHub Pages を有効化しています..."
if gh api "repos/${GH_USER}/${REPO_NAME}/pages" >/dev/null 2>&1; then
  echo "ℹ️ GitHub Pages はすでに有効です。最新ビルドをリクエストします..."
  gh api -X POST "repos/${GH_USER}/${REPO_NAME}/pages/builds" >/dev/null 2>&1 || true
else
  gh api -X POST "repos/${GH_USER}/${REPO_NAME}/pages" --input - <<'JSON' >/dev/null
{
  "build_type": "legacy",
  "source": {
    "branch": "main",
    "path": "/"
  }
}
JSON
  echo "✅ GitHub Pages を有効化しました！"
fi

PAGES_URL="https://${GH_USER}.github.io/${REPO_NAME}/"
echo ""
echo "⏳ GitHub Pages の公開反映を待っています（通常 30〜90 秒）..."
for i in $(seq 1 24); do
  CODE="$(curl -s -o /dev/null -w "%{http_code}" "${PAGES_URL}" || true)"
  if [ "$CODE" = "200" ]; then
    echo ""
    echo "============================================================"
    echo "🎉 公開完了！今すぐスマホからアクセスできます！"
    echo "📱 URL: ${PAGES_URL}"
    echo "============================================================"
    exit 0
  fi
  printf "."
  sleep 5
done

echo ""
echo "============================================================"
echo "ℹ️ GitHub 側でビルド中です。あと 1〜2 分ほどで開けるようになります："
echo "📱 URL: ${PAGES_URL}"
echo "============================================================"
