<div align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="88" alt="Deskflow Logo" />
  <h1>Deskflow</h1>
  <p>
    <strong>面向个人与重度本地文件工作者的离线项目工作台</strong><br />
    让本地文件夹、文档预览、无限白板、待办、速记、知识库与即时收件在同一处顺畅流转。
  </p>

  <p>
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/Rust-React%2019-4F46E5?style=flat-square" alt="Rust + React 19" />
    <img src="https://img.shields.io/badge/Storage-SQLite%20Local--First-0F766E?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite Local-First" />
    <img src="https://img.shields.io/badge/Offline-100%25-16A34A?style=flat-square" alt="100% Offline" />
    <img src="https://img.shields.io/badge/Projects-Unlimited-D97706?style=flat-square" alt="Unlimited Projects" />
    <img src="https://img.shields.io/badge/Platform-Windows%20x64%20%7C%20macOS%20Apple%20Silicon-37352F?style=flat-square" alt="Windows x64 | macOS Apple Silicon" />
  </p>
</div>

---

## 为什么做 Deskflow？

在日常处理大量本地文档、设计稿、表格和合同的过程中，你大概率遇到过这些问题：

- **文件散落各处**：微信、企业微信、QQ、浏览器下载目录各自为政，找一份上个月收到的资料要翻遍好几个文件夹。
- **工具割裂且厚重**：文件在资源管理器里、笔记在 Notion/Obsidian 里、待办在另一款软件里、看个 PDF 或表格又要不停切窗口。
- **本地软件也被上锁**：明明数据全在自己硬盘上，却要被迫注册账号、受限于「免费版最多创建 5 个项目」，甚至被塞入一堆用不上的企业评审、地图或云同步功能。

**Deskflow** 正是为了解决这些痛点而独立编写（Clean-room）的桌面端工作台，坚持四条简单原则：

- **不搬运、不劫持你的文件**：直接绑定你硬盘里现有的目录结构，所有文件依然原样躺在你的磁盘中；软件内的软删除仅移除数据库记录，不会误删任何真实文件。
- **100% 本地离线、零数量限制**：无需账号登录、无云端依赖、无联网遥测。无限项目、无限子项目、无限知识库文档、无限画布节点与资料库条目。
- **轻量原生体验**：基于 Rust + Tauri v2 原生内核，Windows 安装包仅约 **6 MB**；内置 9 类离线文件预览器，打开即看、无需来回切换外部软件。
- **温暖极简视觉**：浅色（`#f7f6f3`）与柔和深色（`#1e1d1b`）双主题，兼顾高信息密度与长时间专注阅读的舒适度。

---

## 典型工作流

```mermaid
flowchart LR
    IM["微信 / 企微 / QQ / 下载目录"] --> Desk["案头收发台 (自动监听 & 预览)"]
    Desk -->|"一键移动 / 复制归档"| Proj["项目工作台 (多目录文件树)"]
    Proj --> Ver["版本组定稿 & 交付打包 (ZIP)"]
    Proj --> Canvas["项目无限画布 (便签 / 文件 / 连线)"]
    Notes["速记 (随时记录)"] -->|"一键转换"| KB["TipTap 富文本知识库"]
    KB <-->|"引用 / 反向链接"| Lib["跨项目资料库 (现行 / 已替代)"]
    Todos["待办与月历提醒"] -.->|"关联项目与本地文件"| Proj
    Cmd["全局命令面板 (Ctrl/Cmd+K)"] -.->|"统一检索"| Proj
    Cmd -.-> KB
    Cmd -.-> Lib
    Cmd -.-> Todos
```

---

## 核心模块详解

### 1. 项目与本地文件工作台（Projects）
围绕真实硬盘文件夹构建的项目管理中枢，既不改变你的文件存放习惯，又把混乱的目录变得井井有条：
- **无限层级与灵活元数据**：支持无限项目与子项目树、自定义项目类型、阶段与进度条、自定义字段、标签、置顶与筛选排序。
- **多目录绑定与实时同步**：单个项目可同时绑定多个本地根目录；内置 `notify` 目录监听、跨项目极速文件名检索、新建/重命名/复制/移动、移入系统回收站以及拖拽文件入/出。
- **Office 占用提醒**：自动检测 `~$` 与 `.~lock.*#` 锁文件，直观提示当前有哪些文档正在被外部程序编辑。
- **文件夹模板、版本组与交付打包**：一键按预设模板生成标准化目录树；将多轮修订文件归入版本组并标记「定稿」；勾选文件直接打包为 ZIP 或整理导出为交付文件夹并保留历史记录。

### 2. 项目无限画布（Canvas）
每个项目内置一块基于 **React Flow v13** 的自由白板，适合梳理项目脉络、方案对比与资料关联：
- 支持彩色**便签卡片**、**本地文件卡片**（一键在预览抽屉打开或双击调用系统程序）、可自由缩放的**主题分组**。
- 支持节点间自由连线，**双击连线即可编辑关系标签**，带缩略小地图与自动保存至本地 SQLite。

### 3. 案头收发台（Desk）
把聊天软件和浏览器塞进来的零散文件，变成井然有序的「收件箱」：
- **自动探测与实时监听**：自动识别本机 **微信（含 4.x `xwechat_files`）**、**企业微信**、**QQ / QQ NT** 与系统**下载目录**，也可手动添加任意目录，自动忽略下载临时文件。
- **即时过滤与一键归档**：按文档、表格、PPT、PDF、图片、压缩包、音视频等类型筛选，预览确认后一键**移动或复制**归档到指定项目的目标子目录。
- **Windows 右键直达（可选）**：支持一键开关当前用户（`HKCU`）资源管理器右键菜单「发送到 Deskflow 案头」，无需管理员权限。

### 4. 9 类内置离线文件预览
点击文件即可在右侧**可调宽 / 可全屏**的预览抽屉中直接查看，全程本地离线解析：

| 类别 | 支持格式 | 内置能力 |
| :--- | :--- | :--- |
| **图片** | `jpg / jpeg / png / gif / bmp / webp / svg / heic` | 原生高清渲染、缩放、90° 旋转、**框选截图复制或另存 PNG** |
| **PDF** | `pdf` | `pdfjs-dist` 离线引擎（内置 **169 个 CMap 字体映射**与 Worker），支持翻页、缩放、目录大纲、**全文搜索**与**提取本页文本** |
| **文本 / Markdown / 代码** | `md / txt / log / json / yaml / xml / rs / ts / py` 等 | `marked` + `DOMPurify` 渲染视图、带行号源码视图、一键复制 |
| **Word** | `docx / dotx / docm`（老 `doc / wps / rtf` 系统打开） | `docx-preview` 纯前端离线排版渲染与缩放 |
| **Excel / CSV** | `xlsx / xls / xlsm / xlsb / csv` | `xlsx` 多 Sheet 标签切换、表内搜索筛选、200 行分页浏览 |
| **PPT** | `pptx`（老 `ppt / dps` 系统打开） | `JSZip` 离线解析 XML 幻灯片（文字、表格、图片）与翻页导航 |
| **压缩包** | `zip / rar / 7z / tar / tar.gz / tgz / gz` | Rust 端纯离线目录解析（支持 RAR4/5 文件头扫描），免解压搜索查看内容树 |
| **音视频** | `mp4 / mov / webm / mp3 / wav / flac / ogg` 等 | HTML5 原生播放器（基于 Tauri `asset://` 协议直读本地文件） |
| **文件夹概览** | 文件夹本身 | 文件总数/子目录数/总体积、**近 14 天改动文件**、关联版本组与交付记录 |

### 5. 富文本知识库（Knowledge）与速记（Notes）
- **TipTap v3 块级知识库**：支持多级嵌套文档树（按全局或项目组织）、`/` 斜杠命令菜单、标题/列表/可勾选任务清单、表格增删行列、三色提示框（信息/建议/注意）、代码块、本地图片与**文件附件卡片**、**资料库引用卡片**（实时显示现行/已替代状态）、双向**反向链接**、防抖自动保存、**UTF-8 Markdown 导出**与**干净打印 / 导出 PDF**。
- **速记便签**：卡片/列表双视图、置顶、标签与项目筛选、Markdown 实时预览，随手记下的灵感与会议要点可**一键转为知识库文档**继续深化。

### 6. 跨项目资料库（Library）与待办（Todos）
- **资料库**：集中沉淀跨项目通用的规范标准、合同范本、通用模板与技术手册；支持选择「复制一份到 Deskflow 资料库目录」防止原文件被误移；完整追踪 **`现行 / 已替代 / 已归档`** 状态流转、替代版本一键跳转与知识库反向链接。
- **待办清单**：同时提供全局入口与项目详情页内嵌入口；按 **已逾期 / 今天 / 即将到期 / 无截止日期 / 已完成** 自动分组，内置月历视图（双击日期快速设定截止日）、本地文件关联与 30 秒级本地定时提醒。

### 7. 全局效率与数据主权
- **全局命令面板**：随时跨项目、本地文件、待办、速记、知识库、资料库进行统一检索，并提供快捷跳转与一键备份。
- **5 分类统一回收站**：项目、待办、速记、知识库、资料库软删除后统一汇总，支持随时还原或彻底清除记录（不碰硬盘原文件）。
- **数据完全归你掌控**：支持在设置中自由切换本地数据存储目录、手动一键备份/恢复 SQLite 数据库（恢复前自动生成防丢快照）、自定义文件隐藏过滤规则、系统托盘常驻与开机自启。

---

## 快捷键速查

| 快捷键 | 作用 |
| :--- | :--- |
| `Ctrl / Cmd + K` | 打开 / 关闭全局命令面板与跨模块搜索 |
| `Ctrl / Cmd + Shift + Space` | 全局随时唤起或隐藏 Deskflow 窗口 |
| `/` | 知识库编辑器内打开斜杠命令菜单 |
| `Ctrl / Cmd + Enter` | 速记输入框快速保存 |
| `Delete / Backspace` | 项目画布中删除选中的节点或连线 |

---

## 下载与安装

前往仓库的 **Releases** 页面或 **Actions** 构建产物下载对应平台安装包：

- **Windows (x64)**：运行 `Deskflow_x.y.z_x64-setup.exe`（NSIS，支持简体中文 / English）或 `.msi` 安装包即可使用。
- **macOS (Apple Silicon / M 系列)**：打开 `.dmg` 并将 `Deskflow.app` 拖入「应用程序」目录。

> **macOS 首次启动提示**  
> 本项目面向个人自用，未购买 Apple 开发者证书进行公证签名。首次运行若系统提示无法验证开发者，请在终端执行一次以下命令解除隔离属性即可正常打开：
> ```bash
> xattr -cr /Applications/Deskflow.app
> ```

---

## 技术架构与目录结构

| 层级 | 技术选型 |
| :--- | :--- |
| **桌面框架** | Rust + Tauri v2（`dialog` / `opener` / `global-shortcut` / `window-state` / `autostart` / `tray-icon`） |
| **本地数据库** | SQLite（`sqlx` 运行时查询 + WAL 模式 + 版本化 Migration） |
| **前端框架** | React 19 + TypeScript 5 + Vite 6 + Tailwind CSS v4 + Zustand + `react-router-dom` |
| **编辑器 / 画布 / 预览** | `@tiptap/react` v3、`@xyflow/react` v13、`pdfjs-dist` v6、`docx-preview`、`xlsx`、`jszip`、`marked`、`dompurify` |
| **Rust 核心能力** | `notify`、`walkdir`、`trash`、`zip`、`flate2`、`tar`、`sevenz-rust`、`winreg`（Windows） |

```text
deskflow/
├── PLAN.md                       # 完整架构规划与阶段验收清单
├── .github/workflows/release.yml # GitHub Actions Win + macOS (arm64) 双端构建工作流
├── public/pdfjs/cmaps/           # 内置 169 个 PDF.js 离线 CJK CMap 资源
├── scripts/clean-rust-cache.ps1  # Windows 本机 Rust 构建缓存清理脚本
├── src/                          # React 前端源码
│   ├── components/               # 标题栏、侧边栏、命令面板、预览抽屉、通用 UI
│   ├── features/                 # 9 类预览器、TipTap 知识库编辑器、React Flow 画布
│   ├── pages/                    # 项目、详情、案头、待办、速记、知识库、资料库、回收站、设置
│   ├── stores/                   # Zustand 状态管理
│   └── lib/                      # Tauri IPC 封装、文件分类与格式化工具
└── src-tauri/                    # Rust 后端源码
    ├── migrations/               # SQLite 建表与初始化数据脚本
    ├── icons/                    # 多尺寸应用图标（Windows .ico / macOS .icns）
    └── src/
        ├── db/                   # 数据库连接、备份恢复与目录切换
        ├── commands/             # 按模块拆分的 Tauri Commands
        ├── fs_ops/               # 本地文件操作、极速检索、纯 Rust 压缩包解析
        ├── watcher/              # 项目目录与案头收件频道实时监听
        └── platform/             # Windows / macOS 原生集成与 IM 目录探测
```

---

## 本地开发与双端自动构建

### 环境要求
- **Node.js** `20+`（CI 使用 `22`）
- **Rust** `stable`（Windows 需安装 MSVC C++ Build Tools；macOS 需安装 Xcode Command Line Tools）

### 常用命令

```bash
# 安装前端依赖
npm install

# 启动本地开发调试窗口
npm run tauri dev

# 前端类型检查与生产构建
npm run typecheck
npm run build

# 运行 Rust 单元测试
cargo test --manifest-path src-tauri/Cargo.toml

# 本机构建 Windows NSIS 安装包
npm run tauri build -- --bundles nsis
```

### GitHub Actions 双端自动构建
工作流配置文件：[`.github/workflows/release.yml`](./.github/workflows/release.yml)

- **Windows**：`windows-latest`（`x86_64-pc-windows-msvc`，产出 `.exe` 与 `.msi`）
- **macOS**：`macos-latest`（`aarch64-apple-darwin`，面向 Apple Silicon M 系列，产出 `.dmg` 与 `.app`）
- **手动触发**：进入仓库 **Actions → Build & Release Deskflow → Run workflow**，构建完成后下载 Artifacts。
- **发布 Draft Release**：推送 `v*` 标签自动触发并生成草稿 Release：
  ```bash
  git tag -a v0.1.0 -m "Release v0.1.0"
  git push origin v0.1.0
  ```

---

## 数据存储与隐私承诺

Deskflow **不包含任何服务端代码、账号体系、授权验证或统计埋点**。所有项目元数据、待办、速记、知识库文档、画布布局与案头记录均仅保存在你本机的 SQLite 数据库及你指定的本地目录中；所有文档与压缩包预览均在本地离线完成，不会向任何外部服务器上传文件或内容。
