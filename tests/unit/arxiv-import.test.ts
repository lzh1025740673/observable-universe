import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ArxivService } from '../../src/main/services/arxiv'
import { PaperStore } from '../../src/main/services/storage'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

describe('offline arXiv import integration', () => {
  it('persists a generated work copy and recognizes the saved version after restart', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'paperproof-arxiv-')); roots.push(root)
    const store = new PaperStore(root); await store.init(); const service = new ArxivService(store, fetch, 0)
    const imported = await service.importPaper('2301.07041', 2, true)
    expect(imported).toMatchObject({ arxivId: '2301.07041', arxivVersion: 2, mainFile: 'main.tex', sourceMode: 'editable' })
    expect((await store.readFile(imported.id, 'main.tex')).content).toContain('offline test fixture')
    store.close()
    const restored = new PaperStore(root); await restored.init()
    expect(restored.findByArxiv('2301.07041', 2)?.id).toBe(imported.id)
    restored.close()
  })
})
