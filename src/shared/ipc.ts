export const IPC = {
  bootstrap: 'app:bootstrap', settingsGet: 'settings:get', settingsSave: 'settings:save', openExternal: 'app:open-external',
  papersImport: 'papers:import', papersExample: 'papers:example', papersList: 'papers:list', papersRename: 'papers:rename', papersRemove: 'papers:remove',
  filesList: 'files:list', filesRead: 'files:read', filesWrite: 'files:write', pdfRead: 'pdf:read', pdfRenderPage: 'pdf:render-page', pdfInverseSearch: 'pdf:inverse-search',
  historyList: 'history:list', historyDiff: 'history:diff', historyRestore: 'history:restore', historyRestoreFile: 'history:restore-file',
  providersList: 'providers:list', providersSave: 'providers:save', providersRemove: 'providers:remove', providersTest: 'providers:test', providersSend: 'providers:send',
  codexStatus: 'codex:status', codexLogin: 'codex:login', codexLogout: 'codex:logout', codexModels: 'codex:models', codexSend: 'codex:send', codexInterrupt: 'codex:interrupt',
  selectionCreate: 'selection:create', selectionContext: 'selection:context',
  annotationsList: 'annotations:list', annotationsCreate: 'annotations:create', annotationsUpdate: 'annotations:update', annotationsRemove: 'annotations:remove',
  researchSkills: 'research:skills', researchGlobalSync: 'research:global-sync', researchGlobalGet: 'research:global-get',
  researchContextBuild: 'research:context-build', researchPromptPreview: 'research:prompt-preview',
  researchConversationList: 'research:conversation-list', researchConversationCreate: 'research:conversation-create', researchMessageAdd: 'research:message-add',
  researchManualSubmit: 'research:manual-submit',
  mcpTaskCreate: 'mcp:task-create', mcpTaskGet: 'mcp:task-get', mcpTaskLatest: 'mcp:task-latest', mcpTaskCancel: 'mcp:task-cancel',
  mcpStatus: 'mcp:status', mcpFixedPrompt: 'mcp:fixed-prompt', mcpCandidateConfirm: 'mcp:candidate-confirm', mcpCandidateReject: 'mcp:candidate-reject',
  compileRun: 'compile:run', compileCancel: 'compile:cancel', patchList: 'patch:list',
  arxivSearch: 'arxiv:search', arxivImport: 'arxiv:import', arxivGet: 'arxiv:get', arxivVersions: 'arxiv:versions', arxivQueue: 'arxiv:queue', arxivCancel: 'arxiv:cancel'
} as const
