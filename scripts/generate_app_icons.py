# -*- coding: utf-8 -*-
"""
使用 PyMuPDF 渲染可爱的「文职小团子」SVG 图标，并同步写入 Android 和 iOS 全部原生图标资源目录！
"""
import os
import fitz

BASE = r"C:\Users\admin\wenzhi-memo"

ICON_SVG = """<svg width="1024" height="1024" viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
  <rect width="1024" height="1024" fill="#FFF4EC"/>
  <circle cx="512" cy="540" r="390" fill="#FFE6EE" opacity="0.55"/>
  <!-- 飘浮小星 -->
  <path d="M180 260 L198 302 L240 320 L198 338 L180 380 L162 338 L120 320 L162 302 Z" fill="#F59E3F"/>
  <path d="M845 230 L860 266 L896 281 L860 296 L845 332 L830 296 L794 281 L830 266 Z" fill="#F2667D"/>
  <circle cx="820" cy="440" r="22" fill="#4CC38A"/>
  <!-- 底部柔影 -->
  <ellipse cx="512" cy="840" rx="250" ry="48" fill="#EBD7C5" opacity="0.7"/>
  <!-- 糯米团子身体 -->
  <path d="M232 590 C232 390 345 280 512 280 C679 280 792 390 792 590 C792 745 700 825 512 825 C324 825 232 745 232 590 Z"
        fill="#FFFDF9" stroke="#433226" stroke-width="28" stroke-linejoin="round"/>
  <!-- 迷你橄榄薄荷帽 -->
  <path d="M325 335 C340 218 420 170 512 170 C604 170 684 218 699 335 Z"
        fill="#6BBF9B" stroke="#433226" stroke-width="26" stroke-linejoin="round"/>
  <path d="M286 335 C388 302 636 302 738 335 C738 368 636 382 512 382 C388 382 286 368 286 335 Z"
        fill="#4E9E7C" stroke="#433226" stroke-width="24" stroke-linejoin="round"/>
  <!-- 帽徽小金星 -->
  <path d="M512 204 L526 238 L562 241 L535 264 L543 299 L512 280 L481 299 L489 264 L462 241 L498 238 Z"
        fill="#FFD166" stroke="#433226" stroke-width="12" stroke-linejoin="round"/>
  <!-- 腮红 -->
  <ellipse cx="342" cy="602" rx="54" ry="34" fill="#FFB3C0" opacity="0.85"/>
  <ellipse cx="682" cy="602" rx="54" ry="34" fill="#FFB3C0" opacity="0.85"/>
  <!-- 闪亮眼睛 -->
  <circle cx="406" cy="534" r="32" fill="#433226"/>
  <circle cx="394" cy="522" r="11" fill="#FFFFFF"/>
  <circle cx="618" cy="534" r="32" fill="#433226"/>
  <circle cx="606" cy="522" r="11" fill="#FFFFFF"/>
  <!-- 开心微笑 -->
  <path d="M458 604 C470 658 554 658 566 604 Z" fill="#F2667D" stroke="#433226" stroke-width="20" stroke-linejoin="round"/>
</svg>
"""

FOREGROUND_SVG = """<svg width="1024" height="1024" viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
  <g transform="translate(102, 102) scale(0.8)">
    <path d="M232 590 C232 390 345 280 512 280 C679 280 792 390 792 590 C792 745 700 825 512 825 C324 825 232 745 232 590 Z"
          fill="#FFFDF9" stroke="#433226" stroke-width="28" stroke-linejoin="round"/>
    <path d="M325 335 C340 218 420 170 512 170 C604 170 684 218 699 335 Z"
          fill="#6BBF9B" stroke="#433226" stroke-width="26" stroke-linejoin="round"/>
    <path d="M286 335 C388 302 636 302 738 335 C738 368 636 382 512 382 C388 382 286 368 286 335 Z"
          fill="#4E9E7C" stroke="#433226" stroke-width="24" stroke-linejoin="round"/>
    <path d="M512 204 L526 238 L562 241 L535 264 L543 299 L512 280 L481 299 L489 264 L462 241 L498 238 Z"
          fill="#FFD166" stroke="#433226" stroke-width="12" stroke-linejoin="round"/>
    <ellipse cx="342" cy="602" rx="54" ry="34" fill="#FFB3C0" opacity="0.85"/>
    <ellipse cx="682" cy="602" rx="54" ry="34" fill="#FFB3C0" opacity="0.85"/>
    <circle cx="406" cy="534" r="32" fill="#433226"/>
    <circle cx="394" cy="522" r="11" fill="#FFFFFF"/>
    <circle cx="618" cy="534" r="32" fill="#433226"/>
    <circle cx="606" cy="522" r="11" fill="#FFFFFF"/>
    <path d="M458 604 C470 658 554 658 566 604 Z" fill="#F2667D" stroke="#433226" stroke-width="20" stroke-linejoin="round"/>
  </g>
</svg>
"""


def render_svg_to_png(svg_str: str, size: int, out_path: str, alpha: bool = False):
    doc = fitz.open(stream=svg_str.encode("utf-8"), filetype="svg")
    page = doc[0]
    scale = size / 1024.0
    pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=alpha)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    pix.save(out_path)
    doc.close()


def main():
    # 1. Web favicon
    with open(os.path.join(BASE, "public", "favicon.svg"), "w", encoding="utf-8") as f:
        f.write(ICON_SVG)

    # 2. iOS AppIcon (1024x1024)
    ios_icon = os.path.join(BASE, "ios", "App", "App", "Assets.xcassets", "AppIcon.appiconset", "AppIcon-512@2x.png")
    render_svg_to_png(ICON_SVG, 1024, ios_icon, alpha=False)

    # 3. Android mipmap launcher icons + adaptive foreground
    android_res = os.path.join(BASE, "android", "app", "src", "main", "res")
    densities = [
        ("mipmap-mdpi", 48, 108),
        ("mipmap-hdpi", 72, 162),
        ("mipmap-xhdpi", 96, 216),
        ("mipmap-xxhdpi", 144, 324),
        ("mipmap-xxxhdpi", 192, 432),
    ]
    for folder, ic_size, fg_size in densities:
        d = os.path.join(android_res, folder)
        if os.path.isdir(d):
            render_svg_to_png(ICON_SVG, ic_size, os.path.join(d, "ic_launcher.png"), alpha=False)
            render_svg_to_png(ICON_SVG, ic_size, os.path.join(d, "ic_launcher_round.png"), alpha=False)
            render_svg_to_png(FOREGROUND_SVG, fg_size, os.path.join(d, "ic_launcher_foreground.png"), alpha=True)

    # 更新 Android adaptive icon 背景色为柔和奶桃色
    bg_xml = os.path.join(android_res, "values", "ic_launcher_background.xml")
    if os.path.exists(bg_xml):
        with open(bg_xml, "w", encoding="utf-8") as f:
            f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFF4EC</color>\n</resources>\n')

    print("Generated cute 小团子 icons for Web, Android, and iOS!")


if __name__ == "__main__":
    main()
