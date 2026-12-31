# -*- coding: utf-8 -*-
"""
使用「自习打卡王 · 咖啡闪卡」卡通形象（library 麻薯团子）生成并同步写入
Web/PWA、Android（含 Adaptive Icon 安全区前景与无接缝深色底）、iOS 以及 knowsea.github.io 下载站全部图标！
"""
import math
import pathlib
from PIL import Image, ImageDraw

BASE = pathlib.Path(r"C:\Users\admin\wenzhi-memo")
PORTAL_ICON = pathlib.Path(r"C:\Users\admin\knowsea.github.io\assets\icon-memo.png")
SRC_MASTER = pathlib.Path(
    r"C:\Users\admin\.t3\userdata\providers\antigravity\ecb94447e50482d34946cd7053adf39f765b06dac5b64301aeb875c015a49d3c\antigravity-acp\brain\2a37593e-78bc-4c9e-9c55-39e7873c2830\mochi_library_coffee_learner_1798722596714.jpg"
)
SAVED_SRC = BASE / "scripts" / "icon-source.png"


def load_master() -> Image.Image:
    if SRC_MASTER.exists():
        im = Image.open(SRC_MASTER).convert("RGBA")
        if im.size != (1024, 1024):
            im = im.resize((1024, 1024), Image.LANCZOS)
        im.save(SAVED_SRC, "PNG", optimize=True)
        return im
    return Image.open(SAVED_SRC).convert("RGBA")


def sample_corner_bg(im: Image.Image) -> tuple[int, int, int, int]:
    w, h = im.size
    pts = [(4, 4), (w - 5, 4), (4, h - 5), (w - 5, h - 5)]
    vals = [im.getpixel(p) for p in pts]
    r = round(sum(v[0] for v in vals) / len(vals))
    g = round(sum(v[1] for v in vals) / len(vals))
    b = round(sum(v[2] for v in vals) / len(vals))
    return (r, g, b, 255)


def make_adaptive_foreground(master: Image.Image, fg_size: int, bg: tuple[int, int, int, int]) -> Image.Image:
    """
    Android 108dp Adaptive Icon foreground:
    - 填满与边缘一致的深色背景，避免圆/圆角矩形/水滴等桌面遮罩与视差动画出现亮边接缝；
    - 主体缩放到 78% 居中，外圈 8% 柔滑羽化融入底色，确保毛线帽、星光、咖啡杯与闪卡稳居 72dp 安全区不被裁切。
    """
    canvas = Image.new("RGBA", (fg_size, fg_size), bg)
    inner = int(round(fg_size * 0.78))
    resized = master.resize((inner, inner), Image.LANCZOS).convert("RGBA")

    # 边缘平滑羽化（避免任何矩形接缝）
    mask = Image.new("L", (inner, inner), 255)
    px = mask.load()
    cx = (inner - 1) / 2.0
    cy = (inner - 1) / 2.0
    r_inner = inner * 0.43
    r_outer = inner * 0.50
    for y in range(inner):
        dy = y - cy
        for x in range(inner):
            dx = x - cx
            dist = math.hypot(dx, dy)
            if dist >= r_outer:
                px[x, y] = 0
            elif dist > r_inner:
                t = (r_outer - dist) / (r_outer - r_inner)
                px[x, y] = int(round(255 * (t * t * (3 - 2 * t))))

    feathered = Image.new("RGBA", (inner, inner), (0, 0, 0, 0))
    feathered.paste(resized, (0, 0), mask)
    off = (fg_size - inner) // 2
    canvas.alpha_composite(feathered, (off, off))
    return canvas


def make_circle_icon(master: Image.Image, size: int) -> Image.Image:
    """高抗锯齿圆形图标（供旧版 Android ic_launcher_round.png 使用）。"""
    scale = 4
    hi = size * scale
    im_hi = master.resize((hi, hi), Image.LANCZOS).convert("RGBA")
    mask_hi = Image.new("L", (hi, hi), 0)
    ImageDraw.Draw(mask_hi).ellipse((0, 0, hi - 1, hi - 1), fill=255)
    out_hi = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    out_hi.paste(im_hi, (0, 0), mask_hi)
    return out_hi.resize((size, size), Image.LANCZOS)


def main():
    master = load_master()
    bg_rgba = sample_corner_bg(master)
    bg_hex = f"#{bg_rgba[0]:02X}{bg_rgba[1]:02X}{bg_rgba[2]:02X}"

    # 1. Web / PWA / iOS Touch Icons
    pub = BASE / "public"
    icon_512 = master.resize((512, 512), Image.LANCZOS).convert("RGB")
    icon_192 = master.resize((192, 192), Image.LANCZOS).convert("RGB")
    apple_180 = master.resize((180, 180), Image.LANCZOS).convert("RGB")
    icon_512.save(pub / "icon-512.png", "PNG", optimize=True)
    icon_192.save(pub / "icon-192.png", "PNG", optimize=True)
    apple_180.save(pub / "apple-touch-icon.png", "PNG", optimize=True)

    # 2. 统一应用下载站 knowsea.github.io 图标
    if PORTAL_ICON.parent.exists():
        icon_192.save(PORTAL_ICON, "PNG", optimize=True)

    # 3. iOS AppIcon (1024x1024 无透明通道 RGB) + iOS public 图标同步
    ios_icon = BASE / "ios" / "App" / "App" / "Assets.xcassets" / "AppIcon.appiconset" / "AppIcon-512@2x.png"
    if ios_icon.parent.exists():
        master.convert("RGB").save(ios_icon, "PNG", optimize=True)
    ios_pub = BASE / "ios" / "App" / "App" / "public"
    if ios_pub.exists():
        icon_512.save(ios_pub / "icon-512.png", "PNG", optimize=True)
        icon_192.save(ios_pub / "icon-192.png", "PNG", optimize=True)
        apple_180.save(ios_pub / "apple-touch-icon.png", "PNG", optimize=True)

    # 4. Android Adaptive Icon 背景色 + 全分辨率 mipmap 图标
    android_res = BASE / "android" / "app" / "src" / "main" / "res"
    bg_xml = android_res / "values" / "ic_launcher_background.xml"
    bg_xml.parent.mkdir(parents=True, exist_ok=True)
    bg_xml.write_text(
        f'<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">{bg_hex}</color>\n</resources>\n',
        encoding="utf-8",
    )

    densities = [
        ("mipmap-mdpi", 48, 108),
        ("mipmap-hdpi", 72, 162),
        ("mipmap-xhdpi", 96, 216),
        ("mipmap-xxhdpi", 144, 324),
        ("mipmap-xxxhdpi", 192, 432),
    ]
    for folder, ic_size, fg_size in densities:
        d = android_res / folder
        if d.is_dir():
            master.resize((ic_size, ic_size), Image.LANCZOS).convert("RGB").save(
                d / "ic_launcher.png", "PNG", optimize=True
            )
            make_circle_icon(master, ic_size).save(
                d / "ic_launcher_round.png", "PNG", optimize=True
            )
            make_adaptive_foreground(master, fg_size, bg_rgba).save(
                d / "ic_launcher_foreground.png", "PNG", optimize=True
            )

    print(f"Generated Library Mochi icons for Web/PWA, Android (bg={bg_hex}), iOS, and knowsea.github.io!")


if __name__ == "__main__":
    main()
