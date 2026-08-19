# 安全与隐私边界

## 默认边界

- MCP 监听地址固定为 `127.0.0.1`，不会监听所有网卡。
- ChatGPT 远程连接必须经过受支持的安全隧道/HTTPS 边界。
- 没有 API Key、Cookie、浏览器自动化、网页抓取、私有 ChatGPT token 或模型 SDK。
- Renderer 开启 sandbox、contextIsolation，关闭 Node integration；外部导航被阻止。
- 文件访问严格限制在当前论文 workspace，拒绝路径逃逸。
- LaTeX 使用 `latexmk -no-shell-escape`，设置 `openin_any=p`、`openout_any=p`，并带 60 秒超时。

## MCP 保护

- 工具调用必须携带任务 ID 和本次启动生成的短码。
- 每个任务只允许读取其论文、选区和版本对应的上下文。
- 每分钟最多 120 次 MCP 请求，请求体最大 2 MB。
- 只接受无 Origin、ChatGPT/OpenAI HTTPS Origin 或本机 Origin；其他 Origin 返回 403。
- 工具元数据正确声明 `readOnlyHint`、`destructiveHint=false`、`openWorldHint=false` 和幂等属性。
- 所有工具调用写入 `mcp_audit`，记录成功、拒绝或错误；不记录短码。
- 短码每次启动轮换。旧短码、旧任务或旧版本哈希均无法提交候选。

## 写入边界

`paperproof.submit_candidate_edit` 是候选写入，不是源文件写入。其返回值明确包含 `sourceModified: false` 与 `compileStarted: false`。真正源文件修改只能通过本地 IPC `confirmCandidate` 触发；该方法不暴露为 MCP 工具。

## 运维建议

- 不要自行把 `127.0.0.1` 端口改成公网监听。
- 不要把短码粘贴到无关对话或长期公开文档。
- 只连接自己信任的 ChatGPT workspace 和 MCP 隧道。
- 远程入口应使用 TLS、短生命周期认证和最小访问范围；隧道断开后应视为远程访问结束。
