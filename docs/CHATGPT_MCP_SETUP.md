# ChatGPT MCP 连接说明（可选高级功能）

Observable Universe 最简单的 AI 路径是使用内置官方 `@openai/codex` CLI，并通过 ChatGPT 账号登录。ChatGPT MCP 是另一条可选路径，适合账号或工作区已经支持自定义 MCP/App 的用户。

ChatGPT 的计划、管理员策略和 MCP 写入能力可能调整，请以当前 ChatGPT 设置页面和 OpenAI 官方文档为准。若账号只能调用只读工具，仍可读取任务，但不能调用 `paperproof.submit_candidate_edit` 把候选写回工作台。

## 为什么不能直接填 localhost

Observable Universe 的 MCP 服务仅绑定 `127.0.0.1`，这是安全边界。远程 ChatGPT 服务器不能直接访问你的 localhost。若使用 ChatGPT MCP，需要自行选择可信的安全隧道，把当前 MCP 端点映射为经过认证的 HTTPS 地址。

## 配置流程

1. 启动 Observable Universe，在“设置 → MCP 连接”确认本地服务运行。
2. 记录本地端点和本次启动的六位短码。
3. 使用可信安全隧道发布该端点，并启用访问认证。
4. 在 ChatGPT 当前支持的 App/MCP 管理页面添加 HTTPS endpoint 并扫描工具。
5. 确认能看到 `paperproof.get_pending_task`、`paperproof.get_current_workspace_state` 和提交工具。
6. 在 Observable Universe 框选 LaTeX、创建任务并复制固定触发语。
7. 在已启用该 App 的 ChatGPT 对话中发送触发语。
8. 候选出现后回到本地工作台检查，并由你点击“确认替换”。

## 安全校验

- 每次调用同时校验任务 ID、短码和版本。
- 短码在应用重启后轮换。
- 任务绑定工作区版本、文件哈希和选区哈希。
- MCP 提交候选不会写源文件，也不会启动编译。
- 工作区变化时返回 `STALE_WORKSPACE_REVISION`，防止旧结果覆盖新论文。

## 常见问题

找不到工具时，确认本地服务和隧道均在线，并在 ChatGPT 中重新扫描。组织账号还可能需要管理员允许自定义 App。

候选出现但 PDF 没变是预期行为：先检查候选，再点击“确认替换”；关闭自动编译时还需手动编译。

可以在“设置 → AI Provider”单独配置 API Provider，但这与 MCP 和 Codex 登录无关。Key 输入框只填写密钥，不填写网址或 `POST`。优先使用 Codex 登录时，不需要在应用内填写 OpenAI API Key。
