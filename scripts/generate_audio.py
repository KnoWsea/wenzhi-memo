# -*- coding: utf-8 -*-
"""
老丢丢背诵 - 多音色真人级 AI 语音 MP3 批量生成脚本（基于微软 Edge Neural TTS，免费）

用法:
  1) 生成全部 5 套风格音色的 30 条精选测试样本:
     python -X utf8 scripts/generate_audio.py --sample --voices all
  2) 仅生成指定音色（如 xiaoxiao,yunyang）的 30 条样本:
     python -X utf8 scripts/generate_audio.py --sample --voices xiaoxiao,yunyang
  3) 为全部题库生成/补齐指定音色:
     python -X utf8 scripts/generate_audio.py --all --voices xiaoxiao,yunxi
"""
import argparse
import asyncio
import json
import os
import re
import shutil
import time
import edge_tts

REPO_ROOT = r"C:\Users\admin\wenzhi-memo"
BANK_PATH = os.path.join(REPO_ROOT, "src", "data", "knowledge-bank.json")
AUDIO_DIR = os.path.join(REPO_ROOT, "docs", "audio")
MANIFEST_JSON = os.path.join(AUDIO_DIR, "manifest.json")
MANIFEST_TS = os.path.join(REPO_ROOT, "src", "data", "audioManifest.ts")

VOICE_PRESETS = [
    {
        "id": "xiaoxiao",
        "voice": "zh-CN-XiaoxiaoNeural",
        "name": "晓晓",
        "tag": "温柔女声",
        "desc": "自然亲切，久听不累",
    },
    {
        "id": "yunxi",
        "voice": "zh-CN-YunxiNeural",
        "name": "云希",
        "tag": "阳光男声",
        "desc": "清亮流畅，听书人气王",
    },
    {
        "id": "yunyang",
        "voice": "zh-CN-YunyangNeural",
        "name": "云扬",
        "tag": "播音男声",
        "desc": "沉稳新闻腔，超配时政",
    },
    {
        "id": "xiaoyi",
        "voice": "zh-CN-XiaoyiNeural",
        "name": "晓伊",
        "tag": "元气女声",
        "desc": "轻快甜美，提神解困",
    },
    {
        "id": "xiaobei",
        "voice": "zh-CN-liaoning-XiaobeiNeural",
        "name": "晓北",
        "tag": "东北幽默",
        "desc": "自带东北味，背书解乏",
    },
]
VOICE_BY_ID = {v["id"]: v for v in VOICE_PRESETS}

SAMPLE_IDS = [
    # 第一章 马克思主义理论（10条挖空）
    "kp-0001", "kp-0002", "kp-0003", "kp-0004", "kp-0005",
    "kp-0006", "kp-0007", "kp-0008", "kp-0009", "kp-0010",
    # 第四章 考前预测与时政热点（10条挖空）
    "kp-0531", "kp-0532", "kp-0533", "kp-0534", "kp-0535",
    "kp-0536", "kp-0537", "kp-0538", "kp-0539", "kp-0540",
    # 第五章 时政大点兵（7单选 + 3多选）
    "kp-0619", "kp-0620", "kp-0621", "kp-0622", "kp-0623",
    "kp-0624", "kp-0625", "kp-0633", "kp-0634", "kp-0755",
]


def trim_tip(tip: str, max_chars: int = 110) -> str:
    t = re.sub(r"\s+", " ", (tip or "").strip())
    if not t:
        return ""
    if len(t) <= max_chars:
        return t
    parts = re.split(r"(?<=[。！？])", t)
    out = ""
    for p in parts:
        if len(out) + len(p) <= max_chars:
            out += p
        else:
            break
    if out:
        return out
    return t[:max_chars].rstrip("，、；：") + "。"


def build_speech_text(item: dict) -> str:
    """将挖空题/选择题转为最适合听背（磨耳朵）的自然中文播报稿。"""
    if item.get("kind") == "choice" and item.get("options"):
        stem = re.sub(r"\s+", " ", (item.get("content") or "").strip())
        spoken_stem = re.sub(r"[（(]\s*[）)]", "……", stem)
        opt_map = {o["key"]: o["text"] for o in item["options"]}
        ans_keys = item.get("correctAnswers") or []
        ans_texts = [opt_map[k] for k in ans_keys if k in opt_map]

        prefix = "多选题。" if item.get("multi") or len(ans_keys) > 1 else ""
        if len(ans_texts) > 1:
            ans_part = f"正确答案有{len(ans_texts)}项：{'；'.join(ans_texts)}。"
        elif ans_texts:
            ans_part = f"正确答案是：{ans_texts[0]}。"
        else:
            ans_part = f"正确答案是：{''.join(ans_keys)}。"

        tip = trim_tip(item.get("examTip") or "", max_chars=95)
        if tip and len(tip) >= 12 and (not ans_texts or tip != ans_texts[0]):
            return f"{prefix}{spoken_stem} {ans_part}解析：{tip}"
        return f"{prefix}{spoken_stem} {ans_part}"

    return re.sub(r"\s+", " ", (item.get("content") or "").strip())


def migrate_legacy_flat_mp3s():
    """将旧版平铺在 docs/audio/kp-*.mp3 的晓晓音频无损迁入 docs/audio/xiaoxiao/"""
    target_dir = os.path.join(AUDIO_DIR, "xiaoxiao")
    os.makedirs(target_dir, exist_ok=True)
    moved = 0
    for fn in os.listdir(AUDIO_DIR):
        if fn.startswith("kp-") and fn.endswith(".mp3"):
            src = os.path.join(AUDIO_DIR, fn)
            dst = os.path.join(target_dir, fn)
            if not os.path.exists(dst):
                shutil.move(src, dst)
            else:
                os.remove(src)
            moved += 1
    if moved:
        print(f"已迁移 {moved} 条旧晓晓音频至 docs/audio/xiaoxiao/")


async def synth_one(item: dict, voice_preset: dict, sem: asyncio.Semaphore, force: bool = False):
    kp_id = item["id"]
    vid = voice_preset["id"]
    vdir = os.path.join(AUDIO_DIR, vid)
    os.makedirs(vdir, exist_ok=True)
    out_path = os.path.join(vdir, f"{kp_id}.mp3")
    if not force and os.path.exists(out_path) and os.path.getsize(out_path) > 1024:
        return vid, kp_id, "skipped", os.path.getsize(out_path)

    text = build_speech_text(item)
    async with sem:
        for attempt in range(3):
            try:
                comm = edge_tts.Communicate(text=text, voice=voice_preset["voice"], rate="+0%")
                await comm.save(out_path)
                sz = os.path.getsize(out_path)
                if sz > 1024:
                    return vid, kp_id, "ok", sz
            except Exception as err:
                if attempt == 2:
                    raise RuntimeError(f"TTS failed for {vid}/{kp_id}: {err}") from err
                await asyncio.sleep(1.2 * (attempt + 1))
    return vid, kp_id, "failed", 0


def write_manifests():
    os.makedirs(AUDIO_DIR, exist_ok=True)
    voices_ids_map = {}
    all_union = set()
    total_bytes = 0

    for vp in VOICE_PRESETS:
        vid = vp["id"]
        vdir = os.path.join(AUDIO_DIR, vid)
        ids = []
        if os.path.isdir(vdir):
            ids = sorted(
                fn[:-4]
                for fn in os.listdir(vdir)
                if fn.endswith(".mp3") and os.path.getsize(os.path.join(vdir, fn)) > 1024
            )
            total_bytes += sum(os.path.getsize(os.path.join(vdir, f"{i}.mp3")) for i in ids)
        voices_ids_map[vid] = ids
        all_union.update(ids)

    union_sorted = sorted(all_union)
    manifest = {
        "version": str(int(time.time())),
        "defaultVoice": "xiaoxiao",
        "voices": VOICE_PRESETS,
        "count": len(union_sorted),
        "totalMB": round(total_bytes / (1024.0 * 1024.0), 2),
        "byVoice": voices_ids_map,
        "ids": union_sorted,
    }
    with open(MANIFEST_JSON, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    ts_lines = [
        "// Auto-generated by scripts/generate_audio.py — do not hand-edit.",
        "export interface VoicePreset {",
        "  id: string;",
        "  voice: string;",
        "  name: string;",
        "  tag: string;",
        "  desc: string;",
        "}",
        "",
        "export const DEFAULT_VOICE_ID = 'xiaoxiao';",
        "export const VOICE_PRESETS: readonly VoicePreset[] = " + json.dumps(VOICE_PRESETS, ensure_ascii=False, indent=2) + ";",
        "",
        "export const AI_AUDIO_ID_LIST: readonly string[] = [",
    ]
    for i in range(0, len(union_sorted), 10):
        chunk = ", ".join(f"'{x}'" for x in union_sorted[i : i + 10])
        ts_lines.append(f"  {chunk},")
    ts_lines.append("];")
    ts_lines.append("export const AI_AUDIO_IDS: ReadonlySet<string> = new Set(AI_AUDIO_ID_LIST);")
    ts_lines.append("")
    ts_lines.append("export const AI_AUDIO_IDS_BY_VOICE: Record<string, ReadonlySet<string>> = {")
    for vp in VOICE_PRESETS:
        vid = vp["id"]
        id_list_str = ", ".join(f"'{x}'" for x in voices_ids_map[vid])
        ts_lines.append(f"  '{vid}': new Set([{id_list_str}]),")
    ts_lines.append("};")
    ts_lines.append("")

    with open(MANIFEST_TS, "w", encoding="utf-8") as f:
        f.write("\n".join(ts_lines))

    return manifest


async def run(args):
    os.makedirs(AUDIO_DIR, exist_ok=True)
    migrate_legacy_flat_mp3s()

    with open(BANK_PATH, "r", encoding="utf-8") as f:
        bank = json.load(f)
    by_id = {x["id"]: x for x in bank["items"]}

    if args.sample:
        target_items = [by_id[i] for i in SAMPLE_IDS if i in by_id]
    elif args.ids:
        wanted = [x.strip() for x in args.ids.split(",") if x.strip()]
        target_items = [by_id[i] for i in wanted if i in by_id]
    elif args.all:
        target_items = bank["items"]
    else:
        raise SystemExit("请指定 --sample / --all / --ids")

    if args.voices == "all":
        target_voices = VOICE_PRESETS
    else:
        vkeys = [x.strip() for x in args.voices.split(",") if x.strip()]
        target_voices = [VOICE_BY_ID[k] for k in vkeys if k in VOICE_BY_ID]
    if not target_voices:
        raise SystemExit(f"未找到指定音色，可选: {', '.join(VOICE_BY_ID.keys())}")

    total_jobs = len(target_items) * len(target_voices)
    print(
        f"准备生成 {total_jobs} 条音频（{len(target_voices)} 套风格 × {len(target_items)} 条，concurrency={args.concurrency}）..."
    )
    t0 = time.time()
    sem = asyncio.Semaphore(args.concurrency)
    tasks = [
        synth_one(it, vp, sem, force=args.force)
        for vp in target_voices
        for it in target_items
    ]

    ok_cnt = 0
    skip_cnt = 0
    total_bytes = 0
    for coro in asyncio.as_completed(tasks):
        _, _, status, sz = await coro
        total_bytes += sz
        if status == "ok":
            ok_cnt += 1
        elif status == "skipped":
            skip_cnt += 1
        done = ok_cnt + skip_cnt
        if done % 20 == 0 or done == total_jobs:
            print(
                f"  进度 {done}/{total_jobs} (新生成 {ok_cnt}, 复用 {skip_cnt}, 累计 {total_bytes / (1024 * 1024):.2f} MB)"
            )

    manifest = write_manifests()
    print(
        f"完成！耗时 {time.time() - t0:.1f}s | 覆盖 {manifest['count']} 条知识点 × {len(VOICE_PRESETS)} 套风格 | 总计 {manifest['totalMB']} MB"
    )


def main():
    parser = argparse.ArgumentParser(description="生成老丢丢背诵多音色 AI 语音 MP3")
    parser.add_argument("--sample", action="store_true", help="生成 30 条精选测试音频")
    parser.add_argument("--all", action="store_true", help="为全部知识点生成/补齐音频")
    parser.add_argument("--ids", help="逗号分隔的指定知识点 ID")
    parser.add_argument("--voices", default="all", help="音色 ID（all 或逗号分隔，如 xiaoxiao,yunxi）")
    parser.add_argument("--concurrency", type=int, default=8, help="并发合成数")
    parser.add_argument("--force", action="store_true", help="强制覆盖已有音频")
    args = parser.parse_args()
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
