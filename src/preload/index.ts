import { contextBridge, ipcRenderer } from 'electron'
import type { PaperProofAPI } from '../shared/contracts'
import { IPC } from '../shared/ipc'

const api: PaperProofAPI = {
  app: {
    bootstrap: () => ipcRenderer.invoke(IPC.bootstrap), getSettings: () => ipcRenderer.invoke(IPC.settingsGet),
    saveSettings: (settings) => ipcRenderer.invoke(IPC.settingsSave, settings),
    openExternal: (url) => ipcRenderer.invoke(IPC.openExternal, { url })
  },
  papers: {
    chooseAndImport: () => ipcRenderer.invoke(IPC.papersImport), createExample: () => ipcRenderer.invoke(IPC.papersExample), list: () => ipcRenderer.invoke(IPC.papersList),
    rename: (paperId, displayName) => ipcRenderer.invoke(IPC.papersRename, { paperId, displayName }), remove: (paperId) => ipcRenderer.invoke(IPC.papersRemove, { paperId }),
    files: (paperId) => ipcRenderer.invoke(IPC.filesList, { paperId }), readFile: (paperId, path) => ipcRenderer.invoke(IPC.filesRead, { paperId, path }),
    writeFile: (paperId, path, content) => ipcRenderer.invoke(IPC.filesWrite, { paperId, path, content }), pdf: (paperId) => ipcRenderer.invoke(IPC.pdfRead, { paperId }),
    renderPdfPage: (paperId, page, dpi) => ipcRenderer.invoke(IPC.pdfRenderPage, { paperId, page, dpi }),
    inverseSearch: (paperId, page, x, y) => ipcRenderer.invoke(IPC.pdfInverseSearch, { paperId, page, x, y })
  },
  history: {
    list: (paperId) => ipcRenderer.invoke(IPC.historyList, { paperId }),
    diff: (paperId, fromVersionId, toVersionId) => ipcRenderer.invoke(IPC.historyDiff, { paperId, fromVersionId, toVersionId }),
    restore: (paperId, versionId) => ipcRenderer.invoke(IPC.historyRestore, { paperId, versionId }),
    restoreFile: (paperId, versionId, path) => ipcRenderer.invoke(IPC.historyRestoreFile, { paperId, versionId, path })
  },
  providers: {
    list: () => ipcRenderer.invoke(IPC.providersList),
    save: (input) => ipcRenderer.invoke(IPC.providersSave, input),
    remove: (id) => ipcRenderer.invoke(IPC.providersRemove, { id }),
    test: (id) => ipcRenderer.invoke(IPC.providersTest, { id }),
    send: (input) => ipcRenderer.invoke(IPC.providersSend, input)
  },
  codex: {
    status: (refreshToken) => ipcRenderer.invoke(IPC.codexStatus, { refreshToken }),
    login: () => ipcRenderer.invoke(IPC.codexLogin),
    logout: () => ipcRenderer.invoke(IPC.codexLogout),
    models: () => ipcRenderer.invoke(IPC.codexModels),
    send: (input) => ipcRenderer.invoke(IPC.codexSend, input),
    interrupt: () => ipcRenderer.invoke(IPC.codexInterrupt)
  },
  selections: { create: (input) => ipcRenderer.invoke(IPC.selectionCreate, input), context: (selectionId) => ipcRenderer.invoke(IPC.selectionContext, { selectionId }) },
  annotations: {
    list: (paperId) => ipcRenderer.invoke(IPC.annotationsList, { paperId }),
    create: (input) => ipcRenderer.invoke(IPC.annotationsCreate, input),
    update: (id, input) => ipcRenderer.invoke(IPC.annotationsUpdate, { id, ...input }),
    remove: (id) => ipcRenderer.invoke(IPC.annotationsRemove, { id })
  },
  research: {
    listSkills: () => ipcRenderer.invoke(IPC.researchSkills),
    synchronizeGlobalState: (paperId) => ipcRenderer.invoke(IPC.researchGlobalSync, { paperId }),
    getGlobalState: (paperId) => ipcRenderer.invoke(IPC.researchGlobalGet, { paperId }),
    buildContext: (input) => ipcRenderer.invoke(IPC.researchContextBuild, input),
    previewPrompt: (input) => ipcRenderer.invoke(IPC.researchPromptPreview, input),
    listConversations: (paperId) => ipcRenderer.invoke(IPC.researchConversationList, { paperId }),
    createConversation: (input) => ipcRenderer.invoke(IPC.researchConversationCreate, input),
    addMessage: (input) => ipcRenderer.invoke(IPC.researchMessageAdd, input),
    submitManualResult: (input) => ipcRenderer.invoke(IPC.researchManualSubmit, input)
  },
  mcp: {
    createTask: (input) => ipcRenderer.invoke(IPC.mcpTaskCreate, input), getTask: (taskId) => ipcRenderer.invoke(IPC.mcpTaskGet, { taskId }),
    getLatestTask: (paperId) => ipcRenderer.invoke(IPC.mcpTaskLatest, { paperId }), cancelTask: (taskId) => ipcRenderer.invoke(IPC.mcpTaskCancel, { taskId }),
    status: () => ipcRenderer.invoke(IPC.mcpStatus), fixedPrompt: (taskId) => ipcRenderer.invoke(IPC.mcpFixedPrompt, { taskId }),
    confirmCandidate: (candidateId, replacementText) => ipcRenderer.invoke(IPC.mcpCandidateConfirm, { candidateId, replacementText }),
    rejectCandidate: (candidateId) => ipcRenderer.invoke(IPC.mcpCandidateReject, { candidateId })
  },
  compile: { run: (paperId) => ipcRenderer.invoke(IPC.compileRun, { paperId }), cancel: (paperId) => ipcRenderer.invoke(IPC.compileCancel, { paperId }) },
  patches: { list: (paperId) => ipcRenderer.invoke(IPC.patchList, { paperId }) },
  arxiv: {
    search: (query) => ipcRenderer.invoke(IPC.arxivSearch, query), importPaper: (arxivId, version, mock) => ipcRenderer.invoke(IPC.arxivImport, { arxivId, version, mock }),
    getPaper: (arxivId, version, mock) => ipcRenderer.invoke(IPC.arxivGet, { arxivId, version, mock }), listVersions: (arxivId, mock) => ipcRenderer.invoke(IPC.arxivVersions, { arxivId, mock }),
    queueStatus: () => ipcRenderer.invoke(IPC.arxivQueue), cancelTask: (taskId) => ipcRenderer.invoke(IPC.arxivCancel, { taskId })
  }
}

contextBridge.exposeInMainWorld('paperProof', api)
