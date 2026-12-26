# -*- coding: utf-8 -*-
"""把调研结果合并进说明书骨架，并组装成单文件 HTML。"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "src")
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(ROOT, "..", "GE200_全效果图鉴.html")

skel = json.load(open(os.path.join(DATA, "skeleton.json"), encoding="utf-8"))
mods = skel["modules"]
effects = skel["effects"]
for e in effects:
    e.setdefault("origin", "")
    e.setdefault("tagline", "")
    e.setdefault("character", "")
    e.setdefault("bestFor", "")
    e.setdefault("tips", "")
    e.setdefault("knobs", [])
    e.setdefault("videos", [])

# 未认领的槽位：按 (name) 索引，保持骨架顺序
slot_of_name = {}
for e in effects:
    slot_of_name.setdefault(e["name"], []).append(e)

PARTS = ["part_a.json", "part_b.json", "part_c.json", "part_d.json",
         "part_e.json", "part_f.json", "part_g.json", "part_h.json"]

assigned = 0
missing_parts = []
unmatched = []
for p in PARTS:
    fp = os.path.join(DATA, p)
    if not os.path.isfile(fp):
        missing_parts.append(p)
        continue
    try:
        doc = json.load(open(fp, encoding="utf-8-sig"))
    except Exception as ex:
        print("!! JSON 解析失败", p, ex)
        continue
    for it in doc.get("items", []):
        name = (it.get("name") or "").strip()
        # 名称容错：忽略大小写与连字符/空格差异
        cands = [e for e in effects if e["name"] == name and not e.get("_filled")]
        if not cands:
            norm = re.sub(r"[\s\-]", "", name).lower()
            cands = [e for e in effects if re.sub(r"[\s\-]", "", e["name"]).lower() == norm and not e.get("_filled")]
        if not cands:
            unmatched.append(name)
            continue
        e = cands[0]
        e["_filled"] = True
        assigned += 1
        for k in ("origin", "tagline", "character", "bestFor", "tips"):
            v = (it.get(k) or "").strip()
            if v:
                e[k] = v
        kn = [str(x).strip().upper() for x in (it.get("knobs") or []) if str(x).strip()]
        if kn:
            e["knobs"] = kn[:8]
        vs = []
        for v in (it.get("videos") or []):
            if isinstance(v, str):
                u, t = v.strip(), ""
            elif isinstance(v, dict):
                u = (v.get("url") or "").strip()
                t = (v.get("title") or "").strip()
            else:
                continue
            if u.startswith("http"):
                vs.append({"title": t or u, "url": u})
        if vs:
            e["videos"] = vs[:3]

for e in effects:
    e.pop("_filled", None)
    if not e["tagline"]:
        e["tagline"] = e["zh"]
    if not e["origin"]:
        e["origin"] = ""

# ---------- 视频核验结果 ----------
vpath = os.path.join(DATA, "video_cache.json")
VC = json.load(open(vpath, encoding="utf-8")) if os.path.isfile(vpath) else {}
def fmt_dur(s):
    s = int(s or 0)
    if not s:
        return ""
    h, r = divmod(s, 3600)
    m, sec = divmod(r, 60)
    return ("%d:%02d:%02d" % (h, m, sec)) if h else ("%d:%02d" % (m, sec))

kept = 0
for e in effects:
    out, seen = [], set()
    for v in e["videos"]:
        info = VC.get(v["url"])
        if VC and (not info or not info.get("ok")):
            continue
        u = (info or {}).get("url") or v["url"]
        if u in seen:
            continue
        seen.add(u)
        it = {"title": (info or {}).get("title") or v["title"], "url": u}
        d = fmt_dur((info or {}).get("duration"))
        if d:
            it["dur"] = d
        out.append(it)
    e["videos"] = out[:3]
    kept += len(e["videos"])

# ---------- 文案修订 ----------
FIX = {
    ("AMP", "BLACKNIGHT CL"): [("ENGL Blackmore（E650 平台", "ENGL Ritchie Blackmore Signature E650（")],
    ("AMP", "BLACKNIGHT DS"): [("ENGL Blackmore（E650 平台", "ENGL Ritchie Blackmore Signature E650（"),
                               ("紫金时期的锋利", "深紫乐队的锋利失真")],
    ("DS", "TUBE DR"): [("星压电子管，醇厚歌唱", "低屏压电子管，醇厚歌唱"),
                        ("以低屏压星压方式工作在 9V 供电下", "以低屏压、内部升压的方式工作在 9V 供电下")],
    ("AMP", "EV 5050 CL"): [("高 headroom 清音", "动态极大的清音")],
    ("AMP", "ROCK VRB CL"): [("Orange Rockerverb 100（Clean 清音通道）", "Orange Rockerverb 100 MKIII（Clean 通道）")],
    ("AMP", "ROCK VRB DS"): [("Orange Rockerverb 50 MKIII（Dirty 通道）", "Orange Rockerverb 100 MKIII（Dirty 通道）")],
}
OVERRIDE = {
    ("EQ", "MOOER HM"): {
        "origin": "MOOER Graphic 系列 5 段图示均衡（GE200 的 HM 档）",
        "tagline": "5 段图示，频点更偏低频",
        "character": "说明书把它和 MOOER G 并列写作「5 段吉他均衡、每段 ±12dB」，两者的差别在频点分布：G 是常规吉他频段，HM 的重心明显更低。作为参照，魔耳自家 5 段贝斯图示均衡 Graphic B 的频点是 62.5Hz / 125Hz / 500Hz / 1kHz / 4kHz——低频段压得更低，适合给降弦和厚底留出修形位置。低频拉太多整体会靠后，独奏时记得回收。",
        "bestFor": "降弦、七弦八弦与需要中低频托底的重型音色",
        "tips": "给低频腾位置时用它，独奏把 500Hz 附近回加 1 至 2 格；要精准切某个共振频点时，换 CUSTOM EQ 更直接。",
    },
}
for e in effects:
    for old, new in FIX.get((e["module"], e["name"]), []):
        for k in ("character", "tagline", "tips", "bestFor", "origin"):
            if isinstance(e.get(k), str) and old in e[k]:
                e[k] = e[k].replace(old, new)
    for k, v in OVERRIDE.get((e["module"], e["name"]), {}).items():
        e[k] = v

n_vid = kept
n_ch = sum(1 for e in effects if e["character"])
print("已合并 %d 条 / 共 %d；有档案 %d 条；核验后视频链接 %d 条" % (assigned, len(effects), n_ch, n_vid))
if missing_parts:
    print("缺少文件：", ", ".join(missing_parts))
if unmatched:
    print("未匹配名称：", unmatched)

payload = {"modules": mods, "effects": effects}

head = open(os.path.join(SRC, "head.html"), encoding="utf-8").read()
css2 = open(os.path.join(SRC, "css2.css"), encoding="utf-8").read()
body = open(os.path.join(SRC, "body.html"), encoding="utf-8").read()
js = open(os.path.join(SRC, "app.js"), encoding="utf-8").read()

head = head.replace("/*__CSS2__*/", css2)
js = js.replace("__DATA_JSON__", json.dumps(payload, ensure_ascii=False, separators=(",", ":")))

html = head.replace("</body>\n</html>", "") if False else head
html = head + body + "\n<script>\n" + js + "\n</script>\n</body>\n</html>\n"
with open(OUT, "w", encoding="utf-8") as f:
    f.write(html)
print("输出：", OUT, "%.0f KB" % (os.path.getsize(OUT) / 1024))