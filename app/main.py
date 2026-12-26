# -*- coding: utf-8 -*-
"""GE200 Studio desktop editor (PySide6, Qt WebEngine and USB HID)."""
from __future__ import annotations

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PySide6.QtCore import QObject, Qt, QUrl, Slot
from PySide6.QtWebChannel import QWebChannel
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWidgets import QApplication, QMainWindow, QPushButton, QStackedWidget, QVBoxLayout, QWidget

HERE = Path(__file__).resolve().parent
from ge200_dev import GE200Device, PIDS, VID  # noqa: E402

ROOT = Path(sys._MEIPASS) if getattr(sys, "frozen", False) else HERE.parent
WEB = ROOT / "app" / "web"
ATLAS = ROOT / "GE200_全效果图鉴.html"
EFFECTS = WEB / "effects.json"


class Bridge(QObject):
    """Keep the HID handle and all device operations on the same worker thread."""

    def __init__(self, dev: GE200Device):
        super().__init__()
        self.dev = dev
        self.worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="ge200-hid")
        self.jobs = {}
        self.seq = 0
        self.show_atlas = None

    @Slot(result=str)
    def effects(self):
        try:
            return EFFECTS.read_text(encoding="utf-8")
        except OSError as exc:
            return json.dumps({"error": str(exc)})

    @Slot(result=str)
    def status(self):
        try:
            import hid
            for pid in PIDS:
                for info in hid.enumerate(VID, pid):
                    return json.dumps({"open": True, "product": info.get("product_string") or "GE200"})
            return json.dumps({"open": False, "error": "没找到设备"})
        except Exception as exc:
            return json.dumps({"open": False, "error": str(exc)})

    def _execute(self, fn, *args):
        try:
            return fn(*args)
        except OSError:
            self.dev.close()
            raise

    def _start(self, fn, *args):
        self.seq += 1
        jid = str(self.seq)
        self.jobs[jid] = self.worker.submit(self._execute, fn, *args)
        return json.dumps({"job": jid})

    @Slot(str, result=str)
    def poll(self, jid):
        future = self.jobs.get(jid)
        if future is None:
            return json.dumps({"done": True, "error": "无此任务"})
        if not future.done():
            return json.dumps({"done": False, "stage": "执行中"})
        del self.jobs[jid]
        try:
            return json.dumps({"done": True, "result": future.result()}, ensure_ascii=False)
        except Exception as exc:
            return json.dumps({"done": True, "error": str(exc)}, ensure_ascii=False)

    @Slot(result=str)
    def startDump(self):
        return self._start(self.dev.dump)

    @Slot(str, result=str)
    def startLoad(self, slot):
        try:
            slot = int(slot)
            if not 0 <= slot < 200:
                raise ValueError("预设槽位超出范围")
            return self._start(self.dev.dump, slot)
        except ValueError as exc:
            return json.dumps({"error": str(exc)})

    def _write_slot(self, payload):
        a = json.loads(payload)
        raw = self.dev.write_slot(int(a["slot"]), int(a["enabled"]), int(a["module"]),
                                  [int(value) for value in a["values"]])
        return {"ok": True, "sent": raw.hex(" ")}

    def _write_chain(self, payload):
        raw = self.dev.set_chain(json.loads(payload)["order"])
        return {"ok": True, "sent": raw.hex(" ")}

    @Slot(str, result=str)
    def startSlot(self, payload):
        return self._start(self._write_slot, payload)

    @Slot(str, result=str)
    def startChain(self, payload):
        return self._start(self._write_chain, payload)

    # Synchronous methods are retained for existing diagnostic scripts.
    def _legacy_write(self, fn, payload):
        try:
            return json.dumps(self.worker.submit(self._execute, fn, payload).result())
        except Exception as exc:
            return json.dumps({"ok": False, "error": str(exc)})

    @Slot(str, result=str)
    def setSlot(self, payload):
        return self._legacy_write(self._write_slot, payload)

    @Slot(str, result=str)
    def setChain(self, payload):
        return self._legacy_write(self._write_chain, payload)

    @Slot(str, result=str)
    def setAmp(self, payload):
        return self.setSlot(json.dumps({
            "slot": 3, "enabled": self.dev.slots.get(3, {}).get("enabled", 1),
            "module": 2, "values": json.loads(payload)["values"],
        }))

    @Slot(str, result=str)
    def startSave(self, payload):
        try:
            a = json.loads(payload)
            slot, name = int(a["slot"]), str(a["name"]).strip()
            if not 0 <= slot < 200 or not 1 <= len(name.encode("latin1")) <= 12:
                raise ValueError("请选择有效槽位，并输入 1–12 字节的名称")
            return self._start(self.dev.save, slot, name)
        except (ValueError, KeyError, TypeError) as exc:
            return json.dumps({"error": str(exc)})

    @Slot()
    def openAtlas(self):
        if self.show_atlas is not None:
            self.show_atlas()

    def shutdown(self):
        self.dev.stop.set()
        self.worker.submit(self.dev.close)
        self.worker.shutdown(wait=False)


class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("GE200 Studio")
        self.resize(1370, 820)
        self.setMinimumSize(760, 540)

        self.bridge = Bridge(GE200Device(persistent=True))
        self.pages = QStackedWidget()
        self.setCentralWidget(self.pages)
        self.rack = QWebEngineView()
        self.rack.page().setBackgroundColor(Qt.GlobalColor.black)
        self.chan = QWebChannel(self)
        self.chan.registerObject("bridge", self.bridge)
        self.rack.page().setWebChannel(self.chan)
        self.pages.addWidget(self.rack)
        self.rack.load(QUrl.fromLocalFile(str(WEB / "index.html")))

        if ATLAS.is_file():
            self.bridge.show_atlas = self.open_atlas

    def open_atlas(self):
        if self.pages.count() == 1:
            page = QWidget()
            page.setStyleSheet("QWidget { background: #17181b; color: #f3f1ee; }"
                               "QPushButton { background: #27282c; padding: 8px; border: 1px solid #424349; }")
            layout = QVBoxLayout(page)
            back = QPushButton("← 返回音色编辑")
            back.clicked.connect(lambda: self.pages.setCurrentIndex(0))
            layout.addWidget(back, alignment=Qt.AlignmentFlag.AlignLeft)
            atlas = QWebEngineView()
            atlas.load(QUrl.fromLocalFile(str(ATLAS)))
            layout.addWidget(atlas)
            self.pages.addWidget(page)
        self.pages.setCurrentIndex(1)

    def closeEvent(self, event):
        self.bridge.shutdown()
        super().closeEvent(event)


def main():
    QApplication.setAttribute(Qt.ApplicationAttribute.AA_ShareOpenGLContexts)
    app = QApplication(sys.argv)
    app.setApplicationName("GE200 Studio")
    window = MainWindow()
    window.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
