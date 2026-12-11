#!/usr/bin/env bash
cd "$(dirname "$0")"
./deploy_github_pages.sh
echo ""
read -r -p "Enter キーを押すとウィンドウを閉じます..."
