import { describe, expect, it } from 'vitest'
import { findEnvironment, findSection } from '../../src/main/services/context'

const source = String.raw`\section{Preliminaries}
\begin{theorem}\label{thm:a}
If $x>0$, then $x^2>0$.
\end{theorem}
\begin{proof}
Multiply the inequality by $x>0$.
\end{proof}`.split('\n')

describe('LaTeX context extraction', () => {
  it('finds the containing section and semantic environment', () => {
    expect(findSection(source, 5)?.title).toBe('Preliminaries')
    expect(findEnvironment(source, 5, 5)).toMatchObject({ type: 'proof', start: 4, end: 6 })
    expect(findEnvironment(source, 2, 2)?.label).toBe('thm:a')
  })
})
