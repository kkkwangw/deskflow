<div align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="84" alt="Deskflow Logo" />
  <h1>Deskflow</h1>
  <p><strong>个人自用的离线本地项目与文件工作台 —— 零账号、零限制、双端原生。</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/Rust-React%2019-4F46E5?style=flat-square" alt="Rust + React 19" />
    <img src="https://img.shields.io/badge/SQLite-Local--First-0F766E?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite" />
    <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20M--Series-37352F?style=flat-square" alt="Windows | macOS M-Series" />
  </p>

  <p>
    <a href="#核心亮点">核心亮点</a> ·
    <a href="#功能一览">功能一览</a> ·
    <a href="#离线预览">离线预览</a> ·
    <a href="#下载安装">下载安装</a> ·
    <a href="#开发构建">开发构建</a>
  </p>
</div>

---

<h2 id="核心亮点">核心亮点</h2>

<table width="100%">
  <tr>
    <td width="50%" valign="top">
      <strong>🔒 100% 本地离线</strong><br />
      数据仅存本机 SQLite，无登录、无云端、无遥测
    </td>
    <td width="50%" valign="top">
      <strong>♾️ 零数量限制</strong><br />
      无限项目、子项目、文档、画布节点与资料库条目
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>🗂️ 原位管理文件</strong><br />
      直接绑定现有硬盘目录，软删除绝不误删磁盘文件
    </td>
    <td width="50%" valign="top">
      <strong>⚡ 轻量原生内核</strong><br />
      Rust + Tauri v2 驱动，Win 安装包 ~6 MB，暖色浅/深双主题
    </td>
  </tr>
</table>

<h2 id="功能一览">功能一览</h2>

| 模块 | 定位 | 核心能力 |
| :--- | :--- | :--- |
| 📁 **项目工作台** | 文件中枢 | 多目录绑定、实时监听、跨项目搜索、文件夹模板、版本组定稿、ZIP 交付打包 |
| 🎨 **项目画布** | 自由白板 | React Flow 便签卡片、文件卡片一键预览、可缩放主题分组、可编辑连线 |
| 📥 **案头收发台** | 文件收件箱 | 自动探测微信 / 企微 / QQ / 下载目录、按格式筛选、一键归档、Win 右键直达 |
| 📖 **知识库** | 块级文档 | TipTap `/` 斜杠命令、表格、待办块、附件与资料引用、反向链接、导出 MD / PDF |
| ⚡ **速记** | 灵感便签 | 置顶、标签筛选、Markdown 预览、一键转为知识库文档 |
| 📚 **资料库** | 跨项目沉淀 | `现行 / 已替代 / 已归档` 状态流转、替代跳转与反向引用追踪 |
| ✅ **待办** | 任务与提醒 | 全局/项目内双入口、逾期分组、月历视图、关联本地文件、定时提醒 |
| ⚙️ **数据与设置** | 数据主权 | 自由切换数据目录、SQLite 一键备份恢复、5 分类回收站、`Ctrl/Cmd+K` 全局检索 |

<h2 id="离线预览">9 类内置离线预览</h2>

右侧抽屉点击即看，支持拖拽调宽与全屏切换：

| 类型 | 格式 | 预览亮点 |
| :--- | :--- | :--- |
| **图片** | `jpg / png / gif / webp / svg / heic` | 缩放、旋转、**框选截图复制 / 另存 PNG** |
| **PDF** | `pdf` | 内置 **169 个 CMap**、目录大纲、全文搜索、提取本页文本 |
| **文本 / 代码** | `md / txt / json / yaml / rs / ts` 等 | Markdown 安全渲染 + 行号源码双视图 |
| **Word** | `docx / dotx / docm` | `docx-preview` 纯前端离线排版与缩放 |
| **Excel / CSV** | `xlsx / xls / xlsm / xlsb / csv` | 多 Sheet 切换、表内搜索、200 行分页 |
| **PPT** | `pptx` | 离线解析幻灯片文字、表格与图片 |
| **压缩包** | `zip / rar / 7z / tar / tar.gz / gz` | Rust 纯离线免解压浏览目录树与搜索 |
| **音视频** | `mp4 / mov / webm / mp3 / wav / flac` | 原生播放器直读本地文件 |
| **文件夹** | 文件夹本身 | 文件统计、近 14 天改动、关联版本组与交付记录 |

## 极简工作流

```mermaid
flowchart LR
    A["微信 / QQ / 下载"] --> B["案头自动收件"]
    B --> C["项目目录 & 版本定稿"]
    C --> D["画布 / 知识库 / 交付打包"]
```

<h2 id="下载安装">下载安装</h2>

前往仓库 **Releases** 或 **Actions** 产物页下载：

- **Windows (x64)**：运行 `Deskflow_x.y.z_x64-setup.exe`（NSIS，支持中文 / English）或 `.msi`
- **macOS (Apple Silicon / M 系列)**：拖入「应用程序」后，首次启动前在终端执行一次：
  ```bash
  xattr -cr /Applications/Deskflow.app
  ```

---

<details>
<summary><strong>⌨️ 快捷键速查</strong></summary>

<br />

| 快捷键 | 作用 |
| :--- | :--- |
| `Ctrl / Cmd + K` | 打开 / 关闭全局命令面板 |
| `Ctrl / Cmd + Shift + Space` | 全局唤起或隐藏主窗口 |
| `/` | 知识库编辑器内打开斜杠菜单 |
| `Ctrl / Cmd + Enter` | 速记输入框快速保存 |
| `Delete / Backspace` | 画布中删除选中节点或连线 |

</details>

<details>
<summary><strong>🛠️ 技术栈与目录结构</strong></summary>

<br />

- **内核与存储**：Rust + Tauri v2 + SQLite（`sqlx` WAL 模式）
- **前端界面**：React 19 + TypeScript 5 + Vite 6 + Tailwind CSS v4 + Zustand
- **核心引擎**：`@tiptap/react` v3、`@xyflow/react` v13、`pdfjs-dist` v6、`docx-preview`、`xlsx`、`jszip`、`sevenz-rust`

```text
deskflow/
├── PLAN.md                        # 架构规划与验收清单
├── .github/workflows/release.yml  # Win + macOS (arm64) 双端构建
├── public/pdfjs/cmaps/            # 169 个离线 PDF.js CMap
├── src/                           # React 前端（components / features / pages / stores）
└── src-tauri/                     # Rust 后端（db / commands / fs_ops / watcher / platform）
```

</details>

<details id="开发构建">
<summary><strong>💻 本地开发与双端自动构建</strong></summary>

<br />

**环境要求**：Node.js `20+`（CI 使用 `22`）、Rust `stable`（Win 需 MSVC，Mac 需 Xcode CLT）

```bash
npm install                               # 安装依赖
npm run tauri dev                         # 开发调试
npm run typecheck && npm run build        # 类型检查与前端构建
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build -- --bundles nsis     # 构建 Windows NSIS 安装包
```

**GitHub Actions**：支持网页手动 `Run workflow` 或推送 `v*` 标签自动生成 Draft Release（`windows-latest` + `macos-latest / aarch64-apple-darwin`）。

</details>

---

<p align="center">
  <sub>独立编写（Clean-room）· 所有数据与文件仅保存在本机 · 零账号、零上传、零遥测</sub>
</p>
