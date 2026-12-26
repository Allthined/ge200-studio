# -*- coding: utf-8 -*-
"""把设备里全部预设导出成 .bin（裸记录）和 .mo（官方软件可导入）。

.mo 的构造方式：拿一个现成 .mo 当模板，只替换 0x1FF..0x3FF 的 513 字节记录
（官方实现是"把内存对象整个写盘"，头尾是垃圾，不要清）。

用法：
    python backup_all.py                 # 导出到 work\\backup\\<时间戳>\\
    python backup_all.py -o D:\\my_backup
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "tools"))
from ge200_dev import GE200Device  # noqa: E402

REC_OFF, REC_LEN, FILE_LEN = 0x1FF, 513, 2048
WORK = os.path.abspath(os.path.join(HERE, "..", "work"))
TEMPLATE = os.path.join(WORK, "local", "P186-YUI.mo")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("-o", "--out", default=None)
    ap.add_argument("--template", default=TEMPLATE, help="可选的官方 .mo 预设模板")
    a = ap.parse_args()

    out = a.out or os.path.join(WORK, "backup",
                                time.strftime("%Y%m%d-%H%M%S"))
    os.makedirs(out, exist_ok=True)

    tmpl = None
    if os.path.isfile(a.template):
        with open(a.template, "rb") as template_file:
            tmpl = template_file.read()
        if len(tmpl) != FILE_LEN:
            tmpl = None

    d = GE200Device()
    st = d.dump()
    presets = st["presets"]
    print("读到 %d 条预设" % len(presets))

    index = []
    for p in presets:
        rec = bytes.fromhex(p["raw"])
        if len(rec) != REC_LEN:
            print("  跳过长度异常槽位", p["slot"])
            continue
        safe = (p["name"] or "EMPTY").replace("\\", "_").replace("/", "_").replace(":", "_")
        base = "P%03d-%s" % (p["slot"], safe[:12])
        open(os.path.join(out, base + ".bin"), "wb").write(rec)
        if tmpl:
            buf = bytearray(tmpl)
            buf[REC_OFF:REC_OFF + REC_LEN] = rec
            open(os.path.join(out, base + ".mo"), "wb").write(bytes(buf))
        index.append({
            "slot": p["slot"], "name": p["name"], "vol": p["vol"],
            "chain": p["chain"], "file": base,
        })

    json.dump({"exported": time.strftime("%Y-%m-%d %H:%M:%S"),
               "device_version": st.get("version"),
               "count": len(index),
               "presets": index},
              open(os.path.join(out, "index.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)

    print("已导出到: %s" % out)
    print("  %d 个 .bin + %d 个 .mo（%s）" % (
        len(index), len(index) if tmpl else 0,
        "模板可用" if tmpl else "缺 .mo 模板，只导出了 .bin"))
    d.close()


if __name__ == "__main__":
    main()