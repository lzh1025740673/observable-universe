import { z } from 'zod'

export const IsoDate = z.string().min(10)
export const Id = z.string().min(1)

export const PaperSchema = z.object({
  id: Id,
  displayName: z.string().min(1),
  kind: z.enum(['latex', 'pdf', 'arxiv']),
  mainFile: z.string().optional(),
  sourceMode: z.enum(['editable', 'pdf_only', 'readonly_upstream']),
  contentHash: z.string(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
  lastOpenedAt: IsoDate.optional(),
  compiledPdf: z.string().optional(),
  tags: z.array(z.string()).default([]),
  notes: z.string().default(''),
  arxivId: z.string().optional(),
  arxivVersion: z.number().int().positive().optional()
})
export type Paper = z.infer<typeof PaperSchema>

export type PaperFile = {
  name: string
  path: string
  kind: 'file' | 'directory'
  children?: PaperFile[]
}
export const PaperFileSchema: z.ZodType<PaperFile> = z.lazy(() => z.object({
  name: z.string(), path: z.string(), kind: z.enum(['file', 'directory']),
  children: z.array(PaperFileSchema).optional()
}))

export const WorkspaceStateSchema = z.object({
  paperId: Id,
  workspaceRevision: z.number().int().nonnegative(),
  contentHash: z.string(),
  updatedAt: IsoDate
})
export type WorkspaceState = z.infer<typeof WorkspaceStateSchema>

export const RevisionChangeSchema = z.object({
  id: Id,
  paperId: Id,
  workspaceRevision: z.number().int().positive(),
  kind: z.enum(['initial', 'manual_save', 'confirmed_candidate', 'external_change', 'restore', 'merge', 'import']),
  sourceFile: z.string().optional(),
  beforeHash: z.string(),
  afterHash: z.string(),
  taskId: Id.optional(),
  summary: z.string(),
  createdAt: IsoDate
})
export type RevisionChange = z.infer<typeof RevisionChangeSchema>

export const WorkspaceVersionFileSchema = z.object({ path: z.string().min(1), hash: z.string().min(1), size: z.number().int().nonnegative() })
export const WorkspaceVersionSchema = z.object({
  id: Id, paperId: Id, workspaceRevision: z.number().int().nonnegative(),
  summary: z.string(), source: z.enum(['initial', 'manual_save', 'confirmed_candidate', 'external_change', 'restore', 'merge', 'import']),
  files: z.array(WorkspaceVersionFileSchema), createdAt: IsoDate, current: z.boolean().default(false)
})
export type WorkspaceVersion = z.infer<typeof WorkspaceVersionSchema>
export const WorkspaceVersionDiffSchema = z.object({
  fromRevision: z.number().int().nonnegative(), toRevision: z.number().int().nonnegative(),
  added: z.array(z.string()), removed: z.array(z.string()), changed: z.array(z.string())
})
export type WorkspaceVersionDiff = z.infer<typeof WorkspaceVersionDiffSchema>

export const SourceSelectionSchema = z.object({
  id: Id,
  paperId: Id,
  paperVersionId: Id,
  workspaceRevision: z.number().int().nonnegative(),
  sourceFile: z.string(),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  startColumn: z.number().int().positive(),
  endColumn: z.number().int().positive(),
  selectedText: z.string().min(1),
  contentHash: z.string(),
  createdAt: IsoDate,
  stale: z.boolean().default(false)
})
export type SourceSelection = z.infer<typeof SourceSelectionSchema>

export const ContextChunkSchema = z.object({
  paperId: Id,
  paperName: z.string(),
  workspaceRevision: z.number().int().nonnegative().optional(),
  sourceFile: z.string().optional(),
  startLine: z.number().int().positive().optional(),
  endLine: z.number().int().positive().optional(),
  pageStart: z.number().int().positive().optional(),
  pageEnd: z.number().int().positive().optional(),
  sectionTitle: z.string().optional(),
  environmentType: z.string().optional(),
  label: z.string().optional(),
  content: z.string()
})
export type ContextChunk = z.infer<typeof ContextChunkSchema>

export const MathematicalAssumptionSchema = z.object({
  id: Id,
  text: z.string().min(1),
  kind: z.enum(['explicit', 'implicit', 'regularity', 'boundary', 'parameter', 'positivity', 'compactness', 'integrability', 'other']).default('other'),
  sourceFile: z.string().optional(),
  line: z.number().int().positive().optional()
})
export type MathematicalAssumption = z.infer<typeof MathematicalAssumptionSchema>

export const MathematicalSymbolSchema = z.object({
  symbol: z.string().min(1),
  definition: z.string().default(''),
  sourceFile: z.string().optional(),
  line: z.number().int().positive().optional()
})
export type MathematicalSymbol = z.infer<typeof MathematicalSymbolSchema>

export const StructuralNodeSchema = z.object({
  id: Id,
  type: z.enum(['section', 'definition', 'theorem', 'lemma', 'proposition', 'corollary', 'proof', 'other']),
  title: z.string().default(''),
  label: z.string().optional(),
  sourceFile: z.string(),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  summary: z.string().default('')
})
export type StructuralNode = z.infer<typeof StructuralNodeSchema>

export const DependencyEdgeSchema = z.object({
  from: Id,
  to: Id,
  kind: z.enum(['reference', 'proof_dependency', 'section_membership']).default('reference')
})
export type DependencyEdge = z.infer<typeof DependencyEdgeSchema>

export const GlobalPaperStateSchema = z.object({
  paperId: Id,
  workspaceRevision: z.number().int().nonnegative(),
  status: z.enum(['current', 'stale']),
  paperGoal: z.string().default(''),
  abstractSummary: z.string().optional(),
  globalAssumptions: z.array(MathematicalAssumptionSchema).default([]),
  symbols: z.array(MathematicalSymbolSchema).default([]),
  definitions: z.array(StructuralNodeSchema).default([]),
  sections: z.array(StructuralNodeSchema).default([]),
  results: z.array(StructuralNodeSchema).default([]),
  dependencyGraph: z.object({ nodes: z.array(StructuralNodeSchema), edges: z.array(DependencyEdgeSchema) }),
  proofArchitecture: z.array(z.string()).default([]),
  unresolvedReferences: z.array(z.string()).default([]),
  sourceHashes: z.record(z.string(), z.string()).default({}),
  referenceIndex: z.array(z.object({ from: Id, label: z.string().min(1), sourceFile: z.string() })).default([]),
  lastSync: z.object({
    mode: z.enum(['INITIAL', 'LOCAL', 'STRUCTURAL', 'GLOBAL', 'UNCHANGED']),
    filesRead: z.array(z.string()),
    fromRevision: z.number().int().nonnegative(),
    toRevision: z.number().int().nonnegative()
  }).optional(),
  updatedAt: IsoDate
})
export type GlobalPaperState = z.infer<typeof GlobalPaperStateSchema>

export const ResearchContextSchema = z.object({
  paperId: Id,
  workspaceRevision: z.number().int().nonnegative(),
  global: z.object({
    paperGoal: z.string(),
    globalAssumptions: z.array(MathematicalAssumptionSchema),
    keyDefinitions: z.array(StructuralNodeSchema),
    relevantSymbols: z.array(MathematicalSymbolSchema),
    proofArchitecture: z.array(z.string())
  }),
  structural: z.object({
    currentSection: StructuralNodeSchema.optional(),
    currentResult: StructuralNodeSchema.optional(),
    upstreamDependencies: z.array(StructuralNodeSchema),
    downstreamDependencies: z.array(StructuralNodeSchema)
  }),
  local: z.object({
    sourceFile: z.string(),
    selection: z.string(),
    textBefore: z.string(),
    textAfter: z.string(),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
    pageNumber: z.number().int().positive().optional()
  }),
  conversation: z.object({ relevantRecentMessages: z.array(z.string()) }),
  scope: z.enum(['selection', 'nearby', 'structural', 'custom']).default('nearby')
})
export type ResearchContext = z.infer<typeof ResearchContextSchema>

export const MathSkillMetadataSchema = z.object({
  id: Id,
  name: z.string().min(1),
  description: z.string(),
  requiresSelection: z.boolean(),
  outputType: z.enum(['analysis', 'candidate'])
})
export type MathSkillMetadata = z.infer<typeof MathSkillMetadataSchema>

export const PromptPreviewSchema = z.object({
  skill: MathSkillMetadataSchema,
  workspaceRevision: z.number().int().nonnegative(),
  prompt: z.string().min(1),
  estimatedCharacters: z.number().int().nonnegative()
})
export type PromptPreview = z.infer<typeof PromptPreviewSchema>

export const ResearchMessageSchema = z.object({
  id: Id,
  conversationId: Id,
  role: z.enum(['user', 'assistant', 'analysis-result', 'system']),
  provider: z.string().min(1).default('local'),
  content: z.string(),
  workspaceRevision: z.number().int().nonnegative(),
  skillId: z.string().optional(),
  createdAt: IsoDate
})
export type ResearchMessage = z.infer<typeof ResearchMessageSchema>

export const ResearchConversationSchema = z.object({
  id: Id,
  workspaceId: Id,
  paperId: Id.optional(),
  codexThreadId: z.string().optional(),
  title: z.string().min(1),
  messages: z.array(ResearchMessageSchema).default([]),
  createdAt: IsoDate,
  updatedAt: IsoDate
})
export type ResearchConversation = z.infer<typeof ResearchConversationSchema>

export const ProviderStatusSchema = z.object({
  id: Id,
  available: z.boolean(),
  configured: z.boolean(),
  detail: z.string().optional()
})
export type ProviderStatus = z.infer<typeof ProviderStatusSchema>

export const ProviderProtocolSchema = z.enum(['openai-responses', 'openai-chat', 'anthropic-messages', 'gemini-generate-content'])
export type ProviderProtocol = z.infer<typeof ProviderProtocolSchema>
export const ProviderConfigSchema = z.object({
  id: Id, name: z.string().min(1), protocol: ProviderProtocolSchema, baseUrl: z.string().url(),
  model: z.string().min(1), enabled: z.boolean().default(true), hasCredential: z.boolean().default(false),
  builtIn: z.boolean().default(false), updatedAt: IsoDate.optional()
})
export type ProviderConfig = z.infer<typeof ProviderConfigSchema>
export const ProviderTestResultSchema = z.object({ ok: z.boolean(), status: z.number().int().optional(), detail: z.string(), latencyMs: z.number().int().nonnegative() })
export type ProviderTestResult = z.infer<typeof ProviderTestResultSchema>

export const AIRequestSchema = z.object({
  requestId: Id,
  providerId: Id,
  skillId: Id,
  workspaceRevision: z.number().int().nonnegative(),
  prompt: z.string().min(1),
  outputType: z.enum(['analysis', 'candidate'])
})
export type AIRequest = z.infer<typeof AIRequestSchema>

export const AIResponseSchema = z.object({
  requestId: Id,
  providerId: Id,
  workspaceRevision: z.number().int().nonnegative(),
  outputType: z.enum(['analysis', 'candidate']),
  content: z.string(),
  stopped: z.literal(true)
})
export type AIResponse = z.infer<typeof AIResponseSchema>

export const CodexAccountStatusSchema = z.object({
  available: z.boolean(), running: z.boolean(), loggedIn: z.boolean(),
  accountType: z.string().optional(), email: z.string().optional(), planType: z.string().optional(), detail: z.string().optional()
})
export type CodexAccountStatus = z.infer<typeof CodexAccountStatusSchema>
export const CodexLoginResultSchema = z.object({ loginId: z.string().min(1), authUrl: z.string().url() })
export type CodexLoginResult = z.infer<typeof CodexLoginResultSchema>
export const CodexModelSchema = z.object({
  id: z.string().min(1), displayName: z.string().min(1), isDefault: z.boolean(),
  defaultReasoningEffort: z.string().optional(), supportedReasoningEfforts: z.array(z.string())
})
export type CodexModel = z.infer<typeof CodexModelSchema>
export const CodexTurnRequestSchema = z.object({
  prompt: z.string().min(1).max(2_000_000), model: z.string().min(1).max(200).optional(),
  effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']).default('medium'),
  workspaceRevision: z.number().int().nonnegative()
})
export type CodexTurnRequest = z.infer<typeof CodexTurnRequestSchema>
export const CodexTurnResultSchema = z.object({
  threadId: z.string().min(1), turnId: z.string().min(1), model: z.string().min(1),
  workspaceRevision: z.number().int().nonnegative(), content: z.string().min(1), stopped: z.literal(true)
})
export type CodexTurnResult = z.infer<typeof CodexTurnResultSchema>

// Kept for reading legacy local databases; the MCP Studio UI no longer exposes an embedded model chat.
export const ConversationSchema = z.object({ id: Id, title: z.string(), paperIds: z.array(Id), createdAt: IsoDate, updatedAt: IsoDate })
export type Conversation = z.infer<typeof ConversationSchema>
export const ChatMessageSchema = z.object({ id: Id, conversationId: Id, role: z.enum(['user', 'assistant', 'system']), content: z.string(), citations: z.array(ContextChunkSchema).default([]), createdAt: IsoDate })
export type ChatMessage = z.infer<typeof ChatMessageSchema>

export const TaskModeSchema = z.enum(['revise', 'proof_check', 'explain', 'custom'])
export type TaskMode = z.infer<typeof TaskModeSchema>
export const PendingTaskStatusSchema = z.enum([
  'pending', 'reading', 'candidate_received', 'analysis_received', 'applied', 'cancelled', 'stale', 'failed'
])
export type PendingTaskStatus = z.infer<typeof PendingTaskStatusSchema>

export const PendingTaskSchema = z.object({
  id: Id,
  paperId: Id,
  selectionId: Id,
  instruction: z.string().min(1),
  mode: TaskModeSchema,
  status: PendingTaskStatusSchema,
  workspaceRevision: z.number().int().nonnegative(),
  fileVersionHash: z.string(),
  baseSelectionContentHash: z.string(),
  candidateId: Id.optional(),
  analysisId: Id.optional(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
  isTaskCurrent: z.boolean(),
  staleReason: z.string().optional()
})
export type PendingTask = z.infer<typeof PendingTaskSchema>

export const CandidateEditSchema = z.object({
  id: Id,
  clientRequestId: z.string().min(1),
  taskId: Id,
  paperId: Id,
  selectionId: Id,
  sourceFile: z.string(),
  replacementText: z.string(),
  summary: z.string().default(''),
  workspaceRevision: z.number().int().nonnegative(),
  fileVersionHash: z.string(),
  baseSelectionContentHash: z.string(),
  patchId: Id,
  status: z.enum(['pending', 'applied', 'rejected', 'stale']),
  createdAt: IsoDate,
  updatedAt: IsoDate
})
export type CandidateEdit = z.infer<typeof CandidateEditSchema>

export const AnalysisResultSchema = z.object({
  id: Id,
  taskId: Id,
  summary: z.string(),
  details: z.string().default(''),
  severity: z.enum(['info', 'warning', 'error']).default('info'),
  workspaceRevision: z.number().int().nonnegative(),
  createdAt: IsoDate
})
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>

export const McpAuditEventSchema = z.object({
  id: Id,
  tool: z.string(),
  taskId: Id.optional(),
  outcome: z.enum(['success', 'rejected', 'error']),
  detail: z.string(),
  createdAt: IsoDate
})
export type McpAuditEvent = z.infer<typeof McpAuditEventSchema>

export const McpConnectionStatusSchema = z.object({
  running: z.boolean(),
  endpoint: z.string(),
  transport: z.literal('streamable-http'),
  shortCode: z.string(),
  lastTool: z.string().optional(),
  lastError: z.string().optional(),
  callsThisMinute: z.number().int().nonnegative(),
  remoteConnectionRequired: z.boolean()
})
export type McpConnectionStatus = z.infer<typeof McpConnectionStatusSchema>

export const McpTaskSnapshotSchema = z.object({
  task: PendingTaskSchema,
  selection: SourceSelectionSchema,
  candidate: CandidateEditSchema.optional(),
  analysis: AnalysisResultSchema.optional(),
  audit: z.array(McpAuditEventSchema)
})
export type McpTaskSnapshot = z.infer<typeof McpTaskSnapshotSchema>

export const EditPatchSchema = z.object({
  id: Id, paperId: Id, sourceFile: z.string(), selectionId: Id, baseHash: z.string(),
  beforeText: z.string(), afterText: z.string(), unifiedDiff: z.string(), userInstruction: z.string(),
  model: z.string(), createdAt: IsoDate, appliedAt: IsoDate.optional(),
  status: z.enum(['proposed', 'accepted', 'partially_accepted', 'rejected', 'conflicted'])
})
export type EditPatch = z.infer<typeof EditPatchSchema>

export const CompileErrorSchema = z.object({ file: z.string().optional(), line: z.number().int().positive().optional(), message: z.string() })
export const CompileDiagnosticSchema = z.object({
  id: z.string().min(1),
  severity: z.enum(['error', 'warning', 'info']),
  kind: z.enum(['latex', 'package', 'reference', 'citation', 'layout', 'bibliography', 'system']),
  file: z.string().optional(),
  line: z.number().int().positive().optional(),
  endLine: z.number().int().positive().optional(),
  column: z.number().int().positive().optional(),
  message: z.string().min(1),
  code: z.string().optional(),
  source: z.string().default('latexmk'),
  raw: z.string().optional()
})
export type CompileDiagnostic = z.infer<typeof CompileDiagnosticSchema>
export const CompileResultSchema = z.object({
  paperId: Id,
  status: z.enum(['success', 'failed', 'cancelled', 'timed_out', 'unavailable']),
  startedAt: IsoDate, finishedAt: IsoDate, log: z.string(),
  durationMs: z.number().int().nonnegative(),
  errors: z.array(CompileErrorSchema),
  diagnostics: z.array(CompileDiagnosticSchema),
  summary: z.object({ errors: z.number().int().nonnegative(), warnings: z.number().int().nonnegative(), information: z.number().int().nonnegative() }),
  terminationReason: z.enum(['user', 'idle_timeout', 'hard_timeout', 'process_error']).optional(),
  pdfAvailable: z.boolean()
})
export type CompileResult = z.infer<typeof CompileResultSchema>
export const PdfSourceLocationSchema = z.object({ sourceFile: z.string().min(1), line: z.number().int().positive(), column: z.number().int().nonnegative().optional() })
export type PdfSourceLocation = z.infer<typeof PdfSourceLocationSchema>

export const PdfAnchorSchema = z.object({
  page: z.number().int().positive(),
  x: z.number().finite().nonnegative(), y: z.number().finite().nonnegative(),
  width: z.number().finite().nonnegative(), height: z.number().finite().nonnegative(),
  kind: z.enum(['text', 'region', 'point']),
  selectedText: z.string().max(100_000).default('')
})
export type PdfAnchor = z.infer<typeof PdfAnchorSchema>
export const ReviewAnnotationSchema = z.object({
  id: Id, paperId: Id, anchor: PdfAnchorSchema,
  sourceFile: z.string().optional(), sourceLine: z.number().int().positive().optional(), sourceColumn: z.number().int().nonnegative().optional(),
  title: z.string().trim().min(1).max(300), body: z.string().max(20_000).default(''),
  severity: z.enum(['info', 'warning', 'error']).default('info'),
  status: z.enum(['open', 'in_progress', 'resolved', 'dismissed']).default('open'),
  workspaceRevision: z.number().int().nonnegative(), createdAt: IsoDate, updatedAt: IsoDate
})
export type ReviewAnnotation = z.infer<typeof ReviewAnnotationSchema>

export const ApplyPatchResultSchema = z.object({
  patch: EditPatchSchema,
  mergedText: z.string().optional(),
  conflicts: z.array(z.object({ base: z.string(), current: z.string(), proposed: z.string() })).default([]),
  compile: CompileResultSchema.optional(),
  workspace: WorkspaceStateSchema.optional()
})
export type ApplyPatchResult = z.infer<typeof ApplyPatchResultSchema>

export const AppSettingsSchema = z.object({
  theme: z.enum(['dark', 'light']).default('dark'),
  autoCompile: z.boolean().default(true),
  panelWidths: z.array(z.number()).length(4).default([16, 34, 27, 23])
})
export type AppSettings = z.infer<typeof AppSettingsSchema>

export const AppStateSchema = z.object({
  papers: z.array(PaperSchema), settings: AppSettingsSchema,
  latexAvailable: z.boolean(), dataRoot: z.string(), mcp: McpConnectionStatusSchema
})
export type AppState = z.infer<typeof AppStateSchema>

export const ImportResultSchema = z.object({
  status: z.enum(['imported', 'duplicate', 'cancelled']), paper: PaperSchema.optional(), duplicatePaperId: z.string().optional()
})
export type ImportResult = z.infer<typeof ImportResultSchema>

export const ArxivPaperMetadataSchema = z.object({
  arxivId: z.string(), latestVersion: z.number().int().positive().optional(), title: z.string(), abstract: z.string(),
  authors: z.array(z.string()), categories: z.array(z.string()), primaryCategory: z.string().optional(),
  submittedAt: IsoDate, updatedAt: IsoDate, comment: z.string().optional(), journalReference: z.string().optional(),
  doi: z.string().optional(), abstractUrl: z.string(), pdfUrl: z.string().optional(),
  sourceAvailable: z.boolean().default(false), savedPaperId: z.string().optional()
})
export type ArxivPaperMetadata = z.infer<typeof ArxivPaperMetadataSchema>

export const ArxivSearchQuerySchema = z.object({
  text: z.string().default(''), title: z.string().optional(), author: z.string().optional(), abstract: z.string().optional(),
  category: z.string().optional(), dateFrom: z.string().optional(), dateTo: z.string().optional(),
  sortBy: z.enum(['relevance', 'submittedDate', 'lastUpdatedDate']).default('relevance'),
  sortOrder: z.enum(['ascending', 'descending']).default('descending'), page: z.number().int().nonnegative().default(0),
  pageSize: z.number().int().min(1).max(50).default(10), forceRefresh: z.boolean().default(false), mock: z.boolean().default(false)
})
export type ArxivSearchQuery = z.infer<typeof ArxivSearchQuerySchema>
export const ArxivSearchResultSchema = z.object({
  items: z.array(ArxivPaperMetadataSchema), total: z.number().int().nonnegative(), page: z.number().int().nonnegative(),
  pageSize: z.number().int().positive(), fromCache: z.boolean(), scope: z.literal('metadata_and_abstract_only')
})
export type ArxivSearchResult = z.infer<typeof ArxivSearchResultSchema>

export const MOCK_ARXIV_RESULTS: ArxivPaperMetadata[] = [
  {
    arxivId: '2301.07041', latestVersion: 2, title: 'A Tutorial on Mirror Descent and Convex Optimization',
    abstract: 'A self-contained treatment of mirror descent, its convergence proof, and relative smoothness.',
    authors: ['Ada Lovelace', 'Srinivasa Ramanujan'], categories: ['math.OC', 'cs.LG'], primaryCategory: 'math.OC',
    submittedAt: '2023-01-17T00:00:00.000Z', updatedAt: '2024-05-12T00:00:00.000Z',
    comment: 'Offline fixture', abstractUrl: 'https://arxiv.org/abs/2301.07041', pdfUrl: 'https://arxiv.org/pdf/2301.07041', sourceAvailable: true
  },
  {
    arxivId: '2402.01234', latestVersion: 1, title: 'Variational Inequalities Beyond Euclidean Geometry',
    abstract: 'Monotone variational inequalities studied using Bregman divergences.', authors: ['Emmy Noether'],
    categories: ['math.OC', 'math.FA'], primaryCategory: 'math.OC', submittedAt: '2024-02-02T00:00:00.000Z',
    updatedAt: '2024-02-02T00:00:00.000Z', abstractUrl: 'https://arxiv.org/abs/2402.01234',
    pdfUrl: 'https://arxiv.org/pdf/2402.01234', sourceAvailable: true
  }
]

export interface PaperProofAPI {
  app: {
    bootstrap(): Promise<AppState>
    getSettings(): Promise<AppSettings>
    saveSettings(settings: AppSettings): Promise<AppSettings>
    openExternal(url: string): Promise<{ opened: boolean }>
  }
  papers: {
    chooseAndImport(): Promise<ImportResult>
    createExample(): Promise<Paper>
    list(): Promise<Paper[]>
    rename(paperId: string, displayName: string): Promise<Paper>
    remove(paperId: string): Promise<{ removed: boolean }>
    files(paperId: string): Promise<PaperFile[]>
    readFile(paperId: string, path: string): Promise<{ content: string; hash: string; workspaceRevision: number }>
    writeFile(paperId: string, path: string, content: string): Promise<{ hash: string; savedAt: string; workspaceRevision: number }>
    pdf(paperId: string): Promise<{ base64?: string; exists: boolean }>
    renderPdfPage(paperId: string, page: number, dpi: number): Promise<{ base64: string; renderer: 'poppler' }>
    inverseSearch(paperId: string, page: number, x: number, y: number): Promise<PdfSourceLocation>
  }
  history: {
    list(paperId: string): Promise<WorkspaceVersion[]>
    diff(paperId: string, fromVersionId: string, toVersionId: string): Promise<WorkspaceVersionDiff>
    restore(paperId: string, versionId: string): Promise<{ workspaceRevision: number; restoredFiles: number }>
    restoreFile(paperId: string, versionId: string, path: string): Promise<{ workspaceRevision: number; restoredFile: string }>
  }
  providers: {
    list(): Promise<ProviderConfig[]>
    save(input: Omit<ProviderConfig, 'hasCredential' | 'builtIn' | 'updatedAt'> & { apiKey?: string }): Promise<ProviderConfig>
    remove(id: string): Promise<{ removed: boolean }>
    test(id: string): Promise<ProviderTestResult>
    send(input: AIRequest): Promise<AIResponse>
  }
  codex: {
    status(refreshToken?: boolean): Promise<CodexAccountStatus>
    login(): Promise<CodexLoginResult>
    logout(): Promise<{ loggedOut: boolean }>
    models(): Promise<CodexModel[]>
    send(input: CodexTurnRequest): Promise<CodexTurnResult>
    interrupt(): Promise<{ interrupted: boolean }>
  }
  selections: {
    create(input: Omit<SourceSelection, 'id' | 'paperVersionId' | 'workspaceRevision' | 'contentHash' | 'createdAt' | 'stale'>): Promise<SourceSelection>
    context(selectionId: string): Promise<ContextChunk[]>
  }
  annotations: {
    list(paperId: string): Promise<ReviewAnnotation[]>
    create(input: Omit<ReviewAnnotation, 'id' | 'createdAt' | 'updatedAt'>): Promise<ReviewAnnotation>
    update(id: string, input: Partial<Pick<ReviewAnnotation, 'title' | 'body' | 'severity' | 'status'>>): Promise<ReviewAnnotation>
    remove(id: string): Promise<{ removed: boolean }>
  }
  research: {
    listSkills(): Promise<MathSkillMetadata[]>
    synchronizeGlobalState(paperId: string): Promise<GlobalPaperState>
    getGlobalState(paperId: string): Promise<GlobalPaperState | undefined>
    buildContext(input: { selectionId: string; conversationId?: string; scope?: ResearchContext['scope'] }): Promise<ResearchContext>
    previewPrompt(input: { selectionId: string; skillId: string; question?: string; conversationId?: string; scope?: ResearchContext['scope'] }): Promise<PromptPreview>
    listConversations(paperId?: string): Promise<ResearchConversation[]>
    createConversation(input: { workspaceId: string; paperId?: string; title: string; codexThreadId?: string }): Promise<ResearchConversation>
    addMessage(input: Omit<ResearchMessage, 'id' | 'createdAt'>): Promise<ResearchMessage>
    submitManualResult(input: { taskId: string; kind: 'analysis' | 'candidate'; content: string }): Promise<McpTaskSnapshot>
  }
  mcp: {
    createTask(input: { selectionId: string; instruction: string; mode: TaskMode }): Promise<{ snapshot: McpTaskSnapshot; fixedPrompt: string }>
    getTask(taskId: string): Promise<McpTaskSnapshot>
    getLatestTask(paperId: string): Promise<McpTaskSnapshot | undefined>
    cancelTask(taskId: string): Promise<McpTaskSnapshot>
    status(): Promise<McpConnectionStatus>
    fixedPrompt(taskId: string): Promise<{ prompt: string; shortCode: string }>
    confirmCandidate(candidateId: string, replacementText: string): Promise<ApplyPatchResult>
    rejectCandidate(candidateId: string): Promise<McpTaskSnapshot>
  }
  compile: { run(paperId: string): Promise<CompileResult>; cancel(paperId: string): Promise<{ cancelled: boolean }> }
  patches: { list(paperId: string): Promise<EditPatch[]> }
  arxiv: {
    search(query: ArxivSearchQuery): Promise<ArxivSearchResult>
    importPaper(arxivId: string, version?: number, mock?: boolean): Promise<Paper>
    getPaper(arxivId: string, version?: number, mock?: boolean): Promise<ArxivPaperMetadata>
    listVersions(arxivId: string, mock?: boolean): Promise<Array<{ version: number; updatedAt: string }>>
    queueStatus(): Promise<{ queueLength: number; lastRequestAt?: string }>
    cancelTask(taskId: string): Promise<{ cancelled: boolean }>
  }
}
