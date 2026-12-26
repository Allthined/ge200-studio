# -*- coding: utf-8 -*-
"""把图鉴的调研数据整理成编辑器可用的 effects.json。

输出结构：
  modules   : [{id,name,sub,count,color}]
  effects   : [{module,name,zh,knobs}]
  knobSet   : {模块: [该模块最常见的旋钮名]}   ← AMP/CAB 是精确的，其余是"最常见"
  counts    : {模块: 效果数}
"""
import json
import os
from collections import Counter, defaultdict

SRC = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "ge200", "data"))
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web", "effects.json")


def load():
    sk = json.load(open(os.path.join(SRC, "skeleton.json"), encoding="utf-8"))
    knobs = {}
    for f in sorted(os.listdir(SRC)):
        if f.startswith("part_") and f.endswith(".json"):
            for it in json.load(open(os.path.join(SRC, f), encoding="utf-8-sig")).get("items", []):
                knobs[it["name"].upper()] = [str(x).strip().upper() for x in (it.get("knobs") or [])]
    effects = []
    for e in sk["effects"]:
        effects.append({
            "module": e["module"],
            "name": e["name"],
            "zh": e.get("zh", ""),
            "knobs": knobs.get(e["name"].upper(), []),
        })
    return sk["modules"], effects


def merge_atlas(effects):
    """把 part_a..h 的调研内容（出处/性格/适合/调法/视频）合并进效果列表。"""
    import re
    parts = [f for f in sorted(os.listdir(SRC)) if re.match(r"part_[a-h]\.json$", f)]
    by_name = {}
    for e in effects:
        by_name.setdefault(e["name"].upper(), []).append(e)
        by_name.setdefault(re.sub(r"[\s\-]", "", e["name"]).lower(), []).append(e)

    filled = 0
    for f in parts:
        try:
            doc = json.load(open(os.path.join(SRC, f), encoding="utf-8-sig"))
        except Exception:
            continue
        for it in doc.get("items", []):
            name = (it.get("name") or "").strip()
            cands = by_name.get(name.upper()) or by_name.get(re.sub(r"[\s\-]", "", name).lower())
            if not cands:
                continue
            e = cands[0]
            filled += 1
            for k in ("origin", "tagline", "character", "bestFor", "tips"):
                v = (it.get(k) or "").strip()
                if v:
                    e[k] = v
            vs = []
            for v in (it.get("videos") or []):
                if isinstance(v, str) and v.startswith("http"):
                    vs.append({"url": v.strip(), "title": ""})
                elif isinstance(v, dict) and (v.get("url") or "").startswith("http"):
                    vs.append({"url": v["url"].strip(), "title": (v.get("title") or "").strip()})
            if vs:
                e["videos"] = vs[:3]
    print("图鉴内容合并:", filled, "条")
    return effects


def main():
    modules, effects = load()
    effects = merge_atlas(effects)
    by_mod = defaultdict(Counter)
    for e in effects:
        by_mod[e["module"]][tuple(e["knobs"])] += 1

    knob_set = {}
    exact = {}
    for mid, c in by_mod.items():
        top, n = c.most_common(1)[0]
        knob_set[mid] = list(top)
        exact[mid] = (n == sum(c.values()))     # 该模块所有效果旋钮一致 = 精确

    # ------------------------------------------------------------------ #
    # 官方编辑器自己的标签表（2026-12-01 从 MOOER_GE200.exe 里解出来的）
    # 位置：.text 0x402ba2 / 0x402c22 / 0x402ce2 / 0x402d52 / 0x403062 / 0x403122
    # 每个标签都是代码里 push 宽字符串后送进全局槽构造出来的。
    # 这证明「按模块统一命名」是官方设计，不是我们简化。
    # FX / EQ / MOD 三块的标签不在字符串表里（画在图上），只能沿用图鉴的统计。
    # ------------------------------------------------------------------ #
    OFFICIAL = {
        "DS":  ["VOLUME", "TONE", "GAIN"],
        "AMP": ["GAIN", "BASS", "MID", "TREBLE", "PRES", "MST"],
        "CAB": ["CENTER", "DISTANCE"],
        "NS":  ["THRES", "SENS", "ATTACK", "RELEASE"],
        "DLY": ["LEVEL", "F.BACK", "TIME", "TIME A", "THRE", "TIME B"],
        "RV":  ["PRE DELAY", "LEVEL", "DECAY", "TONE"],
    }
    for mid, names in OFFICIAL.items():
        knob_set[mid] = names
        exact[mid] = True

    # 每个模块「设备上报几个值」——用于反推某个槽位属于哪个模块
    # 官方六块用标签表长度；其余用图鉴的统计（仅供参考）
    val_count = {mid: len(names) for mid, names in OFFICIAL.items()}
    for mid in ("FX", "EQ", "MOD"):
        val_count[mid] = len(knob_set.get(mid, [])) or 4

    payload = {
        "modules": modules,
        "effects": effects,
        "knobSet": knob_set,
        "knobExact": exact,
        "official": sorted(OFFICIAL.keys()),
        "valCount": val_count,
        "counts": {m["id"]: m["count"] for m in modules},
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(payload, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("输出:", OUT)
    for mid in knob_set:
        print("  %-4s %-2d 效果  旋钮 %s %s" %
              (mid, sum(by_mod[mid].values()), knob_set[mid], "（精确）" if exact[mid] else "（最常见组合）"))


if __name__ == "__main__":
    main()