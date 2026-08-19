import { describe, expect, it } from 'vitest'
import { replaceRange } from '../../src/main/services/merge'

describe('patch application primitives', () => {
  it('replaces a multi-line range by source coordinates, not global string replacement', () => {
    const source = 'alpha\nrepeat target\nomega\nrepeat target'
    const result = replaceRange(source, { startLine: 2, endLine: 2, startColumn: 8, endColumn: 14 }, 'revised')
    expect(result).toBe('alpha\nrepeat revised\nomega\nrepeat target')
  })
})
