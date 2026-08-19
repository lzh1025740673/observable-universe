import { describe, expect, it } from 'vitest'
import { parseLatexErrors, parseSynctexEdit } from '../../src/main/services/compiler'

describe('LaTeX compiler diagnostics', () => {
  it('extracts clickable file and line locations', () => {
    const errors = parseLatexErrors('main.tex:42: LaTeX Error: Missing $ inserted.\n! Undefined control sequence.')
    expect(errors).toEqual([{ file: 'main.tex', line: 42, message: 'Missing $ inserted.' }, { message: 'Undefined control sequence.' }])
  })

  it('parses a SyncTeX reverse-search location', () => {
    const result = parseSynctexEdit('SyncTeX result begin\nOutput:main.pdf\nInput:C:\\papers\\workspace\\chapter.tex\nLine:137\nColumn:8\nOffset:0\nSyncTeX result end')
    expect(result).toEqual({ input: 'C:\\papers\\workspace\\chapter.tex', line: 137, column: 8 })
  })
})
