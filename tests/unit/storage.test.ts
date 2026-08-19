import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PaperStore } from '../../src/main/services/storage'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

describe('SQLite local persistence', () => {
  it('restores papers, stable IDs, conversations and messages after restart', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'paperproof-')); roots.push(root)
    const first = new PaperStore(root); await first.init(); const paper = await first.createExample(); const conversation = await first.createConversation('Persistent research', [paper.id]); first.close()
    const second = new PaperStore(root); await second.init()
    expect(second.listPapers()[0]?.id).toBe(paper.id)
    expect(second.listConversations()[0]).toMatchObject({ id: conversation.id, paperIds: [paper.id] })
    expect((await second.readFile(paper.id, 'main.tex')).content).toContain('Mirror Descent')
    second.close()
  })

  it('keeps content-addressed workspace versions, diffs them, and restores a complete revision', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'paperproof-versions-')); roots.push(root)
    const store = new PaperStore(root); await store.init(); const paper = await store.createExample()
    const original = (await store.readFile(paper.id, 'main.tex')).content
    await store.writeFile(paper.id, 'main.tex', `${original}\n% version two`)
    await store.writeFile(paper.id, 'notes.tex', 'temporary notes')
    const versions = store.listWorkspaceVersions(paper.id)
    const initial = versions.find((version) => version.workspaceRevision === 1)!
    const latest = versions[0]!
    expect(versions.length).toBeGreaterThanOrEqual(3)
    expect(store.diffWorkspaceVersions(paper.id, initial.id, latest.id).added).toContain('notes.tex')
    const fileRestored = await store.restoreWorkspaceFileVersion(paper.id, initial.id, 'main.tex')
    expect(fileRestored.workspaceRevision).toBeGreaterThan(latest.workspaceRevision)
    expect((await store.readFile(paper.id, 'main.tex')).content).toBe(original)
    expect((await store.readFile(paper.id, 'notes.tex')).content).toBe('temporary notes')
    const restored = await store.restoreWorkspaceVersion(paper.id, initial.id)
    expect(restored.workspaceRevision).toBeGreaterThan(fileRestored.workspaceRevision)
    expect(store.getWorkspaceState(paper.id).workspaceRevision).toBe(restored.workspaceRevision)
    expect(restored.restoredFiles).toBe(1)
    expect((await store.readFile(paper.id, 'main.tex')).content).toBe(original)
    await expect(store.readFile(paper.id, 'notes.tex')).rejects.toThrow()
    store.close()
  })

  it('imports both a single tex file and a multi-file LaTeX project directory', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'paperproof-import-store-')); roots.push(root)
    const sources = await mkdtemp(path.join(tmpdir(), 'paperproof-import-source-')); roots.push(sources)
    const store = new PaperStore(root); await store.init()
    const singlePath = path.join(sources, 'single.tex')
    await writeFile(singlePath, '\\documentclass{article}\n\\begin{document}Single import\\end{document}', 'utf8')
    const single = await store.importPath(singlePath)
    expect(single.paper?.mainFile).toBe('single.tex')
    expect((await store.readFile(single.paper!.id, 'single.tex')).content).toContain('Single import')

    const projectPath = path.join(sources, 'project'); await mkdir(projectPath)
    await writeFile(path.join(projectPath, 'main.tex'), '\\documentclass{article}\n\\begin{document}Project import\\end{document}', 'utf8')
    await writeFile(path.join(projectPath, 'references.bib'), '@book{proof,title={Proof}}', 'utf8')
    const project = await store.importPath(projectPath)
    expect(project.paper?.mainFile).toBe('main.tex')
    expect((await store.listFiles(project.paper!.id)).map((entry) => entry.name)).toEqual(expect.arrayContaining(['main.tex', 'references.bib']))
    store.close()
  })

  it('deletes only the selected paper and its complete local workspace', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'paperproof-delete-')); roots.push(root)
    const store = new PaperStore(root); await store.init()
    const removedPaper = await store.createExample(); const removedWorkspace = store.paperWorkspace(removedPaper.id)
    const keptPaper = await store.createPaper({ displayName: 'Keep me', kind: 'latex', mainFile: 'keep.tex', contentHash: 'keep-paper-hash' })
    await writeFile(store.resolvePaperFile(keptPaper.id, 'keep.tex'), '\\documentclass{article}', 'utf8')
    expect(await store.removePaper(removedPaper.id)).toBe(true)
    expect(store.listPapers().map((paper) => paper.id)).toEqual([keptPaper.id])
    await expect(access(removedWorkspace)).rejects.toThrow()
    expect((await store.readFile(keptPaper.id, 'keep.tex')).content).toContain('documentclass')
    store.close()
  })

  it('persists PDF anchored review tasks and their workflow status', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'paperproof-annotations-')); roots.push(root)
    const first = new PaperStore(root); await first.init(); const paper = await first.createExample()
    const created = await first.createReviewAnnotation({ paperId: paper.id, anchor: { page: 2, x: 20, y: 40, width: 160, height: 22, kind: 'text', selectedText: 'proof step' }, sourceFile: 'main.tex', sourceLine: 31, sourceColumn: 2, title: 'Check proof step', body: 'Confirm the inequality.', severity: 'warning', status: 'open', workspaceRevision: 1 })
    expect(first.listReviewAnnotations(paper.id)[0]).toMatchObject({ id: created.id, sourceLine: 31, status: 'open' })
    await first.updateReviewAnnotation(created.id, { status: 'resolved', severity: 'info' }); first.close()
    const second = new PaperStore(root); await second.init()
    expect(second.listReviewAnnotations(paper.id)[0]).toMatchObject({ id: created.id, status: 'resolved', severity: 'info', anchor: { page: 2, selectedText: 'proof step' } })
    expect(await second.removeReviewAnnotation(created.id)).toBe(true)
    expect(second.listReviewAnnotations(paper.id)).toEqual([])
    second.close()
  })
})
