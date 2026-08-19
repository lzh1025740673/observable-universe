# Security Policy

## 报告安全问题

请不要在公开 Issue 中披露可利用的漏洞、API Key、Codex 登录材料或用户论文。请通过 GitHub Security Advisory 私密报告；如果仓库尚未启用该入口，请只向维护者提供最小必要信息。

## 数据边界

- 用户论文、数据库、版本快照和编译缓存默认保存在本机。
- Codex 登录由官方 CLI 管理，页面不读取登录令牌。
- Provider Key 由 Electron 主进程加密保存，渲染进程只看到是否已配置。
- MCP 默认仅绑定 `127.0.0.1`；暴露到网络前必须增加可信认证和传输加密。

完整威胁边界见 [docs/SECURITY.md](docs/SECURITY.md)。
