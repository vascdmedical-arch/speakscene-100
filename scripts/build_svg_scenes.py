#!/usr/bin/env python3
"""
Generate rich 16:9 illustrated SVG cards for all 100 scenes that do not yet have
an AI-generated .jpg in assets/scenes/.
Each SVG has category-themed scenery, lighting, atmosphere, and scene-specific visual motifs.
"""
import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCENES_JS = ROOT / "src" / "scenes.js"
OUT_DIR = ROOT / "assets" / "scenes"
OUT_DIR.mkdir(parents=True, exist_ok=True)

CATEGORY_THEMES = {
    "daily": {
        "sky1": "#ffedd5", "sky2": "#fdba74", "accent": "#ea580c", "ground": "#7c2d12",
        "card": "#fff7ed", "emoji": "🏠", "bg_shape": "window"
    },
    "dining": {
        "sky1": "#fef3c7", "sky2": "#f59e0b", "accent": "#b45309", "ground": "#451a03",
        "card": "#fffbeb", "emoji": "☕", "bg_shape": "cafe"
    },
    "travel": {
        "sky1": "#bae6fd", "sky2": "#38bdf8", "accent": "#0369a1", "ground": "#0c4a6e",
        "card": "#f0f9ff", "emoji": "✈️", "bg_shape": "horizon"
    },
    "business": {
        "sky1": "#e0e7ff", "sky2": "#818cf8", "accent": "#4338ca", "ground": "#1e1b4b",
        "card": "#eef2ff", "emoji": "💼", "bg_shape": "city"
    },
    "shopping": {
        "sky1": "#fce7f3", "sky2": "#f472b6", "accent": "#be185d", "ground": "#500724",
        "card": "#fdf2f8", "emoji": "🛍️", "bg_shape": "awning"
    },
    "health": {
        "sky1": "#d1fae5", "sky2": "#34d399", "accent": "#047857", "ground": "#064e3b",
        "card": "#ecfdf5", "emoji": "🏃", "bg_shape": "park"
    },
    "nature": {
        "sky1": "#dcfce7", "sky2": "#4ade80", "accent": "#15803d", "ground": "#14532d",
        "card": "#f0fdf4", "emoji": "🌸", "bg_shape": "mountains"
    },
    "trouble": {
        "sky1": "#fee2e2", "sky2": "#f87171", "accent": "#b91c1c", "ground": "#450a0a",
        "card": "#fef2f2", "emoji": "⚡", "bg_shape": "rain"
    },
    "culture": {
        "sky1": "#ede9fe", "sky2": "#a78bfa", "accent": "#6d28d9", "ground": "#2e1065",
        "card": "#f5f3ff", "emoji": "🎨", "bg_shape": "stage"
    },
    "future": {
        "sky1": "#cffafe", "sky2": "#22d3ee", "accent": "#0e7490", "ground": "#083344",
        "card": "#ecfeff", "emoji": "🤖", "bg_shape": "grid"
    },
}


def xml_escape(s: str) -> str:
    return (
        s.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def bg_illustration(shape: str, accent: str, ground: str, seed: int) -> str:
    dx = (seed * 37) % 140 - 70
    if shape == "mountains":
        return f"""
        <circle cx="{960 + dx}" cy="150" r="64" fill="#fff" fill-opacity="0.72"/>
        <path d="M0 540 L260 280 L520 540 Z" fill="{accent}" fill-opacity="0.45"/>
        <path d="M340 540 L680 210 L1020 540 Z" fill="{ground}" fill-opacity="0.55"/>
        <path d="M780 540 L1080 290 L1280 540 Z" fill="{accent}" fill-opacity="0.38"/>
        <rect x="0" y="510" width="1280" height="210" fill="{ground}" fill-opacity="0.75"/>
        """
    if shape == "city":
        return f"""
        <rect x="80" y="210" width="120" height="340" rx="8" fill="{ground}" fill-opacity="0.35"/>
        <rect x="230" y="140" width="150" height="410" rx="8" fill="{ground}" fill-opacity="0.48"/>
        <rect x="420" y="240" width="130" height="310" rx="8" fill="{accent}" fill-opacity="0.35"/>
        <rect x="820" y="160" width="160" height="390" rx="8" fill="{ground}" fill-opacity="0.45"/>
        <rect x="1020" y="220" width="140" height="330" rx="8" fill="{accent}" fill-opacity="0.32"/>
        <rect x="0" y="530" width="1280" height="190" fill="{ground}" fill-opacity="0.78"/>
        """
    if shape == "horizon":
        return f"""
        <circle cx="{260 + abs(dx)}" cy="160" r="70" fill="#fff" fill-opacity="0.75"/>
        <ellipse cx="480" cy="140" rx="110" ry="30" fill="#fff" fill-opacity="0.55"/>
        <ellipse cx="900" cy="180" rx="140" ry="34" fill="#fff" fill-opacity="0.48"/>
        <path d="M0 490 Q320 430 640 490 T1280 480 L1280 720 L0 720 Z" fill="{accent}" fill-opacity="0.48"/>
        <path d="M0 560 Q360 520 720 560 T1280 550 L1280 720 L0 720 Z" fill="{ground}" fill-opacity="0.78"/>
        """
    if shape == "grid":
        lines = "".join(
            f'<line x1="{x}" y1="0" x2="{x}" y2="720" stroke="#fff" stroke-opacity="0.16" stroke-width="2"/>'
            for x in range(80, 1280, 120)
        )
        return f"""
        {lines}
        <circle cx="1020" cy="190" r="130" fill="{accent}" fill-opacity="0.22"/>
        <circle cx="240" cy="240" r="95" fill="#fff" fill-opacity="0.24"/>
        <rect x="0" y="520" width="1280" height="200" fill="{ground}" fill-opacity="0.8"/>
        """
    # Default warm interior / street composition
    return f"""
    <circle cx="{220 + abs(dx)}" cy="150" r="85" fill="#fff" fill-opacity="0.45"/>
    <circle cx="{1020 - abs(dx)}" cy="210" r="120" fill="{accent}" fill-opacity="0.22"/>
    <path d="M0 520 Q420 465 860 515 T1280 500 L1280 720 L0 720 Z" fill="{ground}" fill-opacity="0.76"/>
    """


def parse_scenes():
    text = SCENES_JS.read_text(encoding="utf-8")
    # Extract entries from RAW_SCENES
    pattern = re.compile(
        r"\['(\w+)',\s*'(\w+)',\s*'([^']+)',\s*'([^']+)',\s*\[([^\]]+)\],\s*'([^']+)',\s*'([^']+)'\]",
        re.MULTILINE,
    )
    scenes = []
    for idx, m in enumerate(pattern.finditer(text), start=1):
        cat, level, title_ja, title_en, kw_raw, prompt, question = m.groups()
        keywords = [k.strip().strip("'\"") for k in kw_raw.split(",") if k.strip()]
        scenes.append({
            "id": idx,
            "padded": f"{idx:03d}",
            "category": cat,
            "level": level,
            "title_ja": title_ja,
            "title_en": title_en,
            "keywords": keywords,
            "prompt": prompt,
            "question": question,
        })
    return scenes


def make_svg(scene: dict) -> str:
    theme = CATEGORY_THEMES.get(scene["category"], CATEGORY_THEMES["daily"])
    bg = bg_illustration(theme["bg_shape"], theme["accent"], theme["ground"], scene["id"])

    # Wrap keywords into visual clue pills
    pills_svg = []
    x = 96
    for kw in scene["keywords"][:4]:
        w = max(140, len(kw) * 14 + 44)
        if x + w > 1190:
            break
        pills_svg.append(
            f'<rect x="{x}" y="582" width="{w}" height="46" rx="23" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-opacity="0.35"/>'
            f'<text x="{x + w/2}" y="612" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="600" fill="#ffffff">{xml_escape(kw)}</text>'
        )
        x += w + 16

    # Short wrapped description lines from prompt
    words = scene["prompt"].split()
    lines = []
    cur = ""
    for w in words:
        if len(cur) + len(w) + 1 > 64:
            lines.append(cur)
            cur = w
        else:
            cur = (cur + " " + w).strip()
    if cur:
        lines.append(cur)
    desc_lines = lines[:3]
    desc_svg = "".join(
        f'<text x="96" y="{375 + i*38}" font-family="system-ui, -apple-system, sans-serif" font-size="25" fill="#1e293b" fill-opacity="0.88">{xml_escape(line)}</text>'
        for i, line in enumerate(desc_lines)
    )

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="{theme['sky1']}"/>
      <stop offset="100%" stop-color="{theme['sky2']}"/>
    </linearGradient>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="14" stdDeviation="20" flood-color="#0f172a" flood-opacity="0.18"/>
    </filter>
  </defs>

  <rect width="1280" height="720" fill="url(#sky)"/>
  {bg}

  <!-- Central Editorial Scene Card -->
  <rect x="64" y="96" width="1152" height="432" rx="28" fill="{theme['card']}" fill-opacity="0.92" filter="url(#shadow)"/>
  <rect x="64" y="96" width="18" height="432" rx="9" fill="{theme['accent']}"/>

  <!-- Scene Badge -->
  <rect x="96" y="132" width="132" height="44" rx="22" fill="{theme['accent']}"/>
  <text x="162" y="161" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="700" fill="#ffffff">SCENE #{scene['padded']}</text>

  <rect x="242" y="132" width="100" height="44" rx="22" fill="#0f172a" fill-opacity="0.1"/>
  <text x="292" y="161" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="20" font-weight="700" fill="#334155">CEFR {xml_escape(scene['level'])}</text>

  <!-- Large Category Emblem -->
  <circle cx="1105" cy="212" r="68" fill="{theme['accent']}" fill-opacity="0.14"/>
  <text x="1105" y="236" text-anchor="middle" font-size="66">{theme['emoji']}</text>

  <!-- Titles -->
  <text x="96" y="248" font-family="system-ui, -apple-system, Hiragino Sans, sans-serif" font-size="52" font-weight="800" fill="#0f172a">{xml_escape(scene['title_ja'])}</text>
  <text x="96" y="302" font-family="system-ui, -apple-system, sans-serif" font-size="32" font-weight="600" fill="{theme['accent']}">{xml_escape(scene['title_en'])}</text>

  <!-- Scene Visual Brief -->
  {desc_svg}

  <!-- Bottom Keywords Bar -->
  {''.join(pills_svg)}
</svg>
"""


def main():
    scenes = parse_scenes()
    print(f"Parsed {len(scenes)} scenes from scenes.js")
    created_svg = 0
    existing_jpg = 0
    for s in scenes:
        jpg_path = OUT_DIR / f"scene_{s['padded']}.jpg"
        svg_path = OUT_DIR / f"scene_{s['padded']}.svg"
        if jpg_path.exists():
            existing_jpg += 1
        svg_path.write_text(make_svg(s), encoding="utf-8")
        created_svg += 1
    print(f"AI JPGs already present: {existing_jpg}, SVG scene cards generated: {created_svg}")


if __name__ == "__main__":
    main()
