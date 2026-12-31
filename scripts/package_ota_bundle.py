# -*- coding: utf-8 -*-
"""
生成：
1. public/apple-touch-icon.png (180x180)、icon-192.png、icon-512.png（iOS 主屏幕 & PWA 图标）
2. docs/ota/bundle-v<version>.zip（瘦身全量热更新包，剔除无用网页图标）
   + docs/ota/delta-v<version>.zip（极速增量包，复用本地 KaTeX 字体与宠物图片，体积减半）
3. docs/app/（完整离线 iOS PWA 独立桌面版，直接托管在 https://knowsea.github.io/wenzhi-memo/app/）
"""
import hashlib
import json
import os
import shutil
import sys
import zipfile
import fitz

BASE = r"C:\Users\admin\wenzhi-memo"
DIST_DIR = os.path.join(BASE, "dist")
DOCS_APP_DIR = os.path.join(BASE, "docs", "app")
DOCS_OTA_DIR = os.path.join(BASE, "docs", "ota")
BASELINE_FILE = os.path.join(BASE, "scripts", ".apk_baseline_hashes.json")
OTA_EXCLUDE_NAMES = {"icon-source.png", "icon-512.png", "apple-touch-icon.png", "icon-192.png", "favicon.svg"}


def _sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _is_always_in_delta(rel: str) -> bool:
    low = rel.lower()
    if low in ("index.html", "sw.js", "manifest.webmanifest"):
        return True
    if low.startswith("assets/") and (low.endswith(".js") or low.endswith(".css")):
        return True
    return False


def ensure_pwa_icons():
    from PIL import Image

    src_path = os.path.join(BASE, "scripts", "icon-source.png")
    if os.path.isfile(src_path):
        master = Image.open(src_path).convert("RGB")
        targets = [
            ("apple-touch-icon.png", 180),
            ("icon-192.png", 192),
            ("icon-512.png", 512),
        ]
        for name, sz in targets:
            master.resize((sz, sz), Image.LANCZOS).save(os.path.join(BASE, "public", name), "PNG", optimize=True)
        print("Generated PWA & iOS Apple Touch Icons in public/ from icon-source.png")
        return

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


def package_dist(version: str, beta: bool = False, save_baseline_code: int | None = None):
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

    # 2. 打包瘦身全量 OTA 热更新包
    os.makedirs(ota_dir, exist_ok=True)
    zip_name = f"bundle-v{version}.zip"
    zip_path = os.path.join(ota_dir, zip_name)
    cur_hashes: dict[str, str] = {}
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for root, _, files in os.walk(DIST_DIR):
            for fn in files:
                if fn in OTA_EXCLUDE_NAMES:
                    continue
                full = os.path.join(root, fn)
                rel = os.path.relpath(full, DIST_DIR).replace("\\", "/")
                cur_hashes[rel] = _sha256_file(full)
                zf.write(full, rel)
    sz_kb = os.path.getsize(zip_path) / 1024.0
    print(f"Built {'BETA' if beta else 'PROD'} slim full OTA bundle: {zip_path} ({sz_kb:.1f} KB)")

    # 3. 打包极速增量差量包（复用本地 KaTeX 字体与宠物图片）
    if not beta:
        if save_baseline_code is not None:
            baseline = {"apkVersion": version, "apkVersionCode": save_baseline_code, "files": cur_hashes}
            with open(BASELINE_FILE, "w", encoding="utf-8") as bf:
                json.dump(baseline, bf, ensure_ascii=False, indent=2)
        elif os.path.isfile(BASELINE_FILE):
            with open(BASELINE_FILE, "r", encoding="utf-8") as bf:
                baseline = json.load(bf)
        else:
            baseline = {"apkVersion": version, "apkVersionCode": 0, "files": {}}

        base_files: dict[str, str] = baseline.get("files", {})
        delta_name = f"delta-v{version}.zip"
        delta_path = os.path.join(ota_dir, delta_name)
        delta_count = 0
        with zipfile.ZipFile(delta_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as dzf:
            for root, _, files in os.walk(DIST_DIR):
                for fn in files:
                    if fn in OTA_EXCLUDE_NAMES:
                        continue
                    full = os.path.join(root, fn)
                    rel = os.path.relpath(full, DIST_DIR).replace("\\", "/")
                    if _is_always_in_delta(rel) or base_files.get(rel) != cur_hashes.get(rel):
                        dzf.write(full, rel)
                        delta_count += 1
        delta_kb = os.path.getsize(delta_path) / 1024.0
        print(f"Built PROD delta OTA bundle: {delta_path} ({delta_kb:.1f} KB, {delta_count} files)")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "icons"
    if mode == "icons":
        ensure_pwa_icons()
    elif mode == "package":
        ver = sys.argv[2] if len(sys.argv) > 2 else "1.0.5"
        base_code = int(sys.argv[3]) if len(sys.argv) > 3 else None
        package_dist(ver, beta=False, save_baseline_code=base_code)
    elif mode == "package-beta":
        ver = sys.argv[2] if len(sys.argv) > 2 else "1.0.17.1"
        package_dist(ver, beta=True)
