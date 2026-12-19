# Deskflow

个人自用、**100% 本地离线**、**零数量限制**的跨平台项目与本地文件工作台（Windows / macOS Apple Silicon）。

基于 **Rust + Tauri v2 + React 19 + TypeScript + Tailwind CSS v4 + Zustand + SQLite (`sqlx`)** 独立编写（Clean-room），无需账号、无云端同步、无遥测上报、无项目数量限制。

## 核心功能模块

1. **项目与本地文件工作台（Projects）**
   - 无限项目/子项目、类型/阶段/进度/标签/自定义字段、软删除回收站。
   - 多本地目录绑定、文件树浏览、增删改名/复制/移动、系统回收站、`notify` 实时监听、跨项目极速搜索、Office 锁文件检测。
   - 文件夹模板、版本组与「定稿」标记、交付打包导出（ZIP 或文件夹）。
2. **项目画布（Canvas）**
   - 基于 `@xyflow/react` 的无限白板，支持便签卡片、本地文件卡片、可缩放主题分组、可编辑连线标签与自动保存。
3. **案头收发台（Desk）**
   - 自动探测与实时监听微信、企业微信、QQ 与系统下载目录的新增文件，按类型过滤并一键移动/复制归档到项目目录；Windows 支持可选 HKCU 右键「发送到 Deskflow 案头」菜单。
4. **待办（Todos）**
   - 全局与项目内待办、优先级、截止日分组、月历视图、本地文件关联与本地提醒。
5. **速记（Notes）**
   - 快速录入、置顶、标签筛选、Markdown 预览，一键转为知识库文档。
6. **知识库（Knowledge）**
   - 基于 TipTap v3 的块级富文本编辑器，支持 `/` 斜杠命令、表格、待办清单、提示框（Callout）、图片与附件卡片、资料库引用、反向链接、Markdown 导出与 PDF 打印导出。
7. **资料库（Library）**
   - 跨项目规范/模板/参考资料管理、状态标记（`现行 / 已替代 / 已归档`）、替代跳转与知识库反向引用追踪。
8. **设置与数据管理（Settings）**
   - 温暖浅色 / 柔和深色双主题、自由切换数据存储目录、SQLite 一键备份与恢复、文件隐藏规则、系统托盘、开机自启与全局快捷键（`Ctrl/Cmd + Shift + Space`、`Ctrl/Cmd + K`）。

## 9 类内置文件预览

| 类型 | 支持格式 | 实现方案 |
| :--- | :--- | :--- |
| 图片 | `jpg / jpeg / png / gif / bmp / webp / svg / heic` | 原生渲染 + 缩放、旋转、框选截图 |
| PDF | `pdf` | `pdfjs-dist`（离线内置 CMap 与 worker，目录/搜索/提取本页文本） |
| 文本 / Markdown / 代码 | `md / txt / log / json / yaml / xml` 等 | `marked` + `DOMPurify` 渲染 / 源码视图 |
| Word | `docx`（老 `doc / wps / rtf` 系统打开） | `docx-preview` 离线渲染 |
| Excel / CSV | `xlsx / xls / xlsm / xlsb / csv` | `xlsx`（SheetJS）多表分页与搜索 |
| PPT | `pptx`（老 `ppt / dps` 系统打开） | `JSZip` 离线解析幻灯片 |
| 压缩包 | `zip / rar / 7z / tar / tar.gz / tgz / gz` | Rust 端纯离线目录解析 |
| 音视频 | `mp4 / mov / webm / mp3 / wav` 等 | HTML5 原生播放器（Tauri `asset://`） |
| 文件夹概览 | 文件夹 | 文件数/体积统计、近 14 天改动、关联版本组与交付记录 |

## 本地开发与构建

```bash
# 安装前端依赖
npm install

# 启动开发环境
npm run tauri dev

# 前端类型检查与生产构建
npm run typecheck
npm run build

# Rust 单元测试
cargo test --manifest-path src-tauri/Cargo.toml

# 打包 Windows NSIS 安装包
npm run tauri build -- --bundles nsis
```

## GitHub Actions 双端自动构建

工作流配置见 [`.github/workflows/release.yml`](./.github/workflows/release.yml)，构建目标为：
- **Windows x64**：`windows-latest`（NSIS `.exe` / `.msi`）
- **macOS Apple Silicon（M 系列 / M5）**：`macos-latest`（`aarch64-apple-darwin`，`.dmg` / `.app`）

触发方式：
- **手动构建**：在仓库页面打开 **Actions → Build & Release Deskflow → Run workflow**，构建完成后下载 Artifact。
- **发布 Draft Release**：推送形如 `v0.1.0` 的标签即可自动触发构建并创建草稿 Release：
  ```bash
  git tag v0.1.0
  git push origin v0.1.0
  ```

### macOS 首次运行说明

个人自用安装包未进行 Apple 开发者公证签名，首次将 `Deskflow.app` 拖入「应用程序」目录后，在终端执行一次以下命令即可正常启动：

```bash
xattr -cr /Applications/Deskflow.app
```
