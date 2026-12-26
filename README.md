# GE200 Studio

Mooer GE200 的独立 Windows 音色编辑器。左侧搜索预设，中间拖动信号链，下方调旋钮和选型号。连接 USB 可读取和编辑真机，未连接时可进入离线演示。

## 运行

```powershell
python -m pip install -r requirements.txt
python app/main.py
```

连接设备前请关闭官方 Mooer Studio。保存真机音色时会显示目标槽位和原有音色名称。

## 下载和打包

私有仓库的 Releases 提供已在 Windows 验证的单文件 EXE。从源码重新打包时运行以下命令，产物在 `work/package/dist/`。

```powershell
python -m pip install -r requirements.txt PyInstaller==6.22.2
powershell -ExecutionPolicy Bypass -File scripts/build-exe.ps1
```

## 项目结构

- [app](app/) 包含桌面入口、USB HID 设备层和编辑器界面。编辑器实现和验证记录见 [开发说明](app/README.md)。
- [ge200](ge200/) 包含效果图鉴模板、型号资料和生成脚本。从根目录运行 `python ge200/build.py` 可生成图鉴，再运行 `python app/build_data.py` 刷新编辑器的型号数据。
- [tools/ge200_proto.py](tools/ge200_proto.py) 提供 GE200 HID 报文的封装和解析。
- 本机的逆向研究与抓包保存在 `analysis/` 和 `work/`。个人预设和旧启动入口位于 `work/local/`，旧调试脚本归档在 `work/archive/`。

## 当前版本的真机验证

固件 2.0.4 上验证了 200 条预设读取、切换、调参、旁通、排序、换型号及保存。恢复测试音色后逐字节核对了设备全部 200 条记录。型号或参数映射待确认的字段按设备原始值显示。
