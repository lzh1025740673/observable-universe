import { randomUUID } from 'node:crypto'
import { createTwoFilesPatch } from 'diff'
import { z } from 'zod'
import type {
  AnalysisResult, ApplyPatchResult, CandidateEdit, McpConnectionStatus, McpTaskSnapshot,
  PendingTask, SourceSelection, TaskMode
} from '../../shared/contracts'
import { ContextEngine } from './context'
import { LatexCompiler } from './compiler'
import { PatchApplier } from './merge'
import { PaperStore } from './storage'

export const MCP_TOOLS = [
  'paperproof.get_pending_task',
  'paperproof.get_current_workspace_state',
  'paperproof.get_changes_since_revision',
  'paperproof.get_selection_context',
  'paperproof.get_structural_context',
  'paperproof.find_symbol_definitions',
  'paperproof.find_related_results',
  'paperproof.get_compile_errors',
  'paperproof.preview_current_diff',
  'paperproof.submit_candidate_edit',
  'paperproof.submit_analysis_result'
] as const
export type McpToolName = typeof MCP_TOOLS[number]

const scoped = { taskId: z.string().uuid(), shortCode: z.string().min(4).max(32) }
export const MCP_TOOL_SCHEMAS: Record<McpToolName, z.ZodObject<any>> = {
  'paperproof.get_pending_task': z.object(scoped),
  'paperproof.get_current_workspace_state': z.object(scoped),
  'paperproof.get_changes_since_revision': z.object({ ...scoped, sinceRevision: z.number().int().nonnegative() }),
  'paperproof.get_selection_context': z.object(scoped),
  'paperproof.get_structural_context': z.object(scoped),
  'paperproof.find_symbol_definitions': z.object({ ...scoped, symbol: z.string().min(1).max(200) }),
  'paperproof.find_related_results': z.object({ ...scoped, query: z.string().min(1).max(500) }),
  'paperproof.get_compile_errors': z.object(scoped),
  'paperproof.preview_current_diff': z.object(scoped),
  'paperproof.submit_candidate_edit': z.object({
    ...scoped,
    clientRequestId: z.string().min(1).max(200),
    replacementText: z.string().max(2_000_000),
    summary: z.string().max(2_000).default(''),
    workspaceRevision: z.number().int().nonnegative(),
    fileVersionHash: z.string().min(16),
    baseSelectionContentHash: z.string().min(16)
  }),
  'paperproof.submit_analysis_result': z.object({
    ...scoped,
    summary: z.string().min(1).max(5_000), details: z.string().max(100_000).default(''),
    severity: z.enum(['info', 'warning', 'error']).default('info'),
    workspaceRevision: z.number().int().nonnegative()
  })
}

export class McpWorkflowError extends Error {
  constructor(readonly code: string, message: string) { super(`${code}: ${message}`); this.name = 'McpWorkflowError' }
}

export class McpWorkflowService {
  constructor(
    private readonly store: PaperStore,
    private readonly context: ContextEngine,
    private readonly compiler: LatexCompiler,
    private readonly patchApplier: PatchApplier,
    private readonly getShortCode: () => string,
    private readonly getConnectionStatus: () => McpConnectionStatus
  ) {}

  async createTask(input: { selectionId: string; instruction: string; mode: TaskMode }): Promise<{ snapshot: McpTaskSnapshot; fixedPrompt: string }> {
    const selection = await this.store.getSelection(input.selectionId)
    this.assertSelectionCurrent(selection)
    const instruction = input.instruction.trim()
    if (!instruction) throw new McpWorkflowError('INVALID_INSTRUCTION', '修改要求不能为空')
    const previous = this.store.getLatestPendingTask(selection.paperId)
    if (previous && ['pending', 'reading'].includes(previous.status)) await this.store.updatePendingTask(previous.id, 'cancelled', { staleReason: 'Replaced by a newer task' })
    const task = await this.store.createPendingTask({
      paperId: selection.paperId, selectionId: selection.id, instruction, mode: input.mode,
      workspaceRevision: selection.workspaceRevision, fileVersionHash: selection.paperVersionId,
      baseSelectionContentHash: selection.contentHash
    })
    await this.store.addMcpAudit('paperproof.create_pending_task', task.id, 'success', `Created at workspace revision ${task.workspaceRevision}`)
    return { snapshot: await this.snapshot(task.id), fixedPrompt: this.buildFixedPrompt(task.id) }
  }

  async snapshot(taskId: string): Promise<McpTaskSnapshot> {
    const task = this.store.getPendingTask(taskId); const selection = await this.store.getSelection(task.selectionId)
    return { task, selection, candidate: this.store.getCandidateForTask(taskId), analysis: this.store.getAnalysisForTask(taskId), audit: this.store.listMcpAudit(taskId) }
  }
  async latest(paperId: string): Promise<McpTaskSnapshot | undefined> { const task = this.store.getLatestPendingTask(paperId); return task ? this.snapshot(task.id) : undefined }
  async cancel(taskId: string): Promise<McpTaskSnapshot> { const task = this.store.getPendingTask(taskId); if (!['applied', 'cancelled'].includes(task.status)) await this.store.updatePendingTask(taskId, 'cancelled'); await this.store.addMcpAudit('paperproof.cancel_task', taskId, 'success', 'Cancelled locally'); return this.snapshot(taskId) }
  buildFixedPrompt(taskId: string): string {
    return `Observable Universe 中有一个待处理任务 ${taskId}。请使用内置 PaperProof MCP 兼容接口，短码 ${this.getShortCode()}。先调用 paperproof.get_pending_task 和 paperproof.get_current_workspace_state，再按需读取选区、结构、符号定义、相关结果与编译错误。请严格基于任务绑定的最新版本工作；若任务已过期请停止。修改类任务完成后调用 paperproof.submit_candidate_edit，只提交候选 LaTeX，不要假设源文件已经被修改。分析类任务调用 paperproof.submit_analysis_result。`
  }
  connectionStatus(): McpConnectionStatus { return this.getConnectionStatus() }

  async submitLocalResult(taskId: string, kind: 'analysis' | 'candidate', content: string): Promise<McpTaskSnapshot> {
    const task = this.assertTaskCurrent(taskId)
    if (!content.trim()) throw new McpWorkflowError('EMPTY_RESULT', 'Imported result cannot be empty')
    if (kind === 'candidate') {
      await this.submitCandidate(task, {
        clientRequestId: `local-${randomUUID()}`, replacementText: content, summary: 'Imported from the manual AI bridge',
        workspaceRevision: task.workspaceRevision, fileVersionHash: task.fileVersionHash, baseSelectionContentHash: task.baseSelectionContentHash
      })
    } else {
      await this.submitAnalysis(task, { summary: content.split(/\r?\n/)[0]?.slice(0, 500) || 'Imported analysis', details: content, severity: 'info', workspaceRevision: task.workspaceRevision })
    }
    await this.store.addMcpAudit('paperproof.import_manual_result', task.id, 'success', `Imported ${kind}; source unchanged`)
    return this.snapshot(task.id)
  }

  async rejectCandidate(candidateId: string): Promise<McpTaskSnapshot> {
    const candidate = this.store.getCandidate(candidateId)
    if (candidate.status === 'pending') { await this.store.updateCandidate(candidateId, 'rejected'); await this.store.updatePatch(candidate.patchId, 'rejected'); await this.store.updatePendingTask(candidate.taskId, 'cancelled') }
    await this.store.addMcpAudit('paperproof.reject_candidate', candidate.taskId, 'success', 'Candidate rejected locally; source unchanged')
    return this.snapshot(candidate.taskId)
  }

  async confirmCandidate(candidateId: string, replacementText: string): Promise<ApplyPatchResult> {
    const candidate = this.store.getCandidate(candidateId); const task = this.assertTaskCurrent(candidate.taskId)
    if (candidate.status !== 'pending') throw new McpWorkflowError('CANDIDATE_NOT_PENDING', '候选修改已处理')
    this.assertCandidateVersion(candidate, task)
    const result = await this.patchApplier.apply(candidate.patchId, replacementText, replacementText !== candidate.replacementText, 'confirmed_candidate', task.id)
    if (result.conflicts.length) { await this.store.addMcpAudit('paperproof.confirm_candidate', task.id, 'rejected', 'Three-way merge conflict; source unchanged'); return result }
    await this.store.updateCandidate(candidate.id, 'applied', replacementText)
    await this.store.updatePendingTask(task.id, 'applied')
    result.workspace = this.store.getWorkspaceState(task.paperId)
    if (this.store.getSettings().autoCompile) result.compile = await this.compiler.compile(task.paperId)
    await this.store.addMcpAudit('paperproof.confirm_candidate', task.id, 'success', `Applied locally at revision ${result.workspace.workspaceRevision}`)
    return result
  }

  async invokeTool(name: McpToolName, raw: unknown): Promise<unknown> {
    const schema = MCP_TOOL_SCHEMAS[name]
    if (!schema) throw new McpWorkflowError('UNKNOWN_TOOL', `未知工具 ${name}`)
    const input = schema.parse(raw) as Record<string, unknown> & { taskId: string; shortCode: string }
    let taskId: string | undefined = input.taskId
    try {
      this.assertShortCode(input.shortCode)
      const result = await this.dispatch(name, input)
      await this.store.addMcpAudit(name, taskId, 'success', 'Tool completed')
      return result
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await this.store.addMcpAudit(name, taskId, error instanceof McpWorkflowError ? 'rejected' : 'error', message).catch(() => undefined)
      throw error
    }
  }

  private async dispatch(name: McpToolName, input: Record<string, unknown> & { taskId: string }): Promise<unknown> {
    if (name === 'paperproof.get_pending_task') {
      const task = this.assertTaskCurrent(input.taskId)
      if (task.status === 'pending') await this.store.updatePendingTask(task.id, 'reading')
      const snapshot = await this.snapshot(task.id)
      return { ...snapshot, currentWorkspace: this.store.getWorkspaceState(task.paperId) }
    }
    const task = this.assertTaskCurrent(input.taskId)
    if (name === 'paperproof.get_current_workspace_state') return this.store.getWorkspaceState(task.paperId)
    if (name === 'paperproof.get_changes_since_revision') return { current: this.store.getWorkspaceState(task.paperId), changes: this.store.listChangesSince(task.paperId, Number(input.sinceRevision)) }
    if (name === 'paperproof.get_selection_context') return { workspaceRevision: task.workspaceRevision, chunks: await this.context.build(task.selectionId) }
    if (name === 'paperproof.get_structural_context') {
      const chunks = await this.context.build(task.selectionId)
      return { workspaceRevision: task.workspaceRevision, chunks: chunks.filter((chunk) => chunk.environmentType || chunk.sectionTitle || chunk.label) }
    }
    if (name === 'paperproof.find_symbol_definitions') return this.findInWorkspace(task, String(input.symbol), 'symbol')
    if (name === 'paperproof.find_related_results') return this.findInWorkspace(task, String(input.query), 'result')
    if (name === 'paperproof.get_compile_errors') return this.compiler.getLastResult(task.paperId) ?? { paperId: task.paperId, status: 'unavailable', errors: [], log: 'No compile has run in this app session.' }
    if (name === 'paperproof.preview_current_diff') {
      const candidate = this.store.getCandidateForTask(task.id)
      return candidate ? { candidate, diff: createTwoFilesPatch(`a/${candidate.sourceFile}`, `b/${candidate.sourceFile}`, (await this.store.getSelection(task.selectionId)).selectedText, candidate.replacementText) } : { candidate: null, diff: '' }
    }
    if (name === 'paperproof.submit_candidate_edit') return this.submitCandidate(task, input)
    if (name === 'paperproof.submit_analysis_result') return this.submitAnalysis(task, input)
    throw new McpWorkflowError('UNKNOWN_TOOL', name)
  }

  private async submitCandidate(task: PendingTask, input: Record<string, unknown>): Promise<{ candidate: CandidateEdit; sourceModified: false; compileStarted: false }> {
    const existing = this.store.getCandidateForTask(task.id); if (existing) return { candidate: existing, sourceModified: false, compileStarted: false }
    this.assertSubmittedVersion(task, input)
    const selection = await this.store.getSelection(task.selectionId); this.assertSelectionCurrent(selection)
    const replacementText = String(input.replacementText); const createdAt = new Date().toISOString(); const patchId = randomUUID()
    await this.store.createPatch({ id: patchId, paperId: task.paperId, sourceFile: selection.sourceFile, selectionId: selection.id, baseHash: selection.paperVersionId, beforeText: selection.selectedText, afterText: replacementText, unifiedDiff: createTwoFilesPatch(`a/${selection.sourceFile}`, `b/${selection.sourceFile}`, selection.selectedText, replacementText), userInstruction: task.instruction, model: 'chatgpt-mcp', createdAt, status: 'proposed' })
    const candidate = await this.store.createCandidate({ id: randomUUID(), clientRequestId: String(input.clientRequestId), taskId: task.id, paperId: task.paperId, selectionId: selection.id, sourceFile: selection.sourceFile, replacementText, summary: String(input.summary ?? ''), workspaceRevision: task.workspaceRevision, fileVersionHash: task.fileVersionHash, baseSelectionContentHash: task.baseSelectionContentHash, patchId, status: 'pending', createdAt, updatedAt: createdAt })
    await this.store.updatePendingTask(task.id, 'candidate_received', { candidateId: candidate.id })
    return { candidate, sourceModified: false, compileStarted: false }
  }

  private async submitAnalysis(task: PendingTask, input: Record<string, unknown>): Promise<{ analysis: AnalysisResult; sourceModified: false }> {
    if (Number(input.workspaceRevision) !== task.workspaceRevision) throw new McpWorkflowError('STALE_WORKSPACE_REVISION', '分析结果绑定的版本不是当前任务版本')
    const analysis = await this.store.createAnalysis({ taskId: task.id, summary: String(input.summary), details: String(input.details ?? ''), severity: input.severity as AnalysisResult['severity'], workspaceRevision: task.workspaceRevision })
    await this.store.updatePendingTask(task.id, 'analysis_received', { analysisId: analysis.id })
    return { analysis, sourceModified: false }
  }

  private async findInWorkspace(task: PendingTask, needle: string, kind: 'symbol' | 'result'): Promise<unknown> {
    const paper = this.store.getPaper(task.paperId); if (!paper.mainFile) return { workspaceRevision: task.workspaceRevision, matches: [] }
    const file = await this.store.readFile(paper.id, paper.mainFile); if (file.workspaceRevision !== task.workspaceRevision) throw new McpWorkflowError('STALE_WORKSPACE_REVISION', '索引读取期间工作区已变化')
    const terms = needle.toLowerCase().split(/\s+/).filter(Boolean); const lines = file.content.split(/\r?\n/); const matches: Array<{ sourceFile: string; startLine: number; endLine: number; content: string }> = []
    for (let i = 0; i < lines.length && matches.length < 20; i++) {
      const line = lines[i] ?? ''; const lower = line.toLowerCase()
      const structural = kind === 'symbol' ? /\\(?:newcommand|renewcommand|def|DeclareMathOperator)|\\begin\{definition\}/.test(line) : /\\begin\{(?:theorem|lemma|proposition|corollary)\}|\\label\{/.test(line)
      if (structural && terms.some((term) => lower.includes(term))) matches.push({ sourceFile: paper.mainFile, startLine: Math.max(1, i), endLine: Math.min(lines.length, i + 3), content: lines.slice(Math.max(0, i - 1), i + 3).join('\n') })
    }
    return { workspaceRevision: task.workspaceRevision, query: needle, matches }
  }

  private assertShortCode(value: string): void { if (value.toUpperCase() !== this.getShortCode().toUpperCase()) throw new McpWorkflowError('INVALID_SESSION_CODE', 'MCP 会话短码无效') }
  private assertTaskCurrent(taskId: string): PendingTask {
    const task = this.store.getPendingTask(taskId)
    if (!task.isTaskCurrent || task.status === 'stale') throw new McpWorkflowError('STALE_WORKSPACE_REVISION', `任务版本 ${task.workspaceRevision} 已不是当前工作区版本`)
    if (task.status === 'cancelled') throw new McpWorkflowError('TASK_CANCELLED', '任务已取消')
    if (task.status === 'applied') throw new McpWorkflowError('TASK_ALREADY_APPLIED', '任务已完成')
    return task
  }
  private assertSelectionCurrent(selection: SourceSelection): void { if (selection.stale) throw new McpWorkflowError('STALE_SELECTION', '选区绑定的源文件或工作区版本已变化，请重新框选') }
  private assertSubmittedVersion(task: PendingTask, input: Record<string, unknown>): void {
    if (Number(input.workspaceRevision) !== task.workspaceRevision || String(input.fileVersionHash) !== task.fileVersionHash || String(input.baseSelectionContentHash) !== task.baseSelectionContentHash) throw new McpWorkflowError('STALE_WORKSPACE_REVISION', '候选修改的 workspaceRevision、文件哈希或选区哈希与任务不一致')
  }
  private assertCandidateVersion(candidate: CandidateEdit, task: PendingTask): void {
    if (candidate.workspaceRevision !== task.workspaceRevision || candidate.fileVersionHash !== task.fileVersionHash || candidate.baseSelectionContentHash !== task.baseSelectionContentHash) throw new McpWorkflowError('STALE_WORKSPACE_REVISION', '候选修改版本校验失败')
  }
}
