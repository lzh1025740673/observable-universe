import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LatexCompiler } from '../../src/main/services/compiler'
import { ContextEngine } from '../../src/main/services/context'
import { PatchApplier } from '../../src/main/services/merge'
import { McpWorkflowService } from '../../src/main/services/mcp-workflow'
import { PaperStore } from '../../src/main/services/storage'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), 'paperproof-mcp-')); roots.push(root)
  const store = new PaperStore(root); await store.init(); await store.saveSettings({ theme: 'dark', autoCompile: false, panelWidths: [16, 34, 27, 23] })
  const paper = await store.createExample(); const compiler = new LatexCompiler(store)
  const workflow = new McpWorkflowService(store, new ContextEngine(store), compiler, new PatchApplier(store), () => 'ABC123', () => ({ running: true, endpoint: 'http://127.0.0.1:43120/mcp', transport: 'streamable-http', shortCode: 'ABC123', callsThisMinute: 0, remoteConnectionRequired: true }))
  return { store, paper, workflow }
}

async function selectLine(store: PaperStore, paperId: string, needle: string) {
  const file = await store.readFile(paperId, 'main.tex'); const lines = file.content.split('\n'); const index = lines.findIndex((line) => line.includes(needle)); const selectedText = lines[index]!
  return store.createSelection({ paperId, sourceFile: 'main.tex', startLine: index + 1, endLine: index + 1, startColumn: 1, endColumn: selectedText.length + 1, selectedText })
}

describe('revision-bound MCP workflow', () => {
  it('stages a candidate idempotently without touching source, then applies only after local confirmation', async () => {
    const { store, paper, workflow } = await setup(); const selection = await selectLine(store, paper.id, 'The last inequality follows immediately.')
    const { snapshot } = await workflow.createTask({ selectionId: selection.id, instruction: 'Explain the inequality precisely.', mode: 'revise' }); const task = snapshot.task
    const before = await store.readFile(paper.id, 'main.tex')
    const args = { taskId: task.id, shortCode: 'ABC123', clientRequestId: 'request-1', replacementText: 'The last inequality follows from $L\\eta\\le 1$.', summary: 'Add the missing reason.', workspaceRevision: task.workspaceRevision, fileVersionHash: task.fileVersionHash, baseSelectionContentHash: task.baseSelectionContentHash }
    const first = await workflow.invokeTool('paperproof.submit_candidate_edit', args) as { candidate: { id: string } }
    const second = await workflow.invokeTool('paperproof.submit_candidate_edit', args) as { candidate: { id: string } }
    expect(second.candidate.id).toBe(first.candidate.id)
    expect((await store.readFile(paper.id, 'main.tex')).content).toBe(before.content)
    const result = await workflow.confirmCandidate(first.candidate.id, args.replacementText)
    expect(result.conflicts).toEqual([])
    expect((await store.readFile(paper.id, 'main.tex')).content).toContain('$L\\eta\\le 1$')
    expect(store.getWorkspaceState(paper.id).workspaceRevision).toBe(task.workspaceRevision + 1)
    store.close()
  })

  it('keeps two sequential edits aligned with the latest workspace revision', async () => {
    const { store, paper, workflow } = await setup()
    const firstSelection = await selectLine(store, paper.id, 'The last inequality follows immediately.')
    const first = (await workflow.createTask({ selectionId: firstSelection.id, instruction: 'Expand reason.', mode: 'revise' })).snapshot.task
    const firstSubmission = await workflow.invokeTool('paperproof.submit_candidate_edit', { taskId: first.id, shortCode: 'ABC123', clientRequestId: 'seq-1', replacementText: 'The last inequality uses $L\\eta\\le 1$.', summary: '', workspaceRevision: first.workspaceRevision, fileVersionHash: first.fileVersionHash, baseSelectionContentHash: first.baseSelectionContentHash }) as { candidate: { id: string } }
    await workflow.confirmCandidate(firstSubmission.candidate.id, 'The last inequality uses $L\\eta\\le 1$.')
    const secondSelection = await selectLine(store, paper.id, 'Apply Lemma')
    const second = (await workflow.createTask({ selectionId: secondSelection.id, instruction: 'Make the telescoping step explicit.', mode: 'revise' })).snapshot.task
    expect(second.workspaceRevision).toBe(first.workspaceRevision + 1)
    const secondSubmission = await workflow.invokeTool('paperproof.submit_candidate_edit', { taskId: second.id, shortCode: 'ABC123', clientRequestId: 'seq-2', replacementText: 'Apply Lemma~\\ref{lem:descent}, use convexity, and sum the inequalities from $0$ to $k-1$.', summary: '', workspaceRevision: second.workspaceRevision, fileVersionHash: second.fileVersionHash, baseSelectionContentHash: second.baseSelectionContentHash }) as { candidate: { id: string } }
    await workflow.confirmCandidate(secondSubmission.candidate.id, 'Apply Lemma~\\ref{lem:descent}, use convexity, and sum the inequalities from $0$ to $k-1$.')
    const final = await store.readFile(paper.id, 'main.tex')
    expect(final.content).toContain('$L\\eta\\le 1$')
    expect(final.content).toContain('sum the inequalities')
    expect(final.workspaceRevision).toBe(first.workspaceRevision + 2)
    store.close()
  })

  it('rejects a stale task after any newer workspace write', async () => {
    const { store, paper, workflow } = await setup(); const selection = await selectLine(store, paper.id, 'The last inequality follows immediately.')
    const task = (await workflow.createTask({ selectionId: selection.id, instruction: 'Revise.', mode: 'revise' })).snapshot.task
    const current = await store.readFile(paper.id, 'main.tex'); await store.writeFile(paper.id, 'main.tex', `${current.content}\n% a newer manual edit`)
    await expect(workflow.invokeTool('paperproof.submit_candidate_edit', { taskId: task.id, shortCode: 'ABC123', clientRequestId: 'stale-1', replacementText: 'Old replacement', summary: '', workspaceRevision: task.workspaceRevision, fileVersionHash: task.fileVersionHash, baseSelectionContentHash: task.baseSelectionContentHash })).rejects.toThrow('STALE_WORKSPACE_REVISION')
    expect((await store.readFile(paper.id, 'main.tex')).content).toContain('a newer manual edit')
    store.close()
  })

  it('marks a waiting candidate and its task stale after the workspace changes', async () => {
    const { store, paper, workflow } = await setup(); const selection = await selectLine(store, paper.id, 'The last inequality follows immediately.')
    const task = (await workflow.createTask({ selectionId: selection.id, instruction: 'Revise.', mode: 'revise' })).snapshot.task
    const submitted = await workflow.invokeTool('paperproof.submit_candidate_edit', { taskId: task.id, shortCode: 'ABC123', clientRequestId: 'stale-candidate-1', replacementText: 'A proposed replacement.', summary: '', workspaceRevision: task.workspaceRevision, fileVersionHash: task.fileVersionHash, baseSelectionContentHash: task.baseSelectionContentHash }) as { candidate: { id: string } }
    const current = await store.readFile(paper.id, 'main.tex'); await store.writeFile(paper.id, 'main.tex', `${current.content}\n% independent edit`)
    expect(store.getPendingTask(task.id).status).toBe('stale')
    expect(store.getCandidate(submitted.candidate.id).status).toBe('stale')
    await expect(workflow.confirmCandidate(submitted.candidate.id, 'A proposed replacement.')).rejects.toThrow('STALE_WORKSPACE_REVISION')
    store.close()
  })

  it('imports a manual model response as a candidate without modifying the source', async () => {
    const { store, paper, workflow } = await setup(); const selection = await selectLine(store, paper.id, 'The last inequality follows immediately.')
    const task = (await workflow.createTask({ selectionId: selection.id, instruction: 'Make this explicit.', mode: 'revise' })).snapshot.task
    const before = await store.readFile(paper.id, 'main.tex')
    const snapshot = await workflow.submitLocalResult(task.id, 'candidate', 'The last inequality follows from $L\\eta\\le 1$.')
    expect(snapshot.candidate?.replacementText).toContain('L\\eta')
    expect(snapshot.task.status).toBe('candidate_received')
    expect((await store.readFile(paper.id, 'main.tex')).content).toBe(before.content)
    store.close()
  })
})
