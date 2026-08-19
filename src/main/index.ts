import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import {
  AIRequestSchema, AIResponseSchema, AppSettingsSchema, AppStateSchema, ApplyPatchResultSchema, ArxivPaperMetadataSchema, ArxivSearchQuerySchema,
  CodexAccountStatusSchema, CodexLoginResultSchema, CodexModelSchema, CodexTurnRequestSchema, CodexTurnResultSchema,
  ArxivSearchResultSchema, CompileResultSchema, ContextChunkSchema, EditPatchSchema, ImportResultSchema,
  GlobalPaperStateSchema, MathSkillMetadataSchema, McpConnectionStatusSchema, McpTaskSnapshotSchema, PaperFileSchema, PaperSchema, PdfSourceLocationSchema,
  PromptPreviewSchema, ProviderConfigSchema, ProviderTestResultSchema, ResearchContextSchema, ResearchConversationSchema, ResearchMessageSchema, ReviewAnnotationSchema, SourceSelectionSchema, TaskModeSchema
  , WorkspaceVersionDiffSchema, WorkspaceVersionSchema
} from '../shared/contracts'
import { IPC } from '../shared/ipc'
import { ArxivService } from './services/arxiv'
import { LatexCompiler } from './services/compiler'
import { ContextEngine } from './services/context'
import { PatchApplier } from './services/merge'
import { PaperProofMcpServer } from './services/mcp-server'
import { McpWorkflowService } from './services/mcp-workflow'
import { PaperStore } from './services/storage'
import { ResearchService } from './services/research'
import { ProviderService } from './services/provider-service'
import { CodexAppServer, resolveCodexExecutable } from './services/codex-app-server'

let mainWindow: BrowserWindow | undefined
let store: PaperStore
let compiler: LatexCompiler
let workflow: McpWorkflowService
let mcpServer: PaperProofMcpServer
let arxiv: ArxivService
let research: ResearchService
let providers: ProviderService
let codex: CodexAppServer
let shuttingDown = false
const currentDir = path.dirname(fileURLToPath(import.meta.url))

const pair = z.object({ paperId: z.string().uuid(), path: z.string().min(1).max(1_000) })
const paperId = z.object({ paperId: z.string().uuid() })

async function initialize(): Promise<void> {
  const root = process.env.PAPERPROOF_DATA_ROOT || path.join(app.getPath('userData'), 'PaperProofStudio')
  store = new PaperStore(root); await store.init()
  compiler = new LatexCompiler(store)
  const context = new ContextEngine(store); const patchApplier = new PatchApplier(store)
  arxiv = new ArxivService(store); mcpServer = new PaperProofMcpServer()
  workflow = new McpWorkflowService(store, context, compiler, patchApplier, () => mcpServer.getShortCode(), () => mcpServer.status())
  research = new ResearchService(store)
  providers = new ProviderService(store)
  codex = new CodexAppServer(resolveCodexExecutable(app.isPackaged), path.join(root, 'codex-home'), root)
  mcpServer.attach(workflow)
  await mcpServer.start().catch((error) => console.error('[Observable Universe MCP startup failed]', error))
  if (!store.listPapers().length) await store.createExample()
  registerIpc(context)
}

function handle<TInput, TOutput>(channel: string, inputSchema: z.ZodType<TInput>, outputSchema: z.ZodType<TOutput>, operation: (input: TInput) => Promise<TOutput> | TOutput): void {
  ipcMain.handle(channel, async (_event, raw: unknown) => outputSchema.parse(await operation(inputSchema.parse(raw))))
}
function noInput<TOutput>(channel: string, outputSchema: z.ZodType<TOutput>, operation: () => Promise<TOutput> | TOutput): void { ipcMain.handle(channel, async () => outputSchema.parse(await operation())) }

function registerIpc(context: ContextEngine): void {
  noInput(IPC.bootstrap, AppStateSchema, () => ({ papers: store.listPapers(), settings: store.getSettings(), latexAvailable: Boolean(compiler.executable), dataRoot: store.dataRoot, mcp: mcpServer.status() }))
  noInput(IPC.settingsGet, AppSettingsSchema, () => store.getSettings())
  handle(IPC.settingsSave, AppSettingsSchema, AppSettingsSchema, (settings) => store.saveSettings(settings))
  handle(IPC.openExternal, z.object({ url: z.literal('https://chatgpt.com/') }), z.object({ opened: z.boolean() }), async ({ url }) => { await shell.openExternal(url); return { opened: true } })
  noInput(IPC.papersList, z.array(PaperSchema), () => store.listPapers())
  noInput(IPC.papersExample, PaperSchema, () => store.createExample())
  noInput(IPC.papersImport, ImportResultSchema, async () => {
    const mode = await dialog.showMessageBox(mainWindow!, {
      type: 'question', title: '导入论文', message: '请选择导入方式',
      detail: '单个 LaTeX 文件请选择“文件”；包含图片、参考文献和多个 TeX 文件的工程请选择“文件夹”。',
      buttons: ['选择文件（.tex / .zip / .pdf）', '选择 LaTeX 工程文件夹', '取消'], defaultId: 0, cancelId: 2, noLink: true
    })
    if (mode.response === 2) return { status: 'cancelled' as const }
    const selection = mode.response === 0
      ? await dialog.showOpenDialog(mainWindow!, { title: '导入 TeX、ZIP 或 PDF 文件', properties: ['openFile'], filters: [{ name: 'Paper projects', extensions: ['tex', 'zip', 'pdf'] }, { name: 'All files', extensions: ['*'] }] })
      : await dialog.showOpenDialog(mainWindow!, { title: '导入 LaTeX 工程文件夹', properties: ['openDirectory'] })
    if (selection.canceled || !selection.filePaths[0]) return { status: 'cancelled' as const }
    const result = await store.importPath(selection.filePaths[0]); return result.paper ? { status: 'imported' as const, paper: result.paper } : { status: 'duplicate' as const, duplicatePaperId: result.duplicatePaperId }
  })
  handle(IPC.papersRename, z.object({ paperId: z.string().uuid(), displayName: z.string().trim().min(1).max(200) }), PaperSchema, ({ paperId: id, displayName }) => store.renamePaper(id, displayName))
  handle(IPC.papersRemove, paperId, z.object({ removed: z.boolean() }), async ({ paperId: id }) => ({ removed: await store.removePaper(id) }))
  handle(IPC.filesList, paperId, z.array(PaperFileSchema), ({ paperId: id }) => store.listFiles(id))
  handle(IPC.filesRead, pair, z.object({ content: z.string(), hash: z.string(), workspaceRevision: z.number().int().nonnegative() }), ({ paperId: id, path: file }) => store.readFile(id, file))
  handle(IPC.filesWrite, pair.extend({ content: z.string().max(10_000_000) }), z.object({ hash: z.string(), savedAt: z.string(), workspaceRevision: z.number().int().nonnegative() }), ({ paperId: id, path: file, content }) => store.writeFile(id, file, content))
  handle(IPC.pdfRead, paperId, z.object({ base64: z.string().optional(), exists: z.boolean() }), async ({ paperId: id }) => { const target = store.resolveCompiledPdf(id); try { return { base64: (await fs.readFile(target)).toString('base64'), exists: true } } catch { return { exists: false } } })
  handle(IPC.pdfRenderPage, z.object({ paperId: z.string().uuid(), page: z.number().int().positive(), dpi: z.number().int().min(96).max(600) }), z.object({ base64: z.string(), renderer: z.literal('poppler') }), ({ paperId: id, page, dpi }) => compiler.renderPdfPage(id, page, dpi))
  handle(IPC.pdfInverseSearch, z.object({ paperId: z.string().uuid(), page: z.number().int().positive(), x: z.number().finite().nonnegative(), y: z.number().finite().nonnegative() }), PdfSourceLocationSchema, ({ paperId: id, page, x, y }) => compiler.inverseSearch(id, page, x, y))
  handle(IPC.historyList, paperId, z.array(WorkspaceVersionSchema), ({ paperId: id }) => store.listWorkspaceVersions(id))
  handle(IPC.historyDiff, z.object({ paperId: z.string().uuid(), fromVersionId: z.string().uuid(), toVersionId: z.string().uuid() }), WorkspaceVersionDiffSchema, ({ paperId: id, fromVersionId, toVersionId }) => store.diffWorkspaceVersions(id, fromVersionId, toVersionId))
  handle(IPC.historyRestore, z.object({ paperId: z.string().uuid(), versionId: z.string().uuid() }), z.object({ workspaceRevision: z.number().int().nonnegative(), restoredFiles: z.number().int().nonnegative() }), ({ paperId: id, versionId }) => store.restoreWorkspaceVersion(id, versionId))
  handle(IPC.historyRestoreFile, z.object({ paperId: z.string().uuid(), versionId: z.string().uuid(), path: z.string().min(1).max(1_000) }), z.object({ workspaceRevision: z.number().int().nonnegative(), restoredFile: z.string() }), ({ paperId: id, versionId, path: file }) => store.restoreWorkspaceFileVersion(id, versionId, file))
  noInput(IPC.providersList, z.array(ProviderConfigSchema), () => providers.list())
  handle(IPC.providersSave, ProviderConfigSchema.omit({ hasCredential: true, builtIn: true, updatedAt: true }).extend({ apiKey: z.string().max(20_000).optional() }), ProviderConfigSchema, (input) => providers.save(input))
  handle(IPC.providersRemove, z.object({ id: z.string().min(1).max(100) }), z.object({ removed: z.boolean() }), ({ id }) => providers.remove(id))
  handle(IPC.providersTest, z.object({ id: z.string().min(1).max(100) }), ProviderTestResultSchema, ({ id }) => providers.test(id))
  handle(IPC.providersSend, AIRequestSchema, AIResponseSchema, (input) => providers.send(input))
  handle(IPC.codexStatus, z.object({ refreshToken: z.boolean().optional() }), CodexAccountStatusSchema, ({ refreshToken }) => codex.status(refreshToken))
  noInput(IPC.codexLogin, CodexLoginResultSchema, async () => {
    const result = await codex.startLogin()
    const loginUrl = new URL(result.authUrl)
    if (loginUrl.protocol !== 'https:' || !['chatgpt.com', 'auth.openai.com'].includes(loginUrl.hostname)) throw new Error('Codex returned an unexpected login URL')
    await shell.openExternal(result.authUrl)
    return result
  })
  noInput(IPC.codexLogout, z.object({ loggedOut: z.boolean() }), async () => { await codex.logout(); return { loggedOut: true } })
  noInput(IPC.codexModels, z.array(CodexModelSchema), () => codex.models())
  handle(IPC.codexSend, CodexTurnRequestSchema, CodexTurnResultSchema, (input) => codex.sendTurn(input))
  noInput(IPC.codexInterrupt, z.object({ interrupted: z.boolean() }), async () => ({ interrupted: await codex.interrupt() }))
  handle(IPC.selectionCreate, SourceSelectionSchema.omit({ id: true, paperVersionId: true, workspaceRevision: true, contentHash: true, createdAt: true, stale: true }), SourceSelectionSchema, (input) => store.createSelection(input))
  handle(IPC.selectionContext, z.object({ selectionId: z.string().uuid() }), z.array(ContextChunkSchema), ({ selectionId }) => context.build(selectionId))
  handle(IPC.annotationsList, paperId, z.array(ReviewAnnotationSchema), ({ paperId: id }) => store.listReviewAnnotations(id))
  handle(IPC.annotationsCreate, ReviewAnnotationSchema.omit({ id: true, createdAt: true, updatedAt: true }), ReviewAnnotationSchema, (input) => store.createReviewAnnotation(input))
  handle(IPC.annotationsUpdate, z.object({ id: z.string().uuid(), title: z.string().trim().min(1).max(300).optional(), body: z.string().max(20_000).optional(), severity: z.enum(['info', 'warning', 'error']).optional(), status: z.enum(['open', 'in_progress', 'resolved', 'dismissed']).optional() }), ReviewAnnotationSchema, ({ id, ...input }) => store.updateReviewAnnotation(id, input))
  handle(IPC.annotationsRemove, z.object({ id: z.string().uuid() }), z.object({ removed: z.boolean() }), async ({ id }) => ({ removed: await store.removeReviewAnnotation(id) }))
  noInput(IPC.researchSkills, z.array(MathSkillMetadataSchema), () => research.listSkills())
  handle(IPC.researchGlobalSync, paperId, GlobalPaperStateSchema, ({ paperId: id }) => research.globalState.synchronize(id))
  handle(IPC.researchGlobalGet, paperId, GlobalPaperStateSchema.optional(), ({ paperId: id }) => research.globalState.get(id))
  handle(IPC.researchContextBuild, z.object({ selectionId: z.string().uuid(), conversationId: z.string().uuid().optional(), scope: z.enum(['selection', 'nearby', 'structural', 'custom']).optional() }), ResearchContextSchema, (input) => research.buildContext(input))
  handle(IPC.researchPromptPreview, z.object({ selectionId: z.string().uuid(), skillId: z.string().min(1), question: z.string().max(20_000).optional(), conversationId: z.string().uuid().optional(), scope: z.enum(['selection', 'nearby', 'structural', 'custom']).optional() }), PromptPreviewSchema, (input) => research.previewPrompt(input))
  handle(IPC.researchConversationList, z.object({ paperId: z.string().uuid().optional() }), z.array(ResearchConversationSchema), ({ paperId: id }) => research.listConversations(id))
  handle(IPC.researchConversationCreate, z.object({ workspaceId: z.string().min(1), paperId: z.string().uuid().optional(), title: z.string().trim().min(1).max(200), codexThreadId: z.string().max(500).optional() }), ResearchConversationSchema, (input) => research.createConversation(input))
  handle(IPC.researchMessageAdd, ResearchMessageSchema.omit({ id: true, createdAt: true }), ResearchMessageSchema, (input) => research.addMessage(input))
  handle(IPC.researchManualSubmit, z.object({ taskId: z.string().uuid(), kind: z.enum(['analysis', 'candidate']), content: z.string().min(1).max(2_000_000) }), McpTaskSnapshotSchema, ({ taskId, kind, content }) => workflow.submitLocalResult(taskId, kind, content))
  handle(IPC.mcpTaskCreate, z.object({ selectionId: z.string().uuid(), instruction: z.string().min(1).max(20_000), mode: TaskModeSchema }), z.object({ snapshot: McpTaskSnapshotSchema, fixedPrompt: z.string() }), (input) => workflow.createTask(input))
  handle(IPC.mcpTaskGet, z.object({ taskId: z.string().uuid() }), McpTaskSnapshotSchema, ({ taskId }) => workflow.snapshot(taskId))
  handle(IPC.mcpTaskLatest, paperId, McpTaskSnapshotSchema.optional(), ({ paperId: id }) => workflow.latest(id))
  handle(IPC.mcpTaskCancel, z.object({ taskId: z.string().uuid() }), McpTaskSnapshotSchema, ({ taskId }) => workflow.cancel(taskId))
  noInput(IPC.mcpStatus, McpConnectionStatusSchema, () => mcpServer.status())
  handle(IPC.mcpFixedPrompt, z.object({ taskId: z.string().uuid() }), z.object({ prompt: z.string(), shortCode: z.string() }), ({ taskId }) => ({ prompt: workflow.buildFixedPrompt(taskId), shortCode: mcpServer.getShortCode() }))
  handle(IPC.mcpCandidateConfirm, z.object({ candidateId: z.string().uuid(), replacementText: z.string().max(2_000_000) }), ApplyPatchResultSchema, ({ candidateId, replacementText }) => workflow.confirmCandidate(candidateId, replacementText))
  handle(IPC.mcpCandidateReject, z.object({ candidateId: z.string().uuid() }), McpTaskSnapshotSchema, ({ candidateId }) => workflow.rejectCandidate(candidateId))
  handle(IPC.compileRun, paperId, CompileResultSchema, ({ paperId: id }) => compiler.compile(id))
  handle(IPC.compileCancel, paperId, z.object({ cancelled: z.boolean() }), async ({ paperId: id }) => ({ cancelled: await compiler.cancel(id) }))
  handle(IPC.patchList, paperId, z.array(EditPatchSchema), ({ paperId: id }) => store.listPatches(id))
  handle(IPC.arxivSearch, ArxivSearchQuerySchema, ArxivSearchResultSchema, (query) => arxiv.search(query))
  handle(IPC.arxivImport, z.object({ arxivId: z.string(), version: z.number().int().positive().optional(), mock: z.boolean().optional() }), PaperSchema, async ({ arxivId, version, mock }) => { const paper = await arxiv.importPaper(arxivId, version, mock); if (paper.mainFile) void compiler.compile(paper.id); return paper })
  handle(IPC.arxivGet, z.object({ arxivId: z.string(), version: z.number().int().positive().optional(), mock: z.boolean().optional() }), ArxivPaperMetadataSchema, ({ arxivId, version, mock }) => arxiv.getPaper(arxivId, version, mock))
  handle(IPC.arxivVersions, z.object({ arxivId: z.string(), mock: z.boolean().optional() }), z.array(z.object({ version: z.number(), updatedAt: z.string() })), ({ arxivId, mock }) => arxiv.listVersions(arxivId, mock))
  noInput(IPC.arxivQueue, z.object({ queueLength: z.number(), lastRequestAt: z.string().optional() }), () => arxiv.scheduler.getStatus())
  handle(IPC.arxivCancel, z.object({ taskId: z.string() }), z.object({ cancelled: z.boolean() }), ({ taskId }) => ({ cancelled: arxiv.scheduler.cancel(taskId) }))
}

function createWindow(): void {
  mainWindow = new BrowserWindow({ width: 1720, height: 1040, minWidth: 1180, minHeight: 720, show: false, titleBarStyle: 'hiddenInset', backgroundColor: '#0b1020', webPreferences: { preload: path.join(currentDir, '../preload/index.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } })
  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, url) => { const current = mainWindow?.webContents.getURL(); if (url !== current) event.preventDefault() })
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void mainWindow.loadFile(path.join(currentDir, '../renderer/index.html'))
}

process.on('uncaughtException', (error) => console.error('[Observable Universe uncaught exception]', error))
process.on('unhandledRejection', (error) => console.error('[Observable Universe unhandled rejection]', error))
app.whenReady().then(async () => { app.setAppUserModelId('studio.paperproof.app'); await initialize(); createWindow(); app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() }) }).catch((error) => { console.error('[Observable Universe startup failed]', error); app.exit(1) })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('before-quit', (event) => {
  if (shuttingDown) return
  event.preventDefault(); shuttingDown = true
  void Promise.allSettled([mcpServer?.stop(), codex?.stop()]).finally(() => { store?.close(); app.quit() })
})
