import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ArxivRequestScheduler, buildArxivQuery, normalizeArxivId, parseAtom } from '../../src/main/services/arxiv'

describe('arXiv adapter', () => {
  it('normalizes modern, versioned and URL IDs', () => {
    expect(normalizeArxivId('2301.07041v2')).toEqual({ id: '2301.07041', version: 2 })
    expect(normalizeArxivId('https://arxiv.org/pdf/2301.07041v3.pdf')).toEqual({ id: '2301.07041', version: 3 })
    expect(normalizeArxivId('hep-th/9901001v1')).toEqual({ id: 'hep-th/9901001', version: 1 })
    expect(() => normalizeArxivId('../bad')).toThrow('Invalid')
  })

  it('encodes fielded boolean and date queries', () => {
    const query = buildArxivQuery({ text: 'mirror descent', author: 'Nemirovski', category: 'math.OC', dateFrom: '2024-01-01', dateTo: '2024-12-31', sortBy: 'relevance', sortOrder: 'descending', page: 0, pageSize: 10, forceRefresh: false, mock: true })
    expect(query).toContain('all:"mirror descent"')
    expect(query).toContain('au:Nemirovski')
    expect(query).toContain('cat:math.OC')
    expect(query).toContain('submittedDate:[202401010000 TO 202412312359]')
  })

  it('parses fixed Atom XML without live network access', () => {
    const xml = readFileSync(new URL('../fixtures/arxiv.atom.xml', import.meta.url), 'utf8')
    const result = parseAtom(xml, 0, 10)
    expect(result.total).toBe(1)
    expect(result.items[0]).toMatchObject({ arxivId: '2301.07041', latestVersion: 2, primaryCategory: 'math.OC' })
    expect(result.items[0]?.authors).toEqual(['Ada Lovelace', 'Srinivasa Ramanujan'])
  })

  it('serializes requests through one global scheduler', async () => {
    const scheduler = new ArxivRequestScheduler(5); const order: number[] = []
    const first = scheduler.enqueue(async () => { order.push(1); return 1 })
    const second = scheduler.enqueue(async () => { order.push(2); return 2 })
    await expect(Promise.all([first, second])).resolves.toEqual([1, 2])
    expect(order).toEqual([1, 2]); expect(scheduler.getStatus().queueLength).toBe(0)
  })
})
