import { describe, expect, it } from 'vitest'
import { parseLatexDiagnostics, parseLatexErrors, parseSynctexEdit } from '../../src/main/services/compiler'

describe('LaTeX compiler diagnostics', () => {
  it('extracts clickable file and line locations', () => {
    const errors = parseLatexErrors('main.tex:42: LaTeX Error: Missing $ inserted.\n! Undefined control sequence.')
    expect(errors).toEqual([{ file: 'main.tex', line: 42, message: 'Missing $ inserted.' }, { message: 'Undefined control sequence.' }])
  })

  it('parses a SyncTeX reverse-search location', () => {
    const result = parseSynctexEdit('SyncTeX result begin\nOutput:main.pdf\nInput:C:\\papers\\workspace\\chapter.tex\nLine:137\nColumn:8\nOffset:0\nSyncTeX result end')
    expect(result).toEqual({ input: 'C:\\papers\\workspace\\chapter.tex', line: 137, column: 8 })
  })

  it('classifies warnings and preserves clickable locations', () => {
    const diagnostics = parseLatexDiagnostics([
      'main.tex:12: LaTeX Error: Missing $ inserted.',
      "LaTeX Warning: Citation `smith' on page 1 undefined on input line 18.",
      'Overfull \\hbox (4.0pt too wide) in paragraph at lines 23--24'
    ].join('\n'), 'main.tex', 'C:\\papers\\workspace')
    expect(diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: 'error', kind: 'latex', file: 'main.tex', line: 12 }),
      expect.objectContaining({ severity: 'warning', kind: 'citation', line: 18, code: 'UNDEFINED_CITATION' }),
      expect.objectContaining({ severity: 'warning', kind: 'layout', line: 23, endLine: 24 })
    ]))
  })

  it('deduplicates repeated diagnostics from latexmk passes', () => {
    const line = 'main.tex:42: LaTeX Error: Missing $ inserted.'
    expect(parseLatexDiagnostics(`${line}\n${line}`, 'main.tex')).toHaveLength(1)
  })
})
