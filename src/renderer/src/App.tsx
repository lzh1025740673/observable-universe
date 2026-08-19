import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Editor, { type OnMount } from '@monaco-editor/react'
import { diffLines } from 'diff'
import type { editor } from 'monaco-editor'
import { PdfPreview } from './PdfPreview'
import type {
  AppSettings, ArxivPaperMetadata, CodexAccountStatus, CodexModel, CompileDiagnostic, CompileResult, McpConnectionStatus, McpTaskSnapshot,
  MathSkillMetadata, Paper, PaperFile, PdfAnchor, ProviderConfig, ReviewAnnotation, SourceSelection, TaskMode, WorkspaceVersion, WorkspaceVersionDiff
} from '../../shared/contracts'

type View = 'workspace' | 'arxiv' | 'settings'
type UpperTab = 'original' | 'candidate'
type SelectionDraft = { selectedText: string; startLine: number; endLine: number; startColumn: number; endColumn: number }
type Toast = { id: number; tone: 'ok' | 'error' | 'info'; text: string }
const PANEL_LABELS = ['论文资料库', 'LaTeX 代码', 'PDF 预览', 'MCP 协作'] as const

export default function App() {
  const [papers, setPapers] = useState<Paper[]>([])
  const [activePaperId, setActivePaperId] = useState('')
  const [activeFile, setActiveFile] = useState('')
  const [files, setFiles] = useState<PaperFile[]>([])
  const [content, setContent] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [workspaceRevision, setWorkspaceRevision] = useState(0)
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty'>('saved')
  const [settings, setSettings] = useState<AppSettings>({ theme: 'dark', autoCompile: true, panelWidths: [16, 34, 27, 23] })
  const [view, setView] = useState<View>('workspace')
  const [selection, setSelection] = useState<SourceSelection>()
  const [taskSnapshot, setTaskSnapshot] = useState<McpTaskSnapshot>()
  const [upperTab, setUpperTab] = useState<UpperTab>(() => localStorage.getItem('paperproof:ai-upper-tab') === 'candidate' ? 'candidate' : 'original')
  const [candidateText, setCandidateText] = useState('')
  const [instruction, setInstruction] = useState('保持现有符号和 LaTeX 结构，改进这段文字的严谨性与清晰度。')
  const [taskMode, setTaskMode] = useState<TaskMode>('revise')
  const [fixedPrompt, setFixedPrompt] = useState('')
  const [mcpStatus, setMcpStatus] = useState<McpConnectionStatus>({ running: false, endpoint: '', transport: 'streamable-http', shortCode: '', callsThisMinute: 0, remoteConnectionRequired: true })
  const [compile, setCompile] = useState<CompileResult>()
  const [pdf, setPdf] = useState('')
  const [pdfZoom, setPdfZoom] = useState(100)
  const [pdfFitRequest, setPdfFitRequest] = useState(0)
  const [pdfTool, setPdfTool] = useState<'navigate' | 'text' | 'region'>('navigate')
  const [annotations, setAnnotations] = useState<ReviewAnnotation[]>([])
  const [annotationPanelOpen, setAnnotationPanelOpen] = useState(false)
  const [focusedAnnotationId, setFocusedAnnotationId] = useState<string>()
  const [annotationDraft, setAnnotationDraft] = useState<{ anchor: PdfAnchor; sourceFile?: string; sourceLine?: number; sourceColumn?: number; title: string; body: string; severity: ReviewAnnotation['severity'] }>()
  const [busy, setBusy] = useState('')
  const [toasts, setToasts] = useState<Toast[]>([])
  const [fullPanel, setFullPanel] = useState<number>()
  const [hiddenPanels, setHiddenPanels] = useState<Set<number>>(() => readNumberSet('paperproof:hidden-panels'))
  const [layoutLocked, setLayoutLocked] = useState(() => localStorage.getItem('paperproof:layout-locked') !== 'false')
  const [latexFontSize, setLatexFontSize] = useState(() => clamp(Number(localStorage.getItem('paperproof:latex-font-size')) || 15, 11, 28))
  const [mcpFontScale, setMcpFontScale] = useState(() => clamp(Number(localStorage.getItem('paperproof:mcp-font-scale')) || 120, 90, 180))
  const [rightSplit, setRightSplit] = useState(() => clamp(Number(localStorage.getItem('paperproof:right-split')) || 56, 30, 75))
  const [advancedOpen, setAdvancedOpen] = useState(() => localStorage.getItem('paperproof:ai-advanced-open') === 'true')
  const [skills, setSkills] = useState<MathSkillMetadata[]>([])
  const [skillId, setSkillId] = useState('verify-proof')
  const [researchPrompt, setResearchPrompt] = useState('')
  const [manualResult, setManualResult] = useState('')
  const [versions, setVersions] = useState<WorkspaceVersion[]>([])
  const [restorePreview, setRestorePreview] = useState<{ version: WorkspaceVersion; diff: WorkspaceVersionDiff }>()
  const [providers, setProviders] = useState<ProviderConfig[]>([])
  const [providerId, setProviderId] = useState('openai')
  const [paperMenu, setPaperMenu] = useState<{ paperId: string; x: number; y: number }>()
  const [codexStatus, setCodexStatus] = useState<CodexAccountStatus>({ available: false, running: false, loggedIn: false })
  const [codexModels, setCodexModels] = useState<CodexModel[]>([])
  const [codexModel, setCodexModel] = useState('')
  const [codexEffort, setCodexEffort] = useState<'low' | 'medium' | 'high' | 'xhigh'>('medium')

  const editorRef = useRef<editor.IStandaloneCodeEditor | undefined>(undefined)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const compileTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const selectionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const captureSelectionRef = useRef<((draft: SelectionDraft, editorContent: string) => Promise<void>) | undefined>(undefined)
  const lastSelectionKey = useRef('')
  const loadedCandidateId = useRef('')
  const pendingPdfJump = useRef<{ sourceFile: string; line: number; column?: number } | undefined>(undefined)
  const toastId = useRef(0)
  const activePaper = papers.find((paper) => paper.id === activePaperId)
  const dirty = content !== savedContent

  const toast = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = ++toastId.current
    setToasts((items) => [...items, { id, text, tone }])
    setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 4400)
  }, [])

  const refreshPapers = useCallback(async (selectId?: string) => {
    const list = await window.paperProof.papers.list(); setPapers(list)
    const id = selectId || activePaperId || list[0]?.id; if (id) setActivePaperId(id)
  }, [activePaperId])

  useEffect(() => {
    void window.paperProof.app.bootstrap().then((state) => {
      setPapers(state.papers); setSettings(state.settings); setMcpStatus(state.mcp)
      if (state.papers[0]) setActivePaperId(state.papers[0].id)
    }).catch((error) => toast(String(error), 'error'))
  }, [toast])
  useEffect(() => { document.documentElement.dataset.theme = settings.theme }, [settings.theme])
  useEffect(() => { localStorage.setItem('paperproof:hidden-panels', JSON.stringify([...hiddenPanels])) }, [hiddenPanels])
  useEffect(() => { localStorage.setItem('paperproof:layout-locked', String(layoutLocked)) }, [layoutLocked])
  useEffect(() => { localStorage.setItem('paperproof:latex-font-size', String(latexFontSize)) }, [latexFontSize])
  useEffect(() => { localStorage.setItem('paperproof:mcp-font-scale', String(mcpFontScale)) }, [mcpFontScale])
  useEffect(() => { localStorage.setItem('paperproof:right-split', String(rightSplit)) }, [rightSplit])
  useEffect(() => { localStorage.setItem('paperproof:ai-upper-tab', upperTab) }, [upperTab])
  useEffect(() => { localStorage.setItem('paperproof:ai-advanced-open', String(advancedOpen)) }, [advancedOpen])
  useEffect(() => { const close = () => setPaperMenu(undefined); window.addEventListener('pointerdown', close); window.addEventListener('blur', close); return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('blur', close) } }, [])
  useEffect(() => { void window.paperProof.research.listSkills().then(setSkills).catch((error) => toast(String(error), 'error')) }, [toast])
  useEffect(() => { void window.paperProof.providers.list().then((items) => { setProviders(items); const configured = items.find((item) => item.hasCredential && item.enabled); if (configured) setProviderId(configured.id) }).catch((error) => toast(String(error), 'error')) }, [toast, view])
  useEffect(() => {
    void window.paperProof.codex.status().then(async (status) => {
      setCodexStatus(status)
      if (!status.loggedIn) return
      const models = await window.paperProof.codex.models(); setCodexModels(models)
      setCodexModel(models.find((model) => model.isDefault)?.id || models[0]?.id || '')
    }).catch(() => undefined)
  }, [view])

  useEffect(() => {
    if (!activePaperId) return
    void window.paperProof.papers.files(activePaperId).then((tree) => {
      setFiles(tree); const paper = papers.find((item) => item.id === activePaperId); const flat = flattenFiles(tree)
      setActiveFile(paper?.mainFile && flat.includes(paper.mainFile) ? paper.mainFile : flat.find((file) => file.endsWith('.tex')) || '')
      setSelection(undefined); setTaskSnapshot(undefined); setFixedPrompt(''); setCandidateText(''); setRestorePreview(undefined); loadedCandidateId.current = ''
    })
    void window.paperProof.mcp.getLatestTask(activePaperId).then((snapshot) => {
      if (snapshot) { setTaskSnapshot(snapshot); setSelection(snapshot.selection); if (snapshot.candidate) { setCandidateText(snapshot.candidate.replacementText); setUpperTab('candidate'); loadedCandidateId.current = snapshot.candidate.id } else setUpperTab('original') }
    }).catch(() => undefined)
    void window.paperProof.history.list(activePaperId).then(setVersions).catch(() => setVersions([]))
    void window.paperProof.annotations.list(activePaperId).then(setAnnotations).catch(() => setAnnotations([]))
    setAnnotationDraft(undefined); setFocusedAnnotationId(undefined); setPdfTool('navigate')
  }, [activePaperId, papers])

  useEffect(() => {
    if (!activePaperId || !activeFile) { setContent(''); setSavedContent(''); return }
    void window.paperProof.papers.readFile(activePaperId, activeFile).then((result) => {
      setContent(result.content); setSavedContent(result.content); setWorkspaceRevision(result.workspaceRevision); setSaveState('saved'); lastSelectionKey.current = ''
      const jump = pendingPdfJump.current
      if (jump?.sourceFile === activeFile) setTimeout(() => { editorRef.current?.setPosition({ lineNumber: jump.line, column: Math.max(1, (jump.column ?? 0) + 1) }); editorRef.current?.revealLineInCenter(jump.line); editorRef.current?.focus(); pendingPdfJump.current = undefined }, 80)
    }).catch((error) => toast(String(error), 'error'))
  }, [activePaperId, activeFile, toast])
  useEffect(() => { if (activePaperId) void loadPdf(activePaperId) }, [activePaperId])

  const persistSource = useCallback(async (nextContent: string, compileAfter: boolean, showToast = false) => {
    if (!activePaperId || !activeFile || nextContent === savedContent) return
    setSaveState('saving')
    try {
      const result = await window.paperProof.papers.writeFile(activePaperId, activeFile, nextContent)
      setContent(nextContent); setSavedContent(nextContent); setWorkspaceRevision(result.workspaceRevision); setSaveState('saved')
      setVersions(await window.paperProof.history.list(activePaperId))
      if (showToast) toast(`源文件已保存 · r${result.workspaceRevision}`, 'ok')
      if (compileAfter && settings.autoCompile && activePaper?.mainFile === activeFile) {
        clearTimeout(compileTimer.current); compileTimer.current = setTimeout(() => void runCompile(), 900)
      }
    } catch (error) { setSaveState('dirty'); toast(String(error), 'error'); throw error }
  }, [activeFile, activePaper?.mainFile, activePaperId, savedContent, settings.autoCompile, toast])

  useEffect(() => {
    if (!dirty) return
    setSaveState('dirty'); clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => void persistSource(content, true), 750)
    return () => clearTimeout(saveTimer.current)
  }, [content, dirty, persistSource])

  const loadPdf = async (paperId: string) => { const result = await window.paperProof.papers.pdf(paperId); setPdf(result.base64 ? `data:application/pdf;base64,${result.base64}` : '') }
  const jumpToSource = useCallback(async (sourceFile: string, line: number, column?: number) => {
    pendingPdfJump.current = { sourceFile, line, column }
    if (activeFile === sourceFile) {
      editorRef.current?.setPosition({ lineNumber: line, column: Math.max(1, column ?? 1) })
      editorRef.current?.revealLineInCenter(line)
      editorRef.current?.focus()
      pendingPdfJump.current = undefined
    } else setActiveFile(sourceFile)
  }, [activeFile])
  const inverseSearchPdf = async (page: number, x: number, y: number, selectedText: string) => {
    if (!activePaperId) return
    try {
      const location = await window.paperProof.papers.inverseSearch(activePaperId, page, x, y)
      await jumpToSource(location.sourceFile, location.line, Math.max(1, (location.column ?? 0) + 1))
      toast(selectedText ? `已从 PDF 定位到 ${location.sourceFile}:${location.line} · “${selectedText.slice(0, 28)}${selectedText.length > 28 ? '…' : ''}”` : `已从 PDF 点击定位到 ${location.sourceFile}:${location.line}`, 'ok')
      return location
    } catch (error) { toast(String(error).replace(/^Error:\s*/, ''), 'error'); throw error }
  }
  const runCompile = async () => {
    if (!activePaperId) return
    await persistSource(content, false); setBusy('compile')
    try {
      const result = await window.paperProof.compile.run(activePaperId); setCompile(result)
      if (result.pdfAvailable) await loadPdf(activePaperId)
      const message = result.status === 'success' ? `PDF 编译成功 · ${result.summary.warnings} 个警告`
        : result.status === 'timed_out' ? '编译长时间无响应，已自动停止；请查看诊断中心'
          : result.status === 'cancelled' ? '编译已取消'
            : result.status === 'unavailable' ? result.log : '编译失败，已保留上次成功的 PDF'
      toast(message, result.status === 'success' ? 'ok' : result.status === 'cancelled' ? 'info' : 'error')
    } finally { setBusy('') }
  }
  const cancelCompile = async () => {
    if (!activePaperId) return
    const result = await window.paperProof.compile.cancel(activePaperId)
    toast(result.cancelled ? '正在终止完整 LaTeX 进程树…' : '当前没有运行中的编译', result.cancelled ? 'info' : 'error')
  }
  const draftPdfAnnotation = async (anchor: PdfAnchor) => {
    if (!activePaperId) return
    let source: { sourceFile: string; line: number; column?: number } | undefined
    try { source = await window.paperProof.papers.inverseSearch(activePaperId, anchor.page, anchor.x + anchor.width / 2, anchor.y + anchor.height / 2) } catch { /* PDF-only annotations are valid. */ }
    const title = anchor.selectedText ? anchor.selectedText.replace(/\s+/g, ' ').slice(0, 72) : anchor.kind === 'region' ? `检查第 ${anchor.page} 页区域` : `第 ${anchor.page} 页标记`
    setAnnotationDraft({ anchor, sourceFile: source?.sourceFile, sourceLine: source?.line, sourceColumn: source?.column, title, body: '', severity: 'warning' })
    setAnnotationPanelOpen(true)
  }
  const savePdfAnnotation = async () => {
    if (!activePaperId || !annotationDraft?.title.trim()) return
    const created = await window.paperProof.annotations.create({ paperId: activePaperId, anchor: annotationDraft.anchor, sourceFile: annotationDraft.sourceFile, sourceLine: annotationDraft.sourceLine, sourceColumn: annotationDraft.sourceColumn, title: annotationDraft.title.trim(), body: annotationDraft.body.trim(), severity: annotationDraft.severity, status: 'open', workspaceRevision })
    setAnnotations((items) => [created, ...items]); setFocusedAnnotationId(created.id); setAnnotationDraft(undefined); setPdfTool('navigate')
    toast(`PDF 任务已创建${created.sourceFile ? ` · ${created.sourceFile}:${created.sourceLine}` : ' · 仅绑定 PDF'}`, 'ok')
  }
  const updatePdfAnnotation = async (id: string, input: Partial<Pick<ReviewAnnotation, 'status' | 'severity' | 'title' | 'body'>>) => {
    const updated = await window.paperProof.annotations.update(id, input)
    setAnnotations((items) => items.map((item) => item.id === id ? updated : item))
  }
  const removePdfAnnotation = async (id: string) => {
    await window.paperProof.annotations.remove(id); setAnnotations((items) => items.filter((item) => item.id !== id)); if (focusedAnnotationId === id) setFocusedAnnotationId(undefined)
  }
  const selectPdfAnnotation = (annotation: ReviewAnnotation) => {
    setFocusedAnnotationId(annotation.id)
    if (annotation.sourceFile && annotation.sourceLine) void jumpToSource(annotation.sourceFile, annotation.sourceLine, annotation.sourceColumn ? annotation.sourceColumn + 1 : 1)
  }

  const captureSelection = useCallback(async (draft: SelectionDraft, editorContent: string) => {
    if (!activePaperId || !activeFile) return
    const key = `${activePaperId}:${activeFile}:${draft.startLine}:${draft.startColumn}:${draft.endLine}:${draft.endColumn}:${draft.selectedText}`
    if (lastSelectionKey.current === key) return
    lastSelectionKey.current = key
    try {
      // Saving here binds the selection to what is visibly selected. It deliberately does not compile or call MCP.
      if (editorContent !== savedContent) await persistSource(editorContent, false)
      const created = await window.paperProof.selections.create({ ...draft, paperId: activePaperId, sourceFile: activeFile })
      setSelection(created); setTaskSnapshot(undefined); setFixedPrompt(''); setCandidateText(''); loadedCandidateId.current = ''
      setUpperTab('original')
      void window.paperProof.selections.context(created.id)
      toast(`选区已进入右上窗口 · r${created.workspaceRevision}（未调用 AI）`, 'ok')
    } catch (error) { lastSelectionKey.current = ''; toast(`保存选区失败：${String(error)}`, 'error') }
  }, [activeFile, activePaperId, persistSource, savedContent, toast])
  useEffect(() => { captureSelectionRef.current = captureSelection }, [captureSelection])

  const onEditorMount: OnMount = (instance, monaco) => {
    editorRef.current = instance
    monaco.languages.registerCompletionItemProvider('latex', { provideCompletionItems: () => ({ suggestions: ['section', 'subsection', 'begin', 'label', 'ref', 'eqref', 'cite', 'frac'].map((command) => ({ label: `\\${command}`, kind: monaco.languages.CompletionItemKind.Keyword, insertText: command === 'begin' ? '\\begin{${1:environment}}\n\t$0\n\\end{${1:environment}}' : `\\${command}{\${1}}`, insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, range: undefined as never })) }) })
    instance.onDidChangeCursorSelection(({ selection: range }) => {
      const model = instance.getModel(); const selectedText = model?.getValueInRange(range) || ''
      clearTimeout(selectionTimer.current)
      if (!selectedText.trim()) return
      const draft = { selectedText, startLine: range.startLineNumber, endLine: range.endLineNumber, startColumn: range.startColumn, endColumn: range.endColumn }
      const editorContent = model?.getValue() || ''
      selectionTimer.current = setTimeout(() => void captureSelectionRef.current?.(draft, editorContent), 140)
    })
  }

  const createTask = async () => {
    if (!selection) { toast('请先在 LaTeX 编辑器中框选文本', 'error'); return }
    if (!instruction.trim()) { toast('请填写处理要求', 'error'); return }
    setBusy('task')
    try {
      const result = await window.paperProof.mcp.createTask({ selectionId: selection.id, instruction: instruction.trim(), mode: taskMode })
      setTaskSnapshot(result.snapshot); setFixedPrompt(result.fixedPrompt); setUpperTab('original')
      toast('待处理任务已创建；现在把固定触发语发送给 ChatGPT', 'ok')
    } catch (error) { toast(`${String(error)}。如果已编辑源文，请重新框选。`, 'error') }
    finally { setBusy('') }
  }

  const prepareResearchPrompt = async () => {
    if (!selection || !activePaperId) { toast('请先在 LaTeX 编辑器中框选文字', 'error'); return }
    setBusy('research')
    try {
      const global = await window.paperProof.research.synchronizeGlobalState(activePaperId)
      const preview = await window.paperProof.research.previewPrompt({ selectionId: selection.id, skillId, question: instruction.trim(), scope: 'nearby' })
      setResearchPrompt(preview.prompt)
      toast(`研究上下文已准备 · ${global.lastSync?.mode || 'CURRENT'} · r${preview.workspaceRevision}`, 'ok')
    } catch (error) { toast(String(error), 'error') }
    finally { setBusy('') }
  }

  const copyResearchPrompt = async (open = false) => {
    if (!researchPrompt) return
    await navigator.clipboard.writeText(researchPrompt)
    if (open) await window.paperProof.app.openExternal('https://chatgpt.com/')
    toast(open ? '研究提示词已复制并打开 ChatGPT' : '研究提示词已复制', 'ok')
  }

  const importManualResult = async (kind: 'analysis' | 'candidate') => {
    if (!taskSnapshot) { toast('请先创建一个绑定当前选区的任务', 'error'); return }
    if (!manualResult.trim()) { toast('请先粘贴模型返回内容', 'error'); return }
    setBusy('manual-import')
    try {
      const snapshot = await window.paperProof.research.submitManualResult({ taskId: taskSnapshot.task.id, kind, content: manualResult })
      setTaskSnapshot(snapshot)
      if (snapshot.candidate) { setCandidateText(snapshot.candidate.replacementText); setUpperTab('candidate') }
      toast(kind === 'candidate' ? '候选已进入右上窗口，源文件尚未改变' : '分析结果已保存', 'ok')
    } catch (error) { toast(String(error), 'error') }
    finally { setBusy('') }
  }

  const sendToProvider = async () => {
    if (!researchPrompt) { toast('请先生成增量上下文提示词', 'error'); return }
    const selectedSkill = skills.find((skill) => skill.id === skillId)
    setBusy('provider-send')
    try {
      const response = await window.paperProof.providers.send({ requestId: crypto.randomUUID(), providerId, skillId, workspaceRevision, prompt: researchPrompt, outputType: selectedSkill?.outputType ?? 'analysis' })
      setManualResult(response.content)
      toast('模型已完成一次调用；结果尚未写入论文，请检查后导入', 'ok')
    } catch (error) { toast(String(error), 'error') }
    finally { setBusy('') }
  }

  const runCodexQuick = async () => {
    if (!selection || !activePaperId) { toast('请先在 LaTeX 编辑器中框选文字', 'error'); return }
    if (!instruction.trim()) { toast('请填写处理要求', 'error'); return }
    if (!codexStatus.loggedIn) { toast('请先在设置中使用 ChatGPT 登录 Codex', 'error'); return }
    const selectedSkill = skills.find((skill) => skill.id === skillId)
    if (!selectedSkill) { toast('请选择处理类型', 'error'); return }
    setBusy('codex-send')
    try {
      const quickMode: TaskMode = selectedSkill.outputType === 'candidate' ? 'revise' : skillId === 'explain' ? 'explain' : 'proof_check'
      const created = await window.paperProof.mcp.createTask({ selectionId: selection.id, instruction: instruction.trim(), mode: quickMode })
      setTaskSnapshot(created.snapshot); setFixedPrompt(created.fixedPrompt); setUpperTab('original')
      const global = await window.paperProof.research.synchronizeGlobalState(activePaperId)
      const preview = await window.paperProof.research.previewPrompt({ selectionId: selection.id, skillId, question: instruction.trim(), scope: 'nearby' })
      setResearchPrompt(preview.prompt)
      const response = await window.paperProof.codex.send({ prompt: preview.prompt, model: codexModel || undefined, effort: codexEffort, workspaceRevision: preview.workspaceRevision })
      setManualResult(response.content)
      const snapshot = await window.paperProof.research.submitManualResult({ taskId: created.snapshot.task.id, kind: selectedSkill.outputType, content: response.content })
      setTaskSnapshot(snapshot)
      if (snapshot.candidate) {
        setCandidateText(snapshot.candidate.replacementText); loadedCandidateId.current = snapshot.candidate.id; setUpperTab('candidate')
        toast(`Codex 已生成候选修改 · ${response.model} · ${global.lastSync?.mode || 'CURRENT'}；确认后才会写入`, 'ok')
      } else toast(`Codex 分析完成 · ${response.model} · ${global.lastSync?.mode || 'CURRENT'}`, 'ok')
    } catch (error) { toast(String(error), 'error') }
    finally { setBusy('') }
  }

  const previewVersionRestore = async (version: WorkspaceVersion) => {
    if (!activePaperId) return
    const current = versions.find((item) => item.current)
    if (!current) { toast('当前工作区版本尚未生成可比较快照，请先保存一次。', 'error'); return }
    setBusy('restore-preview')
    try { setRestorePreview({ version, diff: await window.paperProof.history.diff(activePaperId, current.id, version.id) }) }
    catch (error) { toast(`版本差异读取失败：${String(error).replace(/^Error:\s*/, '')}`, 'error') }
    finally { setBusy('') }
  }

  const restoreVersion = async (version: WorkspaceVersion) => {
    if (!activePaperId || !window.confirm(`确认恢复完整工作区到 r${version.workspaceRevision}？恢复前会自动保存当前版本。`)) return
    setBusy('restore')
    try {
      const result = await window.paperProof.history.restore(activePaperId, version.id)
      const file = activeFile ? await window.paperProof.papers.readFile(activePaperId, activeFile).catch(() => undefined) : undefined
      if (file) { setContent(file.content); setSavedContent(file.content) }
      await window.paperProof.research.synchronizeGlobalState(activePaperId)
      setWorkspaceRevision(result.workspaceRevision); setFiles(await window.paperProof.papers.files(activePaperId)); setVersions(await window.paperProof.history.list(activePaperId))
      setSelection(undefined); setTaskSnapshot(undefined); setResearchPrompt(''); setRestorePreview(undefined)
      if (settings.autoCompile && activePaper?.mainFile) { const compiled = await window.paperProof.compile.run(activePaperId); setCompile(compiled); if (compiled.pdfAvailable) await loadPdf(activePaperId) }
      toast(`已恢复 ${result.restoredFiles} 个文件 · 当前 r${result.workspaceRevision}`, 'ok')
    } catch (error) { toast(String(error), 'error') }
    finally { setBusy('') }
  }

  const restoreVersionFile = async (version: WorkspaceVersion) => {
    if (!activePaperId || !activeFile || !window.confirm(`只恢复文件“${activeFile}”到 r${version.workspaceRevision} 的内容？\n\n其他文件不会改变，并会创建一个新的工作区版本。`)) return
    setBusy('restore-file')
    try {
      const result = await window.paperProof.history.restoreFile(activePaperId, version.id, activeFile)
      await window.paperProof.research.synchronizeGlobalState(activePaperId)
      const file = await window.paperProof.papers.readFile(activePaperId, activeFile)
      setContent(file.content); setSavedContent(file.content); setWorkspaceRevision(result.workspaceRevision)
      setVersions(await window.paperProof.history.list(activePaperId)); setSelection(undefined); setTaskSnapshot(undefined); setResearchPrompt(''); setRestorePreview(undefined)
      if (settings.autoCompile && activePaper?.mainFile) { const compiled = await window.paperProof.compile.run(activePaperId); setCompile(compiled); if (compiled.pdfAvailable) await loadPdf(activePaperId) }
      toast(`已恢复文件 ${result.restoredFile} · 当前 r${result.workspaceRevision}`, 'ok')
    } catch (error) { toast(`文件恢复失败：${String(error).replace(/^Error:\s*/, '')}`, 'error') }
    finally { setBusy('') }
  }

  useEffect(() => {
    const taskId = taskSnapshot?.task.id
    if (!taskId || ['applied', 'cancelled', 'stale', 'failed'].includes(taskSnapshot.task.status)) return
    const timer = setInterval(() => {
      void window.paperProof.mcp.getTask(taskId).then((snapshot) => {
        setTaskSnapshot(snapshot)
        if (snapshot.candidate && loadedCandidateId.current !== snapshot.candidate.id) {
          loadedCandidateId.current = snapshot.candidate.id; setCandidateText(snapshot.candidate.replacementText); setUpperTab('candidate'); toast('ChatGPT 候选修改已写入右上窗口，源文件尚未改变', 'ok')
        }
      }).catch((error) => toast(String(error), 'error'))
      void window.paperProof.mcp.status().then(setMcpStatus)
    }, 1100)
    return () => clearInterval(timer)
  }, [taskSnapshot?.task.id, taskSnapshot?.task.status, toast])

  const copyFixedPrompt = async () => {
    if (!fixedPrompt) return
    await navigator.clipboard.writeText(fixedPrompt); toast('固定触发语已复制', 'ok')
  }
  const openChatGpt = async () => { await copyFixedPrompt(); await window.paperProof.app.openExternal('https://chatgpt.com/'); toast('已打开 ChatGPT；请粘贴并发送触发语') }
  const cancelTask = async () => { if (taskSnapshot) setTaskSnapshot(await window.paperProof.mcp.cancelTask(taskSnapshot.task.id)) }
  const rejectCandidate = async () => { if (taskSnapshot?.candidate) { setTaskSnapshot(await window.paperProof.mcp.rejectCandidate(taskSnapshot.candidate.id)); toast('候选已拒绝，源文件未改变') } }
  const confirmCandidate = async () => {
    const candidate = taskSnapshot?.candidate; if (!candidate) return
    const changes = diffLines(selection?.selectedText || '', candidateText); const added = changes.filter((part) => part.added).reduce((n, part) => n + part.count!, 0); const removed = changes.filter((part) => part.removed).reduce((n, part) => n + part.count!, 0)
    if (!window.confirm(`确认替换当前选区？\n\n文件：${candidate.sourceFile}\n工作区版本：r${candidate.workspaceRevision}\n约增加 ${added} 行，删除 ${removed} 行。\n\n确认后才会写入源文件。`)) return
    setBusy('apply')
    try {
      const result = await window.paperProof.mcp.confirmCandidate(candidate.id, candidateText)
      if (result.conflicts.length) { toast('检测到合并冲突，源文件未被覆盖；请重新框选最新内容', 'error'); return }
      if (result.mergedText) { setContent(result.mergedText); setSavedContent(result.mergedText) }
      if (result.workspace) setWorkspaceRevision(result.workspace.workspaceRevision)
      setVersions(await window.paperProof.history.list(candidate.paperId))
      if (result.compile) { setCompile(result.compile); if (result.compile.pdfAvailable) await loadPdf(candidate.paperId) }
      setTaskSnapshot(await window.paperProof.mcp.getTask(candidate.taskId)); toast(`候选已确认替换 · 当前 r${result.workspace?.workspaceRevision}`, 'ok')
    } catch (error) { toast(String(error), 'error') }
    finally { setBusy('') }
  }

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void persistSource(content, false, true) }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void runCompile() }
    }
    window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler)
  })

  const importPaper = async () => {
    setBusy('import')
    try {
      const result = await window.paperProof.papers.chooseAndImport()
      if (result.status === 'imported' && result.paper) { await refreshPapers(result.paper.id); setView('workspace'); toast('论文已导入本地资料库', 'ok') }
      else if (result.status === 'duplicate') { setActivePaperId(result.duplicatePaperId || ''); setView('workspace'); toast('检测到相同内容，已打开现有论文') }
    } catch (error) { toast(`导入失败：${String(error).replace(/^Error:\s*/, '')}`, 'error') }
    finally { setBusy('') }
  }
  const renamePaper = async (paper = activePaper) => { if (!paper) return; const name = prompt('论文显示名称', paper.displayName)?.trim(); if (!name) return; const next = await window.paperProof.papers.rename(paper.id, name); setPapers((items) => items.map((item) => item.id === next.id ? next : item)); setPaperMenu(undefined) }
  const deletePaper = async (paper = activePaper) => {
    if (!paper) return
    const confirmed = window.confirm(`确认删除论文“${paper.displayName}”？\n\n将永久删除该论文的本地工作副本、版本历史、候选修改和任务记录。此操作无法撤销。`)
    if (!confirmed) return
    setBusy('delete-paper'); setPaperMenu(undefined)
    try {
      await window.paperProof.papers.remove(paper.id)
      const remaining = await window.paperProof.papers.list(); setPapers(remaining); setActivePaperId(remaining[0]?.id || '')
      setFiles([]); setContent(''); setSavedContent(''); setSelection(undefined); setTaskSnapshot(undefined); setVersions([]); setResearchPrompt(''); setManualResult('')
      toast(`已删除论文“${paper.displayName}”`, 'ok')
    } catch (error) { toast(`删除失败：${String(error).replace(/^Error:\s*/, '')}`, 'error') }
    finally { setBusy('') }
  }

  const visiblePanels = [0, 1, 2, 3].filter((index) => !hiddenPanels.has(index))
  const gridColumns = visiblePanels.length ? visiblePanels.flatMap((index, position) => position < visiblePanels.length - 1 ? [`${settings.panelWidths[index]}fr`, '5px'] : [`${settings.panelWidths[index]}fr`]).join(' ') : '1fr'
  const resizeColumns = (leftIndex: number, rightIndex: number, event: React.PointerEvent) => {
    if (layoutLocked) return
    event.preventDefault(); const startX = event.clientX; const start = [...settings.panelWidths] as [number, number, number, number]; const total = document.querySelector('.workspace-grid')?.clientWidth || window.innerWidth; const pair = start[leftIndex]! + start[rightIndex]!; let latest = start
    const move = (next: PointerEvent) => { const left = clamp(start[leftIndex]! + (next.clientX - startX) / total * 100, 7, pair - 7); latest = [...start] as typeof start; latest[leftIndex] = left; latest[rightIndex] = pair - left; setSettings((value) => ({ ...value, panelWidths: latest })) }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); void window.paperProof.app.saveSettings({ ...settings, panelWidths: latest }) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  const resizeRight = (event: React.PointerEvent) => {
    if (layoutLocked) return
    if (event.detail > 1) { setRightSplit(56); return }
    const panel = (event.currentTarget as HTMLElement).parentElement!; const rect = panel.getBoundingClientRect()
    const move = (next: PointerEvent) => setRightSplit(clamp((next.clientY - rect.top) / rect.height * 100, 30, 75))
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  const resetRightSplit = () => { if (!layoutLocked) setRightSplit(56) }
  const setPanelVisible = (index: number, visible: boolean) => { setHiddenPanels((current) => { const next = new Set(current); visible ? next.delete(index) : next.add(index); return next }); setFullPanel(undefined) }
  const panelClass = (index: number) => hiddenPanels.has(index) || fullPanel !== undefined && fullPanel !== index ? 'hidden-panel' : fullPanel === index ? 'fullscreen-panel' : ''
  const controls = (index: number) => <div className="panel-controls"><button title="隐藏窗口" onClick={() => setPanelVisible(index, false)}>−</button><button title="窗口全屏" onClick={() => setFullPanel((value) => value === index ? undefined : index)}>⛶</button></div>

  return <div className="app-shell">
    <header className="topbar">
      <button className="brand" onClick={() => setView('workspace')}><span className="brand-mark">OU</span><span><b>Observable Universe</b><small>RESEARCH STUDIO</small></span></button>
      <nav><button className={view === 'workspace' ? 'active' : ''} onClick={() => setView('workspace')}>工作台</button><button className={view === 'arxiv' ? 'active' : ''} onClick={() => setView('arxiv')}>arXiv 发现</button></nav>
      <div className="top-actions">
        <span className={`status-pill ${mcpStatus.running ? 'ok' : ''}`}>● MCP {mcpStatus.running ? '本地运行' : '未运行'}</span>
        <span className="revision-pill">r{workspaceRevision}</span>
        <button disabled={busy === 'import'} onClick={importPaper}>{busy === 'import' ? '导入中…' : '＋ 导入论文'}</button>
        <button className={busy === 'compile' ? 'compile-cancel' : 'primary'} disabled={!activePaper?.mainFile} onClick={busy === 'compile' ? cancelCompile : runCompile}>{busy === 'compile' ? '■ 取消编译' : '▶ 编译 PDF'}</button>
        <button className={`layout-lock ${layoutLocked ? 'locked' : ''}`} aria-label={layoutLocked ? '解锁窗口布局' : '锁定窗口布局'} onClick={() => { setLayoutLocked(!layoutLocked); toast(layoutLocked ? '布局已解锁，可以拖动分隔条' : '窗口比例已锁定', layoutLocked ? 'info' : 'ok') }}>{layoutLocked ? '🔒 布局' : '🔓 布局'}</button>
        <details className="window-menu"><summary>▦ 窗口</summary><div className="window-menu-popover">{PANEL_LABELS.map((label, index) => <label key={label}><input type="checkbox" checked={!hiddenPanels.has(index)} onChange={(event) => setPanelVisible(index, event.target.checked)} />{label}</label>)}<div className="window-menu-actions"><button onClick={() => setHiddenPanels(new Set([0, 3]))}>仅代码 + PDF</button><button onClick={() => setHiddenPanels(new Set())}>全部显示</button></div></div></details>
        <button title="设置" onClick={() => setView('settings')}>⚙</button>
      </div>
    </header>

    {view === 'workspace' && <main className={`workspace-grid ${fullPanel !== undefined ? 'has-fullscreen' : ''}`} style={{ gridTemplateColumns: gridColumns }}>
      <section className={`panel library ${panelClass(0)}`}><PanelHead title="论文资料库" controls={controls(0)} /><div className="library-search">⌕ 搜索本地论文…</div><div className="paper-list">{papers.map((paper) => <button key={paper.id} className={`paper-card ${paper.id === activePaperId ? 'active' : ''}`} onClick={() => setActivePaperId(paper.id)} onContextMenu={(event) => { event.preventDefault(); setActivePaperId(paper.id); setPaperMenu({ paperId: paper.id, x: event.clientX, y: event.clientY }) }}><span className="tex-icon">TEX</span><span><b>{paper.displayName}</b><small>{paper.arxivId ? `arXiv:${paper.arxivId}` : '本地工作副本'}</small></span></button>)}</div><div className="subhead"><span>文件</span><div><button onClick={() => void renamePaper()}>重命名</button><button className="danger-link" disabled={!activePaper || busy === 'delete-paper'} onClick={() => void deletePaper()}>{busy === 'delete-paper' ? '删除中…' : '删除'}</button></div></div><FileTree files={files} active={activeFile} onOpen={setActiveFile} /><Outline content={content} onLine={(line) => editorRef.current?.revealLineInCenter(line)} /></section>
      {visiblePanels.includes(0) && visiblePanels.includes(1) && <div className={`resizer ${layoutLocked ? 'locked' : ''}`} onPointerDown={(event) => resizeColumns(0, 1, event)} />}
      <section className={`panel editor-panel ${panelClass(1)}`}><PanelHead title={<span className="breadcrumbs"><span>{activePaper?.displayName || '未选择论文'}</span><em>/</em><b>{activeFile || '—'}</b></span>} controls={controls(1)} /><div className="editor-toolbar"><button onClick={() => editorRef.current?.getAction('actions.find')?.run()}>⌕ 搜索</button><button onClick={() => editorRef.current?.getAction('editor.action.startFindReplaceAction')?.run()}>替换</button><span className={`save-state ${saveState}`}>{saveState === 'saved' ? `✓ 已保存 · r${workspaceRevision}` : saveState === 'saving' ? '保存中…' : '● 未保存'}</span><span className="spacer" /><div className="editor-font-controls"><button aria-label="缩小 LaTeX 文字" onClick={() => setLatexFontSize((value) => clamp(value - 1, 11, 28))}>A−</button><span>{latexFontSize}px</span><button aria-label="放大 LaTeX 文字" onClick={() => setLatexFontSize((value) => clamp(value + 1, 11, 28))}>A＋</button></div><span className="selection-hint">框选文字后自动进入右上窗口</span></div><div className="editor-wrap"><Editor language="latex" theme={settings.theme === 'dark' ? 'vs-dark' : 'light'} value={content} onChange={(value) => setContent(value || '')} onMount={onEditorMount} options={{ automaticLayout: true, fontSize: latexFontSize, lineHeight: Math.round(latexFontSize * 1.55), minimap: { enabled: true }, wordWrap: 'on', padding: { top: 12 }, smoothScrolling: true }} /></div><div className="editor-status"><span>UTF-8</span><span>LaTeX</span><span>Ctrl+S 保存 · Ctrl+Enter 编译</span></div>{compile && <CompileDrawer result={compile} onNavigate={jumpToSource} />}</section>
      {visiblePanels.includes(1) && visiblePanels.includes(2) && <div className={`resizer ${layoutLocked ? 'locked' : ''}`} onPointerDown={(event) => resizeColumns(1, 2, event)} />}
      <section className={`panel preview-panel ${panelClass(2)}`}>
        <PanelHead title="PDF 预览" controls={controls(2)} />
        <div className="pdf-toolbar">
          <button onClick={() => setPdfZoom((value) => clamp(value - 10, 25, 180))}>−</button><span>{pdfZoom}%</span><button onClick={() => setPdfZoom((value) => clamp(value + 10, 25, 180))}>＋</button>
          <button className="pdf-fit-button" title="按 PDF 窗口宽度自动缩放，并使用 Poppler/Cairo 高清渲染" onClick={() => setPdfFitRequest((value) => value + 1)}>适合窗口</button><span className="spacer" />
          <button className={`pdf-mode-button ${pdfTool === 'navigate' ? 'active' : ''}`} onClick={() => setPdfTool('navigate')}>定位</button><button className={`pdf-mode-button ${pdfTool === 'text' ? 'active' : ''}`} onClick={() => setPdfTool('text')}>文字批注</button><button className={`pdf-mode-button ${pdfTool === 'region' ? 'active' : ''}`} onClick={() => setPdfTool('region')}>区域批注</button>
          <button className={`pdf-task-button ${annotationPanelOpen ? 'active' : ''}`} onClick={() => setAnnotationPanelOpen((value) => !value)}>任务 {annotations.filter((item) => item.status === 'open' || item.status === 'in_progress').length}</button><button onClick={() => activePaperId && void loadPdf(activePaperId)}>↻ 刷新</button>
        </div>
        <div className="pdf-canvas">{pdf && activePaperId ? <PdfPreview paperId={activePaperId} dataUrl={pdf} zoom={pdfZoom} fitRequest={pdfFitRequest} onFitZoom={setPdfZoom} onInverseSearch={inverseSearchPdf} tool={pdfTool} annotations={annotations} focusedAnnotationId={focusedAnnotationId} onAnchorDraft={(anchor) => void draftPdfAnnotation(anchor)} onSelectAnnotation={(annotation) => { setAnnotationPanelOpen(true); selectPdfAnnotation(annotation) }} /> : <Empty icon="▱" title="暂无 PDF" text="点击“编译 PDF”生成预览；如果未检测到 LaTeX，请先安装 TeX Live。" />}{annotationPanelOpen && <PdfReviewPanel annotations={annotations} draft={annotationDraft} workspaceRevision={workspaceRevision} focusedId={focusedAnnotationId} onDraftChange={setAnnotationDraft} onSave={() => void savePdfAnnotation()} onCancelDraft={() => setAnnotationDraft(undefined)} onSelect={selectPdfAnnotation} onUpdate={(id, input) => void updatePdfAnnotation(id, input)} onRemove={(id) => void removePdfAnnotation(id)} onClose={() => setAnnotationPanelOpen(false)} />}</div>
      </section>
      {visiblePanels.includes(2) && visiblePanels.includes(3) && <div className={`resizer ${layoutLocked ? 'locked' : ''}`} onPointerDown={(event) => resizeColumns(2, 3, event)} />}
      <section className={`panel mcp-panel ${panelClass(3)}`} style={{ '--mcp-font-scale': `${mcpFontScale / 100}` } as React.CSSProperties}>
        <PanelHead title="AI 助手" controls={<><div className="font-controls"><button aria-label="缩小 AI 文字" onClick={() => setMcpFontScale((value) => clamp(value - 10, 90, 180))}>A−</button><span>{mcpFontScale}%</span><button aria-label="放大 AI 文字" onClick={() => setMcpFontScale((value) => clamp(value + 10, 90, 180))}>A＋</button></div>{controls(3)}</>} />
        <div className="mcp-upper" style={{ flexBasis: `${rightSplit}%` }}>
          <div className="mcp-section-head"><b>当前内容</b>{selection && <span>{selection.sourceFile} · L{selection.startLine}–{selection.endLine}</span>}</div>
          <div className="upper-tabs"><button className={upperTab === 'original' ? 'active' : ''} onClick={() => setUpperTab('original')}>选区</button><button className={upperTab === 'candidate' ? 'active' : ''} disabled={!taskSnapshot?.candidate} onClick={() => setUpperTab('candidate')}>候选{taskSnapshot?.candidate ? ' ●' : ''}</button></div>
          <div className="candidate-editor">{upperTab === 'original' ? selection ? <Editor language="latex" theme={settings.theme === 'dark' ? 'vs-dark' : 'light'} value={selection.selectedText} options={{ readOnly: true, automaticLayout: true, minimap: { enabled: false }, lineNumbers: 'on', fontSize: 13, wordWrap: 'on', padding: { top: 8 } }} /> : <Empty icon="⌁" title="等待 LaTeX 选区" text="在左侧代码编辑器中框选任意文字，它会立即出现在这里；此时不会调用 AI、不会创建任务、不会编译。" /> : <Editor language="latex" theme={settings.theme === 'dark' ? 'vs-dark' : 'light'} value={candidateText} onChange={(value) => setCandidateText(value || '')} options={{ automaticLayout: true, minimap: { enabled: false }, lineNumbers: 'on', fontSize: 13, wordWrap: 'on', padding: { top: 8 } }} />}</div>
          {taskSnapshot?.candidate && upperTab === 'candidate' && <div className="candidate-actions"><span>候选可在本地继续编辑；尚未修改源文件</span><button onClick={rejectCandidate}>拒绝</button><button className="confirm" disabled={busy === 'apply'} onClick={confirmCandidate}>{busy === 'apply' ? '替换中…' : '✓ 确认替换'}</button></div>}
        </div>
        <div className={`horizontal-resizer ${layoutLocked ? 'locked' : ''}`} title={layoutLocked ? '布局已锁定' : '拖动调整；双击恢复默认比例'} onPointerDown={resizeRight} onDoubleClick={resetRightSplit}><span /></div>
        <div className="mcp-lower">
          <div className="ai-compact-status"><span className={codexStatus.loggedIn ? 'online' : 'offline'}>● {codexStatus.loggedIn ? `Codex 已登录${codexStatus.planType ? ` · ${codexStatus.planType}` : ''}` : 'Codex 未登录'}</span><span>{selection ? `已选 L${selection.startLine}–${selection.endLine}` : '请先框选 LaTeX'}</span></div>
          <div className="ai-quick-card">
            <select aria-label="处理类型" value={skillId} onChange={(event) => setSkillId(event.target.value)}>{skills.map((skill) => <option key={skill.id} value={skill.id}>{skill.name} · {skill.outputType === 'candidate' ? '生成候选' : '仅分析'}</option>)}</select>
            <div className="ai-model-row"><select aria-label="Codex 模型" value={codexModel} onChange={(event) => setCodexModel(event.target.value)} disabled={!codexStatus.loggedIn}>{codexModels.map((model) => <option key={model.id} value={model.id}>{model.displayName}</option>)}</select><select aria-label="Codex 思考程度" value={codexEffort} onChange={(event) => setCodexEffort(event.target.value as typeof codexEffort)} disabled={!codexStatus.loggedIn}><option value="low">低思考</option><option value="medium">中等思考</option><option value="high">高思考</option><option value="xhigh">很高思考</option></select></div>
            <textarea aria-label="处理要求" value={instruction} onChange={(event) => setInstruction(event.target.value)} placeholder="告诉 Codex 需要分析或修改什么…" />
            <button className="primary ai-run-button" disabled={!selection || !codexStatus.loggedIn || busy === 'codex-send'} onClick={() => void runCodexQuick()}>{busy === 'codex-send' ? 'Codex 正在处理…' : '交给 Codex'}</button>
            <small>结果只进入分析或候选区；点击“确认替换”前不会修改论文。</small>
          </div>
          {taskSnapshot?.analysis && <div className={`ai-result-preview ${taskSnapshot.analysis.severity}`}><div><b>分析结果</b><span>r{taskSnapshot.analysis.workspaceRevision}</span></div><p>{taskSnapshot.analysis.details}</p></div>}
          <details className="ai-advanced" open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}>
            <summary>高级选项与人工协作</summary>
            <section><b>ChatGPT / MCP 任务</b><div className="task-form"><div className="form-row"><select aria-label="任务模式" value={taskMode} onChange={(event) => setTaskMode(event.target.value as TaskMode)}><option value="revise">修改 LaTeX</option><option value="proof_check">证明检查</option><option value="explain">解释选区</option><option value="custom">自定义任务</option></select><button className="primary" disabled={!selection || busy === 'task'} onClick={createTask}>{busy === 'task' ? '创建中…' : '创建待处理任务'}</button></div></div></section>
            <section><b>第三方模型与提示词</b><div className="form-row"><select aria-label="AI Provider" value={providerId} onChange={(event) => setProviderId(event.target.value)}>{providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.name} · {provider.model}{provider.hasCredential ? '' : '（未配置）'}</option>)}</select><button className="primary" disabled={!researchPrompt || !providers.find((item) => item.id === providerId)?.hasCredential || busy === 'provider-send'} onClick={sendToProvider}>{busy === 'provider-send' ? '处理中…' : '发送到模型'}</button></div><button disabled={!selection || busy === 'research'} onClick={prepareResearchPrompt}>{busy === 'research' ? '准备中…' : '生成/刷新增量提示词'}</button>{researchPrompt && <div className="prompt-box"><label>完整提示词 · 不会自动发送</label><textarea readOnly value={researchPrompt} /><div><button onClick={() => void copyResearchPrompt(false)}>复制</button><button className="primary" onClick={() => void copyResearchPrompt(true)}>复制并打开 ChatGPT</button></div></div>}</section>
            <section><b>粘贴模型结果</b><textarea className="manual-result" value={manualResult} onChange={(event) => setManualResult(event.target.value)} placeholder="把 ChatGPT 或其他模型的结果粘贴到这里…" /><div className="manual-actions"><button disabled={!taskSnapshot || busy === 'manual-import'} onClick={() => void importManualResult('analysis')}>导入分析</button><button className="primary" disabled={!taskSnapshot || busy === 'manual-import'} onClick={() => void importManualResult('candidate')}>导入候选</button></div></section>
            <section><details className="version-history"><summary>版本历史（{versions.length}/20）</summary>{versions.length ? versions.map((version) => <div className="version-row" key={version.id}><span><b>r{version.workspaceRevision}{version.current ? ' · CURRENT' : ''}</b><small>{version.summary} · {new Date(version.createdAt).toLocaleString()}</small></span><button disabled={version.current || busy === 'restore' || busy === 'restore-preview'} onClick={() => void previewVersionRestore(version)}>{version.current ? '当前' : busy === 'restore-preview' ? '读取中…' : '预览'}</button></div>) : <p>保存一次源文件后会出现版本记录。</p>}{restorePreview && <div className="version-diff-preview"><div><b>恢复预览：当前 r{restorePreview.diff.fromRevision} → 内容取自 r{restorePreview.diff.toRevision}</b><button aria-label="关闭恢复预览" onClick={() => setRestorePreview(undefined)}>×</button></div><p>下列红/绿色完全来自文件哈希差异，不包含 AI 推测。</p><DiffFileList tone="green" title="恢复后新增" files={restorePreview.diff.added} /><DiffFileList tone="red" title="恢复后删除" files={restorePreview.diff.removed} /><DiffFileList tone="changed" title="恢复后替换" files={restorePreview.diff.changed} />{!restorePreview.diff.added.length && !restorePreview.diff.removed.length && !restorePreview.diff.changed.length && <p>该版本内容与当前工作区相同。</p>}<div className="restore-actions">{activeFile && restorePreview.diff.changed.includes(activeFile) && <button disabled={busy === 'restore-file'} onClick={() => void restoreVersionFile(restorePreview.version)}>{busy === 'restore-file' ? '恢复中…' : `只恢复 ${activeFile}`}</button>}<button className="restore-confirm" disabled={busy === 'restore'} onClick={() => void restoreVersion(restorePreview.version)}>{busy === 'restore' ? '恢复中…' : `恢复完整工作区到 r${restorePreview.version.workspaceRevision}`}</button></div></div>}</details></section>
            {taskSnapshot && <section><TaskStatus snapshot={taskSnapshot} fixedPrompt={fixedPrompt} mcpStatus={mcpStatus} onCopy={copyFixedPrompt} onOpen={openChatGpt} onCancel={cancelTask} /></section>}
          </details>
        </div>
      </section>
    </main>}

    {view === 'arxiv' && <ArxivCenter papers={papers} onImported={(paper) => { void refreshPapers(paper.id); toast('arXiv 论文已保存到本地', 'ok') }} onOpen={(id) => { setActivePaperId(id); setView('workspace') }} toast={toast} />}
    {view === 'settings' && <Settings settings={settings} mcp={mcpStatus} onSave={async (next) => { const saved = await window.paperProof.app.saveSettings(next); setSettings(saved); setView('workspace'); toast('设置已保存', 'ok') }} onClose={() => setView('workspace')} />}
    {paperMenu && <div className="paper-context-menu" style={{ left: paperMenu.x, top: paperMenu.y }} onPointerDown={(event) => event.stopPropagation()}><button onClick={() => void renamePaper(papers.find((paper) => paper.id === paperMenu.paperId))}>重命名</button><button className="danger" onClick={() => void deletePaper(papers.find((paper) => paper.id === paperMenu.paperId))}>删除论文…</button></div>}
    <div className="toasts">{toasts.map((item) => <div key={item.id} className={`toast ${item.tone}`}>{item.text}</div>)}</div>
  </div>
}

function PanelHead({ title, controls }: { title: React.ReactNode; controls: React.ReactNode }) { return <div className="panel-head"><div>{title}</div>{controls}</div> }
function Empty({ icon, title, text }: { icon: string; title: string; text: string }) { return <div className="empty"><i>{icon}</i><b>{title}</b><p>{text}</p></div> }
function DiffFileList({ tone, title, files }: { tone: 'green' | 'red' | 'changed'; title: string; files: string[] }) { return files.length ? <div className={`diff-file-list ${tone}`}><b>{title} · {files.length}</b>{files.map((file) => <code key={file}>{tone === 'green' ? '+' : tone === 'red' ? '−' : '±'} {file}</code>)}</div> : null }
function CompileDrawer({ result, onNavigate }: { result: CompileResult; onNavigate: (file: string, line: number, column?: number) => Promise<void> }) {
  const [open, setOpen] = useState(result.status !== 'success' || result.summary.warnings > 0)
  const [tab, setTab] = useState<'problems' | 'log'>('problems')
  useEffect(() => { if (result.status !== 'success') setOpen(true) }, [result.finishedAt, result.status])
  const statusLabel = result.status === 'success' ? '编译完成' : result.status === 'failed' ? '编译失败' : result.status === 'cancelled' ? '已取消' : result.status === 'timed_out' ? '编译超时' : 'LaTeX 不可用'
  const duration = result.durationMs < 1000 ? `${result.durationMs} ms` : `${(result.durationMs / 1000).toFixed(1)} s`
  return <div className={`compile-drawer ${open ? 'open' : ''}`}>
    <button className="drawer-head" onClick={() => setOpen(!open)}>
      <span className={`compile-status ${result.status}`}>{result.status === 'success' ? '✓' : result.status === 'cancelled' ? '■' : '×'} {statusLabel}</span>
      <span className="compile-counts"><i className="error">{result.summary.errors} 错误</i><i className="warning">{result.summary.warnings} 警告</i><i className="information">{result.summary.information} 信息</i><em>{duration}</em></span>
      <span>{open ? '⌄' : '⌃'}</span>
    </button>
    {open && <div className="compile-center">
      <div className="compile-tabs"><button className={tab === 'problems' ? 'active' : ''} onClick={() => setTab('problems')}>问题 ({result.diagnostics.length})</button><button className={tab === 'log' ? 'active' : ''} onClick={() => setTab('log')}>完整日志</button></div>
      {tab === 'problems' ? <div className="compile-problems">
        {result.diagnostics.map((diagnostic) => <DiagnosticRow key={diagnostic.id} diagnostic={diagnostic} onNavigate={onNavigate} />)}
        {!result.diagnostics.length && <div className="compile-empty">没有发现 LaTeX 错误或警告。</div>}
      </div> : <pre className="compile-log">{result.log || '没有编译日志。'}</pre>}
    </div>}
  </div>
}

function DiagnosticRow({ diagnostic, onNavigate }: { diagnostic: CompileDiagnostic; onNavigate: (file: string, line: number, column?: number) => Promise<void> }) {
  const navigable = Boolean(diagnostic.file && diagnostic.line)
  return <button className={`diagnostic-row ${diagnostic.severity}`} disabled={!navigable} onClick={() => diagnostic.file && diagnostic.line && void onNavigate(diagnostic.file, diagnostic.line, diagnostic.column)}>
    <span className="diagnostic-icon">{diagnostic.severity === 'error' ? '×' : diagnostic.severity === 'warning' ? '!' : 'i'}</span>
    <span className="diagnostic-copy"><b>{diagnostic.message}</b><small>{diagnostic.file || diagnostic.source}{diagnostic.line ? `:${diagnostic.line}` : ''}{diagnostic.code ? ` · ${diagnostic.code}` : ''}</small></span>
    {navigable && <span className="diagnostic-jump">跳转 ↗</span>}
  </button>
}

type AnnotationDraft = { anchor: PdfAnchor; sourceFile?: string; sourceLine?: number; sourceColumn?: number; title: string; body: string; severity: ReviewAnnotation['severity'] }
function PdfReviewPanel({ annotations, draft, workspaceRevision, focusedId, onDraftChange, onSave, onCancelDraft, onSelect, onUpdate, onRemove, onClose }: {
  annotations: ReviewAnnotation[]; draft?: AnnotationDraft; workspaceRevision: number; focusedId?: string
  onDraftChange: (draft: AnnotationDraft | undefined) => void; onSave: () => void; onCancelDraft: () => void
  onSelect: (annotation: ReviewAnnotation) => void; onUpdate: (id: string, input: Partial<Pick<ReviewAnnotation, 'status' | 'severity'>>) => void; onRemove: (id: string) => void; onClose: () => void
}) {
  return <aside className="pdf-review-panel">
    <header><span><b>PDF 批注与任务</b><small>{annotations.length} 个锚点 · 本地保存</small></span><button aria-label="关闭批注任务" onClick={onClose}>×</button></header>
    {draft && <section className="annotation-composer">
      <div><b>新建任务</b><span>第 {draft.anchor.page} 页 · {draft.anchor.kind === 'text' ? '文字' : draft.anchor.kind === 'region' ? '区域' : '标记'}</span></div>
      {draft.sourceFile && <small>已关联 {draft.sourceFile}:{draft.sourceLine}</small>}
      <input aria-label="批注标题" value={draft.title} onChange={(event) => onDraftChange({ ...draft, title: event.target.value })} placeholder="任务标题" />
      <textarea aria-label="批注内容" value={draft.body} onChange={(event) => onDraftChange({ ...draft, body: event.target.value })} placeholder="说明需要检查或修改的内容…" />
      <div><select value={draft.severity} onChange={(event) => onDraftChange({ ...draft, severity: event.target.value as ReviewAnnotation['severity'] })}><option value="info">一般</option><option value="warning">重要</option><option value="error">严重</option></select><button onClick={onCancelDraft}>取消</button><button className="primary" disabled={!draft.title.trim()} onClick={onSave}>创建任务</button></div>
    </section>}
    <div className="annotation-list">
      {annotations.map((annotation) => <article key={annotation.id} className={`${annotation.severity} ${focusedId === annotation.id ? 'focused' : ''}`}>
        <button className="annotation-card-main" onClick={() => onSelect(annotation)}><span><b>{annotation.title}</b><small>第 {annotation.anchor.page} 页{annotation.sourceFile ? ` · ${annotation.sourceFile}:${annotation.sourceLine}` : ' · PDF 锚点'}</small></span><em>{annotation.anchor.selectedText ? `“${annotation.anchor.selectedText.slice(0, 80)}${annotation.anchor.selectedText.length > 80 ? '…' : ''}”` : annotation.body || '点击定位到锚点'}</em>{annotation.workspaceRevision !== workspaceRevision && <i>创建于 r{annotation.workspaceRevision}；当前为 r{workspaceRevision}，源码位置可能已变化</i>}</button>
        <div className="annotation-card-actions"><select aria-label="任务状态" value={annotation.status} onChange={(event) => onUpdate(annotation.id, { status: event.target.value as ReviewAnnotation['status'] })}><option value="open">待处理</option><option value="in_progress">处理中</option><option value="resolved">已解决</option><option value="dismissed">已忽略</option></select><select aria-label="严重程度" value={annotation.severity} onChange={(event) => onUpdate(annotation.id, { severity: event.target.value as ReviewAnnotation['severity'] })}><option value="info">一般</option><option value="warning">重要</option><option value="error">严重</option></select><button className="danger-link" title="删除任务" onClick={() => { if (window.confirm(`删除任务“${annotation.title}”？`)) onRemove(annotation.id) }}>删除</button></div>
      </article>)}
      {!annotations.length && !draft && <div className="annotation-empty"><b>还没有 PDF 任务</b><span>选择“文字批注”后框选文字，或选择“区域批注”框住公式/图形。</span></div>}
    </div>
  </aside>
}
function FileTree({ files, active, onOpen, depth = 0 }: { files: PaperFile[]; active: string; onOpen: (path: string) => void; depth?: number }) { return <div className={depth ? '' : 'file-tree'}>{files.map((item) => item.kind === 'directory' ? <div key={item.path}><div className="tree-folder" style={{ paddingLeft: 10 + depth * 13 }}>▾ {item.name}</div><FileTree files={item.children || []} active={active} onOpen={onOpen} depth={depth + 1} /></div> : <button key={item.path} className={`tree-node ${active === item.path ? 'active' : ''}`} style={{ paddingLeft: 10 + depth * 13 }} onClick={() => onOpen(item.path)}><span>{item.name.endsWith('.tex') ? 'Tₑ' : '·'}</span>{item.name}</button>)}</div> }
function Outline({ content, onLine }: { content: string; onLine: (line: number) => void }) { const items = useMemo(() => content.split(/\r?\n/).flatMap((line, index) => { const match = line.match(/\\(section|subsection|begin\{(?:theorem|lemma|definition)\})(?:\[([^\]]+)\])?\{?([^}]*)/); return match ? [{ line: index + 1, type: match[1] || '', label: match[3] || match[2] || match[1] || '' }] : [] }).slice(0, 24), [content]); return <><div className="subhead"><span>结构导航</span></div><div className="outline">{items.map((item) => <button key={`${item.line}-${item.label}`} onClick={() => onLine(item.line)}><span>{item.type.includes('section') ? '§' : '◇'}</span><b>{item.label}</b><small>L{item.line}</small></button>)}</div></> }

function TaskStatus({ snapshot, fixedPrompt, mcpStatus, onCopy, onOpen, onCancel }: { snapshot: McpTaskSnapshot; fixedPrompt: string; mcpStatus: McpConnectionStatus; onCopy: () => void; onOpen: () => void; onCancel: () => void }) {
  const task = snapshot.task
  return <div className="task-status"><div className="task-title"><span className={`task-state ${task.status}`}>{statusLabel(task.status)}</span><code>{task.id}</code><span>r{task.workspaceRevision}</span></div>{!task.isTaskCurrent && <div className="stale-warning">该任务已过期：工作区已有新版本。请重新框选并创建任务。</div>}<div className="prompt-box"><label>发送给 ChatGPT 的固定触发语</label><textarea readOnly value={fixedPrompt || `正在生成任务 ${task.id} 的触发语…`} /><div><button onClick={onCopy}>复制触发语</button><button className="primary" onClick={onOpen}>复制并打开 ChatGPT</button>{!['applied', 'cancelled'].includes(task.status) && <button onClick={onCancel}>取消任务</button>}</div></div><div className="mcp-meta"><span>本地端点：{mcpStatus.endpoint || '未启动'}</span><span>会话短码：<b>{mcpStatus.shortCode}</b></span><span>本分钟调用：{mcpStatus.callsThisMinute}</span>{mcpStatus.lastTool && <span>最近工具：{mcpStatus.lastTool}</span>}</div>{snapshot.analysis && <div className={`analysis-result ${snapshot.analysis.severity}`}><b>{snapshot.analysis.summary}</b><p>{snapshot.analysis.details}</p></div>}<div className="audit"><b>任务事件</b>{snapshot.audit.slice(0, 8).map((event) => <div key={event.id}><i className={event.outcome} /> <span>{event.tool}</span><small>{new Date(event.createdAt).toLocaleTimeString()}</small></div>)}</div></div>
}

function Settings({ settings, mcp, onSave, onClose }: { settings: AppSettings; mcp: McpConnectionStatus; onSave: (value: AppSettings) => void; onClose: () => void }) { const [draft, setDraft] = useState(settings); return <main className="settings-page"><div className="settings-card"><div className="settings-head"><div><span>LOCAL PREFERENCES</span><h1>Observable Universe 设置</h1></div><button onClick={onClose}>×</button></div><section><h3>外观与编译</h3><label>主题<select value={draft.theme} onChange={(event) => setDraft({ ...draft, theme: event.target.value as AppSettings['theme'] })}><option value="dark">深色</option><option value="light">浅色</option></select></label><label className="toggle"><input type="checkbox" checked={draft.autoCompile} onChange={(event) => setDraft({ ...draft, autoCompile: event.target.checked })} /> 确认替换或手动保存后自动编译</label></section><CodexSettings /><section><h3>MCP 连接</h3><p>本地服务：<b>{mcp.running ? '运行中' : '未运行'}</b></p><p>端点：<code>{mcp.endpoint || '—'}</code></p><p>短码：<code>{mcp.shortCode || '—'}</code></p><div className="notice">个人版 ChatGPT 也可以直接登录随软件安装的 Codex；MCP 人工桥接仍作为备用方式保留。</div></section><ProviderSettings /><section><h3>隐私边界</h3><ul><li>Codex 登录令牌由官方 Codex CLI 管理；Observable Universe 页面不会读取令牌。</li><li>每次 Codex 任务使用只读沙箱和“从不批准”，结果先进入分析框或候选窗口。</li><li>只有本地“确认替换”会写源文件；模型不能直接修改论文。</li></ul></section><div className="settings-actions"><button onClick={onClose}>取消</button><button className="primary" onClick={() => onSave(draft)}>保存设置</button></div></div></main> }

function CodexSettings() {
  const [status, setStatus] = useState<CodexAccountStatus>({ available: false, running: false, loggedIn: false })
  const [message, setMessage] = useState('正在检查随软件安装的 Codex…')
  const refresh = useCallback(async (refreshToken = false) => { const next = await window.paperProof.codex.status(refreshToken); setStatus(next); setMessage(next.detail || '') }, [])
  useEffect(() => { void refresh() }, [refresh])
  const login = async () => {
    setMessage('正在打开 ChatGPT 登录页面…')
    try { await window.paperProof.codex.login(); setMessage('请在浏览器完成登录，然后点击“刷新状态”。') }
    catch (error) { setMessage(String(error)) }
  }
  const logout = async () => { await window.paperProof.codex.logout(); await refresh() }
  return <section className="codex-settings"><h3>Codex · 使用 ChatGPT 登录</h3><p>官方 Codex CLI 已随 Observable Universe 安装，不需要填写 API Key。</p><div className="codex-account"><span className={status.loggedIn ? 'online' : 'offline'}>● {status.loggedIn ? '已登录' : status.available ? '未登录' : 'CLI 不可用'}</span>{status.email && <b>{status.email}</b>}{status.planType && <small>{status.planType}</small>}</div><div className="provider-actions"><small>{message}</small>{status.loggedIn ? <><button onClick={() => void refresh(true)}>刷新状态</button><button onClick={() => void logout()}>退出登录</button></> : <><button disabled={!status.available} className="primary" onClick={() => void login()}>使用 ChatGPT 登录 Codex</button><button onClick={() => void refresh()}>重新检测</button></>}</div></section>
}

function ProviderSettings() {
  const [items, setItems] = useState<ProviderConfig[]>([])
  const [keys, setKeys] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<Record<string, string>>({})
  useEffect(() => { void window.paperProof.providers.list().then(setItems) }, [])
  const update = (id: string, patch: Partial<ProviderConfig>) => setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item))
  const save = async (item: ProviderConfig) => {
    setMessage((current) => ({ ...current, [item.id]: '保存中…' }))
    try {
      const saved = await window.paperProof.providers.save({ id: item.id, name: item.name, protocol: item.protocol, baseUrl: item.baseUrl, model: item.model, enabled: item.enabled, apiKey: keys[item.id] || undefined })
      update(item.id, saved); setKeys((current) => ({ ...current, [item.id]: '' })); setMessage((current) => ({ ...current, [item.id]: '已安全保存' }))
    } catch (error) { setMessage((current) => ({ ...current, [item.id]: String(error) })) }
  }
  const test = async (item: ProviderConfig) => {
    setMessage((current) => ({ ...current, [item.id]: '测试中…' }))
    const result = await window.paperProof.providers.test(item.id)
    setMessage((current) => ({ ...current, [item.id]: result.ok ? `连接成功 · ${result.latencyMs}ms` : result.detail }))
  }
  const clear = async (item: ProviderConfig) => { await window.paperProof.providers.remove(item.id); setMessage((current) => ({ ...current, [item.id]: '配置和密钥已清除' })); setItems(await window.paperProof.providers.list()) }
  return <section className="provider-settings"><h3>AI Provider</h3><p>模型和地址可修改。Key 留空保存时会保留原有密钥；“测试”会产生一次最小模型调用。</p>{items.map((item) => <div className="provider-card" key={item.id}><div><b>{item.name}</b><span>{item.hasCredential ? '● 已配置' : '○ 未配置'}</span></div><label>模型<input value={item.model} onChange={(event) => update(item.id, { model: event.target.value })} /></label><label>接口<input value={item.baseUrl} onChange={(event) => update(item.id, { baseUrl: event.target.value })} /></label><label>API Key<input type="password" autoComplete="new-password" value={keys[item.id] || ''} onChange={(event) => setKeys((current) => ({ ...current, [item.id]: event.target.value }))} placeholder={item.hasCredential ? '已配置；输入新值可替换' : '粘贴 API Key'} /></label><div className="provider-actions"><small>{message[item.id]}</small><button onClick={() => void save(item)}>安全保存</button><button disabled={!item.hasCredential} onClick={() => void test(item)}>测试连接</button><button disabled={!item.hasCredential} onClick={() => void clear(item)}>清除</button></div></div>)}</section>
}

function ArxivCenter({ papers, onImported, onOpen, toast }: { papers: Paper[]; onImported: (paper: Paper) => void; onOpen: (id: string) => void; toast: (text: string, tone?: Toast['tone']) => void }) {
  const [text, setText] = useState('convex optimization'); const [items, setItems] = useState<ArxivPaperMetadata[]>([]); const [loading, setLoading] = useState(false); const [selected, setSelected] = useState<ArxivPaperMetadata>()
  const search = async () => { setLoading(true); try { const result = await window.paperProof.arxiv.search({ text, sortBy: 'relevance', sortOrder: 'descending', page: 0, pageSize: 10, forceRefresh: false, mock: true }); setItems(result.items); setSelected(result.items[0]) } catch (error) { toast(String(error), 'error') } finally { setLoading(false) } }
  useEffect(() => { void search() }, [])
  const importOne = async (item: ArxivPaperMetadata) => { const existing = papers.find((paper) => paper.arxivId === item.arxivId); if (existing) return onOpen(existing.id); try { onImported(await window.paperProof.arxiv.importPaper(item.arxivId, item.latestVersion, true)) } catch (error) { toast(String(error), 'error') } }
  return <main className="arxiv-page"><div className="arxiv-header"><div><span>DISCOVERY CENTER</span><h1>查找值得精读的数学论文</h1><p>官方 arXiv 元数据接口 · 本地缓存 · 离线演示数据</p></div></div><div className="search-box"><input value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && void search()} placeholder="关键词、作者或 arXiv ID" /><button className="primary" onClick={search}>{loading ? '搜索中…' : '搜索'}</button></div><div className="arxiv-grid"><div className="results">{items.map((item) => <article key={item.arxivId} className={selected?.arxivId === item.arxivId ? 'selected' : ''} onClick={() => setSelected(item)}><small>{item.primaryCategory} · arXiv:{item.arxivId}v{item.latestVersion}</small><h3>{item.title}</h3><p>{item.authors.join(' · ')}</p><p>{item.abstract}</p><button onClick={(event) => { event.stopPropagation(); void importOne(item) }}>{papers.some((paper) => paper.arxivId === item.arxivId) ? '打开本地论文' : '保存到资料库'}</button></article>)}</div><aside className="paper-detail">{selected ? <><span>摘要预览</span><h2>{selected.title}</h2><p>{selected.abstract}</p><div className="notice">arXiv 内容通常是预印本；出现在 arXiv 不等于已经完成同行评审。</div></> : <Empty icon="⌕" title="选择一篇论文" text="查看摘要和本地保存状态。" />}</aside></div></main>
}

function statusLabel(status: McpTaskSnapshot['task']['status']): string { return ({ pending: '待 ChatGPT 读取', reading: 'ChatGPT 正在读取', candidate_received: '候选已收到', analysis_received: '分析已收到', applied: '已确认替换', cancelled: '已取消', stale: '版本已过期', failed: '处理失败' })[status] }
function flattenFiles(files: PaperFile[]): string[] { return files.flatMap((item) => item.kind === 'directory' ? flattenFiles(item.children || []) : item.path) }
function clamp(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)) }
function readNumberSet(key: string): Set<number> { try { const value = JSON.parse(localStorage.getItem(key) || '[]'); return new Set(Array.isArray(value) ? value.filter((item) => Number.isInteger(item) && item >= 0 && item <= 3) : []) } catch { return new Set() } }
