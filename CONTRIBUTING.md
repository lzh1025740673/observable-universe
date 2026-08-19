# 为 Observable Universe 做贡献

感谢你愿意帮助改进这个面向 LaTeX 与数学研究的本地工具。功能建议、错误报告、测试、文档、翻译和代码都很有价值；持续参与者也欢迎加入共同维护。

## 提交 Issue

请先搜索是否已有相同问题。错误报告应包含：

- Observable Universe 版本与 Windows 版本；
- TeX Live 版本；
- 最小复现步骤、期望结果和实际结果；
- 已脱敏的编译日志或截图。

不要提交 API Key、Codex 登录文件、个人数据库、未公开论文或包含隐私的路径。功能建议请说明真实使用场景。

## 本地开发

```powershell
pnpm install
pnpm prepare:codex
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

要求 Node.js 20+、pnpm 和 TeX Live。`prepare:codex` 从官方 npm 包复制当前平台的 Codex 运行文件到本地构建目录；这些二进制不会提交到 Git。

## 不可破坏的安全边界

Pull Request 必须保持：

- AI/MCP 只能提交分析或候选，不能直接写论文；
- 只有本地用户确认动作可以应用候选；
- 任务和候选绑定工作区版本及哈希，过期内容不能应用；
- Provider Key 与 Codex 登录令牌不能暴露给渲染进程、日志或仓库；
- PDF 点击/框选定位必须继续使用匹配的 SyncTeX 数据；
- 版本恢复必须先预览，并产生可追踪的新修订。

## Pull Request 检查表

- 变更范围清晰并说明原因；
- 新行为有单元测试或 Electron E2E 测试；
- `pnpm typecheck` 与 `pnpm test` 通过；
- 涉及 PDF 时验证高清倍率和 SyncTeX 点击/选择跳转；
- 涉及候选时验证“确认前源文件不变”；
- UI 变更附截图，文档同步更新；
- 未加入构建产物、用户数据、密钥或大体积二进制。

## 维护协作

欢迎持续参与 Issue 分类、发布验证、Windows/TeX Live 兼容、数学工作流设计或文档维护。可以在功能 Issue 中说明希望负责的方向；维护权限会基于持续、可靠且尊重社区的贡献逐步授予。
