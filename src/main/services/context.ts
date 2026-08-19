import type { ContextChunk } from '../../shared/contracts'
import { PaperStore } from './storage'

const ENVIRONMENTS = ['definition', 'theorem', 'lemma', 'proposition', 'corollary', 'proof', 'equation', 'align', 'align*']

export class ContextEngine {
  constructor(private readonly store: PaperStore) {}

  async build(selectionId: string, conversationId?: string): Promise<ContextChunk[]> {
    const selection = await this.store.getSelection(selectionId); const paper = this.store.getPaper(selection.paperId)
    const lines = selection.fullSnapshot.split(/\r?\n/); const chunks: ContextChunk[] = []
    const section = findSection(lines, selection.startLine - 1)
    const environment = findEnvironment(lines, selection.startLine - 1, selection.endLine - 1)
    chunks.push({ paperId: paper.id, paperName: paper.displayName, workspaceRevision: selection.workspaceRevision, sourceFile: selection.sourceFile, startLine: selection.startLine, endLine: selection.endLine, sectionTitle: section?.title, environmentType: environment?.type, content: selection.selectedText })
    if (environment && environment.content.trim() !== selection.selectedText.trim()) chunks.push({ paperId: paper.id, paperName: paper.displayName, workspaceRevision: selection.workspaceRevision, sourceFile: selection.sourceFile, startLine: environment.start + 1, endLine: environment.end + 1, sectionTitle: section?.title, environmentType: environment.type, label: environment.label, content: environment.content })
    const start = Math.max(0, selection.startLine - 21); const end = Math.min(lines.length, selection.endLine + 20)
    chunks.push({ paperId: paper.id, paperName: paper.displayName, workspaceRevision: selection.workspaceRevision, sourceFile: selection.sourceFile, startLine: start + 1, endLine: end, sectionTitle: section?.title, content: lines.slice(start, end).join('\n') })
    const terms = relevantTerms(selection.selectedText)
    for (const block of extractSemanticBlocks(lines)) {
      if (chunks.length >= 10) break
      if (terms.some((term) => block.content.toLowerCase().includes(term)) || referencedLabels(selection.selectedText).includes(block.label ?? '')) chunks.push({ paperId: paper.id, paperName: paper.displayName, sourceFile: selection.sourceFile, startLine: block.start + 1, endLine: block.end + 1, sectionTitle: findSection(lines, block.start)?.title, environmentType: block.type, label: block.label, content: block.content })
    }
    const macros = lines.filter((line) => /\\(?:newcommand|renewcommand|DeclareMathOperator)/.test(line)).slice(0, 25).join('\n')
    if (macros) chunks.push({ paperId: paper.id, paperName: paper.displayName, sourceFile: selection.sourceFile, environmentType: 'macros', content: macros })
    if (conversationId) {
      const conversation = this.store.getConversation(conversationId)
      for (const otherId of conversation.paperIds.filter((id) => id !== paper.id).slice(0, 3)) {
        const other = this.store.getPaper(otherId); if (!other.mainFile) continue
        const content = await this.store.readFile(other.id, other.mainFile).catch(() => undefined); if (!content) continue
        const matched = content.content.split(/\r?\n\r?\n/).find((block) => terms.some((term) => block.toLowerCase().includes(term)))
        if (matched) chunks.push({ paperId: other.id, paperName: other.displayName, sourceFile: other.mainFile, content: matched.slice(0, 4_000) })
      }
    }
    return dedupe(chunks).slice(0, 12)
  }
}

export function findSection(lines: string[], index: number): { title: string; line: number } | undefined {
  for (let cursor = index; cursor >= 0; cursor--) { const match = lines[cursor]?.match(/\\(?:sub)*section\*?\{([^}]+)\}/); if (match) return { title: match[1] ?? '', line: cursor } }
  return undefined
}
export function findEnvironment(lines: string[], startIndex: number, endIndex: number): { type: string; start: number; end: number; label?: string; content: string } | undefined {
  for (let cursor = startIndex; cursor >= 0; cursor--) {
    const begin = lines[cursor]?.match(/\\begin\{([^}]+)\}/); if (!begin || !ENVIRONMENTS.includes(begin[1] ?? '')) continue
    const type = begin[1] ?? ''; let depth = 0
    for (let end = cursor; end < lines.length; end++) { if (lines[end]?.includes(`\\begin{${type}}`)) depth++; if (lines[end]?.includes(`\\end{${type}}`)) depth--; if (depth === 0) { if (end >= endIndex) { const content = lines.slice(cursor, end + 1).join('\n'); return { type, start: cursor, end, label: content.match(/\\label\{([^}]+)\}/)?.[1], content } } break } }
  }
  return undefined
}
function extractSemanticBlocks(lines: string[]): Array<{ type: string; start: number; end: number; label?: string; content: string }> { const result: Array<{ type: string; start: number; end: number; label?: string; content: string }> = []; for (let index = 0; index < lines.length; index++) { const block = findEnvironment(lines, index, index); if (block && block.start === index) { result.push(block); index = block.end } } return result }
function referencedLabels(text: string): string[] { return [...text.matchAll(/\\(?:ref|eqref)\{([^}]+)\}/g)].map((match) => match[1] ?? '') }
function relevantTerms(text: string): string[] { return [...new Set(text.toLowerCase().replace(/\\[a-z]+/g, ' ').match(/[a-z]{4,}|[\u4e00-\u9fff]{2,}/g) ?? [])].filter((term) => !['begin', 'proof', 'theorem', 'right', 'left', 'where', 'with', 'from', 'then'].includes(term)).slice(0, 12) }
function dedupe(chunks: ContextChunk[]): ContextChunk[] { const seen = new Set<string>(); return chunks.filter((chunk) => { const key = `${chunk.paperId}:${chunk.sourceFile}:${chunk.startLine}:${chunk.content}`; if (seen.has(key)) return false; seen.add(key); return true }) }
