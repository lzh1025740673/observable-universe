# MCP Studio 架构

## 数据流

```text
Monaco 选区
  → LatexSelection（文件、行列、选区哈希、文件哈希、WorkspaceRevision）
  → PendingTask（用户要求、模式、同一版本绑定）
  → ChatGPT MCP 只读工具读取任务与最新上下文
  → submit_candidate_edit 写 CandidateEdit + EditPatch
  → 右上候选区轮询到候选
  → 本地确认对话框
  → 快照 + 版本复核 + 三方合并
  → 源文件写入 + WorkspaceRevision +1
  → 可选受控 LaTeX 编译
```

## 进程边界

- Renderer：Monaco 编辑器、PDF 预览、任务暂存、候选编辑、最终确认；没有 Node 权限。
- Preload：仅暴露白名单 IPC 方法。
- Electron Main：路径校验、SQLite、快照、版本控制、编译、arXiv、MCP 服务。
- MCP Server：`127.0.0.1` 上的独立 Streamable HTTP 服务；为每个请求建立无状态 MCP transport。
- ChatGPT：唯一模型推理位置。桌面应用不嵌入聊天记录，也不请求模型 API。

## 任务状态机

```text
pending → reading → candidate_received → applied
                  ↘ analysis_received
pending/reading → stale
任意未完成状态 → cancelled
```

`submit_candidate_edit` 不能把任务设为 `applied`。只有本地用户点击“确认替换”并成功写入后才进入 `applied`。

## 连续修改

工作区是唯一事实来源。`workspace_state` 为每篇论文保存单调递增版本；`revision_changes` 记录 initial、manual_save、confirmed_candidate、external_change、restore、merge、import。所有 MCP 上下文在返回前复核任务版本，索引结果也携带同一版本。

第一次候选确认后版本递增，因此第一次任务失效。第二次必须从当前工作副本重新框选，新的选区/任务自然绑定最新版本。测试覆盖了两次连续确认均保留，以及旧任务在手动写入后拒绝提交。

## 候选与应用

候选包含：

- `workspaceRevision`
- `fileVersionHash`
- `baseSelectionContentHash`
- `clientRequestId`
- `patchId`

确认时再次校验任务和候选版本，创建应用前快照，按选区快照构造完整建议文本；源文件若意外变化则进入三方合并，冲突时不覆盖当前文件。
