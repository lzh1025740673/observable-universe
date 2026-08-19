import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GlobalPaperStateService } from '../../src/main/services/global-paper-state'
import { ResearchService } from '../../src/main/services/research'
import { PaperStore } from '../../src/main/services/storage'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), 'paperproof-research-')); roots.push(root)
  const store = new PaperStore(root); await store.init(); const paper = await store.createExample(); const research = new ResearchService(store)
  return { store, paper, research }
}

async function select(store: PaperStore, paperId: string, needle: string) {
  const file = await store.readFile(paperId, 'main.tex'); const lines = file.content.split('\n'); const index = lines.findIndex((line) => line.includes(needle)); const selectedText = lines[index]!
  return store.createSelection({ paperId, sourceFile: 'main.tex', startLine: index + 1, endLine: index + 1, startColumn: 1, endColumn: selectedText.length + 1, selectedText })
}

describe('Phase B research core', () => {
  it('builds and persists a revision-bound global mathematical state', async () => {
    const { store, paper, research } = await setup(); const state = await research.globalState.synchronize(paper.id)
    expect(state.status).toBe('current')
    expect(state.sections.map((section) => section.title)).toContain('Convergence')
    expect(state.results.some((result) => result.label === 'thm:rate')).toBe(true)
    expect(state.dependencyGraph.edges).toContainEqual({ from: 'lem:descent', to: 'thm:rate', kind: 'reference' })
    expect(new GlobalPaperStateService(store).getCurrent(paper.id).workspaceRevision).toBe(state.workspaceRevision)
    store.close()
  })

  it('assembles global, structural and local context without sending the full paper', async () => {
    const { store, paper, research } = await setup(); await research.globalState.synchronize(paper.id)
    const selection = await select(store, paper.id, 'Apply Lemma')
    const context = await research.buildContext({ selectionId: selection.id, scope: 'nearby' })
    expect(context.workspaceRevision).toBe(store.getWorkspaceState(paper.id).workspaceRevision)
    expect(context.structural.currentResult?.label).toBe('thm:rate')
    expect(context.structural.upstreamDependencies.some((node) => node.label === 'lem:descent')).toBe(true)
    expect(context.local.selection).toContain('Apply Lemma')
    const preview = await research.previewPrompt({ selectionId: selection.id, skillId: 'verify-proof', question: 'Is this step justified?' })
    expect(preview.prompt).toContain('## GLOBAL MATHEMATICAL STATE')
    expect(preview.prompt).toContain('AI Proof Review, not formal verification')
    expect(preview.prompt).not.toContain('\\documentclass')
    store.close()
  })

  it('marks the global state stale after a workspace write and blocks a new context', async () => {
    const { store, paper, research } = await setup(); await research.globalState.synchronize(paper.id)
    const selection = await select(store, paper.id, 'Apply Lemma'); const file = await store.readFile(paper.id, 'main.tex')
    await store.writeFile(paper.id, 'main.tex', `${file.content}\n% revision change`)
    expect(research.globalState.get(paper.id)?.status).toBe('stale')
    await expect(research.buildContext({ selectionId: selection.id })).rejects.toThrow('STALE_SELECTION')
    store.close()
  })

  it('persists research messages with their provider, skill and historical revision', async () => {
    const { store, paper, research } = await setup(); const revision = store.getWorkspaceState(paper.id).workspaceRevision
    const conversation = await research.createConversation({ workspaceId: paper.id, paperId: paper.id, title: 'Proof discussion' })
    await research.addMessage({ conversationId: conversation.id, role: 'assistant', provider: 'manual-chatgpt', content: 'Historical analysis', workspaceRevision: revision, skillId: 'explain' })
    const restored = research.listConversations(paper.id)[0]
    expect(restored?.messages[0]).toMatchObject({ provider: 'manual-chatgpt', workspaceRevision: revision, skillId: 'explain' })
    store.close()
  })

  it('reads only changed TeX files after the initial full synchronization', async () => {
    const { store, paper, research } = await setup()
    await store.writeFile(paper.id, 'appendix.tex', '\\section{Appendix}\nA stable appendix.')
    await research.globalState.synchronize(paper.id)
    const main = await store.readFile(paper.id, 'main.tex')
    await store.writeFile(paper.id, 'main.tex', `${main.content}\n% local clarification`)
    const read = vi.spyOn(store, 'readFile')
    const state = await research.globalState.synchronize(paper.id)
    expect(state.lastSync).toMatchObject({ mode: 'LOCAL', filesRead: ['main.tex'] })
    expect(read.mock.calls.map((call) => call[1])).toEqual(['main.tex'])
    store.close()
  })
})
