# 兰洛桌宠 · PC

在 Mac 和 Windows 桌面上运行的三维电子宠物。支持触摸互动、动作与表情、VRM/FBX 导入、AI 文字聊天和中文朗读；连接兼容的 ESP32-S3 开发板后，可同步画面、触摸动作与语音。

## 下载 v1.3.6

| 平台 | 下载 | 使用方式 |
| --- | --- | --- |
| Mac Apple Silicon · macOS 13+ | [Mac 应用 ZIP](https://github.com/timechuchen/electronic_pet_PC/releases/download/v1.3.6/Lanluo-Desktop-1.3.6-macOS-AppleSilicon.zip) | 解压后打开 `兰洛桌宠.app`，可拖入“应用程序” |
| Windows 10/11 x64 | [Windows 应用 ZIP](https://github.com/timechuchen/electronic_pet_PC/releases/download/v1.3.6/Lanluo-Desktop-1.3.6-Windows-x64.zip) | 完整解压后运行 `Lanluo-1.3.6-Windows/Lanluo.exe`，保留同目录资源与 DLL |

[全部发布附件](https://github.com/timechuchen/electronic_pet_PC/releases/tag/v1.3.6) · [SHA-256 校验](docs/v1.3.6/SHA256SUMS.txt) · [使用说明](docs/v1.3.6/使用说明.md) · [AI 配置](packaging/AI接入说明.md) · [模型与 FBX](packaging/模型与FBX导入说明.md)

两个包均内置 Electron、Python 和串口依赖，无需另装 Node.js、Python 或 ffmpeg。Mac 包采用 ad-hoc 签名，未经 Apple 公证。Windows 包未经发布者签名。

## 本版新增

- **桌宠交互**。拖动使用系统鼠标坐标，透明空白和阴影可点击穿透。工具栏和消息气泡会随角色缩放，并在屏幕边缘自动换位。
- **设置与聊天**。设置分成日常照料、动作、导入和更多设置。聊天窗口优先在桌宠旁打开，长回复可从桌宠气泡进入聊天查看全文。
- **日常照料**。喂点心、喝口水、摸摸头或在桌面共度时间可以积累好感，进度保存在本机。
- **桌面自由走动**。在「更多设置」中开启后，兰洛会在当前屏幕空闲散步，互动时停下。

未连接开发板时，桌宠可独立使用。AI 聊天需要自行配置 DeepSeek Key。个人 Key、聊天记录和导入素材保存在本机用户目录。

## 连接开发板

1. 给 **Waveshare ESP32-S3-Touch-AMOLED-1.75C** 烧录兼容兰洛固件。源码和编译步骤见 [ESP32 项目](https://github.com/timechuchen/electronic_pet_ESP32_S3)。当前不提供预编译烧录包。
2. 退出旧桌宠、旧 ESP32 服务端和串口监视器，使用 USB 数据线连接开发板。
3. 打开桌宠，等待菜单出现“开发板已连接”。可使用“查看开发板预览”和“测试开发板语音”检查。

原生 USB 识别为 `303A:1001`。连接多块匹配设备时，请只保留一块目标板。已安装此前兰洛中文固件的开发板，无需为此次 PC 升级重新烧录。

## 从源码启动与构建

`packaging/` 是当前独立桌宠应用源码；`project/` 保留最初的 Python/Web 原型。Mac 开发运行需要 Python 3.10+、Node.js 22.12+ 和 npm：

```bash
git clone https://github.com/timechuchen/electronic_pet_PC.git
cd electronic_pet_PC/packaging
npm ci
python3 -m venv python
cd ..
./启动AI桌宠.command
```

前端资源已随源码提供。可选的 Mac 系统音乐跟随组件需要 Xcode Command Line Tools，再执行 `python3 packaging/backend/native/build.py`。构建独立应用还需要准备两平台 Python 运行时，步骤见 [构建说明](packaging/README.md)。

```text
packaging/shell/          Electron 桌宠、AI 聊天和 USB 桥接
packaging/backend/        本地服务、角色渲染、模型与动作
packaging/board_runtime/  跨平台串口协议和 pySerial
packaging/tests/          单元与集成检查
project/                 原型工程
docs/v1.3.6/             本版使用说明及验证记录
```

依赖目录、运行时、用户资料、构建缓存、测试数据、历史备份和安装包不进入 Git；安装包通过 Releases 分发。

### 日常照料

把鼠标移到桌宠上，打开「照料」，或进入设置页的「日常照料」分区。喂点心、喝口水和摸摸头会触发不同的动作与台词。饱了或不渴时，兰洛会告诉你，连续摸头也不会重复加分。

只要桌宠留在桌面上陪着你，每共度 5 分钟就加 2 点好感，单日最多计 30 分钟。关闭、隐藏或最小化桌宠不会靠这扇窗口计时，离线也不扣好感。好感从「初次见面」逐步积累到「朝夕相伴」，照料状态和好感都保存在本机，重启后会接着上次的进度。

## 验证与限制

- 23 项 Node 测试、33 项 Python 测试通过。
- macOS 已验证 ZIP 解压后启动、应用签名、设置与动作、照料和聊天流程。聊天验证使用模拟 DeepSeek 回复和模拟密钥存储。
- Windows 为 macOS 交叉构建，已验证 x64 可执行文件、版本、内置资源和 ZIP 完整性。Windows 启动、USB 和中文语音待实机验证。

详细结果见 [构建与验证记录](docs/v1.3.6/构建与验证记录.json)。

## 代码与素材

第三方代码、模型、动作和字体保留原有授权范围。本仓库未额外授予角色素材公开再分发许可。

参见 [第三方组件说明](packaging/backend/THIRD_PARTY_LICENSES.txt) 和 [pySerial 许可证](packaging/board_runtime/pyserial-3.5.dist-info/LICENSE.txt)。
