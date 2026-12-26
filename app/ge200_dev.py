# -*- coding: utf-8 -*-
"""GE200 设备层：读全部预设 + 读/写链上各块参数 + 保存槽位。

协议全部来自 2026-12-01 真机录制（analysis/REPORT.md 第 14 节）：
    65 字节报文            [00][len][帧...]
    帧                     AA 55 | len(LE16) | cmd | payload | crc16(BE)
    0xE0                   导出全部预设 -> 200 × 0xA5(513B)
    0x90..0x99             链上 0..9 号槽位：[开关, 模块号, 旋钮值...] 全为 BE16
    0xA8                   保存到槽位：[槽位][名字12B][b19][b1A][00]
    0xA9                   保存后设备回读 513 字节整条记录
    0x86                   当前编辑中的音色（512B，没有槽位字节）
"""
from __future__ import annotations

import os
import sys
import threading
import time

_TOOLS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools")
sys.path.insert(0, os.path.abspath(_TOOLS))
from ge200_proto import VID, PIDS, build_frame, parse_frames  # noqa: E402

CMD_DUMP = 0xE0
CMD_CHAIN = 0xA0
CMD_LOAD = 0xA6
CMD_SAVE = 0xA8
CMD_SAVED = 0xA9
CMD_CURRENT = 0x86
CMD_VERSION = 0x84
CMD_IR = 0x85

MODULES = ["FX", "DS", "AMP", "CAB", "NS", "EQ", "MOD", "DLY", "RV"]


def _be16(b, i):
    return (b[i] << 8) | b[i + 1]


class GE200Device:
    def __init__(self, *, persistent=False):
        self.persistent = persistent
        self.stop = threading.Event()
        self.h = None
        self.info = None
        self.lock = threading.RLock()
        self.slots = {}       # 槽位序号 -> {"enabled","module","values","raw"}
        self.current = None   # 当前音色 dict
        self._save_tail = (0, 0)
        self._save_name_field = None
        self.presets = []

    # ---------------- 基础 ----------------
    def is_open(self):
        return self.h is not None

    def open(self):
        import hid
        if self.h:
            return self.info
        for pid in PIDS:
            for d in hid.enumerate(VID, pid):
                try:
                    dev = hid.device()
                    dev.open_path(d["path"])
                    dev.set_nonblocking(0)
                    self.h = dev
                    self.info = d
                    return d
                except Exception:
                    continue
        raise RuntimeError("没找到 GE200。请确认已插好 USB，且官方软件/Mooer Studio 没在占用。")

    def close(self):
        if self.h:
            try:
                self.h.close()
            except Exception:
                pass
        self.h = None

    # ---------------- 收发 ----------------
    def _write_report(self, chunk: bytes):
        rep = bytes([0x00, len(chunk)]) + chunk
        written = self.h.write(rep + bytes(65 - len(rep)))
        if written != 65:
            raise OSError("GE200 USB 报文未完整写入")

    def _send_frame(self, cmd, payload=b""):
        fr = build_frame(cmd, payload)
        for i in range(0, len(fr), 63):
            self._write_report(fr[i:i + 63])
            time.sleep(0.002)

    def _send_init(self):
        """厂商约定的 SDK 初始化块：65 字节 00 01 02 03 04 + 60 个 0，按 63 字节切两包。"""
        blob = bytes([0, 1, 2, 3, 4]) + bytes(60)
        for i in range(0, len(blob), 63):
            self._write_report(blob[i:i + 63])
            time.sleep(0.01)

    def _drain(self, quiet=0.6):
        """把管道里上一轮残留的报文读掉，避免下次解析错位。"""
        end = time.time() + 5.0
        last = time.time()
        while not self.stop.is_set() and time.time() < end:
            try:
                rep = self.h.read(65, timeout_ms=80)
            except Exception:
                return
            if rep:
                last = time.time()
            elif time.time() - last > quiet:
                return

    def _collect(self, seconds, until=None, quiet=1.2, warmup=8.0):
        """收报文。

        warmup：等待"第一包到达"的宽限期。设备对 0xE0 有时要愣几秒才开口，
                不能用静默超时把它当成"已经收完"，否则第二次读取会拿到空结果。
        quiet ：收到数据之后，静默多久判定结束。
        """
        buf = bytearray()
        start = time.time()
        end = start + seconds
        last = start
        got_any = False
        while not self.stop.is_set() and time.time() < end:
            rep = self.h.read(65, timeout_ms=100)
            if not rep:
                now = time.time()
                if not got_any:
                    if now - start > warmup:
                        break          # 宽限期内一直没有数据，判定设备没响应
                elif now - last > quiet:
                    break              # 已收到数据，静默超时，收工
                continue
            got_any = True
            last = time.time()
            rep = bytes(rep)
            if rep and 0 < rep[0] <= 64:
                buf += rep[1:1 + rep[0]]
            else:
                buf += rep
            if until and until(bytes(buf)):
                break
        return bytes(buf)

    # ---------------- 读全部 ----------------
    @staticmethod
    def _enough(b: bytes) -> bool:
        """收到「槽位参数」那一段就说明本次交互结束了。"""
        n = 0
        for fr, ok, cmd, pl in parse_frames(b):
            if cmd != 0xA5:
                n += 1
        return n >= 16

    def dump(self, preslot=None):
        """读全部状态。preslot 不为 None 时，先让设备载入该槽位再读（同一个会话内完成）。

        稳定性要点（都是踩过的坑）：
          * 设备一旦断开连接，编辑缓冲区会还原 —— 所以「载入」和「回读」不能分两次开会话；
          * 每次开会话都要补发 SDK 初始化块；
          * 请求前清理残留，重复应答按槽位去重；
          * 预设列表或当前音色不完整时重试一次。
        """
        presets = []
        seen_slots = set()
        slots, current, version, active_slot, irs = {}, None, None, None, []
        save_tail = (0, 0)
        save_name_field = None

        def absorb(stream):
            nonlocal current, version, active_slot, save_tail, save_name_field
            for fr, ok, cmd, pl in parse_frames(stream):
                if not ok:
                    continue
                if cmd == 0xA5 and len(pl) >= 25:
                    if pl[0] in seen_slots:       # 同槽位只认第一条，重复应答不会让列表翻倍
                        continue
                    seen_slots.add(pl[0])
                    presets.append({
                        "slot": pl[0],
                        "chain": list(pl[1:11]),
                        "vol": pl[11],
                        "flag": pl[12],
                        "name": pl[13:25].split(b"\0")[0].decode("latin1").strip(),
                        "raw": pl.hex(),
                    })
                elif 0x90 <= cmd <= 0x99 and len(pl) >= 4:
                    idx = cmd - 0x90
                    slots[idx] = {
                        "slot": idx,
                        "enabled": _be16(pl, 0),
                        "module": _be16(pl, 2),
                        "values": [_be16(pl, i) for i in range(4, len(pl) - 1, 2)],
                        "raw": pl.hex(),
                    }
                elif cmd == CMD_LOAD and len(pl) == 1 and pl[0] < 200:
                    active_slot = pl[0]
                elif cmd == CMD_CURRENT and len(pl) >= 24:
                    save_name_field = pl[12:24]
                    if len(pl) >= 26:
                        save_tail = tuple(pl[24:26])
                    current = {
                        "chain": list(pl[0:10]),
                        "vol": pl[10],
                        "flag": pl[11],
                        "name": pl[12:24].split(b"\0")[0].decode("latin1").strip(),
                    }
                elif cmd == CMD_VERSION and len(pl) >= 4:
                    version = pl.decode("latin1").partition("MOOER_")[0].rstrip("\0 ")
                elif cmd in (CMD_IR, 0xE3):
                    for k in range(0, len(pl) - 15, 15):
                        nm = pl[k:k + 15].split(b"\0")[0].decode("latin1").strip()
                        if nm:
                            irs.append(nm)

        with self.lock:
            self._open_session()
            self._drain()
            if self.stop.is_set():
                raise RuntimeError("已取消读取")
            if preslot is not None:
                # 载入后在同一会话内读取编辑缓冲区
                self._send_frame(CMD_LOAD, bytes([int(preslot) & 0xFF]))
                time.sleep(0.5)
            for attempt in range(2):
                self._send_init()
                time.sleep(0.3)
                self._send_frame(CMD_DUMP)
                # 200 条约 18s；静默 3s 判收完；开头最多等 25s（设备有时开口很慢）
                stream = self._collect(60.0, quiet=3.0, warmup=25.0)
                absorb(stream)                    # 边收边解析，重复应答按槽位去重
                if self.stop.is_set() or (len(presets) >= 200 and current is not None and slots):
                    break
                print("[dump] 第%d轮只拿到 %d 条，清管道后重试" % (attempt + 1, len(presets)))
                self._drain()
                time.sleep(1.0)

        if self.stop.is_set():
            raise RuntimeError("已取消读取")
        if current is None or not slots:
            if self.persistent:
                self.close()
            raise RuntimeError("未收到 GE200 当前音色，请检查设备连接后重试")
        self.presets = presets
        self.slots = slots
        self.current = current
        self._save_tail = save_tail
        self._save_name_field = save_name_field
        print("[dump] 记录 %d 条, 槽位帧 %d 个, 当前 %r" %
              (len(presets), len(slots), (current or {}).get("name")))
        return {
            "presets": presets,
            "slots": [slots[i] for i in sorted(slots)],
            "current": current,
            "activeSlot": active_slot,
            "version": version,
            "irs": irs[:60],
        }

    # ---------------- 写 ----------------
    def _open_session(self):
        """建立 HID 会话，专用工作线程可继续使用已打开的句柄。

        实测：close()/open() 之后设备会丢掉协议会话，直接发命令会被忽略，
        必须先补一次初始化块（官方编辑器每次连接也是先发它）。
        """
        if self.stop.is_set():
            raise RuntimeError("设备会话已关闭")
        if self.persistent and self.is_open():
            return
        self.close()
        self.open()
        self._send_init()
        time.sleep(0.2)

    def load_preset(self, slot: int):
        """0xA6：让设备把某槽位载入编辑缓冲区（2026-12-01 受控验证：链序与槽位参数都会跟着变）。"""
        with self.lock:
            self._open_session()
            self._send_frame(CMD_LOAD, bytes([slot & 0xFF]))
            self._collect(2.0, quiet=0.5, warmup=1.0)   # 读掉可能的状态回包
        time.sleep(0.3)

    def set_chain(self, order):
        """0xA0：设置链序。payload = 前 9 个顺序 + 9 个 0x01（开关位，编辑器就是这么发的）。"""
        order = list(order)[:9]
        if sorted(order) != list(range(1, 10)):
            raise ValueError("链序必须包含完整的 9 个模块")
        payload = bytes(order) + bytes([1] * 9)
        with self.lock:
            self._open_session()
            self._send_frame(CMD_CHAIN, payload)
        time.sleep(0.15)
        return payload

    def write_slot(self, slot: int, enabled: int, module: int, values):
        """0x90+n：下发某槽位的 开关/模块/全部参数值。"""
        words = [enabled, module, *values]
        if not 0 <= slot <= 9 or enabled not in (0, 1) or any(not 0 <= v <= 65535 for v in words):
            raise ValueError("模块状态或参数超出协议范围")
        payload = b"".join(v.to_bytes(2, "big") for v in words)
        with self.lock:
            self._open_session()
            self._send_frame(0x90 + slot, payload)
        src = self.slots.setdefault(slot, {"slot": slot})
        src.update({"enabled": enabled, "module": module, "values": list(values)})
        return payload

    def write_slot_values(self, slot: int, values):
        """把某个槽位的完整参数值下发（0x93 那类命令，槽位 n 对应 0x90+n）。"""
        src = self.slots.get(slot)
        if not src:
            raise RuntimeError("没有槽位 %d 的数据，请先读取" % slot)
        payload = b"".join(v.to_bytes(2, "big") for v in [src["enabled"], src["module"]] + list(values))
        with self.lock:
            self.open()
            self._send_frame(0x90 + slot, payload)
        return payload

    def set_module(self, slot: int, module: int):
        """换某个槽位的效果模块（开关保持）。"""
        src = self.slots.get(slot)
        if not src:
            raise RuntimeError("没有槽位 %d 的数据" % slot)
        payload = b"".join(v.to_bytes(2, "big") for v in [src["enabled"], module] + src["values"])
        with self.lock:
            self.open()
            self._send_frame(0x90 + slot, payload)
        return payload

    def save(self, slot: int, name: str, b19=None, b1a=None):
        """保存编辑缓冲区，并保留设备回报的两个名称附加字节。"""
        nb = name.encode("latin1", "replace")[:12].ljust(12, b"\0")
        with self.lock:
            if self._save_name_field is not None:
                reported_name = self._save_name_field.split(b"\0")[0].decode("latin1").strip()
                if name == reported_name:
                    nb = self._save_name_field
            tail = tuple(old if new is None else new & 0xFF
                         for old, new in zip(self._save_tail, (b19, b1a)))
            payload = bytes([slot & 0xFF]) + nb + bytes((*tail, 0x00))
            if self.persistent:
                self._open_session()
                self._drain()
                if self.stop.is_set():
                    raise RuntimeError("已取消保存")
            else:
                self.close()
                self.open()
            self._send_frame(CMD_SAVE, payload)

            def got_record(b):
                for fr, ok, cmd, pl in parse_frames(b):
                    if ok and cmd == CMD_SAVED and len(pl) == 513 and pl[0] == slot:
                        return True
                return False

            stream = self._collect(8.0, until=got_record, quiet=1.5)
        rec = None
        for fr, ok, cmd, pl in parse_frames(stream):
            if ok and cmd == CMD_SAVED and len(pl) == 513 and pl[0] == slot:
                rec = pl
        out = {"ok": rec is not None, "sent": payload.hex()}
        if rec is not None:
            self._save_name_field = rec[13:25]
            self._save_tail = tuple(rec[25:27])
            out.update({
                "slot": rec[0],
                "name": rec[13:25].split(b"\0")[0].decode("latin1").strip(),
                "vol": rec[11],
                "chain": list(rec[1:11]),
                "hex": rec.hex(),
            })
        return out


if __name__ == "__main__":
    d = GE200Device()
    t0 = time.time()
    r = d.dump()
    print("耗时 %.1fs  预设 %d 条  槽位 %d 个  当前 %s" %
          (time.time() - t0, len(r["presets"]), len(r["slots"]),
           (r["current"] or {}).get("name")))
    print("版本:", r["version"])
    for s in r["slots"]:
        mod = MODULES[s["module"]] if 0 <= s["module"] < len(MODULES) else "?%d" % s["module"]
        print("  槽%d %-4s 开关=%d 值=%s" % (s["slot"], mod, s["enabled"], s["values"]))