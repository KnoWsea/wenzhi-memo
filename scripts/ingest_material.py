# -*- coding: utf-8 -*-
r"""
老丢丢背诵 - 通用多维度资料导入 + 考试级随机挖空生成 + GitHub 极速热更新发布脚本

支持输入格式:
  - PDF (.pdf)  : 自动按表格+段落流式提取并清除页眉页脚页码
  - DOCX (.docx): 纯标准库解析段落与表格
  - Markdown/Text (.md / .txt): 按标题/编号列表智能切分知识点
  - 结构化 JSON (--items-json): 接收 Agent 精修后的知识点数组（自动补全/校验挖空）

典型用法:
  1) 查看当前所有维度:
     python -X utf8 C:\Users\admin\wenzhi-memo\scripts\ingest_material.py --list-chapters
  2) 从文件导入新维度并试跑检查（不写入不推送）:
     python -X utf8 C:\Users\admin\wenzhi-memo\scripts\ingest_material.py --input "D:\notes\经济常识.pdf" --chapter "经济与管理" --dry-run
  3) 正式导入新维度并自动构建热更新包、推送 GitHub 与验收 Pages 上线:
     python -X utf8 C:\Users\admin\wenzhi-memo\scripts\ingest_material.py --input "D:\notes\经济常识.pdf" --chapter "经济与管理" --publish
  4) 使用 Agent 精修的 JSON 正式导入并推送:
     python -X utf8 C:\Users\admin\wenzhi-memo\scripts\ingest_material.py --items-json "C:\Temp\curated.json" --chapter "科技常识" --publish
"""
import argparse
import datetime
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections import OrderedDict

REPO_ROOT = r"C:\Users\admin\wenzhi-memo"
APP_BANK_PATH = os.path.join(REPO_ROOT, "src", "data", "knowledge-bank.json")
DOCS_BANK_PATH = os.path.join(REPO_ROOT, "docs", "knowledge-bank.json")
SERVER_BANK_PATH = os.path.join(REPO_ROOT, "server", "public", "knowledge-bank.json")
DOCS_VERSION_PATH = os.path.join(REPO_ROOT, "docs", "version.json")
SERVER_VERSION_PATH = os.path.join(REPO_ROOT, "server", "public", "version.json")
UPDATE_SERVICE_TS = os.path.join(REPO_ROOT, "src", "engine", "updateService.ts")
SW_JS_PATH = os.path.join(REPO_ROOT, "public", "sw.js")
PACKAGE_OTA_SCRIPT = os.path.join(REPO_ROOT, "scripts", "package_ota_bundle.py")
GITHUB_OWNER = "KnoWsea"
GITHUB_REPO = "wenzhi-memo"

CN_NUMS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十",
           "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十"]

# 通用高频考试定性/限定词词库（跨学科适用）
COMMON_QUALIFIERS = [
    "根本属性", "本质属性", "唯一特性", "根本途径", "根本规律", "根本方法",
    "根本目的", "根本动力", "根本目标", "根本要求", "根本原因", "根本问题",
    "根本区别", "根本特征", "首要前提", "必要前提", "唯一源泉", "决定力量",
    "决定性作用", "核心地位", "基本原则", "核心要件", "首要任务", "必由之路",
    "关键因素", "主要特征", "基本特征", "核心内容", "重要标志", "必要条件",
    "充分条件", "充要条件", "直接原因", "根本保证", "基本方式", "最高原则",
]

RE_NUMBER_DATE = re.compile(
    r"(?:公元前?\d+年|\d{4}年(?:\d{1,2}月(?:\d{1,2}日)?)?|\d+(?:\.\d+)?%|"
    r"\d+(?:\.\d+)?(?:万|亿|千|百)?(?:平方千米|千米|米|公斤|千克|吨|元|人|岁|周岁|年|个月|天|日|小时|分钟|个|项|类|级|次)|"
    r"第[一二三四五六七八九十百]+(?:条|款|次|位|名|阶段|步))"
)
RE_QUOTED = re.compile(r"《[^《》]{2,24}》|“[^“”]{2,16}”|「[^「」]{2,16}」")
RE_BOLD_MD = re.compile(r"\*\*([^*]{2,18})\*\*")

STOP_WORDS = {
    "中国", "我国", "人民", "社会", "国家", "世界", "人类", "工作", "问题",
    "发展", "建设", "制度", "重要", "主要", "基本", "其他", "有关", "规定",
    "活动", "历史", "过程", "方面", "作用", "情况", "方法", "内容", "特点",
    "要求", "意义", "条件", "包括", "属于", "称为", "是指", "以及", "或者",
}


def load_bank() -> dict:
    with open(APP_BANK_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def list_chapters(bank: dict):
    counts = OrderedDict()
    for it in bank["items"]:
        counts[it["chapter"]] = counts.get(it["chapter"], 0) + 1
    print(f"当前资料库版本: {bank.get('dataVersion')} | 总计: {len(bank['items'])} 条")
    print("已有维度（章）:")
    for idx, (ch, cnt) in enumerate(counts.items(), 1):
        print(f"  {idx}. {ch} ({cnt} 条)")
    return counts


def resolve_chapter_name(bank: dict, raw_chapter: str, exact: bool = False) -> str:
    raw = raw_chapter.strip()
    existing = list(OrderedDict.fromkeys(it["chapter"] for it in bank["items"]))
    # 若与已有维度全名或去掉“第X章”后的简称匹配，则归入已有维度
    for ch in existing:
        short = re.sub(r"^第[一二三四五六七八九十百\d]+章\s*", "", ch).strip()
        if raw == ch or raw == short:
            return ch
    if exact or re.match(r"^第[一二三四五六七八九十百\d]+章", raw):
        return raw
    next_idx = len(existing) + 1
    cn = CN_NUMS[next_idx] if next_idx < len(CN_NUMS) else str(next_idx)
    return f"第{cn}章 {raw}"


def clean_line(s: str) -> str:
    s = (s or "").replace("\ufeff", "").replace("\r", "").strip()
    s = re.sub(r"\s{2,}", " ", s)
    s = re.sub(r"(\d+)\s+(年|月|日|周岁|个|万|世纪|%|元|天)", r"\1\2", s)
    return s.strip()


def extract_from_pdf(path: str, default_section: str, default_topic: str) -> list:
    import pdfplumber

    items = []
    cur_section = default_section
    cur_topic = default_topic
    buf = None

    def flush():
        nonlocal buf
        if buf:
            txt = clean_line(buf["text"])
            txt = re.sub(r"^\d+[\.．、]\s*", "", txt).strip()
            if len(txt) >= 6:
                items.append({
                    "section": buf["section"],
                    "topic": buf["topic"],
                    "title": buf["topic"],
                    "content": txt,
                    "page": buf["page"],
                })
            buf = None

    with pdfplumber.open(path) as pdf:
        for p_idx, page in enumerate(pdf.pages, 1):
            found_tables = page.find_tables()
            table_bboxes = [t.bbox for t in found_tables]
            elements = []
            for t in found_tables:
                elements.append((t.bbox[1], "table", t.extract()))

            def not_in_tables(obj):
                if "top" not in obj or "x0" not in obj:
                    return True
                cx = (obj["x0"] + obj["x1"]) / 2
                cy = (obj["top"] + obj["bottom"]) / 2
                for x0, top, x1, bottom in table_bboxes:
                    if x0 - 1 <= cx <= x1 + 1 and top - 1 <= cy <= bottom + 1:
                        return False
                return True

            words = page.filter(not_in_tables).extract_words(use_text_flow=True, keep_blank_chars=False)
            lines = []
            for w in words:
                if lines and abs(w["top"] - lines[-1]["top"]) < 4.5:
                    lines[-1]["words"].append(w)
                else:
                    lines.append({"top": w["top"], "words": [w]})

            for ln in lines:
                lt = "".join(w["text"] for w in sorted(ln["words"], key=lambda x: x["x0"])).strip()
                if re.fullmatch(r"\d{1,3}", lt) and (ln["top"] < 90 or ln["top"] > page.height - 90):
                    continue
                if lt:
                    elements.append((ln["top"], "text", lt))

            elements.sort(key=lambda x: x[0])
            for _, kind, payload in elements:
                if kind == "text":
                    line = clean_line(payload)
                    if not line:
                        continue
                    m_sec = re.match(r"^第[一二三四五六七八九十百\d]+[节篇模块]\s*(.+)$", line)
                    if m_sec and len(line) <= 32:
                        flush()
                        cur_section = m_sec.group(1).strip()
                        continue
                    m_tp = re.match(r"^(?:[一二三四五六七八九十]+、|【.+】)\s*(.*)$", line)
                    if m_tp and len(line) <= 36 and not line.endswith("。"):
                        flush()
                        cur_topic = re.sub(r"^[一二三四五六七八九十]+、\s*", "", line).strip("：:【】")
                        continue
                    if re.match(r"^(\d+[\.．、]|[\(（]\d+[\)）]|[①②③④⑤⑥⑦⑧⑨⑩])\s*", line):
                        flush()
                        buf = {"section": cur_section, "topic": cur_topic, "text": line, "page": p_idx}
                    elif buf and len(buf["text"]) < 260:
                        if re.match(r"^\d+[\.．、][^，。；：:]{2,18}$", buf["text"]) and not buf["text"].endswith(("：", ":")):
                            buf["text"] += "：" + line
                        else:
                            buf["text"] += line
                    else:
                        flush()
                        buf = {"section": cur_section, "topic": cur_topic, "text": line, "page": p_idx}
                elif kind == "table":
                    flush()
                    for row in payload:
                        cells = [clean_line(c or "") for c in row]
                        non_empty = [c for c in cells if c]
                        if len(non_empty) < 2:
                            continue
                        if all(len(c) <= 6 for c in non_empty) and any(h in non_empty for h in ("名称", "内容", "类别", "考点", "项目", "概念", "定义")):
                            continue
                        text = f"{non_empty[0]}：{'；'.join(non_empty[1:])}"
                        if len(text) >= 6:
                            items.append({
                                "section": cur_section,
                                "topic": cur_topic,
                                "title": non_empty[0][:24],
                                "content": text,
                                "page": p_idx,
                            })
    flush()
    return items


def extract_from_docx(path: str, default_section: str, default_topic: str) -> list:
    lines = []
    with zipfile.ZipFile(path, "r") as zf:
        xml_bytes = zf.read("word/document.xml")
    root = ET.fromstring(xml_bytes)
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    for p in root.findall(".//w:p", ns):
        txt = "".join(t.text or "" for t in p.findall(".//w:t", ns)).strip()
        if txt:
            lines.append(txt)
    return parse_text_lines(lines, default_section, default_topic)


def extract_from_text_file(path: str, default_section: str, default_topic: str) -> list:
    with open(path, "r", encoding="utf-8-sig") as f:
        lines = f.read().splitlines()
    return parse_text_lines(lines, default_section, default_topic)


def parse_text_lines(lines: list, default_section: str, default_topic: str) -> list:
    items = []
    cur_section = default_section
    cur_topic = default_topic

    for raw in lines:
        line = clean_line(raw)
        if not line or line.startswith("---") or line.startswith("```"):
            continue
        if line.startswith("# "):
            cur_section = line[2:].strip()
            continue
        if line.startswith("## "):
            cur_section = line[3:].strip()
            continue
        if line.startswith("### ") or line.startswith("#### "):
            cur_topic = re.sub(r"^#+\s*", "", line).strip()
            continue
        m_tp = re.match(r"^[一二三四五六七八九十]+、\s*(.+)$", line)
        if m_tp and len(line) <= 36 and not line.endswith("。"):
            cur_topic = m_tp.group(1).strip("：:")
            continue

        # 去掉列表前缀 - / * / 1.
        cleaned = re.sub(r"^(?:[-*•]\s+|\d+[\.．、]\s*)", "", line).strip()
        # 提取 Markdown 粗体词作为显式优先挖空提示，并去掉 ** 符号保留自然正文
        explicit_bolds = [m.group(1).strip() for m in RE_BOLD_MD.finditer(cleaned) if len(m.group(1).strip()) >= 2]
        plain = RE_BOLD_MD.sub(r"\1", cleaned)
        if len(plain) < 6:
            continue
        items.append({
            "section": cur_section,
            "topic": cur_topic,
            "title": cur_topic,
            "content": plain,
            "page": 1,
            "_explicit_terms": explicit_bolds,
        })
    return items


PROTECTED_HEADS = ("和谐", "和平", "和解", "对立", "对称", "对比", "为人民服务", "社会主义", "资本主义", "上层建筑", "内容", "形式")
PROTECTED_TAILS = ("目的", "求是", "存在", "所在", "外在", "内在", "现在", "和谐", "和平", "作为", "行为")


def trim_glue(content: str, s: int, e: int):
    txt = content[s:e]
    while txt:
        if any(txt.startswith(p) for p in PROTECTED_HEADS):
            break
        if txt[0] in "和与及是把将对在由向于的就并也都还而则却、，。；：:（）()【】“”「」 ":
            s += 1
            txt = content[s:e]
        else:
            break
    while txt:
        if any(txt.endswith(p) for p in PROTECTED_TAILS):
            break
        if txt[-1] in "的了着就并也都还和与及是、，。；：:（）()【】“”「」 ":
            e -= 1
            txt = content[s:e]
        else:
            break
    return s, e, txt


def extract_candidate_blanks_raw(item: dict) -> list:
    content = item["content"]
    candidates = []
    occupied = []

    def overlaps(s, e):
        return any(not (e <= os_ or s >= oe_) for os_, oe_ in occupied)

    def add(s, e, cat, weight):
        txt = content[s:e]
        if len(txt) < 2 or len(txt) > 18 or overlaps(s, e):
            return False
        occupied.append((s, e))
        candidates.append({"start": s, "end": e, "text": txt, "category": cat, "weight": weight})
        return True

    # 0. Markdown **加粗** 显式重点词
    for term in item.get("_explicit_terms") or []:
        idx = content.find(term)
        if idx != -1:
            add(idx, idx + len(term), "核心概念", 3)

    # 1. 时间 / 年份 / 百分比 / 数量
    for m in RE_NUMBER_DATE.finditer(content):
        add(m.start(), m.end(), "时间数字", 3)

    # 2. 书名号与引号重点词
    for m in RE_QUOTED.finditer(content):
        raw = m.group(0)
        if raw.startswith("《"):
            add(m.start(), m.end(), "著作会议", 3)
        else:
            add(m.start() + 1, m.end() - 1, "核心概念", 3)

    # 3. 通用高频定性词
    for q in COMMON_QUALIFIERS:
        idx = content.find(q)
        if idx != -1:
            add(idx, idx + len(q), "高频定性", 3)

    # 4. 冒号后的定义/结论核心短语
    for m in re.finditer(r"[：:]\s*([^，。；：:、（）()【】]{2,14})(?=[，。；、（）()【】]|$)", content):
        if len(candidates) >= 6:
            break
        s, e, txt = trim_glue(content, m.start(1), m.end(1))
        if 2 <= len(txt) <= 14:
            add(s, e, "核心概念", 3)

    # 5. “是/是指/称为/等于/在于/决定/包括/分为/由”后的关键概念
    for m in re.finditer(
        r"(?:是指|称为|在于|取决于|表现为|核心是|本质是|分为|包括|等于|属于|坚持|实行|采用|构成)\s*([^，。；：:、（）()【】]{2,12})(?=[，。；、（）()的]|$)",
        content,
    ):
        if len(candidates) >= 6:
            break
        s, e, txt = trim_glue(content, m.start(1), m.end(1))
        if 2 <= len(txt) <= 12:
            add(s, e, "核心概念", 2)

    # 6. 顿号并列短项：必须具备明确的左侧/右侧标点边界，绝不对长子句尾部硬截断
    if len(candidates) < 3:
        for m in re.finditer(r"(?:^|[，。；：:、（）()【】“”])\s*([^，。；：:、（）()【】“”]{2,8})(?=、)", content):
            if len(candidates) >= 5:
                break
            s, e, txt = trim_glue(content, m.start(1), m.end(1))
            if 2 <= len(txt) <= 8:
                add(s, e, "核心概念", 2)
        for m in re.finditer(r"、([^，。；：:、（）()【】“”]{2,8})(?=[，。；：:、（）()【】“”]|$)", content):
            if len(candidates) >= 5:
                break
            s, e, txt = trim_glue(content, m.start(1), m.end(1))
            if 2 <= len(txt) <= 8:
                add(s, e, "核心概念", 2)

    # 7. 兜底提取主语/宾语实词（严格带左边界锚点，避免从词中间腰斩）
    if len(candidates) < 2:
        for m in re.finditer(
            r"(?:^|[，。；：:、（）()【】“”]|(?:的|是|由|为|于|对|将|把|被|和|与|及|坚持|维护|推进|实现|实行|贯彻))([\u4e00-\u9fffA-Za-z0-9]{2,7})(?=是|的|为|与|和|在|不|决定|可|能|有|[，。；：、]|$)",
            content,
        ):
            if len(candidates) >= 3:
                break
            s, e, txt = trim_glue(content, m.start(1), m.end(1))
            if 2 <= len(txt) <= 8 and txt not in STOP_WORDS:
                add(s, e, "核心概念", 1)

    if len(candidates) < 2 and len(content) >= 6:
        # 最后保底：按标点拆短语取前两个不重叠片段
        for m in re.finditer(r"[\u4e00-\u9fffA-Za-z0-9]{2,8}", content):
            if len(candidates) >= 2:
                break
            s, e, txt = trim_glue(content, m.start(), m.end())
            if 2 <= len(txt) <= 8:
                add(s, e, "核心概念", 1)

    if len(candidates) > 6:
        candidates.sort(key=lambda x: (-x["weight"], x["start"]))
        candidates = candidates[:6]
    candidates.sort(key=lambda x: x["start"])
    return candidates


def make_number_distractors(txt: str) -> list:
    m = re.search(r"(\d+)", txt)
    if not m:
        return ["第一", "第二", "第三"]
    n = int(m.group(1))
    out = []
    for d in (-1, 1, 2, -2, 5):
        if n + d > 0:
            cand = txt[:m.start()] + str(n + d) + txt[m.end():]
            if cand != txt and cand not in out:
                out.append(cand)
        if len(out) >= 3:
            break
    return out or ["2倍", "3倍", "4倍"]


def attach_smart_distractors(items: list):
    """
    核心亮点：从本批新资料自身的同维度/同专题词池中动态挑选字数相近的真题级干扰项，
    让任何新学科（经济、公文、数学、计算机、英语、医学等）都有高度逼真的同类干扰词！
    （原生选择题 kind=='choice' 跳过挖空干扰词补全）
    """
    global_pool = []
    by_section = {}
    for it in items:
        if it.get("kind") == "choice":
            continue
        sec = it["section"]
        by_section.setdefault(sec, [])
        for b in it["blanks"]:
            w = b["text"]
            global_pool.append(w)
            by_section[sec].append(w)

    unique_global = list(OrderedDict.fromkeys(global_pool))
    for idx, it in enumerate(items):
        if it.get("kind") == "choice":
            continue
        sec_pool = list(OrderedDict.fromkeys(by_section.get(it["section"], [])))
        for b in it["blanks"]:
            if b.get("distractors") and len(b["distractors"]) >= 2:
                continue
            w = b["text"]
            if b["category"] == "时间数字":
                b["distractors"] = make_number_distractors(w)
                continue
            if b["category"] == "高频定性":
                cands = [q for q in COMMON_QUALIFIERS if q != w and q not in it["content"]]
            else:
                # 优先同节词池，其次同章词池，按长度接近度排序
                cands = [t for t in sec_pool if t != w and t not in it["content"]]
                if len(cands) < 3:
                    cands += [t for t in unique_global if t != w and t not in it["content"] and t not in cands]
                if len(cands) < 3:
                    cands += [q for q in COMMON_QUALIFIERS if q != w and q not in cands]
            cands.sort(key=lambda x: (abs(len(x) - len(w)), (hash(x) + idx) % 97))
            b["distractors"] = cands[:3]


def validate_and_finalize_items(
    raw_items: list,
    chapter: str,
    start_id_num: int,
    existing_norm_set: set,
    existing_ids: set | None = None,
) -> list:
    prepared = []
    seen = set(existing_norm_set)
    used_ids = set(existing_ids or ())

    for r in raw_items:
        content = clean_line(r.get("content", ""))
        if len(content) < 4:
            continue
        norm_key = re.sub(r"[\s，。；：:、！？!?,.;\"'“”《》]", "", content).lower()
        if norm_key in seen:
            continue
        seen.add(norm_key)

        preferred_id = str(r.get("id") or "").strip()
        if not re.fullmatch(r"kp-\d{4,}", preferred_id):
            preferred_id = ""

        # 原生选择题路径（kind == "choice" 或显式提供 options + correctAnswers）
        is_choice = (
            r.get("kind") == "choice"
            or (isinstance(r.get("options"), list) and len(r.get("options")) >= 2 and r.get("correctAnswers"))
        )
        if is_choice:
            raw_opts = r.get("options") or []
            norm_opts = []
            opt_keys = []
            for o in raw_opts:
                if not isinstance(o, dict):
                    continue
                k = str(o.get("key") or "").strip().upper()
                t = clean_line(str(o.get("text") or ""))
                if not k or not t or k in opt_keys:
                    continue
                opt_keys.append(k)
                norm_opts.append({"key": k, "text": t})

            raw_ans = r.get("correctAnswers")
            if isinstance(raw_ans, str):
                ans_list = [ch for ch in raw_ans.upper() if ch.isalpha()]
            elif isinstance(raw_ans, list):
                ans_list = [str(x).strip().upper() for x in raw_ans if str(x).strip()]
            else:
                ans_list = []
            ans_list = list(OrderedDict.fromkeys(k for k in ans_list if k in opt_keys))

            if len(norm_opts) < 2 or not ans_list:
                continue

            prepared.append({
                "_preferred_id": preferred_id,
                "chapter": chapter,
                "section": clean_line(r.get("section") or chapter),
                "topic": clean_line(r.get("topic") or r.get("section") or chapter),
                "title": clean_line(r.get("title") or content[:24]),
                "content": content,
                "page": int(r.get("page") or 1),
                "kind": "choice",
                "blanks": [],
                "options": norm_opts,
                "correctAnswers": ans_list,
                "multi": len(ans_list) > 1,
                "examTip": clean_line(r.get("examTip") or f"本题正确答案为 {''.join(ans_list)}。"),
            })
            continue

        # 挖空题路径（默认 kind == "cloze"）
        blanks = r.get("blanks")
        valid_blanks = []
        if isinstance(blanks, list) and blanks:
            occupied = []
            for b in blanks:
                txt = str(b.get("text", "")).strip()
                if not txt:
                    continue
                s = b.get("start")
                e = b.get("end")
                if not (isinstance(s, int) and isinstance(e, int) and content[s:e] == txt):
                    idx = content.find(txt)
                    if idx == -1:
                        continue
                    s, e = idx, idx + len(txt)
                if any(not (e <= os_ or s >= oe_) for os_, oe_ in occupied):
                    continue
                occupied.append((s, e))
                valid_blanks.append({
                    "start": s,
                    "end": e,
                    "text": txt,
                    "category": b.get("category") or "核心概念",
                    "weight": b.get("weight") if b.get("weight") in (1, 2, 3) else 3,
                    "distractors": list(b.get("distractors") or [])[:3],
                })
        if len(valid_blanks) < 2:
            valid_blanks = extract_candidate_blanks_raw(r)
        if not valid_blanks:
            continue

        valid_blanks.sort(key=lambda x: x["start"])
        prepared.append({
            "_preferred_id": preferred_id,
            "chapter": chapter,
            "section": clean_line(r.get("section") or chapter),
            "topic": clean_line(r.get("topic") or r.get("section") or chapter),
            "title": clean_line(r.get("title") or r.get("topic") or chapter),
            "content": content,
            "page": int(r.get("page") or 1),
            "blanks": valid_blanks,
            "examTip": clean_line(r.get("examTip") or "建议多点几次「换空」练习，强化核心关键词与易混概念区分。"),
        })

    attach_smart_distractors(prepared)

    finalized = []
    next_num = start_id_num
    for it in prepared:
        pref = it.pop("_preferred_id", "")
        if pref and pref not in used_ids:
            it_id = pref
        else:
            while f"kp-{next_num:04d}" in used_ids:
                next_num += 1
            it_id = f"kp-{next_num:04d}"
            next_num += 1
        used_ids.add(it_id)
        if it.get("kind") != "choice":
            for b in it["blanks"]:
                assert it["content"][b["start"]:b["end"]] == b["text"], f"Offset mismatch in {it_id}"
        finalized.append({"id": it_id, **it})
    return finalized


def bump_data_version(prev: str) -> str:
    today = datetime.datetime.now().strftime("%Y.%m.%d")
    if prev and prev.startswith(today + "."):
        try:
            seq = int(prev.split(".")[-1]) + 1
            return f"{today}.{seq}"
        except ValueError:
            pass
    return f"{today}.1"


def bump_bundle_version(prev: str) -> str:
    parts = [int(x) for x in re.findall(r"\d+", prev or "1.0.6")]
    while len(parts) < 3:
        parts.append(0)
    parts[-1] += 1
    return ".".join(str(x) for x in parts[:3])


def run_cmd(cmd, cwd=REPO_ROOT, env_extra=None):
    env = os.environ.copy()
    if env_extra:
        env.update(env_extra)
    proc = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0:
        raise RuntimeError(f"命令执行失败 ({' '.join(cmd)}):\n{proc.stdout}\n{proc.stderr}")
    return proc.stdout


def publish_ota_and_push(new_data_ver: str, new_bundle_ver: str, release_title: str, release_notes: list, added_count: int, chapter: str):
    # 1. 更新 src/engine/updateService.ts 里的 CURRENT_APP_VERSION 与 CURRENT_BUNDLE_VERSION
    with open(UPDATE_SERVICE_TS, "r", encoding="utf-8") as f:
        ts_src = f.read()
    ts_src = re.sub(r"export const CURRENT_APP_VERSION = '[^']+';", f"export const CURRENT_APP_VERSION = '{new_bundle_ver}';", ts_src)
    ts_src = re.sub(r"export const CURRENT_BUNDLE_VERSION = '[^']+';", f"export const CURRENT_BUNDLE_VERSION = '{new_bundle_ver}';", ts_src)
    with open(UPDATE_SERVICE_TS, "w", encoding="utf-8") as f:
        f.write(ts_src)

    # 2. 更新 public/sw.js 缓存名
    with open(SW_JS_PATH, "r", encoding="utf-8") as f:
        sw_src = f.read()
    cache_tag = re.sub(r"[^0-9A-Za-z]", "", new_bundle_ver)
    sw_src = re.sub(r"const CACHE_NAME = '[^']+';", f"const CACHE_NAME = 'laodiudiu-pwa-v{cache_tag}';", sw_src)
    with open(SW_JS_PATH, "w", encoding="utf-8") as f:
        f.write(sw_src)

    # 3. 更新 docs/version.json & server/public/version.json（保持 versionCode 不变，走 ~200KB 秒级热更新！）
    with open(DOCS_VERSION_PATH, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    old_bundle_ver = manifest.get("bundleVersion")
    manifest["appVersion"] = new_bundle_ver
    manifest["bundleVersion"] = new_bundle_ver
    manifest["bundleUrl"] = f"ota/bundle-v{new_bundle_ver}.zip"
    manifest["bundleUrls"] = [
        f"https://fastly.jsdelivr.net/gh/{GITHUB_OWNER}/{GITHUB_REPO}@main/docs/ota/bundle-v{new_bundle_ver}.zip",
        f"https://gcore.jsdelivr.net/gh/{GITHUB_OWNER}/{GITHUB_REPO}@main/docs/ota/bundle-v{new_bundle_ver}.zip",
        f"https://{GITHUB_OWNER.lower()}.github.io/{GITHUB_REPO}/ota/bundle-v{new_bundle_ver}.zip",
        f"https://gh-proxy.com/https://raw.githubusercontent.com/{GITHUB_OWNER}/{GITHUB_REPO}/main/docs/ota/bundle-v{new_bundle_ver}.zip",
    ]
    manifest["dataVersion"] = new_data_ver
    manifest["updatedAt"] = datetime.datetime.now().astimezone().isoformat(timespec="seconds")
    manifest["releaseTitle"] = release_title
    manifest["releaseNotes"] = release_notes

    for vp in (DOCS_VERSION_PATH, SERVER_VERSION_PATH):
        with open(vp, "w", encoding="utf-8") as f:
            json.dump(manifest, f, ensure_ascii=False, indent=2)

    # 4. 构建前端 + 同步 Android & iOS + 打包 OTA zip & docs/app/
    print("[1/4] 正在编译并同步 Android & iOS...")
    run_cmd(["cmd.exe", "/c", "npm", "run", "cap:sync"])

    print(f"[2/4] 正在生成极速热更新包 bundle-v{new_bundle_ver}.zip 与 iOS 独立版...")
    out_pkg = run_cmd([sys.executable, "-X", "utf8", PACKAGE_OTA_SCRIPT, "package", new_bundle_ver])
    print(out_pkg.strip())

    # 清理旧版本 zip 保持仓库轻量
    if old_bundle_ver and old_bundle_ver != new_bundle_ver:
        old_zip = os.path.join(REPO_ROOT, "docs", "ota", f"bundle-v{old_bundle_ver}.zip")
        if os.path.exists(old_zip):
            os.remove(old_zip)

    # 5. Git commit & push
    print("[3/4] 正在推送更新至 GitHub...")
    run_cmd(["git", "add", "-A"])
    commit_msg = f"feat: 新增「{chapter}」({added_count}条考点) 极速热更新 v{new_bundle_ver}"
    run_cmd(["git", "commit", "-m", commit_msg])
    run_cmd(
        ["git", "push", "origin", "main"],
        env_extra={"GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "never"},
    )

    # 6. 验证 GitHub Pages 刷新并在线可访问
    print("[4/4] 正在等待 GitHub Pages 刷新并验证线上接口...")
    pages_ver_url = f"https://{GITHUB_OWNER.lower()}.github.io/{GITHUB_REPO}/version.json"
    pages_zip_url = f"https://{GITHUB_OWNER.lower()}.github.io/{GITHUB_REPO}/ota/bundle-v{new_bundle_ver}.zip"
    live_ok = False
    for attempt in range(1, 16):
        try:
            req = urllib.request.Request(f"{pages_ver_url}?t={int(time.time())}", headers={"Cache-Control": "no-cache"})
            with urllib.request.urlopen(req, timeout=8) as resp:
                remote = json.loads(resp.read().decode("utf-8"))
                if remote.get("bundleVersion") == new_bundle_ver:
                    zreq = urllib.request.Request(pages_zip_url, method="HEAD")
                    with urllib.request.urlopen(zreq, timeout=8) as zresp:
                        if zresp.status == 200:
                            print(f"[LIVE OK] Pages 已生效: bundle={new_bundle_ver}, data={new_data_ver}, zip={zresp.headers.get('Content-Length')} bytes")
                            live_ok = True
                            break
        except Exception:
            pass
        time.sleep(5)

    if not live_ok:
        print("[WARN] GitHub 推送已成功，但 Pages 仍在排队构建（通常 1~2 分钟内自动生效）。")


def main():
    parser = argparse.ArgumentParser(description="向老丢丢背诵追加新维度资料并自动发布热更新")
    parser.add_argument("--list-chapters", action="store_true", help="查看当前资料库所有维度")
    parser.add_argument("--input", help="待导入的原始资料文件路径 (.pdf / .docx / .md / .txt / .json)")
    parser.add_argument("--items-json", help="Agent 精修后的结构化知识点 JSON 文件路径")
    parser.add_argument("--chapter", help="目标维度名称（如 '经济与管理' 或 '第四章 经济与管理'）")
    parser.add_argument("--exact-chapter", action="store_true", help="不自动补 '第X章' 前缀")
    parser.add_argument("--section", help="默认小节名（未在文档中解析出小节时使用）")
    parser.add_argument("--topic", help="默认专题名")
    parser.add_argument("--replace-chapter", action="store_true", help="替换指定维度已有条目而非追加")
    parser.add_argument("--release-title", help="自定义顶部弹窗更新标题")
    parser.add_argument("--release-note", action="append", help="自定义更新说明（可传多次）")
    parser.add_argument("--dry-run", action="store_true", help="仅解析与校验，不修改文件也不推送")
    parser.add_argument("--publish", action="store_true", help="导入后自动打包 200KB 热更新包并推送 GitHub")
    args = parser.parse_args()

    bank = load_bank()
    if args.list_chapters:
        list_chapters(bank)
        return

    if not args.chapter:
        parser.error("请通过 --chapter 指定新维度名称（例如 --chapter '经济常识'）")
    if not args.input and not args.items_json:
        parser.error("请指定 --input <文件> 或 --items-json <精修JSON>")

    chapter = resolve_chapter_name(bank, args.chapter, exact=args.exact_chapter)
    short_chapter = re.sub(r"^第[一二三四五六七八九十百\d]+章\s*", "", chapter).strip()
    default_sec = args.section or short_chapter
    default_topic = args.topic or short_chapter

    # 解析原始条目
    raw_items = []
    if args.items_json:
        with open(args.items_json, "r", encoding="utf-8") as f:
            loaded = json.load(f)
            raw_items = loaded["items"] if isinstance(loaded, dict) and "items" in loaded else loaded
    else:
        ext = os.path.splitext(args.input)[1].lower()
        if ext == ".pdf":
            raw_items = extract_from_pdf(args.input, default_sec, default_topic)
        elif ext == ".docx":
            raw_items = extract_from_docx(args.input, default_sec, default_topic)
        elif ext == ".json":
            with open(args.input, "r", encoding="utf-8") as f:
                loaded = json.load(f)
                raw_items = loaded["items"] if isinstance(loaded, dict) and "items" in loaded else loaded
        else:
            raw_items = extract_from_text_file(args.input, default_sec, default_topic)

    if not raw_items:
        raise SystemExit("未从输入资料中提取到有效知识点，请检查文件内容或改用 --items-json 传入整理结果。")

    base_items = bank["items"]
    if args.replace_chapter:
        base_items = [it for it in base_items if it["chapter"] != chapter]

    # 计算下一个不冲突的 ID 编号
    max_num = 0
    existing_norms = set()
    existing_ids = set()
    for it in base_items:
        existing_ids.add(it["id"])
        m = re.search(r"(\d+)$", it["id"])
        if m:
            max_num = max(max_num, int(m.group(1)))
        existing_norms.add(re.sub(r"[\s，。；：:、！？!?,.;\"'“”《》]", "", it["content"]).lower())

    new_items = validate_and_finalize_items(raw_items, chapter, max_num + 1, existing_norms, existing_ids=existing_ids)
    if not new_items:
        raise SystemExit("所有条目均与现有题库重复或无有效内容，未新增任何条目。")

    choice_items = [x for x in new_items if x.get("kind") == "choice"]
    cloze_items = [x for x in new_items if x.get("kind") != "choice"]
    multi_blank_cnt = sum(1 for x in cloze_items if len(x["blanks"]) >= 2)
    single_choice_cnt = sum(1 for x in choice_items if not x.get("multi"))
    multi_choice_cnt = sum(1 for x in choice_items if x.get("multi"))

    print(f"目标维度: {chapter}")
    if choice_items and not cloze_items:
        print(f"解析新增: {len(choice_items)} 道原生选择题（单选 {single_choice_cnt} / 多选 {multi_choice_cnt}）")
    elif cloze_items and not choice_items:
        print(f"解析新增: {len(cloze_items)} 条挖空知识点（多候选随机挖空覆盖 {multi_blank_cnt}/{len(cloze_items)}）")
    else:
        print(f"解析新增: {len(new_items)} 条（挖空 {len(cloze_items)} 条 / 选择题 {len(choice_items)} 道：单选 {single_choice_cnt}、多选 {multi_choice_cnt}）")
    print("--- 抽样预览（前 3 条）---")
    for s in new_items[:3]:
        print(f"  [{s['id']}] ({s['section']} / {s['topic']}) {s['content'][:70]}")
        if s.get("kind") == "choice":
            print(f"     {'多选' if s.get('multi') else '单选'} 答案={''.join(s['correctAnswers'])} | 选项={[o['key']+':'+o['text'][:14] for o in s['options']]}")
        else:
            print(f"     挖空: {[(b['text'], b['category'], b['distractors']) for b in s['blanks']]}")

    if args.dry_run:
        print("\n[DRY-RUN] 试跑校验通过，未写入文件，未推送 GitHub。")
        return

    # 写入三份同步资料库
    new_data_ver = bump_data_version(bank.get("dataVersion", ""))
    updated_bank = {
        **bank,
        "dataVersion": new_data_ver,
        "updatedAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "totalCount": len(base_items) + len(new_items),
        "items": base_items + new_items,
    }
    for out_path in (APP_BANK_PATH, DOCS_BANK_PATH, SERVER_BANK_PATH):
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(updated_bank, f, ensure_ascii=False, indent=2)

    print(f"已写入资料库: 总计 {updated_bank['totalCount']} 条 | dataVersion={new_data_ver}")

    if args.publish:
        with open(DOCS_VERSION_PATH, "r", encoding="utf-8") as f:
            cur_manifest = json.load(f)
        new_bundle_ver = bump_bundle_version(cur_manifest.get("bundleVersion") or cur_manifest.get("appVersion", "1.0.6"))
        r_title = args.release_title or f"新增「{short_chapter}」维度（+{len(new_items)}条）"
        r_notes = args.release_note or [
            f"新增维度「{short_chapter}」，收录 {len(new_items)} 条高频挖空考点",
            f"总资料库扩充至 {updated_bank['totalCount']} 条，Android 与 iOS/iPad 双端秒更生效",
        ]
        publish_ota_and_push(new_data_ver, new_bundle_ver, r_title, r_notes, len(new_items), short_chapter)
        print(f"\n[DONE] 全部完成！新版本 v{new_bundle_ver} / 题库 {new_data_ver} 已推送至 GitHub。")


if __name__ == "__main__":
    main()
