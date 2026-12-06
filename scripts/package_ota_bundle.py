# -*- coding: utf-8 -*-
"""
生成：
1. public/apple-touch-icon.png (180x180)、icon-192.png、icon-512.png（iOS 主屏幕 & PWA 图标）
2. docs/ota/bundle-v<version>.zip（~200KB 极速前端热更新包，供 Android/iOS 原生 OTA 使用）
3. docs/app/（完整离线 iOS PWA 独立桌面版，直接托管在 https://knowsea.github.io/wenzhi-memo/app/）
"""
import os
import shutil
import sys
import zipfile
import fitz

BASE = r"C:\Users\admin\wenzhi-memo"
DIST_DIR = os.path.join(BASE, "dist")
DOCS_APP_DIR = os.path.join(BASE, "docs", "app")
DOCS_OTA_DIR = os.path.join(BASE, "docs", "ota")


def ensure_pwa_icons():
    svg_path = os.path.join(BASE, "public", "favicon.svg")
    with open(svg_path, "rb") as f:
        svg_bytes = f.read()
    targets = [
        ("apple-touch-icon.png", 180),
        ("icon-192.png", 192),
        ("icon-512.png", 512),
    ]
    for name, sz in targets:
        doc = fitz.open(stream=svg_bytes, filetype="svg")
        pix = doc[0].get_pixmap(matrix=fitz.Matrix(sz / 1024.0, sz / 1024.0), alpha=False)
        pix.save(os.path.join(BASE, "public", name))
        doc.close()
    print("Generated PWA & iOS Apple Touch Icons in public/")


def package_dist(version: str, beta: bool = False):
    if not os.path.isdir(DIST_DIR):
        raise SystemExit("dist/ not found; run npm run build first")

    app_dir = os.path.join(BASE, "docs", "beta") if beta else DOCS_APP_DIR
    ota_dir = os.path.join(BASE, "docs", "beta", "ota") if beta else DOCS_OTA_DIR

    # 1. 发布 PWA 静态站（beta 独立发布到 docs/beta/，完全不碰正式版 docs/app/）
    os.makedirs(app_dir, exist_ok=True)
    for name in os.listdir(app_dir):
        if beta and name in ("ota", "version.json"):
            continue
        p = os.path.join(app_dir, name)
        if os.path.isdir(p):
            shutil.rmtree(p)
        else:
            os.remove(p)
    for name in os.listdir(DIST_DIR):
        src = os.path.join(DIST_DIR, name)
        dst = os.path.join(app_dir, name)
        if os.path.isdir(src):
            shutil.copytree(src, dst)
        else:
            shutil.copy2(src, dst)
    print(f"Synced {'BETA' if beta else 'PROD'} iOS/Web PWA app to {app_dir}")

    # 2. 打包 ~340KB OTA 热更新压缩包
    os.makedirs(ota_dir, exist_ok=True)
    zip_name = f"bundle-v{version}.zip"
    zip_path = os.path.join(ota_dir, zip_name)
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for root, _, files in os.walk(DIST_DIR):
            for fn in files:
                full = os.path.join(root, fn)
                rel = os.path.relpath(full, DIST_DIR).replace("\\", "/")
                zf.write(full, rel)
    sz_kb = os.path.getsize(zip_path) / 1024.0
    print(f"Built {'BETA' if beta else 'PROD'} OTA bundle: {zip_path} ({sz_kb:.1f} KB)")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "icons"
    if mode == "icons":
        ensure_pwa_icons()
    elif mode == "package":
        ver = sys.argv[2] if len(sys.argv) > 2 else "1.0.5"
        package_dist(ver, beta=False)
    elif mode == "package-beta":
        ver = sys.argv[2] if len(sys.argv) > 2 else "1.0.17.1"
        package_dist(ver, beta=True)
