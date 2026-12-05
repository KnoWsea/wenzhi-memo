# -*- coding: utf-8 -*-
"""
从《公共科目背诵手册.pdf》解析全部 38 页知识点，构建结构化、带军队文职/考公真题级
多候选随机挖空与高精度易混干扰项的资料库 knowledge-bank.json。
"""
import json
import os
import re
from collections import defaultdict
import pdfplumber

PDF_PATH = r"C:\Users\admin\AppData\Local\Temp\opencode-antigravity-tT5UJJ\44ac7008-a15d-4335-abca-c5ecfd3f0620-_.pdf"
OUT_APP_PATH = r"C:\Users\admin\wenzhi-memo\src\data\knowledge-bank.json"
OUT_DOCS_PATH = r"C:\Users\admin\wenzhi-memo\docs\knowledge-bank.json"
OUT_SERVER_PATH = r"C:\Users\admin\wenzhi-memo\server\public\knowledge-bank.json"

TYPO_FIXES = [
    ("对对客体", "对客体"),
    ("既批判有继承", "既批判又继承"),
    ("活动室社会历史", "活动是社会历史"),
    ("依赖人类意识二存在", "依赖人类意识而存在"),
    ("必然重视伴随偶然", "必然总是伴随偶然"),
    ("人类生村", "人类生存"),
    ("人们群众", "人民群众"),
    ("战略几点", "战略基点"),
    ("结构调整合增长方式", "结构调整和增长方式"),
    ("发腐败倡廉", "反腐倡廉"),
    ("建设称为世界", "建设成为世界"),
    ("命脉梭子", "命脉所在"),
    ("持有的政治优势", "特有的政治优势"),
    ("群县制", "郡县制"),
    ("管位世袭制", "官位世袭制"),
    ("书擅长外科手术", "擅长外科手术"),
    ("蒙拉丽莎", "蒙娜丽莎"),
    ("城市守信", "诚实守信"),
    ("通知阶级意志", "统治阶级意志"),
    ("的在“两面性”", "的“两面性”"),
    ("勤劳善良宽厚正直", "勤劳善良、宽厚正直"),
    ("；；", "；"),
    ("代表;“马和骆驼”", "代表：“马和骆驼”"),
    ("第一枪;南昌起义", "第一枪：南昌起义"),
    ("货币的本质:", "货币的本质："),
    ("12、构建统筹", "12.构建统筹"),
    ("10.党的基", "\n10.党的基"),
    ("，4.专业技能类文职人员岗位", "。\n专业技能类文职人员岗位"),
    ("按照军队有关规定。执行。", "按照军队有关规定执行。"),
]


def clean_text(s: str) -> str:
    if not s:
        return ""
    s = s.replace("\r", "")
    s = re.sub(r"\n+", "", s)
    s = re.sub(r"\s{2,}", " ", s).strip()
    s = re.sub(r"(\d+)\s+(年|月|日|周岁|个|万|世纪|人)", r"\1\2", s)
    s = re.sub(r"(年|月|共)\s+(\d+)", r"\1\2", s)
    for bad, good in TYPO_FIXES:
        s = s.replace(bad, good)
    return s.strip()


def extract_ordered_elements(pdf_path: str):
    elements = []
    with pdfplumber.open(pdf_path) as pdf:
        for page_idx, page in enumerate(pdf.pages):
            page_num = page_idx + 1
            if page_num == 1:
                continue

            found_tables = page.find_tables()
            table_bboxes = [t.bbox for t in found_tables]
            items = []

            for t in found_tables:
                rows = t.extract()
                items.append((t.bbox[1], "table", rows))

            def not_in_tables(obj):
                if "top" not in obj or "x0" not in obj:
                    return True
                cx = (obj["x0"] + obj["x1"]) / 2
                cy = (obj["top"] + obj["bottom"]) / 2
                for (x0, top, x1, bottom) in table_bboxes:
                    if x0 - 1 <= cx <= x1 + 1 and top - 1 <= cy <= bottom + 1:
                        return False
                return True

            filtered_page = page.filter(not_in_tables)
            words = filtered_page.extract_words(use_text_flow=True, keep_blank_chars=False)
            lines = []
            for w in words:
                if lines and abs(w["top"] - lines[-1]["top"]) < 4.5:
                    lines[-1]["words"].append(w)
                else:
                    lines.append({"top": w["top"], "words": [w]})

            for ln in lines:
                line_text = "".join(w["text"] for w in sorted(ln["words"], key=lambda x: x["x0"])).strip()
                # 严格过滤页眉/页脚页码（顶部 < 95 或 底部 > page.height - 95 的纯数字）
                if re.fullmatch(r"\d{1,2}", line_text) and (ln["top"] < 95 or ln["top"] > page.height - 95):
                    continue
                if line_text:
                    items.append((ln["top"], "text", line_text))

            items.sort(key=lambda x: x[0])
            for _, kind, payload in items:
                elements.append((kind, payload, page_num))
    return elements


def build_raw_knowledge_points(elements):
    chapter = "第一章 马克思主义理论"
    section = "马克思主义基本原理"
    topic = "马原关于“根本”的提法"

    points = []
    current_text_buf = None
    last_table_point = None
    last_table_topic = None
    last_table_col0 = ""

    def flush_text_buf():
        nonlocal current_text_buf
        if current_text_buf:
            txt = clean_text(current_text_buf["text"])
            if txt:
                if "\n" in txt:
                    for sub in [x.strip() for x in txt.split("\n") if x.strip()]:
                        add_point(
                            current_text_buf["chapter"],
                            current_text_buf["section"],
                            current_text_buf["topic"],
                            sub,
                            current_text_buf["page"],
                        )
                else:
                    add_point(
                        current_text_buf["chapter"],
                        current_text_buf["section"],
                        current_text_buf["topic"],
                        txt,
                        current_text_buf["page"],
                    )
            current_text_buf = None

    def add_point(ch, sec, tp, content, page_num, title_hint=None):
        content = content.strip()
        if not content or len(content) < 4:
            return
        raw_content = re.sub(r"^\d+[\.．、]\s*", "", content).strip()
        if not raw_content:
            return
        points.append(
            {
                "chapter": ch,
                "section": sec,
                "topic": tp,
                "title": title_hint or "",
                "content": raw_content,
                "page": page_num,
            }
        )

    re_part = re.compile(r"^第[一二三四五六七八九十]+部分")
    re_chapter = re.compile(r"^(第[一二三四五六七八九十]+章)\s*(.+)$")
    re_section = re.compile(r"^(第[一二三四五六七八九十]+节)\s*(.+)$")
    re_topic = re.compile(r"^([一二三四五六七八九十]+)、\s*(.+)$")
    re_sub_section_paren = re.compile(r"^[\(（]([一二三四五六七八九十]+)[\)）]\s*(.+)$")
    re_num_item = re.compile(r"^(\d+)[\.．、]\s*(.*)$")
    re_law_article = re.compile(r"^(第?[一二三四五六七八九十百]+条)\s*(.*)$")

    HEADER_WORDS = {
        "朝代", "内容", "名称", "国家", "故事", "作者", "作品",
        "时期", "主要成就", "表现", "名言名句", "修养方法",
        "制定机关", "规范性法律文件", "类别",
    }

    sub_heading_prefix = ""

    for kind, payload, page_num in elements:
        if kind == "text":
            line = payload.strip()
            if not line or re_part.match(line):
                continue

            if line == "的表述" and topic and not topic.endswith("的表述"):
                topic += "的表述"
                continue

            m_ch = re_chapter.match(line)
            if m_ch:
                flush_text_buf()
                last_table_point = None
                sub_heading_prefix = ""
                chapter = f"{m_ch.group(1)} {m_ch.group(2).strip()}"
                continue

            m_sec = re_section.match(line)
            if m_sec:
                flush_text_buf()
                last_table_point = None
                sub_heading_prefix = ""
                section = m_sec.group(2).strip()
                continue

            m_tp = re_topic.match(line)
            if m_tp:
                flush_text_buf()
                last_table_point = None
                sub_heading_prefix = ""
                tp_title = m_tp.group(2).strip().rstrip("：:")
                tp_title = re.sub(r"^第四节", "", tp_title)
                topic = tp_title
                continue

            m_paren = re_sub_section_paren.match(line)
            if m_paren and section in ("人民军队",):
                flush_text_buf()
                sub_heading_prefix = m_paren.group(2).strip()
                continue

            # 修复：覆盖 1.中国古代史农业 / 2.中国古代史手工业 / 3.中国古代史商业 / 4.中国古代医学
            if topic == "中国古代史重要经济" and re.match(r"^[1-4]\.中国古代", line):
                flush_text_buf()
                sub_heading_prefix = re.sub(r"^[1-4]\.", "", line).strip()
                continue

            if topic == "中国精神" and re.match(r"^[1-3]\.", line) and len(line) < 25:
                flush_text_buf()
                sub_heading_prefix = re.sub(r"^[1-3]\.", "", line).strip()
                continue

            m_law = re_law_article.match(line)
            if section.startswith("中国国防") and m_law:
                flush_text_buf()
                art = m_law.group(1)
                if not art.startswith("第"):
                    art = "第" + art
                rest = m_law.group(2).strip()
                current_text_buf = {
                    "chapter": chapter,
                    "section": "中国国防（《国防法》核心法条）",
                    "topic": "国防法核心条文",
                    "text": f"《国防法》{art}：{rest}",
                    "page": page_num,
                }
                continue

            if section.startswith("中国国防") and current_text_buf:
                current_text_buf["text"] += line
                continue

            m_num = re_num_item.match(line)
            if m_num:
                if line.startswith("6.人民军队的光荣传统和优良作风"):
                    flush_text_buf()
                    sub_heading_prefix = "人民军队的光荣传统和优良作风"
                    continue
                if line.startswith("7.人民军队在新时代的优良作风"):
                    flush_text_buf()
                    sub_heading_prefix = "新时代人民军队优良作风"
                    continue

                flush_text_buf()
                effective_topic = f"{topic}·{sub_heading_prefix}" if sub_heading_prefix and sub_heading_prefix not in topic else topic
                current_text_buf = {
                    "chapter": chapter,
                    "section": section,
                    "topic": effective_topic,
                    "text": line,
                    "page": page_num,
                }
                continue

            if current_text_buf:
                prev = current_text_buf["text"].strip()
                if re.match(r"^\d+[\.．、][^，。；：:]{2,20}$", prev) and not prev.endswith(("：", ":")):
                    current_text_buf["text"] = prev + "：" + line
                else:
                    current_text_buf["text"] += line
            else:
                effective_topic = f"{topic}·{sub_heading_prefix}" if sub_heading_prefix and sub_heading_prefix not in topic else topic
                current_text_buf = {
                    "chapter": chapter,
                    "section": section,
                    "topic": effective_topic,
                    "text": line,
                    "page": page_num,
                }

        elif kind == "table":
            flush_text_buf()
            effective_topic = f"{topic}·{sub_heading_prefix}" if sub_heading_prefix and sub_heading_prefix not in topic else topic
            rows = payload
            for row in rows:
                cells = [clean_text(c or "") for c in row]
                non_empty = [c for c in cells if c]
                if not non_empty:
                    continue
                if all(c in HEADER_WORDS for c in non_empty):
                    continue

                if len(cells) >= 2 and cells[0] == "" and last_table_point is not None and last_table_topic == effective_topic:
                    if len(cells) == 3:
                        c0 = last_table_col0
                        c1, c2 = cells[1], cells[2]
                        if c1 and c2:
                            text_str = format_3col_row(effective_topic, c0, c1, c2)
                            add_point(chapter, section, effective_topic, text_str, page_num, title_hint=f"{c0}·{c1}")
                            last_table_point = points[-1]
                            continue
                    extra = " ".join(c for c in cells[1:] if c)
                    if extra:
                        last_table_point["content"] = clean_text(last_table_point["content"] + extra)
                        continue

                if len(cells) == 3:
                    c0, c1, c2 = cells[0], cells[1], cells[2]
                    if c0:
                        last_table_col0 = c0
                    else:
                        c0 = last_table_col0
                    if c2 == "注意民族特色" or (c1 == "民族" and not c2):
                        continue
                    if c0 == "千零一夜":
                        c0 = "一千零一夜"
                    if c1 == "加索":
                        c1 = "毕加索"
                    if c1 == "欧仁":
                        c1 = "欧仁·德拉克罗瓦"
                    text_str = format_3col_row(effective_topic, c0, c1, c2)
                    add_point(chapter, section, effective_topic, text_str, page_num, title_hint=f"{c0}·{c1}")
                    last_table_point = points[-1]
                    last_table_topic = effective_topic
                elif len(cells) == 2:
                    c0, c1 = cells[0], cells[1]
                    if effective_topic == "中国现代文学" and c0 == "矛盾":
                        c0 = "茅盾"
                    if c0 and c1:
                        c0_clean = re.sub(r"^\d+[\.．、]\s*", "", c0)
                        text_str = format_2col_row(effective_topic, c0_clean, c1)
                        add_point(chapter, section, effective_topic, text_str, page_num, title_hint=c0_clean)
                        last_table_point = points[-1]
                        last_table_topic = effective_topic
                    elif c0 and not c1:
                        add_point(chapter, section, effective_topic, c0, page_num)
                        last_table_point = points[-1]
                        last_table_topic = effective_topic
                else:
                    joined = "：".join(non_empty)
                    add_point(chapter, section, effective_topic, joined, page_num)
                    last_table_point = points[-1]
                    last_table_topic = effective_topic

    flush_text_buf()

    # 合并极短同专题列举项（老马当代价值、国防新三步走、新时代强军历史性成就）成完整高价值记忆卡
    merged = merge_short_bullet_groups(points)

    refined = []
    for p in merged:
        refined.extend(split_oversized_point(p))
    return refined


def merge_short_bullet_groups(points):
    out = []
    i = 0
    while i < len(points):
        p = points[i]
        # 1. “老马”的当代价值（3条极短分句合为1张完整考点卡）
        if p["topic"] == "“老马”的当代价值":
            grp = []
            while i < len(points) and points[i]["topic"] == "“老马”的当代价值":
                grp.append(points[i]["content"].rstrip("；。"))
                i += 1
            joined = "；".join(f"（{idx}）{s}" for idx, s in enumerate(grp, 1))
            out.append({**p, "title": "马克思主义的当代价值", "content": f"马克思主义的当代价值：{joined}。"})
            continue

        # 2. 新时代强军事业取得的历史性成就和历史性变革（7条极短条目合为1张完整考点卡）
        if "新时代强军事业取得的历史性成就和历史性变革" in p["topic"]:
            grp = []
            while i < len(points) and "新时代强军事业取得的历史性成就和历史性变革" in points[i]["topic"]:
                grp.append(points[i]["content"].rstrip("；。"))
                i += 1
            joined = "；".join(f"（{idx}）{s}" for idx, s in enumerate(grp, 1))
            out.append({**p, "title": "新时代强军事业历史性成就", "content": f"新时代强军事业取得的历史性成就和历史性变革：{joined}。"})
            continue

        # 3. 国防和军队现代化新“三步走”战略（3步合为1张，便于联动记 2027/2035/21世纪中叶）
        if "国防和军队现代化新“三步走”战略" in p["topic"]:
            grp = []
            while i < len(points) and "国防和军队现代化新“三步走”战略" in points[i]["topic"]:
                grp.append(points[i]["content"].rstrip("；。"))
                i += 1
            joined = "；".join(f"（{idx}）{s}" for idx, s in enumerate(grp, 1))
            out.append({**p, "title": "国防和军队现代化新“三步走”战略", "content": f"国防和军队现代化新“三步走”战略：{joined}。"})
            continue

        out.append(p)
        i += 1
    return out


def format_2col_row(topic: str, c0: str, c1: str) -> str:
    if "法律的制定" in topic:
        return f"制定机关【{c0}】负责制定：{c1}。"
    if "主要著作" in topic:
        return f"毛泽东著作 {c0}：{c1}"
    if "重要会议" in topic:
        return f"中共重要会议【{c0}】：{c1}"
    if "邓小平理论" in topic:
        return f"邓小平理论·{c0}：{c1}"
    if "三个代表" in topic:
        return f"“三个代表”重要思想·{c0}：{c1}"
    if "科学发展观" in topic:
        return f"科学发展观·{c0}：{c1}"
    if "古代史事件" in topic:
        return f"中国古代史【{c0}】重要事件：{c1}"
    if "古代史重要制度" in topic:
        return f"中国古代史【{c0}】重要制度：{c1}"
    if "农业" in topic:
        return f"中国古代农业【{c0}】：{c1}"
    if "手工业" in topic:
        return f"中国古代手工业【{c0}】：{c1}"
    if "商业" in topic:
        return f"中国古代商业【{c0}】：{c1}"
    if "医学" in topic:
        return f"中国古代医学【{c0}】：{c1}"
    if "古代书法" in topic:
        return f"中国古代书法【{c0}】代表人物：{c1}"
    if "古代建筑" in topic:
        return f"中国古代建筑【{c0}】代表：{c1}"
    if "古代绘画" in topic:
        return f"中国古代绘画【{c0}】代表：{c1}"
    if "中国现代文学" in topic:
        return f"中国现代文学作家【{c0}】代表作：{c1}"
    if "四大发明" in topic:
        return f"中国古代四大发明·{c0}：{c1}"
    if "其他科技成就" in topic:
        return f"中国古代科技成就【{c0}】：{c1}"
    if "道德修养" in topic or "道德规范" in topic:
        return f"道德修养方法【{c0}】对应名言：{c1}"
    if "中国精神" in topic and c0 in ("重精神", "重理想", "重道德、重品格"):
        return f"中华民族崇尚精神传统·{c0}：{c1}"
    return f"{c0}：{c1}"


def format_3col_row(topic: str, c0: str, c1: str, c2: str) -> str:
    if "童话故事" in topic:
        return f"世界童话《{c0}》所属国家为{c1}，代表故事有：{c2}。"
    if "绘画" in topic:
        return f"外国著名画家【{c1}】（{c0}）的代表作品有：{c2}。"
    if "地理概况" in topic:
        if c0 == "四端":
            return f"中国领土四端之【{c1}】位于：{c2}。"
        if c0 == "面积":
            return f"中国{c1}概况：{c2}。"
        if c0 == "区划" or c1 == "区划":
            return f"中国行政区划包括：{c2}。"
        return f"中国地理概况（{c0}·{c1}）：{c2}。"
    if "民族人口" in topic:
        if c1 == "数量":
            return f"中国第七次人口普查总人口为{c2}。"
        if c1 == "分界":
            return f"中国人口分布特征与地理分界线：{c2}。"
        return f"中国人口概况（{c1}）：{c2}。"
    return f"{c0}·{c1}：{c2}"


def split_oversized_point(p):
    c = p["content"]
    if len(c) <= 260:
        return [p]

    if "教育管理和待遇保障" in c:
        parts = re.split(r"(?=[①②③④⑤⑥⑦⑧⑨])", c)
        out = []
        for idx, sub in enumerate(parts[1:], 1):
            sub = sub.strip()
            if sub:
                out.append({**p, "title": f"教育管理与待遇保障({idx})", "content": f"文职人员教育管理与待遇保障：{sub}"})
        return out or [p]

    if c.startswith("退出："):
        parts = re.split(r"(?=[①②])", c[3:])
        out = []
        for sub in parts:
            sub = sub.strip()
            if sub:
                label = "不得辞退情形" if "不得辞退" in sub else "不得辞职情形"
                out.append({**p, "title": f"文职人员退出·{label}", "content": f"文职人员退出制度：{sub}"})
        return out or [p]

    if p["section"] == "人民军队" and ("抗美援朝" in c or "工农红军的诞生" in c):
        subs = re.split(r"(?=\(\d+\))", c)
        if len(subs) >= 3:
            head = subs[0].strip().rstrip("：:")
            out = []
            for sub in subs[1:]:
                sub = sub.strip()
                if len(sub) >= 12:
                    out.append({**p, "title": head, "content": f"{head}·{sub}"})
            if out:
                return out

    if c.startswith("《国防法》第二十二条："):
        return [
            {**p, "title": "《国防法》第二十二条·武装力量组成与解放军使命", "content": "《国防法》第二十二条（组成与使命）：中华人民共和国的武装力量，由中国人民解放军、中国人民武装警察部队、民兵组成。中国人民解放军由现役部队和预备役部队组成，在新时代的使命任务是为巩固中国共产党领导和社会主义制度，为捍卫国家主权、统一、领土完整，为维护国家海外利益，为促进世界和平与发展，提供战略支撑。"},
            {**p, "title": "《国防法》第二十二条·现役/预备役/武警/民兵职责", "content": "《国防法》第二十二条（各力量职责）：现役部队是国家的常备军，主要担负防卫作战任务，按照规定执行非战争军事行动任务；预备役部队根据国家发布的动员令，由中央军事委员会下达命令转为现役部队；中国人民武装警察部队担负执勤、处置突发社会安全事件、防范和处置恐怖活动、海上维权执法、抢险救援和防卫作战等任务；民兵在军事机关的指挥下，担负战备勤务、执行非战争军事行动任务和防卫作战任务。"},
        ]

    if "可以" in c and "不得交流" in c and "文职人员交流" in c:
        idx = c.index("文职人员有下列情形之一的")
        return [
            {**p, "title": "文职人员交流·方式与允许情形", "content": c[:idx].strip()},
            {**p, "title": "文职人员交流·不得交流情形", "content": "文职人员交流限制：" + c[idx:].strip()},
        ]

    return [p]


# ==============================================================================
# 细分高精度易混干扰词库（同语义域内互为真题级干扰项！）
# ==============================================================================
CONFUSION_GROUPS = {
    "marx_qualifiers": [
        "根本属性", "本质属性", "唯一特性", "根本途径", "根本规律", "根本方法",
        "根本目的", "根本动力", "根本目标", "根本要求", "根本分界", "根本内容",
        "根本尺度", "根本原因", "根本问题", "根本区别", "根本特征", "根本价值目标",
        "首要前提", "必要前提", "唯一源泉", "重要源泉", "总根源", "决定力量",
        "最终决定力量", "决定性作用", "决定性环节", "核心地位", "生命线", "根本工作路线",
    ],
    "marx_matter_motion": [
        "运动", "静止", "发展", "变化", "物质", "意识", "客观实在性", "主观映象",
        "客观世界", "主观世界", "客观规律性", "主观能动性",
    ],
    "marx_dialectics": [
        "对立统一规律", "量变质变规律", "否定之否定规律", "唯物辩证法", "矛盾分析法",
        "扬弃", "同一性", "斗争性", "共性", "个性", "主要矛盾", "次要矛盾", "主要方面",
        "必然", "偶然", "内容", "形式", "本质", "现象", "螺旋式上升", "直线式前进",
        "分析", "综合", "基础", "前提", "新事物", "旧事物", "和谐", "情感模拟",
    ],
    "marx_epistemology": [
        "实践", "认识", "真理", "谬误", "价值", "客观性", "一元性", "绝对性", "相对性",
        "主体性", "直接经验", "间接经验", "实践关系", "认识关系", "价值关系", "社会历史性",
        "观察当代世界变化", "指引中国发展", "引领人类社会进步", "认识工具", "行动指南", "科学真理",
    ],
    "marx_hist_mat": [
        "社会存在", "社会意识", "唯物史观", "唯心史观", "生产力", "生产关系",
        "经济基础", "上层建筑", "社会基本矛盾", "人民群众", "社会属性", "自然属性",
        "生产方式", "生产资料所有制", "社会形态", "阶级斗争", "革命", "社会经济关系",
    ],
    "marx_economy": [
        "具体劳动", "抽象劳动", "私人劳动", "社会劳动", "剩余价值", "使用价值",
        "社会必要劳动时间", "个别劳动时间", "一般等价物", "劳动力", "资本积累", "垄断利润",
        "生产资料私有制", "社会分工", "资本主义的基本矛盾", "国家政权问题", "剥削与被剥削",
        "社会主义社会生产", "资本主义扩大再生产",
    ],
    "mao_stages": [
        "开始萌芽", "初步形成", "趋于成熟", "继续发展", "新起点", "良好开端", "根本标志",
    ],
    "mao_concepts": [
        "实事求是", "群众路线", "独立自主", "解放思想", "以人为本", "统筹兼顾",
        "全面协调可持续", "推动经济社会发展", "统一战线", "武装斗争", "党的建设",
        "理论联系实际", "密切联系群众", "批评与自我批评", "工农武装割据",
        "农村包围城市、武装夺取政权", "无产阶级", "资产阶级", "民族资产阶级", "官僚资产阶级",
        "工农联盟", "人民民主专政", "思想政治工作", "一边倒", "以苏为鉴", "两个务必",
        "立党之本", "执政之基", "力量之源", "新民主主义革命", "社会主义革命",
        "文化纲领", "经济纲领", "政治纲领", "总路线",
    ],
    "cpc_meetings": [
        "中共一大", "中共二大", "中共三大", "中共四大", "中共六大", "中共七大", "中共八大",
        "中共十二大", "中共十三大", "中共十四大", "中共十五大", "中共十六大", "中共十七大",
        "中共十八大", "中共十九大", "中共二十大", "八七会议", "遵义会议", "瓦窑堡会议",
        "古田会议", "宁都会议", "中共六届六中全会", "中共七届二中全会", "十一届三中全会",
        "十一届六中全会", "三湾改编", "文家市决策",
    ],
    "mao_works": [
        "《中国社会各阶级的分析》", "《湖南农民运动考察报告》", "《关于纠正党内错误思想》",
        "《星星之火，可以燎原》", "《反对本本主义》", "《论反对日本帝国主义的策略》",
        "《论持久战》", "《共产党人发刊词》", "《中国革命和中国共产党》", "《新民主主义论》",
        "《改造我们的学习》", "《在延安文艺座谈会上的讲话》", "《论联合政府》",
        "《目前形势和我们的任务》", "《在晋绥干部会议上的讲话》", "《将革命进行到底》",
        "《论人民民主专政》", "《论十大关系》", "《关于正确处理人民内部矛盾的问题》",
    ],
    "xi_qualifiers": [
        "两个结合", "最大法宝", "最大的国情", "最本质的特征", "最鲜明的特征", "最显著的精神标识",
        "最大最重要的规矩", "最大的区别", "最大的安全", "首要任务", "晴雨表", "风向标",
        "第一需求", "最高层次", "统领地位", "立军之本", "关键一招", "核心战斗力", "基本方式",
        "最大毒瘤", "最大威胁", "必答题", "最高原则", "根本领导制度",
        "第一生产力", "第一资源", "第一动力", "必由之路", "鲜明主题", "应有之义", "四个战略支撑",
        "第一位的问题", "第一位的能力", "骨干工程", "最根本的保证", "行动指南",
        "根本价值取向", "天然同盟军", "基本原则", "重要着力点", "四梁八柱", "基本方略",
    ],
    "xi_military": [
        "听党指挥", "能打胜仗", "作风优良", "政治建军", "改革强军", "科技强军", "人才强军", "依法治军",
        "军委主席负责制", "支部建在连上", "首长分工负责制", "战斗力", "实战化军事训练",
        "世界一流军队", "建军一百年奋斗目标", "国防和军队现代化", "军民融合", "富国和强军相统一",
        "练兵备战", "新时代使命任务", "有灵魂", "有本事", "有血性", "有品德",
        "铁一般信仰", "铁一般信念", "铁一般纪律", "铁一般担当",
        "党中央", "中央军委", "中国共产党", "绝对领导", "高度一致",
        "军事理论", "组织形态", "军事人员", "武器装备",
        "经常教育", "集中教育", "普及教育", "重点教育", "理论教育", "实践教育",
    ],
    "xi_politics": [
        "政治安全", "社会安全", "高质量发展", "科技自立自强", "全过程人民民主", "团结奋斗",
        "民族团结", "中华民族共同体意识", "全面从严治党", "共同富裕", "分配制度",
        "群众工作", "宗教工作", "统战工作", "十个明确", "十四个坚持", "十三个方面成就",
        "改革开放", "最高裁决者", "最终评判者", "人心向背", "力量对比", "全面建设社会主义现代化国家",
        "中国特色社会主义", "中国特色社会主义制度", "社会主义现代化强国", "社会主义现代化建设",
        "社会主义市场经济体制", "全面建设小康社会", "中华文化", "国家工作人员", "中国人民",
    ],
    "dynasties": [
        "石器时代", "旧石器时代", "新石器时代", "夏朝", "商朝", "西周", "东周", "春秋战国",
        "秦朝", "汉朝", "西汉", "东汉", "两汉", "三国两晋南北朝", "魏晋南北朝", "隋朝", "唐朝",
        "隋唐", "宋朝", "北宋", "南宋", "元朝", "宋元", "明朝", "清朝", "明清", "先秦", "夏商周时期", "秦汉时期",
        "春秋五霸", "战国七雄",
    ],
    "ancient_systems": [
        "分封制", "宗法制", "官位世袭制", "井田制", "初税亩", "三公九卿制", "郡县制",
        "封国制度", "推恩令", "西域都护府", "九品中正制", "租调制", "三省六部", "科举",
        "行省制度", "宣政院", "澎湖巡检司", "宰相制度", "内阁", "军机处", "乡试", "会试", "省试", "殿试",
        "康乾盛世", "三藩之乱", "贞观之治", "开元盛世", "文景之治", "光武中兴", "永乐盛世",
        "五大名窑", "十进位计数法", "农民协会", "国防活动", "创造历史",
    ],
    "ancient_culture": [
        "都江堰", "郑国渠", "坎儿井", "翻车", "曲辕犁", "高转筒车", "素纱禅衣", "青瓷", "青铜", "铁器", "白瓷",
        "蜀锦", "灌钢法", "唐三彩", "秘色瓷", "柜坊", "交子", "丝绸之路", "闭关锁国",
        "扁鹊", "华佗", "张仲景", "孙思邈", "宋慈", "李时珍", "蔡伦", "毕昇", "刘徽", "郦道元", "宋应星", "徐霞客",
        "《黄帝内经》", "《神农本草经》", "《伤寒杂病论》", "《千金方》", "《洗冤集录》", "《本草纲目》",
        "《墨经》", "《九章算术》", "《水经注》", "《天工开物》", "《徐霞客游记》",
        "王羲之", "钟繇", "欧阳询", "颜真卿", "柳公权", "张旭", "怀素", "王献之", "赵孟頫",
        "顾恺之", "阎立本", "吴道子", "张择端", "黄公望", "郑板桥", "徐渭",
        "《女史箴图》", "《洛神赋图》", "《清明上河图》", "《富春山居图》", "《送子天王图》",
        "阿房宫", "未央宫", "大明宫", "司南", "造纸术", "活字印刷术", "火药", "指南针",
    ],
    "modern_history": [
        "《南京条约》", "《马关条约》", "《辛丑条约》", "《资政新篇》", "三元里人民的抗英斗争",
        "林则徐", "兴中会", "同盟会", "南昌起义", "秋收起义", "广州起义", "中华苏维埃共和国",
        "平型关大捷", "台儿庄战役", "百团大战", "鸦片战争", "洋务运动", "戊戌变法", "辛亥革命",
        "五四运动", "浙江萧山县衙前村", "八路军", "新四军", "新式整军运动",
        "温井之战", "长津湖战役", "上甘岭战役", "金城战役", "彭德怀", "鸭绿江",
    ],
    "literature_art": [
        "鲁迅", "茅盾", "朱自清", "老舍", "曹禺", "路遥", "莫言", "巴金", "郭沫若", "沈从文",
        "意大利", "法国", "荷兰", "俄国", "西班牙", "德国", "丹麦", "阿拉伯", "英国",
        "达芬奇", "米开朗琪罗", "拉斐尔", "米勒", "欧仁·德拉克罗瓦", "梵高", "列宾", "毕加索",
        "安徒生童话", "格林童话", "一千零一夜",
    ],
    "ethics": [
        "人生目的", "人生态度", "人生价值", "自我价值", "社会价值", "世界观", "人生观", "价值观",
        "理想信念", "超越性", "实践性", "时代性", "信仰", "爱国主义", "改革创新", "伟大建党精神",
        "核心价值观", "为人民服务", "全心全意为人民服务", "公义胜私欲", "诚实守信",
        "爱国奉献", "明礼遵规", "勤劳善良", "宽厚正直", "自强自律",
        "学思并重", "省察克治", "慎独自律", "知行合一", "积善成德", "服务人民、奉献社会",
        "中华民族", "崇尚精神", "优秀传统",
    ],
    "law_organs": [
        "全国人民代表大会", "全国人大及其常委会", "全国人民代表大会常务委员会",
        "中华人民共和国主席", "国务院", "国家监察委员会", "中央军事委员会",
        "中央军事委员会政治工作部", "省级人大及其常委会", "省级人民政府", "县级以上人民政府",
        "团级以上单位的政治工作部门", "审判机关和检察机关", "国家行政机关", "国家司法机关",
    ],
    "law_docs": [
        "宪法", "法律", "行政法规", "监察法规", "军事法规", "部门规章", "地方性法规",
        "地方政府规章", "自治条例和单行条例", "行政执法", "法律适用", "法律执行", "法律遵守",
        "人民民主专政", "人民代表大会制度", "单一制", "根本大法", "平等", "法治国家", "法治政府", "法治社会",
        "党内法规体系", "中国特色社会主义法治体系", "奴隶制法", "封建制法", "资本主义法", "社会主义法",
        "规范性", "国家意志性", "强制性", "普遍性", "程序性", "可诉性",
    ],
    "wenzhi_terms": [
        "非服兵役人员", "管理类文职人员", "专业技术类文职人员", "专业技能类文职人员",
        "管理岗位", "专业技术岗位", "专业技能岗位", "技术工岗位", "普通工岗位",
        "委任制和聘用制相结合", "任期制", "回避制度",
        "初任培训", "晋升培训", "岗位培训", "年度考核", "聘(任)期考核", "专项考核",
        "优秀、称职、基本称职、不称职", "军队内部交流", "跨军地交流",
        "优才优待、优绩优奖", "社会化、货币化", "军队免费医疗", "依法转服现役",
        "公开、平等、竞争、择优", "党管干部、党管人才", "基本工资、津贴、补贴",
        "《中国人民解放军文职人员条例》", "孕期、产期、哺乳期", "一级至六级伤残",
    ],
    "geo_extremes": [
        "最南端", "最北端", "最西端", "最东端",
        "曾母暗沙", "帕米尔高原", "漠河县", "黑龙江与乌苏里江", "渤海、黄海、东海、南海",
        "黑河市到腾冲市", "昆仑山到秦岭", "大兴安岭到阴山",
    ],
    "defense_law": [
        "防御性国防政策", "积极防御", "全民国防", "预算管理", "统一的领导", "非法武装活动",
        "冒充军人", "非法建立武装组织", "中国人民解放军", "中国人民武装警察部队", "民兵",
        "现役部队", "预备役部队", "现役和预备役", "衔级制度", "学校的国防教育",
        "全民参与、长期坚持、讲求实效", "公平、合理的补偿", "常备军",
    ],
}

GROUP_META = {
    "marx_qualifiers": ("高频定性", 3),
    "marx_matter_motion": ("核心概念", 3),
    "marx_dialectics": ("逻辑关系", 3),
    "marx_epistemology": ("核心概念", 3),
    "marx_hist_mat": ("核心概念", 3),
    "marx_economy": ("核心概念", 3),
    "mao_stages": ("高频定性", 3),
    "mao_concepts": ("核心概念", 3),
    "cpc_meetings": ("著作会议", 3),
    "mao_works": ("著作会议", 3),
    "xi_qualifiers": ("高频定性", 3),
    "xi_military": ("核心概念", 3),
    "xi_politics": ("核心概念", 3),
    "dynasties": ("人物史实", 2),
    "ancient_systems": ("核心概念", 3),
    "ancient_culture": ("人物史实", 3),
    "modern_history": ("人物史实", 3),
    "literature_art": ("人物史实", 2),
    "ethics": ("核心概念", 2),
    "law_organs": ("易混主体", 3),
    "law_docs": ("法条权限", 3),
    "wenzhi_terms": ("法条权限", 3),
    "geo_extremes": ("人物史实", 3),
    "defense_law": ("法条权限", 3),
}

TERM_INDEX = {}
for gkey, terms in CONFUSION_GROUPS.items():
    cat, weight = GROUP_META[gkey]
    for t in terms:
        if t not in TERM_INDEX or weight > TERM_INDEX[t][1]:
            TERM_INDEX[t] = (cat, weight, gkey)

SORTED_TERMS = sorted(TERM_INDEX.keys(), key=len, reverse=True)

RE_YEAR_DATE = re.compile(
    r"(?:公元\d+年|\d{4}年(?:\d{1,2}月(?:\d{1,2}日)?)?|\d{1,2}世纪(?:中叶|初|末)?|"
    r"年满\d+周岁|未满\d+年|\d+万平方千米|\d+个(?:国家|省|自治区|直辖市|特别行政区)|"
    r"[一二三四五六七八九十百千万两]+个(?:层级|等级|等次|方面|结合|坚持|明确|战略支撑|原则|大法宝)|"
    r"一级至[一二三四五六七八九十]+级|专业技术一级至十三级|专业技能一级至五级|一级文员至十二级文员|"
    r"1443497378人|1411778724人)"
)
RE_BOOK_OR_QUOTE = re.compile(r"《[^《》]{2,22}》|“[^“”]{2,18}”")


def make_number_distractors(text: str):
    m = re.match(r"^(\d{4})年(.*)$", text)
    if m:
        yr = int(m.group(1))
        tail = m.group(2)
        if yr == 2027:
            return ["2025年", "2030年", "2035年"]
        if yr == 2035:
            return ["2027年", "2030年", "2050年"]
        if yr == 1927 and "8月1日" in tail:
            return ["1927年9月9日", "1928年8月1日", "1926年8月1日"]
        if yr == 1950 and "10月19日" in tail:
            return ["1950年10月25日", "1950年6月25日", "1951年10月19日"]
        if yr == 1950 and "10月25日" in tail:
            return ["1950年10月19日", "1950年11月27日", "1951年10月25日"]
        res = []
        for d in (-1, 1, 2, -2, 5):
            cand = f"{yr + d}年{tail}"
            if cand != text and cand not in res:
                res.append(cand)
            if len(res) >= 3:
                break
        return res

    special = {
        "21世纪中叶": ["2035年", "2045年", "21世纪30年代"],
        "年满18周岁": ["年满16周岁", "年满20周岁", "年满22周岁"],
        "未满2年": ["未满1年", "未满3年", "未满5年"],
        "七个层级": ["五个层级", "九个层级", "十二个层级"],
        "十二个等级": ["十个等级", "十三个等级", "九个等级"],
        "十三个等级": ["十二个等级", "十个等级", "十五个等级"],
        "五个等级": ["三个等级", "六个等级", "七个等级"],
        "四个等次": ["三个等次", "五个等次", "六个等次"],
        "一级至六级": ["一级至四级", "一级至五级", "一级至八级"],
        "960万平方千米": ["930万平方千米", "980万平方千米", "1040万平方千米"],
        "14个国家": ["12个国家", "15个国家", "16个国家"],
        "6个国家": ["4个国家", "8个国家", "10个国家"],
        "23个省": ["22个省", "24个省", "25个省"],
        "5个自治区": ["4个自治区", "6个自治区", "3个自治区"],
        "4个直辖市": ["3个直辖市", "5个直辖市", "6个直辖市"],
        "2个特别行政区": ["1个特别行政区", "3个特别行政区", "4个特别行政区"],
        "公元105年": ["公元100年", "公元115年", "公元95年"],
        "11世纪中叶": ["10世纪中叶", "12世纪中叶", "11世纪末"],
        "1443497378人": ["1411778724人", "1395380000人", "1468250000人"],
        "1411778724人": ["1443497378人", "1400050000人", "1382710000人"],
        "一级文员至十二级文员": ["一级文员至十级文员", "一级文员至十三级文员", "一级文员至九级文员"],
        "专业技术一级至十三级": ["专业技术一级至十二级", "专业技术一级至十级", "专业技术一级至十五级"],
        "专业技能一级至五级": ["专业技能一级至三级", "专业技能一级至六级", "专业技能一级至七级"],
    }
    if text in special:
        return special[text]

    m_num = re.search(r"(\d+)", text)
    if m_num:
        n = int(m_num.group(1))
        out = []
        for d in (-1, 1, 2):
            if n + d > 0:
                out.append(text[:m_num.start()] + str(n + d) + text[m_num.end():])
        return out[:3]
    return ["三个方面", "四个方面", "五个方面"]


def pick_distractors_from_group(text: str, group_key: str, full_content: str, seed_int: int):
    pool = [t for t in CONFUSION_GROUPS[group_key] if t != text and t not in full_content]
    if len(pool) < 3:
        pool = [t for t in CONFUSION_GROUPS[group_key] if t != text]
    pool.sort(key=lambda x: (abs(len(x) - len(text)), (hash(x) + seed_int) % 97))
    return pool[:3]


PROTECTED_HEADS = (
    "和谐", "和平", "和解", "对立", "对称", "对比", "为人民服务", "社会主义", "资本主义",
    "上层建筑", "内容", "形式", "中国", "中华", "中央", "中共", "以下", "以上", "以内", "以外",
    "坚持", "坚决", "建设", "实行", "实事求是",
)
PROTECTED_TAILS = ("目的", "求是", "存在", "所在", "外在", "内在", "现在", "和谐", "和平", "作为", "行为", "以为")

COMPOUND_WORDS = (
    "社会主义", "资本主义", "马克思主义", "共产主义", "爱国主义", "集体主义", "民族主义", "帝国主义",
    "中国人民解放军", "中国人民武装警察部队", "全国人民代表大会", "习近平新时代中国特色社会主义思想",
    "现代化", "中国特色", "工作人员", "文职人员", "军事人员", "武装力量", "国家机关", "人民军队",
    "中国人民", "中国共产党", "党中央", "中央军委", "办公用房", "公务用车", "住房公积金",
    "情况", "条件", "国家", "军队", "人民", "工作", "人员", "一切", "享受", "传统", "文化",
    "思想", "政治", "行动", "经济", "社会", "军事", "国防", "武器", "装备", "组织", "形态",
    "理论", "实践", "历史", "时代", "精神", "价值", "核心", "关键", "基础", "前提", "源泉",
    "动力", "目的", "本质", "属性", "特征", "规律", "方法", "关系", "矛盾", "统一", "结合",
    "原则", "基本", "根本", "主要", "重要", "制度", "体系", "建设", "发展", "改革", "开放",
    "创新", "法律", "规定", "权利", "义务", "职责", "待遇", "政策", "教育", "训练", "经常",
    "集中", "普及", "重点", "保持", "维护", "坚持", "实行", "贯彻", "落实", "体现", "履行",
    "享有", "按照", "应当", "必须", "完全", "任何", "时候", "始终", "坚决", "听从", "指挥",
    "领导", "权威", "和谐", "和平", "事物", "纲领", "模拟", "扩大", "再生产", "强国", "小康",
    "市场", "体制", "目标", "任务", "方针", "路线", "战略", "安全", "利益", "主权", "领土",
    "完整", "能力", "水平", "作风", "纪律", "荣誉", "称号", "勋章", "成绩", "突出", "衔接",
    "缴存", "使用", "贯穿", "标志", "开端", "起点", "区别", "联系", "作用", "意义", "地位",
    "思想上", "政治上", "行动上", "情况下", "条件下", "基础上", "前提下", "领导下", "指挥下",
)


def breaks_compound_word(content: str, s: int, e: int) -> bool:
    """检查候选边界 (s, e) 是否从常见固定词/复合词中间腰斩（如 情|况、社会主|义）。"""
    for w in COMPOUND_WORDS:
        wlen = len(w)
        # 检查左边界 s 是否落在词 w 内部
        search_l = max(0, s - wlen + 1)
        pos = content.find(w, search_l, min(len(content), s + wlen))
        while pos != -1 and pos < s:
            if pos < s < pos + wlen:
                return True
            pos = content.find(w, pos + 1, min(len(content), s + wlen))
        # 检查右边界 e 是否落在词 w 内部
        search_r = max(0, e - wlen + 1)
        pos = content.find(w, search_r, min(len(content), e + wlen))
        while pos != -1 and pos < e:
            if pos < e < pos + wlen:
                return True
            pos = content.find(w, pos + 1, min(len(content), e + wlen))
    return False


def trim_glue(content: str, s: int, e: int):
    """去掉首尾虚词/标点，同时保护“和谐/目的/求是/存在”等完整词，保证挖空词语义完整不截断。"""
    txt = content[s:e]
    while txt:
        if any(txt.startswith(p) for p in PROTECTED_HEADS):
            break
        if txt[0] in "了着和与及是把将对在由向于的就并也都还而则却、，。；：:（）()【】“” ":
            s += 1
            txt = content[s:e]
        else:
            break
    while txt:
        if any(txt.endswith(p) for p in PROTECTED_TAILS):
            break
        if txt[-1] in "的了着就并也都还和与及是、，。；：:（）()【】“” ":
            e -= 1
            txt = content[s:e]
        else:
            break
    return s, e, txt


def generate_blanks_for_point(point: dict, point_idx: int):
    content = point["content"]
    candidates = []
    occupied = []

    def overlaps(s, e):
        for os_, oe_ in occupied:
            if not (e <= os_ or s >= oe_):
                return True
        return False

    def add_candidate(s, e, cat, weight, distractors):
        txt = content[s:e]
        if not txt or len(txt) < 2 or overlaps(s, e):
            return False
        if s == 0 and (txt.startswith("《国防法》") or txt.startswith("文职人员")):
            return False
        if re.fullmatch(r"第[一二三四五六七八九十百]+条", txt):
            return False
        occupied.append((s, e))
        candidates.append(
            {
                "start": s,
                "end": e,
                "text": txt,
                "category": cat,
                "weight": weight,
                "distractors": distractors[:3],
            }
        )
        return True

    # Layer 1: 时间年份/数字/等级
    for m in RE_YEAR_DATE.finditer(content):
        txt = m.group(0)
        add_candidate(m.start(), m.end(), "时间数字", 3, make_number_distractors(txt))

    # Layer 2: 书名号与引号内考点词
    for m in RE_BOOK_OR_QUOTE.finditer(content):
        raw = m.group(0)
        if raw.startswith("《"):
            s, e = m.start(), m.end()
            txt = raw
            if txt in TERM_INDEX:
                cat, w, gkey = TERM_INDEX[txt]
                dist = pick_distractors_from_group(txt, gkey, content, point_idx)
            else:
                cat, w = "著作会议", 3
                dist = pick_distractors_from_group(txt, "mao_works" if point["chapter"].startswith("第一章") else "ancient_culture", content, point_idx)
            add_candidate(s, e, cat, w, dist)
        else:
            s, e = m.start() + 1, m.end() - 1
            txt = content[s:e]
            if 2 <= len(txt) <= 14:
                if txt in TERM_INDEX:
                    cat, w, gkey = TERM_INDEX[txt]
                    dist = pick_distractors_from_group(txt, gkey, content, point_idx)
                else:
                    cat, w = "核心概念", 3
                    dist = pick_distractors_from_group(txt, "mao_concepts" if point["chapter"].startswith("第一章") else "ethics", content, point_idx)
                add_candidate(s, e, cat, w, dist)

    # Layer 3: 高频专业词典匹配（同时避免把“中国人民解放军”等更长专有名词切出一半）
    for term in SORTED_TERMS:
        if len(candidates) >= 7:
            break
        start_pos = 0
        while True:
            idx = content.find(term, start_pos)
            if idx == -1:
                break
            end_idx = idx + len(term)
            # 若命中位置落在《...》书名内部，或把“中国人民解放军”等长专有名词切开，则跳过
            in_book = False
            for bm in re.finditer(r"《[^《》]+》", content):
                if bm.start() < idx and end_idx < bm.end():
                    in_book = True
                    break
            if in_book or breaks_compound_word(content, idx, end_idx):
                start_pos = end_idx
                continue
            cat, weight, gkey = TERM_INDEX[term]
            dist = pick_distractors_from_group(term, gkey, content, point_idx + idx)
            if add_candidate(idx, end_idx, cat, weight, dist):
                break
            start_pos = end_idx

    # Layer 4: 严格带左/右边界锚点的结构化补全（绝不从词中腰斩！）
    def add_regex_candidate(s, e, cat, weight):
        s, e, txt = trim_glue(content, s, e)
        if not (2 <= len(txt) <= 10):
            return False
        if re.match(r"^[①②③④⑤⑥⑦⑧⑨\d]", txt):
            return False
        if breaks_compound_word(content, s, e):
            return False
        return add_candidate(s, e, cat, weight, build_fallback_distractors(txt, point, point_idx))

    if len(candidates) < 3:
        for m in re.finditer(r"[：:]\s*([^，。；：:、（）()【】]{2,10})(?=[，。；、（）()【】]|$)", content):
            if len(candidates) >= 5:
                break
            add_regex_candidate(m.start(1), m.end(1), "核心概念", 3)

    if len(candidates) < 3:
        for m in re.finditer(r"(?:在于|取决于|表现为|核心是|本质是|实质是|标志是|开端是|起点是|实行|分为|属于|奉行|坚持|确立了?|提出了?|不是)\s*([^，。；：:、（）()【】]{2,10})(?=[，。；、（）()的]|$)", content):
            if len(candidates) >= 5:
                break
            add_regex_candidate(m.start(1), m.end(1), "核心概念", 2)

    # 顿号并列短项：必须同时具备明确的左侧标点/句首边界，严禁对长子句尾部硬截断！
    if len(candidates) < 3:
        for m in re.finditer(r"(?:^|[，。；：:、（）()【】“”])\s*([^，。；：:、（）()【】“”]{2,8})(?=、)", content):
            if len(candidates) >= 5:
                break
            add_regex_candidate(m.start(1), m.end(1), "核心概念", 2)
        for m in re.finditer(r"、([^，。；：:、（）()【】“”]{2,8})(?=[，。；：:、（）()【】“”]|$)", content):
            if len(candidates) >= 5:
                break
            add_regex_candidate(m.start(1), m.end(1), "核心概念", 2)

    if len(candidates) < 2:
        STOP_WORDS = {"中国", "我国", "人民", "社会", "国家", "世界", "人类", "工作", "问题", "发展", "建设", "制度", "重要", "主要", "基本", "其他", "有关", "规定", "活动", "历史", "过程", "方面", "作用", "时候", "任何", "情况", "以下", "以上"}
        for m in re.finditer(
            r"(?:^|[，。；：:、（）()【】“”]|(?:建设|坚持|维护|推进|实现|加强|提高|促进|体现|实行|贯彻|遵守|享有|履行|按照|关于|对于|通过|依靠|作为|成为|在于|属于|源于|决定|的|是|由|为|于|对|将|把|被|和|与|及))([\u4e00-\u9fff]{2,7})(?=是|的|为|与|和|在|不|决定|源于|在于|属于|[，。；：、]|$)",
            content,
        ):
            if len(candidates) >= 3:
                break
            s, e, txt = trim_glue(content, m.start(1), m.end(1))
            if 2 <= len(txt) <= 7 and txt not in STOP_WORDS and not breaks_compound_word(content, s, e):
                add_candidate(s, e, "核心概念", 1, build_fallback_distractors(txt, point, point_idx))

    # 最终保底：若仍有极少数极短句 <2 个候选，取完整短子句（标点之间）绝不切碎整词
    if len(candidates) < 2:
        for m in re.finditer(r"(?:^|[，。；：:、（）()【】])([^，。；：:、（）()【】]{2,10})(?=[，。；：:、（）()【】]|$)", content):
            if len(candidates) >= 2:
                break
            add_regex_candidate(m.start(1), m.end(1), "核心概念", 1)

    if len(candidates) > 6:
        candidates.sort(key=lambda x: (-x["weight"], x["start"]))
        candidates = candidates[:6]
    candidates.sort(key=lambda x: x["start"])
    return candidates


def build_fallback_distractors(txt: str, point: dict, seed: int):
    sec = point["section"]
    if "文职" in point["topic"]:
        g = "wenzhi_terms"
    elif "法治" in sec:
        g = "law_docs"
    elif "国情" in sec:
        g = "geo_extremes"
    elif "国防" in sec:
        g = "defense_law"
    elif "军队" in sec:
        g = "xi_military"
    elif "历史" in sec:
        g = "modern_history" if "近" in point["topic"] else "ancient_systems"
    elif "文化" in sec:
        g = "ancient_culture"
    elif "思想道德" in sec:
        g = "ethics"
    elif "习近平" in sec:
        g = "xi_politics"
    elif "毛泽东" in sec:
        g = "mao_concepts"
    else:
        g = "marx_hist_mat"
    return pick_distractors_from_group(txt, g, point["content"], seed)


def build_exam_tip(point: dict, blanks: list) -> str:
    topic = point["topic"]
    cats = {b["category"] for b in blanks}
    if "根本" in topic:
        return "高频易混：注意区分“根本”与“本质 / 前提 / 唯一”等限定词，真题常互换设坑。"
    if "本质" in topic:
        return "真题套路：常把“本质属性”和“根本属性 / 唯一特性”混考，建议对比记忆。"
    if "前提" in topic or "基础" in topic:
        return "逻辑顺序考点：谁是谁的前提/基础不能颠倒，做题时抓因果先后。"
    if "不能颠倒" in topic:
        return "必背防坑：此句主客体/包含关系严禁颠倒（如“斗争性寓于同一性之中”）。"
    if "“不”的提法" in topic:
        return "判断题/单选高频坑：命题人常删掉“不”字或改成绝对化表述来干扰。"
    if "著作" in topic:
        return "时间+著作+首次提出内容三者常配对考查，建议重点记忆首次提出的标志性观点。"
    if "会议" in topic:
        return "党史高频对应考点：重点记“会议名称 ↔ 确立的指导思想/历史转折意义”。"
    if "文职人员条例" in topic:
        return "军队文职核心必考点：重点留意岗位类别、层级数量、年限与“不得辞退/不得辞职/不得交流”情形。"
    if "国防法" in topic:
        return "法条主语高频坑：分清全国人大、全国人大常委会、国家主席、国务院、中央军委各自的国防职权！"
    if "时间数字" in cats:
        return "数字/年份易记混：注意精准记住时间节点与数量层级，常考差一岁/差一年干扰项。"
    if "易混主体" in cats or "法条权限" in cats:
        return "主体权限考点：看清具体机关名称与对应规范性文件，防止张冠李戴。"
    return "考前建议多换几次随机挖空，强化对句中核心定语和关键词的瞬间提取能力。"


def main():
    import sys

    if "--reblank-existing" in sys.argv:
        with open(OUT_APP_PATH, "r", encoding="utf-8") as f:
            bank = json.load(f)
        items = []
        for i, it in enumerate(bank["items"]):
            blanks = generate_blanks_for_point(it, i)
            for b in blanks:
                assert it["content"][b["start"]:b["end"]] == b["text"], f"Offset mismatch in {it['id']}"
            items.append({**it, "blanks": blanks, "examTip": build_exam_tip(it, blanks)})
        bank["items"] = items
        bank["totalCount"] = len(items)
        bank["dataVersion"] = "2026.12.05.2"
        bank["updatedAt"] = "2026-12-05T21:00:00+08:00"
    else:
        elements = extract_ordered_elements(PDF_PATH)
        raw_points = build_raw_knowledge_points(elements)

        items = []
        for i, p in enumerate(raw_points):
            blanks = generate_blanks_for_point(p, i)
            item_id = f"kp-{i+1:04d}"
            for b in blanks:
                assert p["content"][b["start"]:b["end"]] == b["text"], f"Offset mismatch in {item_id}"
            items.append(
                {
                    "id": item_id,
                    "chapter": p["chapter"],
                    "section": p["section"],
                    "topic": p["topic"],
                    "title": p["title"] or p["topic"],
                    "content": p["content"],
                    "page": p["page"],
                    "blanks": blanks,
                    "examTip": build_exam_tip(p, blanks),
                }
            )

        bank = {
            "dataVersion": "2026.12.05.2",
            "sourceTitle": "新大纲·军队文职公共基本知识考前背诵笔记",
            "updatedAt": "2026-12-05T21:00:00+08:00",
            "totalCount": len(items),
            "items": items,
        }

    blanks_counts = defaultdict(int)
    for it in items:
        blanks_counts[len(it["blanks"])] += 1

    for out_path in (OUT_APP_PATH, OUT_DOCS_PATH, OUT_SERVER_PATH):
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(bank, f, ensure_ascii=False, indent=2)

    print(f"SUCCESS! Built {len(items)} knowledge points.")
    print("Blank count distribution:", dict(sorted(blanks_counts.items())))
    trails = [x for x in items if re.search(r"\d{1,2}$", x["content"]) and not re.search(r"(年|月|日|级|个|岁|条|人)$", x["content"])]
    print(f"Trailing page-number artifacts remaining: {len(trails)}")
    low = [x for x in items if len(x["blanks"]) < 2]
    print(f"Items with <2 blanks: {len(low)}")
    for x in low:
        print("  LOW:", x["id"], x["content"], [b["text"] for b in x["blanks"]])
    print("\n--- SAMPLE QUALITY CHECK ---")
    for idx in [0, 15, 95, 145, 220, 275, 325, 450, 470, len(items) - 1]:
        if idx < len(items):
            it = items[idx]
            print(f"[{it['id']}] {it['topic']} | {it['content'][:80]}")
            print("  Blanks:", [(b["text"], b["category"], b["distractors"]) for b in it["blanks"]])


if __name__ == "__main__":
    main()
