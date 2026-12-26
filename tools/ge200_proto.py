#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
GE200 协议工具（离线/在线两用）
==============================

已确认的物理层与帧格式（来自 Mooer Studio v2.0.3 静态分析 + 实机前几个报文）：

  HID 输出报文 = 65 字节：
     [0] = report id (0)
     [1] = 本次帧长度
     [2..] = 帧数据

  帧 = AA 55 | len(LE16) | cmd | payload | crc16(BE)
       len    = 1 + len(payload)          （cmd + payload 的字节数）
       crc16  = 多项式 0x1021, init 0x0000, 末尾取反, 覆盖 len 字段起 len+2 字节
       总长   = len + 6

  设备：VID 0x0483，PID 0x5750 / 0x5703（固件更新器里写死）
  响应命令空间：0x81..0xE5（请求 cmd + 0x80）

用法
----
  # 1) 只算帧 / 看格式，不连设备
  python ge200_proto.py frame E0
  python ge200_proto.py frame 10 01 02 03

  # 2) 连真机发一帧并读回复（需要 pip install hidapi）
  python ge200_proto.py send E0
  python ge200_proto.py monitor            # 持续打印设备发来的帧

  # 3) 作为假设备，观察官方软件
  python fake_device_pipe.py --run "...\\MOOER_GE200.exe" --frame E1:01
"""
from __future__ import annotations

import argparse
import sys
import time

# --------------------------------------------------------------------------- #
# CRC16: poly 0x1021, init 0, refin/refout false, xorout 0xffff
# (与主程序 0x40B130 的查表实现等价)
# --------------------------------------------------------------------------- #
def _make_table():
    t = []
    for i in range(256):
        c = i << 8
        for _ in range(8):
            c = ((c << 1) ^ 0x1021) & 0xFFFF if (c & 0x8000) else ((c << 1) & 0xFFFF)
        t.append(c)
    return t


CRC_TABLE = _make_table()


def crc16(buf: bytes) -> int:
    c = 0
    for b in buf:
        c = CRC_TABLE[((c >> 8) ^ b) & 0xFF] ^ ((c << 8) & 0xFFFF)
    return (~c) & 0xFFFF


def build_frame(cmd: int, payload: bytes = b"") -> bytes:
    body = bytes([(len(payload) + 1) & 0xFF, ((len(payload) + 1) >> 8) & 0xFF, cmd & 0xFF]) + payload
    c = crc16(body)
    return b"\xAA\x55" + body + bytes([(c >> 8) & 0xFF, c & 0xFF])


def build_report(cmd: int, payload: bytes = b"") -> bytes:
    """返回可直接 WriteFile 的 65 字节报文。"""
    f = build_frame(cmd, payload)
    rep = bytes([0, len(f) & 0xFF]) + f
    if len(rep) > 65:
        raise ValueError("帧太长，需要分片发送: %d 字节" % len(f))
    return rep + bytes(65 - len(rep))


def parse_frames(stream: bytes):
    """从字节流里切出完整帧（设备→主机方向可能粘包/断包）。"""
    i = 0
    while True:
        j = stream.find(b"\xAA\x55", i)
        if j < 0 or j + 4 > len(stream):
            return
        ln = stream[j + 2] | (stream[j + 3] << 8)
        total = ln + 6
        if j + total > len(stream):
            return
        frame = stream[j:j + total]
        body = frame[2:4 + ln]
        got = (frame[4 + ln] << 8) | frame[5 + ln]
        ok = crc16(body) == got
        yield frame, ok, frame[4], frame[5:4 + ln]
        i = j + total


# --------------------------------------------------------------------------- #
# HID 访问（可选）
# --------------------------------------------------------------------------- #
VID = 0x0483
PIDS = (0x5750, 0x5703)


def open_device():
    try:
        import hid  # hidapi
    except ImportError:
        sys.exit("需要 hidapi: python -m pip install hidapi")
    for pid in PIDS:
        for d in hid.enumerate(VID, pid):
            try:
                h = hid.device()
                h.open_path(d["path"])
                h.set_nonblocking(0)
                return h, d
            except Exception as e:
                print("打开失败:", d.get("path"), e)
    sys.exit("没找到设备 (VID=%04X PID=%s)" % (VID, "/".join("%04X" % p for p in PIDS)))


def read_reports(h, seconds: float, verbose=True):
    end = time.time() + seconds
    buf = b""
    while time.time() < end:
        try:
            data = h.read(65, timeout_ms=500)
        except Exception as e:
            print("read error:", e)
            break
        if not data:
            continue
        rep = bytes(data)
        if verbose:
            print("REPORT %3d  %s" % (len(rep), rep.hex(" ")))
        buf += rep[2:2 + rep[1]] if len(rep) > 1 else b""
    for frame, ok, cmd, payload in parse_frames(buf):
        print("FRAME cmd=%02X len=%d crc=%s  %s" % (cmd, len(payload), "OK" if ok else "BAD", payload.hex(" ")))
    return buf


def main():
    ap = argparse.ArgumentParser(description="GE200 协议工具")
    sub = ap.add_subparsers(dest="action", required=True)

    f = sub.add_parser("frame", help="打印一帧的字节（不连设备）")
    f.add_argument("opcode")
    f.add_argument("payload", nargs="?", default="")

    s = sub.add_parser("send", help="连真机发送一帧")
    s.add_argument("opcode")
    s.add_argument("payload", nargs="?", default="")
    s.add_argument("--wait", type=float, default=2.0)

    m = sub.add_parser("monitor", help="只监听设备发来的帧")
    m.add_argument("--seconds", type=float, default=10)

    a = ap.parse_args()
    payload = bytes.fromhex(a.payload.replace(" ", "")) if getattr(a, "payload", "") else b""

    if a.action == "frame":
        op = int(a.opcode, 16)
        fr = build_frame(op, payload)
        rep = build_report(op, payload)
        print("帧 (%d B): %s" % (len(fr), fr.hex(" ")))
        print("65B 报文 : %s" % rep.hex(" "))
        print("CRC      : %04X" % crc16(fr[2:2 + (len(payload) + 1) + 2]))
        return

    if a.action == "send":
        h, info = open_device()
        op = int(a.opcode, 16)
        rep = build_report(op, payload)
        print("设备:", info.get("product_string"), info.get("path"))
        print("TX:", rep.hex(" "))
        h.write(rep)
        read_reports(h, a.wait)
        h.close()
        return

    if a.action == "monitor":
        h, info = open_device()
        print("设备:", info.get("product_string"), info.get("path"))
        read_reports(h, a.seconds)
        h.close()


if __name__ == "__main__":
    main()
