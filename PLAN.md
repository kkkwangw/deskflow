# Deskflow 项目规划与实施蓝图（PLAN）

> 更新日期：2026-12-19  
> 项目目录：`C:\Users\ww\Downloads\anxu\deskflow`  
> 定位：个人自用、100% 本地离线、零数量限制、Windows / macOS 双端可打包的项目与本地文件工作台（洁净独立实现）。

---

## 1. 核心设计原则与范围边界

### 1.1 核心原则
- **100% 本地离线优先**：所有数据保存在本地 SQLite 与本地文件系统；无云端服务器依赖、无账号登录、无授权校验、无机器码锁库、无联网遥测。
- **零功能/数量限制**：无限项目、无限子项目、无限知识库文档、无限资料库条目、无限画布节点与版本组。
- **双端一致与自动构建**：一套代码同时支持 Windows（`.exe` / `.msi`）与 macOS（`.app` / `.dmg`），通过 GitHub Actions 云端自动构建双端安装包。
- **洁净独立实现（Clean-room）**：参考高效工作流与温暖极简视觉风格，完全从零编写源码与样式体系，不拷贝任何第三方闭源资产或代码。

### 1.2 明确保留的功能模块（7 大核心模块 + 设置）
1. **项目与本地文件夹工作台（Projects / ProjectDetail）**
   - 无限项目与子项目（树状层级）、自定义项目类型、阶段与进度、自定义字段、标签、置顶/归档、筛选排序、软删除回收站。
   - 全局命令面板（`Ctrl/Cmd + K`）快速跳转项目、检索本地文件、新建待办/速记。
   - 本地目录绑定（单项目支持绑定一个或多个本地根目录）、完整文件树浏览、新建文件夹/文件、重命名、复制/移动、移入系统回收站与撤销、拖拽文件入/出、系统默认程序打开 & 资源管理器/访达定位。
   - `notify` 实时监听目录变更、跨项目极速本地文件索引检索、检测本地已打开的 Office 文档状态。
   - 文件夹模板（一键按模板生成标准目录结构）、文件版本组（多版本归组与「定稿」标记）、交付打包（打包 ZIP 或整理导出并记录历史）。
2. **项目画布（Canvas）**
   - 项目内无限白板（`@xyflow/react`）：支持便签/文字卡片、文件卡片、主题分组、连线、缩放导航、从文件树拖入画布。
3. **案头收发台（Desk）**
   - 自动探测与手动添加监控目录（微信、企业微信、QQ 接收文件目录、系统下载目录、自定义目录）。
   - 新增文件自动汇入案头待整理，按文件类型过滤，一键移动/复制到指定项目目录；Windows 可选当前用户右键「发送到案头」菜单。
4. **待办（Todos）**
   - 全局与项目内待办、优先级、开始/截止日期、提醒、关联本地文件、清单视图与日历视图。
5. **速记（Notes）**
   - 轻量快速便签/随手记，支持关联项目、标签与即时全文搜索。
6. **知识库（Knowledge）**
   - TipTap（ProseMirror）块级富文本编辑器：`/` 斜杠命令、标题/列表/待办清单/表格/提示块/代码块、图片与附件卡片、引用资料库条目、反向链接、打印/导出 PDF。
7. **资料库（Library）**
   - 跨项目共用参考资料与文档库：分类管理、状态标记（`现行 / 已替代 / 归档`）、关联替代条目、一键预览与在知识库中引用。
8. **设置与数据管理（Settings）**
   - 温暖浅色 / 柔和深色双主题、自由切换数据存储目录、SQLite 自动/手动一键备份与恢复、文件隐藏过滤规则、系统托盘常驻、全局快捷键、开机自启。

### 1.3 明确保留的 9 类内置文件预览
| 序号 | 类型 | 支持格式 | 实现方案 |
| :--- | :--- | :--- | :--- |
| 1 | **图片** | `jpg / jpeg / png / gif / bmp / webp / svg / heic` | 原生渲染 + 缩放、旋转、框选截图 |
| 2 | **PDF** | `pdf` | `pdfjs-dist`（离线内置 cmaps + worker，支持翻页、缩放、目录、全文搜索、文字提取） |
| 3 | **文本 / Markdown / 代码** | `md / markdown / txt / log / ini / json / xml / yaml` 等 | Markdown 渲染 + 纯文本/代码高亮视图 |
| 4 | **Word** | `docx`（老 `doc / wps / rtf` 系统打开） | `docx-preview` 前端离线渲染 |
| 5 | **Excel / CSV** | `xlsx / xls / xlsm / xlsb / csv` | `xlsx`（SheetJS）+ Web Worker 多表 Sheet 预览 |
| 6 | **PPT** | `pptx`（老 `ppt / dps` 系统打开） | 离线 `pptx` 幻灯片分页渲染 |
| 7 | **压缩包** | `zip / rar / 7z / tar / gz` | Rust 后端纯离线解析（`zip`、`flate2`、`tar`、`sevenz-rust`、RAR4/5 文件头扫描）免解压查看目录树 |
| 8 | **音视频** | `mp4 / mov / webm / mp3 / wav` 等 | HTML5 原生 `<video>` / `<audio>`（Tauri `asset://` 协议） |
| 9 | **文件夹概览** | 文件夹本身 | 统计文件总数/大小、近 14 天改动、关联版本组与交付记录 |

### 1.4 明确砍掉的模块（严格不引入，避免范围蔓延）
- ❌ 云同步、账号注册/登录、授权校验、联网更新与遥测上报
- ❌ CAD / DWG
- ❌ OFD 版式文档
- ❌ GIS 地图、天地图、Shapefile / GeoJSON 地理数据
- ❌ 审查记录（Reviews）
- ❌ 通讯录（Contacts）
- ❌ 局域网近传（Nearby）
- ❌ 内置 MCP Server（Agent）

---

## 2. 技术栈与架构设计

### 2.1 技术栈
- **桌面框架**：Rust + Tauri v2（`tauri-plugin-dialog`, `tauri-plugin-opener`, `tauri-plugin-global-shortcut`, `tauri-plugin-window-state`, `tauri-plugin-autostart`, `tray-icon`）
- **本地存储**：Rust 端直接使用 `sqlx`（SQLite + WAL 模式 + 版本化 Migration），通过强类型 Tauri Commands 对前端暴露业务接口（便于安全备份/恢复与跨目录切换）
- **前端**：React 19 + TypeScript 5 + Vite 6 + Tailwind CSS v4 + Radix UI（shadcn 风格组件）+ Zustand + Lucide Icons + `react-router-dom`（HashRouter）
- **核心前端库**：`@tiptap/react`、`@xyflow/react`、`pdfjs-dist`、`docx-preview`、`xlsx`、`jszip`、`marked`、`dompurify`
- **Rust 后端核心 crate**：`sqlx`, `tokio`, `serde`, `serde_json`, `notify`, `notify-debouncer-mini`, `walkdir`, `trash`, `zip`, `flate2`, `tar`, `sevenz-rust`, `winreg`（Windows）, `image`, `uuid`, `chrono`, `thiserror`, `directories`

### 2.2 视觉风格规范（温暖极简高信息密度）
- **浅色主题**：画布 `#f7f6f3` / 表面卡片 `#ffffff` / 边线 `#e9e7e2` / 主文字 `#37352f` / 辅助文字 `#787670`
- **深色主题**：画布 `#1e1d1b` / 表面卡片 `#2a2927` / 边线 `#3a3936` / 主文字 `#e8e6e1` / 辅助文字 `#a3a19b`
- **页面骨架**：顶部自定义标题栏（自动适配 Windows 右侧三键 / macOS 左侧红绿灯）+ 左侧可折叠主导航栏 + 中间主工作区 + 右侧可调宽/全屏的文件预览抽屉。

### 2.3 建议目录结构
```text
deskflow/
├── PLAN.md                         # 本规划文档
├── package.json
├── vite.config.ts
├── tsconfig.json
├── index.html
├── scripts/
│   └── clean-rust-cache.ps1        # 一键清理 D:\Service\rust\cache 构建缓存
├── .github/
│   └── workflows/
│       └── release.yml             # GitHub Actions Win + Mac 双端自动构建工作流
├── src/                            # React 前端源码
│   ├── main.tsx
│   ├── App.tsx
│   ├── styles/                     # Tailwind v4 主题变量（浅色/深色）
│   ├── lib/                        # Tauri invoke 封装、文件类型映射、工具函数
│   ├── stores/                     # Zustand 状态（project / file / todo / note / kb / library / desk / ui）
│   ├── components/                 # 通用 UI 组件、标题栏、侧边栏、命令面板、预览抽屉
│   ├── features/                   # 预览器集合（pdf/docx/xlsx/pptx/archive/image/md/media/folder）、画布、编辑器
│   └── pages/                      # Projects / ProjectDetail / Desk / Todos / Notes / Knowledge / Library / Settings
└── src-tauri/                      # Rust 后端源码
    ├── Cargo.toml
    ├── tauri.conf.json             # 双端打包配置（NSIS/MSI + DMG/APP）
    ├── capabilities/default.json
    ├── migrations/                 # SQLite 建表与升级脚本
    └── src/
        ├── main.rs
        ├── lib.rs
        ├── db/                     # SQLite 连接管理、目录切换、备份与恢复
        ├── commands/               # 按领域拆分的 Tauri Commands
        ├── fs_ops/                 # 文件读写/搜索/索引/缩略图/压缩打包/回收站
        ├── watcher/                # 项目目录与案头频道 notify 实时监听
        └── platform/
            ├── mod.rs
            ├── windows.rs          # Win 右键菜单、微信/QQ 目录探测、打开文档检测
            └── macos.rs            # macOS 对应探测与原生集成
```

### 2.4 SQLite 核心数据表设计
- `app_settings (key PRIMARY KEY, value_json, updated_at)`
- `project_types (id, name, icon, color, fields_schema_json, sort_order)`
- `stages (id, type_id, name, color, sort_order)`
- `projects (id, parent_id, type_id, stage_id, name, code, summary, status, progress, pinned, tags_json, extra_json, start_date, due_date, created_at, updated_at, deleted_at)`
- `project_locations (id, project_id, path, label, is_primary, created_at)`
- `folder_templates (id, name, description, tree_json, created_at, updated_at)`
- `version_groups (id, project_id, name, note, created_at, updated_at)`
- `version_members (id, group_id, file_path, version_label, is_final, sort_order, created_at)`
- `deliveries (id, project_id, title, note, output_path, sent_at, created_at)`
- `delivery_files (id, delivery_id, source_path, rel_path, size)`
- `todos (id, project_id, title, note, done, done_at, priority, start_date, due_date, remind_at, sort_order, created_at, updated_at, deleted_at)`
- `todo_files (id, todo_id, file_path)`
- `quick_notes (id, project_id, title, content, pinned, tags_json, created_at, updated_at, deleted_at)`
- `knowledge_docs (id, project_id, parent_id, title, icon, content_json, plain_text, sort_order, created_at, updated_at, deleted_at)`
- `knowledge_links (id, source_doc_id, target_type, target_id)`
- `library_items (id, category, title, code, file_path, status, replaced_by, tags_json, note, created_at, updated_at, deleted_at)`
- `canvas_nodes (id, project_id, kind, x, y, width, height, data_json, parent_group_id, z_index, updated_at)`
- `canvas_edges (id, project_id, source_id, target_id, label, style_json)`
- `desk_items (id, path, name, size, is_dir, source_kind, source_label, status, target_project_id, received_at, placed_at)`

---

## 3. 本机开发环境规划（阶段 0）

### 3.1 Rust / Cargo 安装至 `D:\Service\rust`
- 目录结构：
  - `D:\Service\rust\rustup` → 环境变量 `RUSTUP_HOME`
  - `D:\Service\rust\cargo` → 环境变量 `CARGO_HOME`（`D:\Service\rust\cargo\bin` 加入 `PATH`）
  - `D:\Service\rust\cache\target` → 环境变量 `CARGO_TARGET_DIR`（所有编译产物与构建缓存统一集中存放，随时可清空）
- 国内镜像加速：
  - `RUSTUP_DIST_SERVER = https://rsproxy.cn`
  - `RUSTUP_UPDATE_ROOT = https://rsproxy.cn/rustup`
  - `D:\Service\rust\cargo\config.toml` 配置 `rsproxy-sparse` 源。
- 缓存清理机制：提供 `scripts/clean-rust-cache.ps1` 一键清理 `D:\Service\rust\cache\target`（以及可选清理 `cargo\registry\cache`）。

### 3.2 MSVC Build Tools 安装至 `D:\Service\msvc`
- 安装 Visual Studio 2022 Build Tools（工作负载 `Microsoft.VisualStudio.Workload.VCTools --includeRecommended`）：
  - `--installPath D:\Service\msvc\BuildTools`
  - `--cachePath D:\Service\msvc\Cache`
  - `--sharedPath D:\Service\msvc\Shared`
- 注意：Windows SDK 按系统规范会有少量文件落在 `C:\Program Files (x86)\Windows Kits`；安装过程需要 UAC 管理员确认。

---

## 4. GitHub Actions 双端自动构建方案

在 `.github/workflows/release.yml` 中配置：
- **触发条件**：推送 `v*` 标签自动发布 Draft Release，同时支持 `workflow_dispatch` 手动触发构建下载 Artifact。
- **构建矩阵**：
  - `windows-latest` → `x86_64-pc-windows-msvc`（产出 NSIS `.exe` 与 `.msi`）
  - `macos-latest` → `aarch64-apple-darwin`（已确认：Apple Silicon M5，产出 `.dmg` / `.app`）
- **仓库可见性**：已确认使用 **Public（公开）仓库**，GitHub Actions 构建额度免费不限量。
- **自用免签名提示**：个人自用无需购买付费证书；macOS 首次下载打开未签名 `.app` 时，在终端执行一次 `xattr -cr /Applications/Deskflow.app` 即可正常运行。

---

## 5. 分阶段实施与验收清单

### 阶段 0：开发环境配置与验证
- [x] 配置 `D:\Service\rust` 目录与环境变量 + 国内镜像并安装 Rust stable
- [x] 安装 VS 2022 Build Tools（C++ 桌面开发）至 `D:\Service\msvc`
- [x] 验证 `rustc -V`、`cargo -V`、`cl.exe` 可正常编译链接
- [x] 编写 `scripts/clean-rust-cache.ps1`

### 阶段 1：工程骨架 + 项目与本地文件工作台 + 双端 CI（可用 MVP）
- [x] 初始化 Tauri v2 + React 19 + TS + Tailwind v4 + SQLite（`sqlx`）工程结构
- [x] 完成温暖浅色/深色主题、自定义标题栏、侧边栏、托盘、快捷键、全局命令面板（`Ctrl/Cmd+K`）
- [x] 实现无限项目/子项目、项目类型、阶段进度、自定义字段、标签、筛选、软删除回收站
- [x] 实现本地文件夹绑定、文件树、增删改名/复制/移动、系统回收站与撤销、拖放、打开/定位、`notify` 实时监听、跨项目极速搜索、打开文档状态检测
- [x] 实现文件夹模板、文件版本组、交付打包导出
- [x] 实现数据目录自由切换、SQLite 一键备份与恢复
- [x] 编写 `.github/workflows/release.yml` 并验证本机 `npm run tauri build` 成功产出 Windows 安装包

### 阶段 2：9 类内置文件预览 + 待办 + 速记 + 资料库
- [x] 实现右侧可调宽/全屏预览抽屉，接入全部 9 类预览器（图片/PDF/文本与 Markdown/Word/Excel 与 CSV/PPT/压缩包/音视频/文件夹概览）
- [x] 实现待办（全局与项目内、优先级/截止日/提醒/文件关联、清单与日历视图）
- [x] 实现速记（快速录入、关联项目、全文搜索）
- [x] 实现资料库（分类、现行/替代状态流转、一键预览）
- [x] 验证前后端类型检查与打包通过

### 阶段 3：富文本知识库 + 无限画布 + 案头收发台（Desk）
- [x] 实现 TipTap 块级知识库（`/` 斜杠命令、表格、提示块、待办、图片与附件卡片、资料库引用、反向链接、导出 PDF）
- [x] 实现 React Flow 项目无限画布（便签/文件卡片、主题分组、连线、缩放、拖拽入画布）
- [x] 实现案头收发台（Win/Mac 微信/企微/QQ/下载目录探测与监控、规则过滤、一键归档到项目、Win 右键菜单）
- [x] 本机全量代码完成、`typecheck` / `build` / `cargo test` / Windows NSIS 安装包构建通过
- [ ] 推送至 GitHub 仓库并触发 GitHub Actions Win/Mac 双端云端构建

---

## 6. 已确认决策
- [x] macOS 构建目标芯片：仅 Apple Silicon M5（`aarch64-apple-darwin`）
- [x] GitHub 仓库可见性：**Public（公开）**
- [x] 阶段 0～3 本机开发与 Windows NSIS 安装包构建已完成（待推送 GitHub 触发双端 CI 与后期统一测试）
