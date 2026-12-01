# 独立桌宠源码与构建

当前源码版本 **v1.3.6**，支持 Mac Apple Silicon 和 Windows x64。USB 自动连接、角色画面、触摸回传和板端语音均在本工程实现。已发布的下载和用户说明见 [项目首页](../README.md)。`../project/` 是保留的原型工程。

## 开发启动

需要 Python 3.10+、Node.js 22.12+、npm。首次准备：

```sh
cd packaging
npm ci
python3 -m venv python
cd ..
./启动AI桌宠.command
```

串口依赖 pySerial 3.5 已随 `board_runtime/` 保存。开发版和打包版均使用 OS 用户目录 `LanluoDesktop-v1.1`；调试可用 `--test-data=/绝对路径` 隔离个人配置。macOS 使用系统 say/afconvert，Windows 使用 System.Speech 中文 SAPI；无须外部 ffmpeg。

桌宠默认只接收角色和控件上的点击，透明空白及阴影会穿透。工具栏跟随角色缩放，并在靠近屏幕边缘时自动换位。用工具栏的「拖动」移动桌宠，右下角手柄调整窗口尺寸，模型上的滚轮可缩放角色。开启「穿透」后连角色和控件也不会拦截鼠标，可从系统菜单栏或托盘恢复。

修改渲染代码后：

```sh
cd packaging
./node_modules/.bin/esbuild backend/web/src/main.js --bundle --minify --format=esm --outfile=backend/web/app.js
npm run build:audio
```

## 准备独立应用运行时

构建输入不保存在 Git。按 [`runtime-checksums.json`](runtime-checksums.json) 中的 URL 下载并核对 SHA-256：

- Mac：解压 python-build-standalone，将 `python/` 放到 `runtimes/macos-arm64/python/`。
- Windows：解压 python.org embeddable ZIP 到 `runtimes/windows-x64/python/`，其中应直接包含 `python.exe`、`python313.zip` 和 `python313._pth`。

保持文件布局与符号链接。开发用的 `python` 虚拟环境与构建输入 `runtimes/` 用途不同。

Electron 45.3.0 压缩包可预先放到 `downloads/electron-zips/`，文件名为 `electron-v45.3.0-darwin-arm64.zip` 和 `electron-v45.3.0-win32-x64.zip`；缺失时打包器会联网下载。

## 构建

在 Mac 上构建两平台应用，Mac 原生音频助手需要 Xcode Command Line Tools：

```sh
cd packaging
python3 backend/native/build.py
node build-packages.mjs darwin
node build-packages.mjs win32
```

输出为 `build/Lanluo-darwin-arm64/Lanluo.app` 和 `build/Lanluo-win32-x64/`。构建脚本从 `shell/package.json` 读取版本，打包 backend、Python 和 USB 运行时，Mac 自动进行 ad-hoc 签名；不会自动进行 Apple 公证或 Windows 发布者签名。

本机历史发布目录 `../releases/` 被 Git 忽略，最新可下载文件见 [GitHub Releases](https://github.com/timechuchen/electronic_pet_PC/releases)。本版用户指南和验证记录见 [v1.3.6 发布资料](../docs/v1.3.6/)。

## 测试

```sh
cd packaging
node --test tests/*.test.cjs
./python/bin/python3 -B -m unittest discover -s tests -p 'test_*.py'
node tests/verify-interaction.cjs
node tests/verify-care.cjs
node tests/verify-chat.cjs --packaged --mock-storage --no-board
node tests/verify-assets.cjs --packaged
node tests/verify-actions.cjs --packaged
node tests/verify-package.cjs
node tests/verify-distribution.cjs
```

独立桌宠基础检查可加 `--smoke-test --no-board --test-data=/绝对路径`；开发板实机检查使用 `--board-smoke --test-data=/绝对路径`。后者会发送画面、模拟动作/回复和测试语音，并测试 USB 工作进程退出后的恢复，不重烧固件、不调用付费 AI。

`verify-chat --mock-storage` 使用测试密钥存储和模拟 DeepSeek 响应。Windows 的 USB 和语音需要 Windows 实机验收。

## 目录与实现

- `shell/`：Electron、受限 preload、聊天服务、USB 桥接及语音转换。
- `backend/`：Python 本地服务、三维资源、网页引擎和 Mac 音频助手源码。
- `board_runtime/`：串口协议与 pySerial，内含许可证。
- `tests/`：逻辑与应用验证脚本；输出到被忽略的 `test-data/`。

应用仅监听本机随机端口。摄像头权限仅用于设置窗口，系统音频仅用于内部音频窗口。开发板连接失败时保留桌宠功能；菜单可暂停自动连接、释放串口。退出应用会结束本机子进程。

照料与好感进度独立保存在用户目录的 `care.json`，不随复位动作或切换模型清空。桌宠窗口可见时，以及设置页或浏览器互动页可见且在前台时，按 15 秒心跳累计陪伴。同一时间只记一次，开发板画面不单独计时。饱腹和水分按现实时间下降，但既不会扣减好感，也不会阻止其他互动。
