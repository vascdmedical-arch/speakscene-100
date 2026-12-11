#!/usr/bin/env python3
"""
Batch-generate high-resolution AI illustrations for all remaining scenes using
Gemini API (gemini-nano-banana-2.1) with Python standard library only.

Usage:
  GEMINI_API_KEY="AIza..." python3 scripts/generate_ai_images.py
  GEMINI_API_KEY="AIza..." python3 scripts/generate_ai_images.py --limit 10
"""
import argparse
import base64
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCENES_JS = ROOT / "src" / "scenes.js"
OUT_DIR = ROOT / "assets" / "scenes"
MODEL = "gemini-nano-banana-2.1"


def parse_scenes():
    text = SCENES_JS.read_text(encoding="utf-8")
    pattern = re.compile(
        r"\['(\w+)',\s*'(\w+)',\s*'([^']+)',\s*'([^']+)',\s*\[([^\]]+)\],\s*'([^']+)',\s*'([^']+)'\]",
        re.MULTILINE,
    )
    scenes = []
    for idx, m in enumerate(pattern.finditer(text), start=1):
        cat, level, title_ja, title_en, kw_raw, prompt, question = m.groups()
        scenes.append({
            "id": idx,
            "padded": f"{idx:03d}",
            "title_ja": title_ja,
            "title_en": title_en,
            "prompt": prompt,
        })
    return scenes


def generate_image(api_key: str, prompt: str, model: str = MODEL) -> bytes:
    url = f"https://generativelanguage.googleapis.com/v1beta/interactions?key={api_key}"
    full_prompt = (
        f"16:9 widescreen warm vivid editorial illustration for English picture description practice. "
        f"NO text, NO labels, NO letters, NO watermarks. Scene: {prompt}"
    )
    payload = {
        "model": model,
        "input": full_prompt,
        "response_modalities": ["image"],
        "generation_config": {
            "image_config": {
                "aspect_ratio": "16:9",
            }
        },
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    # Search for image output in Interactions API response
    for output in data.get("outputs", []):
        if output.get("type") == "image" and output.get("data"):
            return base64.b64decode(output["data"])
    for step in data.get("steps", []):
        for item in step.get("content", []):
            if item.get("type") == "image" and item.get("data"):
                return base64.b64decode(item["data"])

    raise RuntimeError(f"No image data in response: {str(data)[:300]}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=100, help="Max images to generate in this run")
    parser.add_argument("--delay", type=float, default=1.2, help="Seconds between API calls")
    parser.add_argument("--model", default=MODEL, help="Gemini image model ID")
    args = parser.parse_args()

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        env_path = ROOT / ".env"
        if env_path.exists():
            for line in env_path.read_text(encoding="utf-8").splitlines():
                if line.startswith("GEMINI_API_KEY="):
                    api_key = line.split("=", 1)[1].strip().strip('"').strip("'")
                    break

    if not api_key:
        print("Error: GEMINI_API_KEY が設定されていません。", file=sys.stderr)
        print('実行例: GEMINI_API_KEY="AIza..." python3 scripts/generate_ai_images.py', file=sys.stderr)
        sys.exit(1)

    scenes = parse_scenes()
    pending = [s for s in scenes if not (OUT_DIR / f"scene_{s['padded']}.jpg").exists()]
    print(f"全100シーン中、AI画像未生成: {len(pending)}件（生成済み: {100 - len(pending)}件）")

    generated = 0
    for s in pending[: args.limit]:
        out_path = OUT_DIR / f"scene_{s['padded']}.jpg"
        print(f"[{generated + 1}/{min(len(pending), args.limit)}] Generating scene_{s['padded']} ({s['title_ja']})...", flush=True)
        try:
            img_bytes = generate_image(api_key, s["prompt"], model=args.model)
            out_path.write_bytes(img_bytes)
            generated += 1
            print(f"  -> Saved {out_path.name} ({len(img_bytes):,} bytes)")
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", errors="replace")
            print(f"  -> HTTP {e.code}: {body[:240]}", file=sys.stderr)
            if e.code == 429:
                print("レート制限に達しました。少し待ってから再実行してください。", file=sys.stderr)
                break
        except Exception as e:
            print(f"  -> Failed: {e}", file=sys.stderr)
        time.sleep(args.delay)

    print(f"完了: 今回 {generated} 枚を生成しました。")


if __name__ == "__main__":
    main()
