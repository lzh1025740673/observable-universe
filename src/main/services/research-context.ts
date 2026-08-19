import type { ResearchContext, StructuralNode } from '../../shared/contracts'
import { GlobalPaperStateService } from './global-paper-state'
import { PaperStore } from './storage'

export class ResearchContextBuilder {
  constructor(private readonly store: PaperStore, private readonly globalState: GlobalPaperStateService) {}

  async build(input: { selectionId: string; conversationId?: string; scope?: ResearchContext['scope'] }): Promise<ResearchContext> {
    const selection = await this.store.getSelection(input.selectionId)
    if (selection.stale) throw new Error('STALE_SELECTION')
    const workspace = this.store.getWorkspaceState(selection.paperId)
    const state = this.globalState.getCurrent(selection.paperId)
    if (workspace.workspaceRevision !== selection.workspaceRevision || state.workspaceRevision !== workspace.workspaceRevision) throw new Error('RESEARCH_CONTEXT_REVISION_MISMATCH')

    const scope = input.scope ?? 'nearby'; const lines = selection.fullSnapshot.split(/\r?\n/)
    const radius = scope === 'selection' ? 0 : scope === 'structural' ? 40 : 20
    const beforeStart = Math.max(0, selection.startLine - 1 - radius); const afterEnd = Math.min(lines.length, selection.endLine + radius)
    const currentSection = findContaining(state.sections, selection.sourceFile, selection.startLine)
    const currentResult = findContaining([...state.results, ...state.definitions], selection.sourceFile, selection.startLine)
      ?? findPreceding(state.results, selection.sourceFile, selection.startLine, currentSection)
    const nodeMap = new Map(state.dependencyGraph.nodes.map((node) => [node.id, node]))
    const upstreamDependencies = currentResult ? state.dependencyGraph.edges.filter((edge) => edge.to === currentResult.id && edge.kind !== 'section_membership').map((edge) => nodeMap.get(edge.from)).filter(isNode) : []
    const downstreamDependencies = currentResult ? state.dependencyGraph.edges.filter((edge) => edge.from === currentResult.id && edge.kind !== 'section_membership').map((edge) => nodeMap.get(edge.to)).filter(isNode) : []
    const terms = relevantTerms(selection.selectedText)
    const keyDefinitions = rankRelevant(state.definitions, terms).slice(0, 8)
    const relevantSymbols = state.symbols.filter((symbol) => !terms.length || terms.some((term) => symbol.symbol.toLowerCase().includes(term) || symbol.definition.toLowerCase().includes(term))).slice(0, 20)
    const messages = input.conversationId ? this.store.listResearchMessages(input.conversationId).slice(-8).map((message) => `[Rev.${message.workspaceRevision}] ${message.role}: ${message.content.slice(0, 1_500)}`) : []

    return {
      paperId: selection.paperId,
      workspaceRevision: workspace.workspaceRevision,
      global: {
        paperGoal: state.paperGoal,
        globalAssumptions: state.globalAssumptions.slice(0, 20),
        keyDefinitions,
        relevantSymbols,
        proofArchitecture: state.proofArchitecture.filter((item) => !terms.length || terms.some((term) => item.toLowerCase().includes(term))).slice(0, 20)
      },
      structural: { currentSection, currentResult, upstreamDependencies, downstreamDependencies },
      local: {
        sourceFile: selection.sourceFile,
        selection: selection.selectedText,
        textBefore: radius ? lines.slice(beforeStart, selection.startLine - 1).join('\n') : '',
        textAfter: radius ? lines.slice(selection.endLine, afterEnd).join('\n') : '',
        startLine: selection.startLine,
        endLine: selection.endLine
      },
      conversation: { relevantRecentMessages: messages },
      scope
    }
  }
}

function findContaining(nodes: StructuralNode[], sourceFile: string, line: number): StructuralNode | undefined {
  return nodes.filter((node) => node.sourceFile === sourceFile && node.startLine <= line && node.endLine >= line).sort((a, b) => (a.endLine - a.startLine) - (b.endLine - b.startLine))[0]
}
function findPreceding(nodes: StructuralNode[], sourceFile: string, line: number, section?: StructuralNode): StructuralNode | undefined {
  return nodes.filter((node) => node.sourceFile === sourceFile && node.startLine <= line && (!section || node.startLine >= section.startLine)).sort((a, b) => b.startLine - a.startLine)[0]
}
function isNode(value: StructuralNode | undefined): value is StructuralNode { return Boolean(value) }
function relevantTerms(value: string): string[] { return [...new Set(value.toLowerCase().replace(/\\[a-z]+/g, ' ').match(/[a-z]{4,}|[\u4e00-\u9fff]{2,}/g) ?? [])].slice(0, 20) }
function rankRelevant(nodes: StructuralNode[], terms: string[]): StructuralNode[] {
  return [...nodes].sort((left, right) => score(right, terms) - score(left, terms))
}
function score(node: StructuralNode, terms: string[]): number { const haystack = `${node.title} ${node.label ?? ''} ${node.summary}`.toLowerCase(); return terms.reduce((total, term) => total + (haystack.includes(term) ? 1 : 0), 0) }
