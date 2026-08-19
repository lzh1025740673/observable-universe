# Observable Universe

本地优先的 Windows LaTeX / PDF 研究工作台：高清 PDF、SyncTeX 双向定位、版本恢复，以及必须由用户确认才能写入源码的 AI 协作流程。

> 当前为 `v0.1.0` 开源预览版，优先支持 Windows 10/11。欢迎提交问题、功能建议、代码和文档改进，也欢迎长期共同维护。

![Observable Universe 工作台](docs/images/workspace-overview.png)

## 主要能力

- **高清 PDF**：使用 TeX Live 提供的 Poppler/Cairo，以 2.5–3 倍物理像素渲染；“适合窗口”兼顾清晰度和阅读尺寸。
- **PDF → LaTeX 定位**：单击或框选 PDF 文字，通过 SyncTeX 跳到对应 `.tex` 文件和行号。
- **安全 AI 修改**：Codex、ChatGPT MCP 或第三方模型只能生成分析或候选；只有用户点击“确认替换”才会改源码。
- **增量上下文**：首次建立论文全局状态，后续仅同步发生变化的文件和结构，减少重复读取全文。
- **20 个工作区版本**：内容哈希去重、差异预览、单文件或完整工作区恢复；恢复本身会生成更高的新版本号。
- **稳定布局**：论文库、代码、PDF、AI 四个窗口均可隐藏或全屏；布局默认锁定，LaTeX 与 AI 文字均可缩放。
- **本地与可选云模型**：官方 `@openai/codex` CLI 使用 ChatGPT 登录；也可单独配置 OpenAI、DeepSeek、Kimi、GLM、Claude、Gemini 或兼容接口。

## 下载与第一次运行

1. 在 GitHub 项目的 **Releases** 页面下载 `Observable-Universe-Windows-Codex.zip`。
2. 校验发布页提供的 SHA-256，解压**整个目录**。
3. 安装 [TeX Live](https://tug.org/texlive/)；确认 `latexmk`、`pdftocairo` 和 `synctex` 位于 `PATH`。
4. 在文件资源管理器中双击 `Observable Universe.exe`。不要在 VS Code 文本编辑器中打开 EXE。
5. 点击“导入论文”，选择单个 `.tex`、项目文件夹、`.zip` 或 PDF。

完整图文教程、AI 登录、PDF 定位和常见问题见 [用户使用指南](docs/USER_GUIDE.md)。

## 最短 AI 协作流程

1. 在中间编辑器框选 LaTeX。
2. 在右侧选择处理类型、模型和思考程度，填写要求。
3. 点击“交给 Codex”。首次使用请先在“设置”中完成 ChatGPT 登录。
4. 结果进入“分析”或“候选”区域，不会直接修改论文。
5. 检查候选差异，必要时继续编辑，再点击“确认替换”。
6. 源文件版本递增，并按设置决定是否重新编译 PDF。

![候选修改只有确认后才写入](docs/images/candidate-review.png)

## PDF 清晰度与跳转保证

常驻预览只有一个高清模式，不需要在两个查看器之间切换。页面图像由 Poppler/Cairo 高分辨率生成，PDF.js 仅提供透明文字坐标层。查看器只渲染可见页和邻近页，减少长论文内存占用。

反向定位要求编译时产生 `.synctex.gz`。Observable Universe 的受控编译已启用 SyncTeX；只有 PDF、没有 LaTeX 源码，或外部 PDF 缺少匹配的 SyncTeX 文件时，无法精确跳转。

本实现参考 TeXstudio 的交互体验，但未复制、链接或改写 TeXstudio 的 GPL 源码。

## 版本安全

- 每次实际源码变化产生单调递增的 `WorkspaceRevision`。
- 任务、选区和候选绑定版本号、文件哈希与选区哈希。
- 工作区变化后旧候选自动失效，不能覆盖新版本。
- 恢复前必须查看确定性的文件差异；恢复当前文件或完整工作区均会先保存当前状态。
- 数据库采用串行、临时文件落盘和原子替换；取消编译会终止完整 LaTeX 子进程树。

![版本恢复前的差异预览](docs/images/version-restore-preview.png)

## 从源码开发

要求：Node.js 20+、pnpm、Windows 10/11，以及 TeX Live。Codex 二进制不提交到仓库，而是从官方 npm 包准备。

```powershell
pnpm install
pnpm prepare:codex
pnpm typecheck
pnpm test
pnpm dev
```

运行 Electron 端到端测试：

```powershell
pnpm build
pnpm test:e2e
```

创建 Windows 发行包：

```powershell
pnpm dist
```

`pnpm dist` 会先执行 `prepare:codex`，再构建应用。源码仓库不会包含 Codex 可执行文件、用户论文、API Key、数据库、构建产物或发布包。

## Codex 对项目的贡献

Observable Universe 在项目所有者的需求、测试反馈和发布决定下开发。OpenAI Codex 协助完成了架构拆分、Electron/React/TypeScript 实现、SyncTeX 与 Poppler/Cairo 集成、Codex App Server 接入、版本安全机制、自动化测试、打包和文档整理。

所有产品目标、关键交互取舍、验收标准和最终发布均由人类决定；AI 生成的代码经过本地测试和人工验收。本项目是社区项目，不是 OpenAI 官方产品，也不表示 OpenAI 对本项目的认可或担保。

## 一起维护

我们希望把它从功能原型持续打磨成长期稳定使用的研究工具。你可以：

- 用 GitHub Issue 报告可复现的问题；
- 提出 LaTeX、数学研究、PDF、无障碍或 AI 协作功能建议；
- 提交 Pull Request 改进代码、测试、文档和本地化；
- 参与版本规划、问题分类和长期共同维护。

开始前请阅读 [贡献指南](CONTRIBUTING.md) 和 [安全政策](SECURITY.md)。架构说明见 [ARCHITECTURE.md](docs/ARCHITECTURE.md)，可选的 ChatGPT MCP 连接见 [CHATGPT_MCP_SETUP.md](docs/CHATGPT_MCP_SETUP.md)。

## 当前限制

- 目前重点验证 Windows；macOS/Linux 打包配置尚未达到同等验收级别。
- LaTeX 编译、高分辨率预览和 SyncTeX 依赖本机 TeX Live 工具链。
- AI 的证明检查不是形式化证明，不能代替专家审阅。
- 仅恢复历史版本中的某个“选区”尚未实现；目前支持当前源文件或完整工作区恢复。

## License

[MIT](LICENSE)
