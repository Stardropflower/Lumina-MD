---
title: Lumina MD — 优雅的本地 Markdown 与 LaTeX 阅读器
author: Lumina Typography Engine
date: 2026-12-20
tags: [Markdown, LaTeX, KaTeX, 排版示例]
---

# Lumina MD 阅读体验指南

欢迎使用 **Lumina MD**。这是一个专为本地 `.md` 文档打造的离线阅读器，内置高性能 **KaTeX** 数学引擎、代码语法高亮、Mermaid 图表渲染与精心调校的中英文混排样式。

> [!TIP]
> **实用技巧**：
> - **双击任意数学公式**，即可一键复制其原始 LaTeX 源码。
> - 按 `Ctrl + E` 可在「纯净阅读」与「分栏编辑」之间切换，`Ctrl + S` 直接保存。
> - 直接将电脑里的 `.md` 文件**拖入窗口**，或点击左上角按钮打开本地文件与文件夹。
> - 在外部编辑器修改当前文件后，页面会**自动热刷新**并保持当前阅读位置。

---

## 一、数学公式渲染测试（LaTeX）

### 1. 行内公式与中英文混排

在量子力学中，粒子的状态由波函数 $\psi(\mathbf{r}, t)$ 描述，其概率密度满足归一化条件 $\int_{\mathbb{R}^3} |\psi(\mathbf{r}, t)|^2 \, \mathrm{d}^3\mathbf{r} = 1$。同时支持标准的 `\( ... \)` 写法，例如欧拉恒等式 \( e^{i\pi} + 1 = 0 \)。

普通文本中的货币符号（如单价 $99 或区间 $50 - $120）不会被误识别为数学公式；如需显式输出美元符号，也可使用转义 `\$`。

### 2. 经典物理与分析方程（块级公式）

麦克斯韦方程组（微分形式）：

$$
\begin{aligned}
\nabla \cdot \mathbf{E} &= \frac{\rho}{\varepsilon_0} \\
\nabla \cdot \mathbf{B} &= 0 \\
\nabla \times \mathbf{E} &= -\frac{\partial \mathbf{B}}{\partial t} \\
\nabla \times \mathbf{B} &= \mu_0 \left( \mathbf{J} + \varepsilon_0 \frac{\partial \mathbf{E}}{\partial t} \right)
\end{aligned}
$$

含时薛定谔方程与高斯积分：

\begin{equation}
i\hbar \frac{\partial}{\partial t}\Psi(\mathbf{r}, t) = \left[ -\frac{\hbar^2}{2m}\nabla^2 + V(\mathbf{r}, t) \right]\Psi(\mathbf{r}, t)
\end{equation}

\begin{equation}
\int_{-\infty}^{+\infty} e^{-\alpha x^2}\,\mathrm{d}x = \sqrt{\frac{\pi}{\alpha}}, \qquad (\operatorname{Re}\alpha > 0)
\end{equation}

### 3. 矩阵、分段函数与多行推导

奇异值分解（SVD）与分段激活函数：

\begin{equation}
\mathbf{A} = \mathbf{U}\boldsymbol{\Sigma}\mathbf{V}^\top =
\begin{pmatrix}
u_{11} & \cdots & u_{1m} \\
\vdots & \ddots & \vdots \\
u_{m1} & \cdots & u_{mm}
\end{pmatrix}
\begin{pmatrix}
\sigma_1 & & 0 \\
& \ddots & \\
0 & & \sigma_r
\end{pmatrix}
\mathbf{V}^\top
\end{equation}

$$
\operatorname{GELU}(x) = x \cdot \Phi(x) = \frac{x}{2}\left[1 + \operatorname{erf}\!\left(\frac{x}{\sqrt{2}}\right)\right], \qquad
\operatorname{ReLU}(x) =
\begin{cases}
x, & x > 0 \\
0, & x \le 0
\end{cases}
$$

### 4. 化学方程式（mhchem 扩展）

支持化学式与反应方程式渲染：$\ce{2H2 + O2 ->[\text{点燃}] 2H2O}$ 与平衡反应 $\ce{CO2 + H2O <=> H2CO3 <=> H+ + HCO3-}$。

---

## 二、表格与三线表排版

点击右上角「排版设置」可在**现代网格表**与**学术三线表（Booktabs）**风格之间自由切换：

| 算法 / 模型 | 时间复杂度 | 空间复杂度 | 收敛阶 | 典型应用场景 |
| :--- | :---: | :---: | :---: | :--- |
| 快速排序 (Quicksort) | $\mathcal{O}(n \log n)$ | $\mathcal{O}(\log n)$ | — | 通用内存排序 |
| 牛顿迭代法 | $\mathcal{O}(k \cdot C_f)$ | $\mathcal{O}(1)$ | 二次收敛 | 非线性方程求根 |
| 快速傅里叶变换 (FFT) | $\mathcal{O}(n \log n)$ | $\mathcal{O}(n)$ | — | 信号处理与卷积加速 |
| Transformer 注意力 | $\mathcal{O}(L^2 d)$ | $\mathcal{O}(L^2)$ | — | 序列建模与大语言模型 |

---

## 三、代码块与语法高亮

```python
import numpy as np

def scaled_dot_product_attention(Q: np.ndarray, K: np.ndarray, V: np.ndarray) -> np.ndarray:
    """Compute Attention(Q, K, V) = softmax(QK^T / sqrt(d_k)) V."""
    d_k = Q.shape[-1]
    scores = (Q @ K.swapaxes(-2, -1)) / np.sqrt(d_k)
    scores -= np.max(scores, axis=-1, keepdims=True)  # numerical stability
    weights = np.exp(scores) / np.sum(np.exp(scores), axis=-1, keepdims=True)
    return weights @ V
```

---

## 四、信息提示框与任务列表

> [!NOTE]
> 所有渲染引擎（KaTeX、Highlight.js、Mermaid）均已本地离线打包，无需联网即可瞬间渲染复杂公式与文档。

> [!IMPORTANT]
> 按 `Ctrl + P` 可直接调用浏览器打印 / 另存为 PDF，内置的打印样式会自动隐藏侧边栏与工具栏，并防止公式在分页处被截断。

- [x] 行内 `$...$`、`\(...\)` 与块级 `$$...$$`、`\[...\]` 公式
- [x] 裸环境 `\begin{equation}`、`\begin{align}` 与 `\ce{...}` 化学式
- [x] 多主题切换（暖纸 / 素白 / 墨夜 / 学术论文）
- [x] 本地相对路径图片加载、点击放大与自动热更新
- [x] 目录大纲滚动同步与双栏即时编辑

---

## 五、流程图渲染（Mermaid）

```mermaid
flowchart LR
    A[本地 .md 文档] --> B[数学块保护预处理]
    B --> C[Markdown-it 解析]
    C --> D[KaTeX 离线公式渲染]
    C --> E[代码高亮 & Mermaid 图表]
    D --> F[精排阅读视图 / PDF 导出]
    E --> F
```

---

## 六、脚注示例

好的排版应当如同一只透明的水晶酒杯，让读者专注于文字与思想本身[^1]，而非工具的粗糙与割裂[^2]。

[^1]: 源自英国排版大师 Beatrice Warde 的经典演讲《The Crystal Goblet》（水晶酒杯，1930）。
[^2]: 点击脚注编号可在正文与注释之间平滑跳转。
