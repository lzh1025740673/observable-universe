import type { DependencyEdge, GlobalPaperState, PaperFile, StructuralNode } from '../../shared/contracts'
import { PaperStore } from './storage'

const RESULT_TYPES = new Set<StructuralNode['type']>(['theorem', 'lemma', 'proposition', 'corollary'])

export class GlobalPaperStateService {
  constructor(private readonly store: PaperStore) {}

  get(paperId: string): GlobalPaperState | undefined {
    const state = this.store.getGlobalPaperState(paperId)
    if (!state) return undefined
    const current = this.store.getWorkspaceState(paperId)
    return state.workspaceRevision === current.workspaceRevision ? state : { ...state, status: 'stale' }
  }

  getCurrent(paperId: string): GlobalPaperState {
    const state = this.get(paperId)
    if (!state || state.status !== 'current') throw new Error('GLOBAL_PAPER_STATE_STALE')
    return state
  }

  async synchronize(paperId: string): Promise<GlobalPaperState> {
    const paper = this.store.getPaper(paperId)
    const files = paper.sourceMode === 'pdf_only' ? [] : flattenTexFiles(await this.store.listFiles(paperId))
    const previous = this.store.getGlobalPaperState(paperId)
    const workspace = this.store.getWorkspaceState(paperId)
    if (previous && previous.workspaceRevision === workspace.workspaceRevision) {
      const unchanged = { ...previous, status: 'current' as const, lastSync: { mode: 'UNCHANGED' as const, filesRead: [], fromRevision: previous.workspaceRevision, toRevision: workspace.workspaceRevision } }
      await this.store.saveGlobalPaperState(unchanged)
      return unchanged
    }

    const changes = previous ? this.store.listChangesSince(paperId, previous.workspaceRevision) : []
    const changedTex = [...new Set(changes.map((change) => change.sourceFile).filter((file): file is string => Boolean(file?.toLowerCase().endsWith('.tex'))))]
    const knownFiles = Object.keys(previous?.sourceHashes ?? {}).sort()
    const fileSetChanged = previous ? knownFiles.join('\0') !== files.join('\0') : true
    const needsFullRead = !previous || fileSetChanged || changes.some((change) => !change.sourceFile && change.kind !== 'initial')

    if (previous && !needsFullRead && changedTex.length === 0) {
      const current = { ...previous, workspaceRevision: workspace.workspaceRevision, status: 'current' as const, updatedAt: new Date().toISOString(), lastSync: { mode: 'LOCAL' as const, filesRead: [], fromRevision: previous.workspaceRevision, toRevision: workspace.workspaceRevision } }
      await this.store.saveGlobalPaperState(current)
      return current
    }

    const filesToRead = needsFullRead ? files : changedTex
    const sources: Array<{ sourceFile: string; content: string }> = []
    for (const sourceFile of filesToRead.slice(0, 500)) {
      const file = await this.store.readFile(paperId, sourceFile)
      sources.push({ sourceFile, content: file.content })
    }
    let state: GlobalPaperState
    if (!previous || needsFullRead) {
      state = extractGlobalPaperState(paperId, workspace.workspaceRevision, sources, new Date().toISOString())
      state.lastSync = { mode: previous ? 'GLOBAL' : 'INITIAL', filesRead: filesToRead, fromRevision: previous?.workspaceRevision ?? 0, toRevision: workspace.workspaceRevision }
    } else {
      const partial = extractGlobalPaperState(paperId, workspace.workspaceRevision, sources, new Date().toISOString())
      const mode = classifyIncrementalChange(previous, partial, changedTex, paper.mainFile)
      state = mergeIncrementalState(previous, partial, changedTex, workspace.workspaceRevision, mode)
      state.lastSync = { mode, filesRead: changedTex, fromRevision: previous.workspaceRevision, toRevision: workspace.workspaceRevision }
    }
    await this.store.saveGlobalPaperState(state)
    return state
  }
}

export function extractGlobalPaperState(
  paperId: string,
  workspaceRevision: number,
  files: Array<{ sourceFile: string; content: string }>,
  updatedAt = new Date().toISOString()
): GlobalPaperState {
  const sections: StructuralNode[] = []
  const definitions: StructuralNode[] = []
  const results: StructuralNode[] = []
  const proofNodes: StructuralNode[] = []
  const edges: DependencyEdge[] = []
  const symbols: GlobalPaperState['symbols'] = []
  const assumptions: GlobalPaperState['globalAssumptions'] = []
  const references: Array<{ from: string; label: string; sourceFile: string }> = []
  const sourceHashes: Record<string, string> = {}
  let paperGoal = ''
  let abstractSummary: string | undefined

  for (const file of files) {
    sourceHashes[file.sourceFile] = hashSource(file.content)
    const lines = file.content.split(/\r?\n/)
    paperGoal ||= file.content.match(/\\title\{([^}]+)\}/s)?.[1]?.trim() ?? ''
    abstractSummary ||= file.content.match(/\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/)?.[1]?.trim().slice(0, 2_000)
    let currentSection: StructuralNode | undefined
    let lastResult: StructuralNode | undefined

    for (let index = 0; index < lines.length; index++) {
      const line = lines[index] ?? ''
      const sectionMatch = line.match(/\\(section|subsection|subsubsection)\*?\{([^}]+)\}/)
      if (sectionMatch) {
        currentSection = {
          id: `${file.sourceFile}:section:${index + 1}`,
          type: 'section', title: sectionMatch[2]?.trim() ?? '', sourceFile: file.sourceFile,
          startLine: index + 1, endLine: index + 1, summary: sectionMatch[2]?.trim() ?? ''
        }
        sections.push(currentSection)
      }

      const macro = line.match(/\\(?:newcommand|renewcommand)\{(\\[^}]+)\}(?:\[[^\]]+\])?\{([^}]*)\}|\\DeclareMathOperator\{(\\[^}]+)\}\{([^}]*)\}/)
      if (macro) symbols.push({ symbol: macro[1] ?? macro[3] ?? '', definition: (macro[2] ?? macro[4] ?? '').trim(), sourceFile: file.sourceFile, line: index + 1 })

      if (/\b(?:assume|suppose|provided that|under the assumption)\b/i.test(line) && line.trim().length > 8) {
        assumptions.push({ id: `${file.sourceFile}:assumption:${index + 1}`, text: line.trim().slice(0, 1_000), kind: classifyAssumption(line), sourceFile: file.sourceFile, line: index + 1 })
      }

      const begin = line.match(/\\begin\{(definition|theorem|lemma|proposition|corollary|proof)\}(?:\[([^\]]+)\])?/)
      if (!begin) continue
      const type = begin[1] as StructuralNode['type']; const end = findBlockEnd(lines, index, type)
      const content = lines.slice(index, end + 1).join('\n'); const label = content.match(/\\label\{([^}]+)\}/)?.[1]
      const node: StructuralNode = {
        id: label || `${file.sourceFile}:${type}:${index + 1}`,
        type,
        title: begin[2]?.trim() || label || `${type} at line ${index + 1}`,
        label,
        sourceFile: file.sourceFile,
        startLine: index + 1,
        endLine: end + 1,
        summary: compactLatex(content).slice(0, 600)
      }
      if (type === 'definition') definitions.push(node)
      else if (RESULT_TYPES.has(type)) { results.push(node); lastResult = node }
      else proofNodes.push(node)
      if (currentSection) edges.push({ from: currentSection.id, to: node.id, kind: 'section_membership' })
      const referenceOwner = type === 'proof' && lastResult ? lastResult.id : node.id
      for (const reference of content.matchAll(/\\(?:ref|eqref|autoref|cref)\{([^}]+)\}/g)) if (reference[1]) references.push({ from: referenceOwner, label: reference[1], sourceFile: file.sourceFile })
      index = end
    }
  }

  const nodes = [...sections, ...definitions, ...results, ...proofNodes]
  const byLabel = new Map(nodes.filter((node) => node.label).map((node) => [node.label!, node]))
  const unresolvedReferences = new Set<string>()
  for (const reference of references) {
    const dependency = byLabel.get(reference.label)
    if (dependency) edges.push({ from: dependency.id, to: reference.from, kind: 'reference' })
    else unresolvedReferences.add(reference.label)
  }
  const uniqueEdges = dedupeEdges(edges)
  const proofArchitecture = results.slice(0, 100).map((node) => {
    const upstream = uniqueEdges.filter((edge) => edge.to === node.id && edge.kind === 'reference').map((edge) => nodes.find((candidate) => candidate.id === edge.from)?.label ?? edge.from)
    return upstream.length ? `${node.label ?? node.title} depends on ${upstream.join(', ')}` : `${node.label ?? node.title}`
  })

  return {
    paperId,
    workspaceRevision,
    status: 'current',
    paperGoal: paperGoal || abstractSummary?.split(/[.!?]\s/)[0] || 'Paper goal not yet identified',
    abstractSummary,
    globalAssumptions: dedupeBy(assumptions, (item) => item.text).slice(0, 100),
    symbols: dedupeBy(symbols.filter((item) => item.symbol), (item) => item.symbol).slice(0, 200),
    definitions,
    sections,
    results,
    dependencyGraph: { nodes, edges: uniqueEdges },
    proofArchitecture,
    unresolvedReferences: [...unresolvedReferences],
    sourceHashes,
    referenceIndex: references,
    updatedAt
  }
}

function classifyIncrementalChange(previous: GlobalPaperState, partial: GlobalPaperState, changedFiles: string[], mainFile?: string): 'LOCAL' | 'STRUCTURAL' | 'GLOBAL' {
  if (mainFile && changedFiles.includes(mainFile)) {
    if (partial.paperGoal !== previous.paperGoal || partial.abstractSummary !== previous.abstractSummary) return 'GLOBAL'
  }
  const signature = (state: GlobalPaperState, files: string[]): string => state.dependencyGraph.nodes
    .filter((node) => files.includes(node.sourceFile))
    .map((node) => `${node.type}:${node.label ?? ''}:${node.title}`)
    .sort().join('|')
  return signature(previous, changedFiles) === signature(partial, changedFiles) ? 'LOCAL' : 'STRUCTURAL'
}

function mergeIncrementalState(previous: GlobalPaperState, partial: GlobalPaperState, changedFiles: string[], workspaceRevision: number, mode: 'LOCAL' | 'STRUCTURAL' | 'GLOBAL'): GlobalPaperState {
  const changed = new Set(changedFiles)
  const keepNodes = previous.dependencyGraph.nodes.filter((node) => !changed.has(node.sourceFile))
  const nodes = [...keepNodes, ...partial.dependencyGraph.nodes]
  const definitions = nodes.filter((node) => node.type === 'definition')
  const sections = nodes.filter((node) => node.type === 'section')
  const results = nodes.filter((node) => RESULT_TYPES.has(node.type))
  const globalAssumptions = [...previous.globalAssumptions.filter((item) => !item.sourceFile || !changed.has(item.sourceFile)), ...partial.globalAssumptions]
  const symbols = [...previous.symbols.filter((item) => !item.sourceFile || !changed.has(item.sourceFile)), ...partial.symbols]
  const referenceIndex = [...previous.referenceIndex.filter((item) => !changed.has(item.sourceFile)), ...partial.referenceIndex]
  const retainedMembership = previous.dependencyGraph.edges.filter((edge) => edge.kind === 'section_membership' && keepNodes.some((node) => node.id === edge.from) && keepNodes.some((node) => node.id === edge.to))
  const partialMembership = partial.dependencyGraph.edges.filter((edge) => edge.kind === 'section_membership')
  const { referenceEdges, unresolvedReferences } = resolveReferences(nodes, referenceIndex)
  const edges = dedupeEdges([...retainedMembership, ...partialMembership, ...referenceEdges])
  const sourceHashes = { ...previous.sourceHashes }
  for (const file of changedFiles) {
    if (partial.sourceHashes[file]) sourceHashes[file] = partial.sourceHashes[file]
    else delete sourceHashes[file]
  }
  return {
    ...previous,
    workspaceRevision,
    status: 'current',
    paperGoal: mode === 'GLOBAL' ? partial.paperGoal : previous.paperGoal,
    abstractSummary: mode === 'GLOBAL' ? partial.abstractSummary : previous.abstractSummary,
    globalAssumptions: dedupeBy(globalAssumptions, (item) => item.text).slice(0, 100),
    symbols: dedupeBy(symbols.filter((item) => item.symbol), (item) => item.symbol).slice(0, 200),
    definitions,
    sections,
    results,
    dependencyGraph: { nodes, edges },
    proofArchitecture: buildProofArchitecture(results, nodes, edges),
    unresolvedReferences,
    sourceHashes,
    referenceIndex,
    updatedAt: new Date().toISOString()
  }
}

function resolveReferences(nodes: StructuralNode[], references: GlobalPaperState['referenceIndex']): { referenceEdges: DependencyEdge[]; unresolvedReferences: string[] } {
  const byLabel = new Map(nodes.filter((node) => node.label).map((node) => [node.label!, node]))
  const unresolved = new Set<string>()
  const referenceEdges: DependencyEdge[] = []
  for (const reference of references) {
    const dependency = byLabel.get(reference.label)
    if (dependency) referenceEdges.push({ from: dependency.id, to: reference.from, kind: 'reference' })
    else unresolved.add(reference.label)
  }
  return { referenceEdges, unresolvedReferences: [...unresolved] }
}

function buildProofArchitecture(results: StructuralNode[], nodes: StructuralNode[], edges: DependencyEdge[]): string[] {
  return results.slice(0, 100).map((node) => {
    const upstream = edges.filter((edge) => edge.to === node.id && edge.kind === 'reference').map((edge) => nodes.find((candidate) => candidate.id === edge.from)?.label ?? edge.from)
    return upstream.length ? `${node.label ?? node.title} depends on ${upstream.join(', ')}` : `${node.label ?? node.title}`
  })
}

function hashSource(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index++) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619)
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function flattenTexFiles(files: PaperFile[]): string[] {
  const result: string[] = []
  const visit = (items: PaperFile[]): void => { for (const item of items) item.kind === 'directory' ? visit(item.children ?? []) : item.path.toLowerCase().endsWith('.tex') && result.push(item.path) }
  visit(files)
  return result.sort()
}

function findBlockEnd(lines: string[], start: number, type: string): number {
  let depth = 0
  for (let index = start; index < lines.length; index++) {
    if (lines[index]?.includes(`\\begin{${type}}`)) depth++
    if (lines[index]?.includes(`\\end{${type}}`)) depth--
    if (depth === 0) return index
  }
  return start
}

function compactLatex(value: string): string { return value.replace(/%.*$/gm, '').replace(/\s+/g, ' ').trim() }
function classifyAssumption(value: string): GlobalPaperState['globalAssumptions'][number]['kind'] {
  const lower = value.toLowerCase()
  if (/positive|nonnegative|>\s*0/.test(lower)) return 'positivity'
  if (/compact/.test(lower)) return 'compactness'
  if (/integrab|l\^?[1-9]/.test(lower)) return 'integrability'
  if (/boundary|periodic|dirichlet|neumann/.test(lower)) return 'boundary'
  if (/smooth|continuous|lipschitz|regular/.test(lower)) return 'regularity'
  if (/parameter|eta|lambda|mu|epsilon/.test(lower)) return 'parameter'
  return 'explicit'
}
function dedupeEdges(edges: DependencyEdge[]): DependencyEdge[] { return dedupeBy(edges, (edge) => `${edge.from}:${edge.to}:${edge.kind}`) }
function dedupeBy<T>(items: T[], key: (item: T) => string): T[] { const seen = new Set<string>(); return items.filter((item) => { const value = key(item); if (seen.has(value)) return false; seen.add(value); return true }) }
