# 飞鱼音乐 (FeiYu Music)

一款基于 Electron 的桌面音乐播放器，支持 WebDAV 云端与本地文件夹两种音乐源，内置完整的播放、歌词、封面、收藏、播放列表与统计体系。

当前版本：**v1.8.1**（详见 [CHANGELOG](./CHANGELOG.md)）

---

## ✨ 功能特性

### 音乐源与扫描
- WebDAV 服务器连接管理（地址/用户名/密码/端口、测试连接、多源并存）
- 本地文件夹扫描，支持 `file://` 直接播放
- 递归扫描 mp3/flac/wav/ogg/aac/m4a 等格式
- 增量同步：未变化文件跳过、缺失标签自动补全、已删除文件自动清理
- 本地文件夹自动监控，文件变更自动增量重扫
- 跨源去重合并：同一首歌多源/多格式只显示一行，可在详情中切换来源

### 音乐库
- 音乐库视图：歌曲 / 专辑 / 歌手 / 文件夹 多维度浏览
- 搜索、筛选（来源）、排序（歌名/歌手/专辑/时长/播放次数/最近播放）
- 虚拟滚动：万级曲库流畅滚动
- 多选批量操作：批量加入播放列表、批量收藏、批量编辑元数据
- 歌手批量改名（右键歌手项）、重复曲目检测
- 收藏、最近播放、播放统计

### 播放器
- 播放/暂停/上一首/下一首、进度拖拽、音量调节
- 播放模式：顺序 / 随机 / 单曲循环 / 心动模式（按播放频率加权收藏）
- 倍速兼容、FLAC 解码失败自动 FFmpeg 转码兜底
- 睡眠定时器（15/30/45/60/90 分钟）
- 队列面板：查看/跳转/移除/拖拽排序
- 断点续播：重启恢复上次歌曲与位置

### 歌词与封面
- 内嵌封面（ID3 APIC）提取展示；无内嵌则显示占位
- 歌词：内嵌 USLT/SYLT、外部 `.lrc` 文件
- 桌面歌词：独立透明置顶窗口，卡拉OK 逐字高亮，支持字号/颜色/背景/对齐设置
- 歌词样式设置（播放页字号/对齐）

### 播放列表
- 多个命名播放列表，支持新建/重命名/删除/切换
- 列表内拖拽排序，独立持久化

### 音效
- 10 段图形均衡器（Web Audio），内置预设 + 自定义预设保存/覆盖/删除
- 音频可视化频谱

### 系统集成
- 系统托盘控制、全局媒体键、键盘快捷键（空格/方向键/Ctrl+方向键等）
- 桌面歌词窗口、迷你播放窗口（独立小窗）
- 窗口尺寸记忆、设置全记忆（主题/强调色/音量/均衡器/歌词/扫描设置等）

### 数据管理
- 缓存管理界面（占用大小、逐文件清理）
- 数据库备份导出
- 本地 MP3 编辑元数据时写回文件标签（node-id3）

### 趣味玩法
- 听歌统计：累计播放/时长、歌曲/歌手/专辑排行、近 30 天播放趋势
- 随机专辑冒险：一键随机整张专辑播放
- 心情电台：专注 / 放松 / 高能 / 沉浸 四档自动选歌
- 播放页皮肤换装：默认 / 磁带 / 唱片机 / 霓虹复古（深浅主题自适应）

---

## 🛠 技术栈

| 层 | 选型 |
|----|------|
| 桌面框架 | Electron 31 |
| 前端框架 | React 18 + TypeScript |
| 构建工具 | electron-vite (Vite) |
| WebDAV 客户端 | `webdav` |
| 元数据解析 | `music-metadata` |
| 本地数据库 | `sql.js` (SQLite) |
| 标签写回 | `node-id3` |
| 繁简转换 | `chinese-s2t` |
| 打包 | electron-builder |

---

## 🚀 安装与运行

```bash
# 安装依赖
npm install

# 开发模式（热更新）
npm run dev

# 生产构建
npm run build

# 启动已构建产物（不重建）
npm start

# 打包安装程序（当前平台）
npm run package

# 按平台打包
npm run package:win    # Windows NSIS 安装包
npm run package:mac    # macOS 通用包（arm64 + x64），输出 dmg + zip
npm run package:linux  # Linux AppImage + deb
```

> 提示：`npm start` 直接启动现有 `out/` 产物，不会重建；改代码后先 `npm run build`。

### macOS 说明

- 正式产物为 Universal（Apple Silicon + Intel）通用包，内置 universal 版 ffmpeg；源码中已包含 `.icns` 图标与模板化托盘图标。
- 本地打包前可执行 `brew install ffmpeg`，或把 macOS 版 `ffmpeg` 放到 `resources/ffmpeg`（CI 会自动下载 arm64/x64 并用 `lipo` 合并）；两者都没有时，FLAC 标签写回等依赖 ffmpeg 的功能会提示缺少 FFmpeg。
- 窗口使用系统原生红绿灯按钮；`Command` 可代替 `Ctrl` 使用快捷键（例如 `⌘+←/→` 上一首/下一首）。
- CI 在未配置证书时以 ad-hoc 签名构建未公证包，首次打开需在「系统设置 → 隐私与安全性」中放行，或执行：

  ```bash
  xattr -dr com.apple.quarantine "/Applications/FeiYu Music.app"
  ```

- 在 GitHub 仓库 Secrets 中配置 `MAC_CSC_LINK`、`MAC_CSC_KEY_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID` 后，CI 会自动使用 Developer ID 签名并公证。
- macOS 的自动更新（electron-updater）依赖正式签名，ad-hoc/未签名包无法应用更新。

---

## 🧪 自动化测试

> **写完代码后必须自测**：固定流程见 [TESTING.md](./TESTING.md)（写完 → `npm run verify` → 失败即修复 → 重跑直到全绿 → 才交付）。AI 助手工作约定见 [AGENTS.md](./AGENTS.md)。

基于 **Vitest**（双环境 projects：`unit`=node / `dom`=jsdom + Testing Library）+ **Playwright**（Electron E2E 冒烟）。

```bash
# 完整自测（交付前必跑）：typecheck ×2 → 全部测试 → 构建 → E2E 冒烟
npm run verify

# 快速自测（不含 E2E）
npm run check

# 跑全部单元/回归/组件测试
npm test

# 监听模式（改代码时实时跑）
npm run test:watch

# 覆盖率报告（控制台 + coverage/ 目录下的 HTML）
npm run test:coverage

# E2E 冒烟：启动真实应用验证窗口/导航/页面渲染（需先 npm run build）
npm run test:e2e
```

**覆盖范围与约定**：

- `src/main/**/*.test.ts`（unit）：主进程逻辑。`ai.ts`（请求构造、临时配置隔离）、`database.ts`（sql.js 内存库：幂等插入、去重不误删替代音源、收藏/播放记录/历史裁剪、密码加密、歌单 kind 迁移等）——electron 已 mock，`userData` 指向系统临时目录
- `src/renderer/utils/*.test.ts`（unit）：纯函数（LRC 解析等）
- `src/renderer/stores/**/*.test.ts`（dom）：zustand 业务逻辑 —— **重点回归区**，历次修过的 bug（临时队列语义、队列操作不误删收藏、replaceTrack 双轨同步等）都固化在这里
- `src/renderer/hooks/**` 与 `components/**`（dom）：hook 边界钳制、右键菜单/多选交互、添加歌曲不双重添加等
- 组件测试统一使用 `src/test/setup-dom.ts` 提供的 `window.api` mock（结构与 `src/preload/index.ts` 一致），**不依赖真实 IPC**
- `e2e/smoke.spec.ts`（Playwright `_electron`）：启动真实应用（临时 `userData`，`FEIYU_TEST_USERDATA` 环境变量隔离，不碰真实数据），验证窗口标题、侧边栏导航、各页面渲染与播放器空状态。**E2E 只在本地跑**（CI 为 Linux 无图形环境），随 `npm run verify` 执行

写新逻辑时遵循：能抽成纯函数就写 unit 测试；动 Store/交互就补 dom 测试；修 bug 先写复现测试再修；大版本或 UI 布局调整后跑一遍 E2E 冒烟。

---

## 📖 快速开始

1. **添加音乐源**：打开「设置」→ 添加 WebDAV 服务器（填地址/端口/账号/密码）或「添加本地文件夹」
2. **扫描**：在音乐源列表点击「扫描」，等待扫描完成（支持取消）
3. **播放**：在音乐库点任意歌曲开始播放；支持搜索、排序、专辑/歌手/文件夹浏览
4. **歌词**：有内嵌或同目录 `.lrc` 的歌曲自动显示歌词；播放栏音符按钮可开启桌面歌词
5. **收藏/列表**：右键歌曲加入收藏或播放列表；音乐库头部可批量操作

---

## 📁 目录结构

```
audioPlayer/
├── src/
│   ├── main/           # Electron 主进程（IPC/扫描/数据库/WebDAV/转码）
│   ├── preload/        # 预加载脚本（安全暴露 API）
│   └── renderer/       # React 渲染进程
│       ├── components/ # 组件（播放栏/队列/桌面歌词/均衡器/可视化...）
│       ├── pages/      # 页面（音乐库/播放/收藏/播放列表/最近/统计/设置）
│       ├── stores/     # zustand 状态
│       └── utils/      # 工具（LRC 解析等）
├── resources/          # 图标、ffmpeg
├── docs/               # 需求/自测/工作流状态
├── out/                # 构建产物
└── electron.vite.config.ts
```

---

## ⚙️ 数据与设置

- 数据库与设置存储于系统 userData 目录：`%APPDATA%\feiyu-music\`（已通过 `app.setName` 统一，各启动方式共享）
- 音频临时缓存位于系统临时目录 `audioplayer-cache/`，可在设置页查看与清理
- 播放记录（播放次数/最近播放/趋势）从 v0.7.0 起持续累积

---

## 📄 文档

- [CHANGELOG](./CHANGELOG.md) — 版本变更记录
- `docs/requirements.md` / `docs/test-cases.md` — 需求与自测用例
- `docs/.workflow-state.json` — 开发工作流状态

## 许可

本项目为个人学习/使用项目，请勿用于商业用途。
