# Lumina MD

一款专为本地 `.md` 文档打造的离线 **Markdown & LaTeX** 桌面阅读器，内置离线 **KaTeX**（含 `mhchem` 化学式）、**Highlight.js** 代码高亮、**Mermaid** 流程图渲染与多套精调中英文排版主题。

## 安装与启动

环境要求：[Node.js](https://nodejs.org/) 18+（Windows 下推荐搭配 Edge / Chrome 自动以独立桌面窗口打开）。

```bash
git clone https://github.com/Stardropflower/Lumina-MD.git
cd Lumina-MD
npm install
```

### 使用方式

1. **直接启动阅读器（独立桌面窗口，无控制台黑框）**：
   双击 `Lumina-MD.vbs` 或 `open-md.bat`，也可运行 `node server.js --open`。
2. **拖入或打开本地文件**：
   - 将任意 `.md` 文件拖到 `Lumina-MD.vbs` 上，或直接拖入已打开的阅读器窗口；
   - 点击左上角 **「打开文件」/「文件夹」**（`Ctrl + O`）使用系统原生对话框打开（支持相对路径本地图片与实时自动刷新）。
3. **注册 Windows 右键菜单与默认打开方式（可选，无需管理员权限）**：
   - 双击 `注册右键菜单.bat` 即可把 Lumina MD 注册为 `.md` / `.markdown` 的默认阅读器，并添加到「打开方式」与右键菜单；
   - 随时可双击 `卸载右键菜单.bat` 一键移除。

## 核心特性

- **离线完整 LaTeX 数学公式渲染（KaTeX + mhchem）**：
  - 数学块在 Markdown 解析前独立保护，避免下划线、星号、反斜杠被误解析
  - 支持行内公式 `$...$`、`\(...\)`（自动避开 `$99` 等货币金额误识别）
  - 支持块级公式 `$$...$$`、`\[...\]`、```` ```math ```` 代码块
  - 支持 `\begin{equation}`、`\begin{align}`、`\begin{gather}`、`\begin{cases}`、矩阵等裸环境（支持公式自动连续编号）与化学式 `\ce{H2O}`
  - **双击任意公式**即可一键复制原始 LaTeX 源码
- **精致中英文排版与主题系统**：
  - 4 套主题：**暖纸（Paper）**、**素白（Light）**、**墨夜（Dark）**、**学术（Academic）**
  - 右上角 `Aa` 面板可调字体搭配（混排 / 现代无衬线 / 典雅衬线）、字号、行距、正文宽度，以及 **学术三线表（Booktabs）/ 网格表** 切换
  - 修复 CommonMark 在中文全角括号旁 `**加粗**` 失效的问题
  - 支持 YAML Frontmatter 题头卡、代码语法高亮与一键复制、Mermaid 流程图、GitHub 提示框（`[!NOTE]` / `[!TIP]` / `[!IMPORTANT]` / `[!WARNING]` / `[!CAUTION]`）、任务列表、脚注双向跳转与图片点击放大
- **高效阅读与轻量编辑**：
  - 左侧折叠栏（`Ctrl + B`）：滚动同步目录大纲 / 当前目录文件树（支持搜索筛选）/ 最近阅读记录
  - 实时监听文件变动（SSE）：外部编辑器保存后自动热刷新并保持当前阅读位置
  - `Ctrl + E` 切换分栏实时编辑模式，`Ctrl + S` 直接保存回磁盘
  - `Ctrl + P` 打印或导出精排版 PDF（自动隐藏侧边栏与工具栏，防止公式与代码块跨页断裂）
