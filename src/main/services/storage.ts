import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js'
import AdmZip from 'adm-zip'
import {
  AppSettingsSchema,
  type AppSettings,
  type AnalysisResult,
  type CandidateEdit,
  type ChatMessage,
  type Conversation,
  type EditPatch,
  type GlobalPaperState,
  type McpAuditEvent,
  type Paper,
  type PaperFile,
  type PendingTask,
  type ProviderConfig,
  type RevisionChange,
  type ResearchConversation,
  type ResearchMessage,
  type ReviewAnnotation,
  type SourceSelection,
  type WorkspaceVersion,
  type WorkspaceVersionDiff
} from '../../shared/contracts'

const require = createRequire(import.meta.url)
const now = (): string => new Date().toISOString()
export const hashText = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex')

const SCHEMA = `
CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS papers (
  id TEXT PRIMARY KEY, display_name TEXT NOT NULL, kind TEXT NOT NULL, main_file TEXT,
  source_mode TEXT NOT NULL, content_hash TEXT NOT NULL, compiled_pdf TEXT, tags_json TEXT NOT NULL,
  notes TEXT NOT NULL, arxiv_id TEXT, arxiv_version INTEGER, created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, last_opened_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_papers_hash ON papers(content_hash);
CREATE UNIQUE INDEX IF NOT EXISTS idx_papers_arxiv ON papers(arxiv_id, arxiv_version) WHERE arxiv_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS selections (
  id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, paper_version_id TEXT NOT NULL, source_file TEXT NOT NULL,
  workspace_revision INTEGER NOT NULL DEFAULT 0,
  start_line INTEGER NOT NULL, end_line INTEGER NOT NULL, start_column INTEGER NOT NULL, end_column INTEGER NOT NULL,
  selected_text TEXT NOT NULL, content_hash TEXT NOT NULL, snapshot_path TEXT NOT NULL, created_at TEXT NOT NULL,
  FOREIGN KEY(paper_id) REFERENCES papers(id)
);
CREATE TABLE IF NOT EXISTS review_annotations (
  id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, anchor_json TEXT NOT NULL,
  source_file TEXT, source_line INTEGER, source_column INTEGER,
  title TEXT NOT NULL, body TEXT NOT NULL, severity TEXT NOT NULL, status TEXT NOT NULL,
  workspace_revision INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  FOREIGN KEY(paper_id) REFERENCES papers(id)
);
CREATE INDEX IF NOT EXISTS idx_review_annotations_paper ON review_annotations(paper_id, created_at DESC);
CREATE TABLE IF NOT EXISTS patches (
  id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, source_file TEXT NOT NULL, selection_id TEXT NOT NULL,
  base_hash TEXT NOT NULL, before_text TEXT NOT NULL, after_text TEXT NOT NULL, unified_diff TEXT NOT NULL,
  user_instruction TEXT NOT NULL, model TEXT NOT NULL, created_at TEXT NOT NULL, applied_at TEXT, status TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS snapshots (
  id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, source_file TEXT NOT NULL, content_hash TEXT NOT NULL,
  snapshot_path TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, paper_ids_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL,
  citations_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS proof_checks (
  id TEXT PRIMARY KEY, selection_id TEXT NOT NULL, result_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS arxiv_cache (
  cache_key TEXT PRIMARY KEY, payload_json TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS arxiv_versions (
  id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, arxiv_id TEXT NOT NULL, version_number INTEGER NOT NULL,
  submitted_at TEXT NOT NULL, updated_at TEXT NOT NULL, title TEXT NOT NULL, abstract TEXT NOT NULL,
  content_hash TEXT, pdf_path TEXT, source_path TEXT, imported_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS import_tasks (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, status TEXT NOT NULL, progress_json TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_state (
  paper_id TEXT PRIMARY KEY, workspace_revision INTEGER NOT NULL, content_hash TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_files (
  paper_id TEXT NOT NULL, source_file TEXT NOT NULL, content_hash TEXT NOT NULL,
  PRIMARY KEY(paper_id, source_file)
);
CREATE TABLE IF NOT EXISTS revision_changes (
  id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, workspace_revision INTEGER NOT NULL, kind TEXT NOT NULL,
  source_file TEXT, before_hash TEXT NOT NULL, after_hash TEXT NOT NULL, task_id TEXT,
  summary TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_revision_changes ON revision_changes(paper_id, workspace_revision);
CREATE TABLE IF NOT EXISTS workspace_versions (
  id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, workspace_revision INTEGER NOT NULL,
  summary TEXT NOT NULL, source TEXT NOT NULL, manifest_json TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(paper_id, workspace_revision)
);
CREATE INDEX IF NOT EXISTS idx_workspace_versions ON workspace_versions(paper_id, workspace_revision DESC);
CREATE TABLE IF NOT EXISTS pending_tasks (
  id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, selection_id TEXT NOT NULL, instruction TEXT NOT NULL,
  mode TEXT NOT NULL, status TEXT NOT NULL, workspace_revision INTEGER NOT NULL, file_version_hash TEXT NOT NULL,
  base_selection_content_hash TEXT NOT NULL, candidate_id TEXT, analysis_id TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, stale_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_pending_tasks_paper ON pending_tasks(paper_id, created_at DESC);
CREATE TABLE IF NOT EXISTS candidate_edits (
  id TEXT PRIMARY KEY, client_request_id TEXT NOT NULL UNIQUE, task_id TEXT NOT NULL UNIQUE, paper_id TEXT NOT NULL,
  selection_id TEXT NOT NULL, source_file TEXT NOT NULL, replacement_text TEXT NOT NULL, summary TEXT NOT NULL,
  workspace_revision INTEGER NOT NULL, file_version_hash TEXT NOT NULL, base_selection_content_hash TEXT NOT NULL,
  patch_id TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS analysis_results (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL UNIQUE, summary TEXT NOT NULL, details TEXT NOT NULL,
  severity TEXT NOT NULL, workspace_revision INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mcp_audit (
  id TEXT PRIMARY KEY, tool TEXT NOT NULL, task_id TEXT, outcome TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS global_paper_states (
  paper_id TEXT PRIMARY KEY, workspace_revision INTEGER NOT NULL, status TEXT NOT NULL,
  state_json TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS research_conversations (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, paper_id TEXT, codex_thread_id TEXT,
  title TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_research_conversations_paper ON research_conversations(paper_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS research_messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL, provider TEXT NOT NULL,
  content TEXT NOT NULL, workspace_revision INTEGER NOT NULL, skill_id TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_research_messages_conversation ON research_messages(conversation_id, created_at);
CREATE TABLE IF NOT EXISTS provider_configs (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, protocol TEXT NOT NULL, base_url TEXT NOT NULL,
  model TEXT NOT NULL, enabled INTEGER NOT NULL, encrypted_key TEXT, updated_at TEXT NOT NULL
);
INSERT OR IGNORE INTO migrations(version, applied_at) VALUES (1, datetime('now'));
`

const EXAMPLE_TEX = String.raw`\documentclass[11pt]{article}
\usepackage{amsmath,amsthm,amssymb}
\usepackage[a4paper,margin=1in]{geometry}
\newtheorem{theorem}{Theorem}[section]
\newtheorem{lemma}[theorem]{Lemma}
\newtheorem{definition}[theorem]{Definition}
\newcommand{\R}{\mathbb{R}}
\title{Mirror Descent: A Small Proof Laboratory}
\author{Observable Universe Example}
\date{}
\begin{document}
\maketitle
\begin{abstract}
This example demonstrates an editable theorem, a proof with a deliberately terse inequality step, and cross references.
\end{abstract}

\section{Preliminaries}
\begin{definition}[Strong convexity]\label{def:strong}
A differentiable function $f:\R^d\to\R$ is $\mu$-strongly convex if
\[
f(y)\ge f(x)+\langle \nabla f(x),y-x\rangle+\frac{\mu}{2}\|y-x\|^2
\]
for every $x,y\in\R^d$.
\end{definition}

\begin{lemma}\label{lem:descent}
Let $f$ be $L$-smooth and let $x^+=x-\eta\nabla f(x)$ with $0<\eta\le 1/L$. Then
\[
f(x^+)\le f(x)-\frac{\eta}{2}\|\nabla f(x)\|^2.
\]
\end{lemma}
\begin{proof}
By $L$-smoothness,
\begin{align*}
f(x^+) &\le f(x)+\langle\nabla f(x),x^+-x\rangle+\frac L2\|x^+-x\|^2\\
&=f(x)-\eta\|\nabla f(x)\|^2+\frac{L\eta^2}{2}\|\nabla f(x)\|^2\\
&\le f(x)-\frac\eta2\|\nabla f(x)\|^2.
\end{align*}
The last inequality follows immediately.
\end{proof}

\section{Convergence}
\begin{theorem}\label{thm:rate}
Assume that $f$ is convex and $L$-smooth and has a minimizer $x^*$. Gradient descent with $\eta=1/L$ satisfies
\[
f(x_k)-f(x^*)\le \frac{L\|x_0-x^*\|^2}{2k}.
\]
\end{theorem}
\begin{proof}
Apply Lemma~\ref{lem:descent} and convexity, then telescope the resulting inequalities.
\end{proof}
\end{document}
`

type Row = Record<string, unknown>

export class PaperStore {
  private db?: Database
  private SQL?: SqlJsStatic
  private persistQueue: Promise<void> = Promise.resolve()
  private persistSequence = 0
  readonly dbFile: string
  readonly papersRoot: string
  readonly cacheRoot: string

  constructor(readonly dataRoot: string) {
    this.dbFile = path.join(dataRoot, 'database', 'paperproof.sqlite')
    this.papersRoot = path.join(dataRoot, 'papers')
    this.cacheRoot = path.join(dataRoot, 'cache')
  }

  async init(): Promise<void> {
    await Promise.all([
      fs.mkdir(path.dirname(this.dbFile), { recursive: true }), fs.mkdir(this.papersRoot, { recursive: true }),
      fs.mkdir(this.cacheRoot, { recursive: true }), fs.mkdir(path.join(this.dataRoot, 'indexes'), { recursive: true }),
      fs.mkdir(path.join(this.dataRoot, 'backups'), { recursive: true }), fs.mkdir(path.join(this.dataRoot, 'conversations'), { recursive: true })
    ])
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
    this.SQL = await initSqlJs({ locateFile: () => wasmPath })
    const bytes = await fs.readFile(this.dbFile).catch(() => undefined)
    this.db = bytes ? new this.SQL.Database(bytes) : new this.SQL.Database()
    this.db.run('PRAGMA foreign_keys = ON;')
    this.db.run(SCHEMA)
    const selectionColumns = this.rows('PRAGMA table_info(selections)').map((row) => String(row.name))
    if (!selectionColumns.includes('workspace_revision')) this.db.run('ALTER TABLE selections ADD COLUMN workspace_revision INTEGER NOT NULL DEFAULT 0')
    for (const paper of this.listPapers()) {
      this.db.run('INSERT OR IGNORE INTO workspace_state(paper_id,workspace_revision,content_hash,updated_at) VALUES(?,?,?,?)', [paper.id, 1, paper.contentHash, paper.updatedAt])
    }
    this.db.run("INSERT OR IGNORE INTO migrations(version, applied_at) VALUES (2, datetime('now'))")
    this.db.run("INSERT OR IGNORE INTO migrations(version, applied_at) VALUES (3, datetime('now'))")
    await this.persist()
  }

  close(): void { this.db?.close() }
  private database(): Database { if (!this.db) throw new Error('Database not initialized'); return this.db }
  private rows(sql: string, params: Array<string | number | null> = []): Row[] {
    const stmt = this.database().prepare(sql)
    try { stmt.bind(params); const values: Row[] = []; while (stmt.step()) values.push(stmt.getAsObject()); return values } finally { stmt.free() }
  }
  private one(sql: string, params: Array<string | number | null> = []): Row | undefined { return this.rows(sql, params)[0] }
  private async persist(): Promise<void> {
    const bytes = this.database().export()
    const temporaryFile = `${this.dbFile}.${process.pid}.${++this.persistSequence}.tmp`
    const operation = this.persistQueue.catch(() => undefined).then(async () => {
      try {
        await fs.writeFile(temporaryFile, bytes)
        const handle = await fs.open(temporaryFile, 'r+')
        try { await handle.sync() } finally { await handle.close() }
        await fs.rename(temporaryFile, this.dbFile)
      } finally {
        await fs.rm(temporaryFile, { force: true }).catch(() => undefined)
      }
    })
    this.persistQueue = operation
    return operation
  }

  private rowToPaper(row: Row): Paper {
    return {
      id: String(row.id), displayName: String(row.display_name), kind: row.kind as Paper['kind'],
      mainFile: row.main_file ? String(row.main_file) : undefined, sourceMode: row.source_mode as Paper['sourceMode'],
      contentHash: String(row.content_hash), compiledPdf: row.compiled_pdf ? String(row.compiled_pdf) : undefined,
      tags: JSON.parse(String(row.tags_json)), notes: String(row.notes ?? ''),
      arxivId: row.arxiv_id ? String(row.arxiv_id) : undefined, arxivVersion: row.arxiv_version ? Number(row.arxiv_version) : undefined,
      createdAt: String(row.created_at), updatedAt: String(row.updated_at), lastOpenedAt: row.last_opened_at ? String(row.last_opened_at) : undefined
    }
  }

  listPapers(): Paper[] { return this.rows('SELECT * FROM papers ORDER BY COALESCE(last_opened_at, updated_at) DESC').map((row) => this.rowToPaper(row)) }
  getPaper(id: string): Paper { const row = this.one('SELECT * FROM papers WHERE id = ?', [id]); if (!row) throw new Error('Paper not found'); return this.rowToPaper(row) }
  findByArxiv(arxivId: string, version: number): Paper | undefined { const row = this.one('SELECT * FROM papers WHERE arxiv_id = ? AND arxiv_version = ?', [arxivId, version]); return row ? this.rowToPaper(row) : undefined }

  async createPaper(input: { displayName: string; kind: Paper['kind']; mainFile?: string; sourceMode?: Paper['sourceMode']; contentHash: string; arxivId?: string; arxivVersion?: number }): Promise<Paper> {
    const id = randomUUID(); const stamp = now()
    this.database().run(`INSERT INTO papers(id,display_name,kind,main_file,source_mode,content_hash,compiled_pdf,tags_json,notes,arxiv_id,arxiv_version,created_at,updated_at,last_opened_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, input.displayName, input.kind, input.mainFile ?? null, input.sourceMode ?? 'editable', input.contentHash, null, '[]', '', input.arxivId ?? null, input.arxivVersion ?? null, stamp, stamp, stamp])
    this.database().run('INSERT INTO workspace_state(paper_id,workspace_revision,content_hash,updated_at) VALUES(?,?,?,?)', [id, 1, input.contentHash, stamp])
    this.database().run('INSERT INTO revision_changes(id,paper_id,workspace_revision,kind,source_file,before_hash,after_hash,task_id,summary,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', [randomUUID(), id, 1, 'initial', input.mainFile ?? null, '', input.contentHash, null, 'Initial workspace', stamp])
    await this.ensurePaperDirs(id); await this.persist(); return this.getPaper(id)
  }

  async createExample(): Promise<Paper> {
    const existing = this.one("SELECT * FROM papers WHERE content_hash = ?", [hashText(EXAMPLE_TEX)])
    if (existing) return this.rowToPaper(existing)
    const paper = await this.createPaper({ displayName: 'Mirror Descent Proof Lab', kind: 'latex', mainFile: 'main.tex', contentHash: hashText(EXAMPLE_TEX) })
    await fs.writeFile(this.resolvePaperFile(paper.id, 'main.tex'), EXAMPLE_TEX, 'utf8')
    await this.captureWorkspaceVersion(paper.id, 1, 'initial', 'Initial workspace')
    await this.writeMetadata(paper.id); return paper
  }

  async renamePaper(id: string, displayName: string): Promise<Paper> {
    this.getPaper(id); this.database().run('UPDATE papers SET display_name=?, updated_at=? WHERE id=?', [displayName.trim(), now(), id]); await this.persist(); await this.writeMetadata(id); return this.getPaper(id)
  }

  async removePaper(id: string): Promise<boolean> {
    this.getPaper(id)
    this.database().run('DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE paper_ids_json LIKE ?)', [`%${id}%`])
    this.database().run('DELETE FROM research_messages WHERE conversation_id IN (SELECT id FROM research_conversations WHERE paper_id=?)', [id]); this.database().run('DELETE FROM research_conversations WHERE paper_id=?', [id]); this.database().run('DELETE FROM global_paper_states WHERE paper_id=?', [id])
    this.database().run('DELETE FROM mcp_audit WHERE task_id IN (SELECT id FROM pending_tasks WHERE paper_id=?)', [id]); this.database().run('DELETE FROM analysis_results WHERE task_id IN (SELECT id FROM pending_tasks WHERE paper_id=?)', [id]); this.database().run('DELETE FROM candidate_edits WHERE paper_id=?', [id]); this.database().run('DELETE FROM pending_tasks WHERE paper_id=?', [id]); this.database().run('DELETE FROM review_annotations WHERE paper_id=?', [id]); this.database().run('DELETE FROM workspace_versions WHERE paper_id=?', [id]); this.database().run('DELETE FROM revision_changes WHERE paper_id=?', [id]); this.database().run('DELETE FROM workspace_files WHERE paper_id=?', [id]); this.database().run('DELETE FROM workspace_state WHERE paper_id=?', [id]); this.database().run('DELETE FROM patches WHERE paper_id=?', [id]); this.database().run('DELETE FROM selections WHERE paper_id=?', [id]); this.database().run('DELETE FROM snapshots WHERE paper_id=?', [id]); this.database().run('DELETE FROM papers WHERE id=?', [id])
    await this.persist(); await fs.rm(path.join(this.papersRoot, id), { recursive: true, force: true }); return true
  }

  private async ensurePaperDirs(id: string): Promise<void> {
    await Promise.all(['workspace', 'upstream', 'snapshots', 'compiled', 'versions', 'synctex'].map((dir) => fs.mkdir(path.join(this.papersRoot, id, dir), { recursive: true })))
  }

  paperWorkspace(id: string): string { this.getPaper(id); return path.join(this.papersRoot, id, 'workspace') }
  resolvePaperFile(id: string, relativePath: string): string {
    const workspace = path.resolve(this.paperWorkspace(id)); const resolved = path.resolve(workspace, relativePath)
    if (resolved !== workspace && !resolved.startsWith(`${workspace}${path.sep}`)) throw new Error('Path escapes the paper workspace')
    return resolved
  }
  resolveCompiledPdf(id: string): string { return path.join(this.papersRoot, id, 'compiled', 'compiled.pdf') }

  async listFiles(id: string): Promise<PaperFile[]> {
    const root = this.paperWorkspace(id)
    const visit = async (directory: string, prefix = ''): Promise<PaperFile[]> => {
      const entries = await fs.readdir(directory, { withFileTypes: true })
      const visible = entries.filter((entry) => !entry.name.startsWith('.') && !['node_modules', 'out'].includes(entry.name)).sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
      return Promise.all(visible.map(async (entry) => {
        const relative = path.posix.join(prefix, entry.name)
        return entry.isDirectory() ? { name: entry.name, path: relative, kind: 'directory' as const, children: await visit(path.join(directory, entry.name), relative) } : { name: entry.name, path: relative, kind: 'file' as const }
      }))
    }
    return visit(root)
  }

  async readFile(id: string, relativePath: string): Promise<{ content: string; hash: string; workspaceRevision: number }> {
    const target = this.resolvePaperFile(id, relativePath); const content = await fs.readFile(target, 'utf8'); const hash = hashText(content)
    const tracked = this.one('SELECT content_hash FROM workspace_files WHERE paper_id=? AND source_file=?', [id, relativePath])
    if (!tracked) { this.database().run('INSERT INTO workspace_files(paper_id,source_file,content_hash) VALUES(?,?,?)', [id, relativePath, hash]); await this.persist() }
    else if (String(tracked.content_hash) !== hash) await this.bumpWorkspace(id, 'external_change', relativePath, String(tracked.content_hash), hash, undefined, 'External file change detected')
    return { content, hash, workspaceRevision: this.getWorkspaceState(id).workspaceRevision }
  }
  async writeFile(id: string, relativePath: string, content: string, reason: RevisionChange['kind'] = 'manual_save', taskId?: string): Promise<{ hash: string; savedAt: string; workspaceRevision: number }> {
    const target = this.resolvePaperFile(id, relativePath); await fs.mkdir(path.dirname(target), { recursive: true })
    const currentContent = await fs.readFile(target, 'utf8').catch(() => ''); const beforeHash = hashText(currentContent); const hash = hashText(content)
    const tracked = this.one('SELECT content_hash FROM workspace_files WHERE paper_id=? AND source_file=?', [id, relativePath])
    if (tracked && String(tracked.content_hash) !== beforeHash) await this.bumpWorkspace(id, 'external_change', relativePath, String(tracked.content_hash), beforeHash, undefined, 'External file change detected before save')
    if (beforeHash === hash) {
      this.database().run('INSERT INTO workspace_files(paper_id,source_file,content_hash) VALUES(?,?,?) ON CONFLICT(paper_id,source_file) DO UPDATE SET content_hash=excluded.content_hash', [id, relativePath, hash]); await this.persist()
      return { hash, savedAt: now(), workspaceRevision: this.getWorkspaceState(id).workspaceRevision }
    }
    const beforeRevision = this.getWorkspaceState(id).workspaceRevision
    await this.captureWorkspaceVersion(id, beforeRevision, reason, 'Before source modification')
    await fs.writeFile(target, content, 'utf8'); const savedAt = now()
    await this.bumpWorkspace(id, reason, relativePath, beforeHash, hash, taskId, reason === 'confirmed_candidate' ? 'Confirmed MCP candidate edit' : 'Source file saved')
    await this.captureWorkspaceVersion(id, this.getWorkspaceState(id).workspaceRevision, reason, reason === 'confirmed_candidate' ? 'Confirmed candidate edit' : 'Source file saved')
    return { hash, savedAt, workspaceRevision: this.getWorkspaceState(id).workspaceRevision }
  }

  async captureWorkspaceVersion(paperId: string, workspaceRevision: number, source: WorkspaceVersion['source'], summary: string): Promise<WorkspaceVersion> {
    const existing = this.one('SELECT id FROM workspace_versions WHERE paper_id=? AND workspace_revision=?', [paperId, workspaceRevision])
    if (existing) return this.getWorkspaceVersion(String(existing.id))
    const files = await this.collectVersionFiles(paperId)
    const blobRoot = path.join(this.papersRoot, paperId, 'versions', 'blobs')
    await fs.mkdir(blobRoot, { recursive: true })
    for (const file of files) {
      const blob = path.join(blobRoot, file.hash)
      try { await fs.access(blob) } catch { await fs.copyFile(this.resolvePaperFile(paperId, file.path), blob) }
    }
    const version: WorkspaceVersion = { id: randomUUID(), paperId, workspaceRevision, summary, source, files, createdAt: now(), current: workspaceRevision === this.getWorkspaceState(paperId).workspaceRevision }
    this.database().run('INSERT INTO workspace_versions(id,paper_id,workspace_revision,summary,source,manifest_json,created_at) VALUES(?,?,?,?,?,?,?)', [version.id, paperId, workspaceRevision, summary, source, JSON.stringify(files), version.createdAt])
    await this.pruneWorkspaceVersions(paperId)
    await this.persist()
    return version
  }

  listWorkspaceVersions(paperId: string): WorkspaceVersion[] {
    this.getPaper(paperId)
    const currentRevision = this.getWorkspaceState(paperId).workspaceRevision
    return this.rows('SELECT * FROM workspace_versions WHERE paper_id=? ORDER BY workspace_revision DESC LIMIT 20', [paperId]).map((row) => ({
      id: String(row.id), paperId: String(row.paper_id), workspaceRevision: Number(row.workspace_revision), summary: String(row.summary),
      source: row.source as WorkspaceVersion['source'], files: JSON.parse(String(row.manifest_json)), createdAt: String(row.created_at), current: Number(row.workspace_revision) === currentRevision
    }))
  }

  getWorkspaceVersion(id: string): WorkspaceVersion {
    const row = this.one('SELECT * FROM workspace_versions WHERE id=?', [id]); if (!row) throw new Error('Workspace version not found')
    const currentRevision = this.getWorkspaceState(String(row.paper_id)).workspaceRevision
    return { id: String(row.id), paperId: String(row.paper_id), workspaceRevision: Number(row.workspace_revision), summary: String(row.summary), source: row.source as WorkspaceVersion['source'], files: JSON.parse(String(row.manifest_json)), createdAt: String(row.created_at), current: Number(row.workspace_revision) === currentRevision }
  }

  diffWorkspaceVersions(paperId: string, fromVersionId: string, toVersionId: string): WorkspaceVersionDiff {
    const from = this.getWorkspaceVersion(fromVersionId); const to = this.getWorkspaceVersion(toVersionId)
    if (from.paperId !== paperId || to.paperId !== paperId) throw new Error('Version does not belong to this paper')
    const fromFiles = new Map(from.files.map((file) => [file.path, file.hash])); const toFiles = new Map(to.files.map((file) => [file.path, file.hash]))
    return {
      fromRevision: from.workspaceRevision, toRevision: to.workspaceRevision,
      added: [...toFiles.keys()].filter((file) => !fromFiles.has(file)).sort(),
      removed: [...fromFiles.keys()].filter((file) => !toFiles.has(file)).sort(),
      changed: [...toFiles.keys()].filter((file) => fromFiles.has(file) && fromFiles.get(file) !== toFiles.get(file)).sort()
    }
  }

  async restoreWorkspaceVersion(paperId: string, versionId: string): Promise<{ workspaceRevision: number; restoredFiles: number }> {
    const targetVersion = this.getWorkspaceVersion(versionId)
    if (targetVersion.paperId !== paperId) throw new Error('Version does not belong to this paper')
    const current = this.getWorkspaceState(paperId)
    await this.captureWorkspaceVersion(paperId, current.workspaceRevision, 'restore', 'Before workspace restore')
    const versionsRoot = path.join(this.papersRoot, paperId, 'versions')
    const stage = path.join(versionsRoot, `restore-${randomUUID()}`); const backup = path.join(versionsRoot, `backup-${randomUUID()}`)
    const workspace = this.paperWorkspace(paperId); const blobRoot = path.join(versionsRoot, 'blobs')
    await fs.mkdir(stage, { recursive: true })
    try {
      for (const file of targetVersion.files) {
        const destination = path.resolve(stage, file.path); if (!destination.startsWith(`${path.resolve(stage)}${path.sep}`)) throw new Error('Unsafe version manifest path')
        await fs.mkdir(path.dirname(destination), { recursive: true }); await fs.copyFile(path.join(blobRoot, file.hash), destination)
      }
      await fs.rename(workspace, backup); await fs.rename(stage, workspace)
      await fs.rm(backup, { recursive: true, force: true })
    } catch (error) {
      try { await fs.access(backup); await fs.rm(workspace, { recursive: true, force: true }); await fs.rename(backup, workspace) } catch { /* original workspace was not moved */ }
      await fs.rm(stage, { recursive: true, force: true }); throw error
    }
    this.database().run('DELETE FROM workspace_files WHERE paper_id=?', [paperId])
    const combinedHash = hashText(targetVersion.files.map((file) => `${file.path}:${file.hash}`).join('|'))
    await this.bumpWorkspace(paperId, 'restore', undefined, current.contentHash, combinedHash, undefined, `Restored workspace revision ${targetVersion.workspaceRevision}`)
    const restoredRevision = this.getWorkspaceState(paperId).workspaceRevision
    await this.captureWorkspaceVersion(paperId, restoredRevision, 'restore', `Restored revision ${targetVersion.workspaceRevision}`)
    return { workspaceRevision: restoredRevision, restoredFiles: targetVersion.files.length }
  }

  async restoreWorkspaceFileVersion(paperId: string, versionId: string, relativePath: string): Promise<{ workspaceRevision: number; restoredFile: string }> {
    const targetVersion = this.getWorkspaceVersion(versionId)
    if (targetVersion.paperId !== paperId) throw new Error('Version does not belong to this paper')
    const versionFile = targetVersion.files.find((file) => file.path === relativePath)
    if (!versionFile) throw new Error('The selected file does not exist in this version')
    if (!/^[a-f0-9]{64}$/i.test(versionFile.hash)) throw new Error('Invalid version content hash')
    if (!['.tex', '.bib', '.sty', '.cls', '.txt'].includes(path.extname(relativePath).toLowerCase())) throw new Error('Only text source files can be restored individually')
    const blob = path.join(this.papersRoot, paperId, 'versions', 'blobs', versionFile.hash)
    const content = await fs.readFile(blob, 'utf8')
    const saved = await this.writeFile(paperId, relativePath, content, 'restore')
    return { workspaceRevision: saved.workspaceRevision, restoredFile: relativePath }
  }

  getWorkspaceState(paperId: string): { paperId: string; workspaceRevision: number; contentHash: string; updatedAt: string } {
    const row = this.one('SELECT * FROM workspace_state WHERE paper_id=?', [paperId]); if (!row) throw new Error('Workspace state not found')
    return { paperId, workspaceRevision: Number(row.workspace_revision), contentHash: String(row.content_hash), updatedAt: String(row.updated_at) }
  }
  listChangesSince(paperId: string, revision: number): RevisionChange[] {
    return this.rows('SELECT * FROM revision_changes WHERE paper_id=? AND workspace_revision>? ORDER BY workspace_revision', [paperId, revision]).map((row) => ({ id: String(row.id), paperId: String(row.paper_id), workspaceRevision: Number(row.workspace_revision), kind: row.kind as RevisionChange['kind'], sourceFile: row.source_file ? String(row.source_file) : undefined, beforeHash: String(row.before_hash), afterHash: String(row.after_hash), taskId: row.task_id ? String(row.task_id) : undefined, summary: String(row.summary), createdAt: String(row.created_at) }))
  }
  private async bumpWorkspace(paperId: string, kind: RevisionChange['kind'], sourceFile: string | undefined, beforeHash: string, afterHash: string, taskId: string | undefined, summary: string): Promise<void> {
    const current = this.getWorkspaceState(paperId); const revision = current.workspaceRevision + 1; const stamp = now()
    this.database().run('UPDATE workspace_state SET workspace_revision=?,content_hash=?,updated_at=? WHERE paper_id=?', [revision, afterHash, stamp, paperId])
    this.database().run('UPDATE papers SET content_hash=?,updated_at=? WHERE id=?', [afterHash, stamp, paperId])
    if (sourceFile) this.database().run('INSERT INTO workspace_files(paper_id,source_file,content_hash) VALUES(?,?,?) ON CONFLICT(paper_id,source_file) DO UPDATE SET content_hash=excluded.content_hash', [paperId, sourceFile, afterHash])
    this.database().run('INSERT INTO revision_changes(id,paper_id,workspace_revision,kind,source_file,before_hash,after_hash,task_id,summary,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', [randomUUID(), paperId, revision, kind, sourceFile ?? null, beforeHash, afterHash, taskId ?? null, summary, stamp])
    this.database().run("UPDATE pending_tasks SET status='stale',stale_reason='Workspace revision changed',updated_at=? WHERE paper_id=? AND workspace_revision<? AND status IN ('pending','reading','candidate_received','analysis_received')", [stamp, paperId, revision])
    this.database().run("UPDATE candidate_edits SET status='stale',updated_at=? WHERE paper_id=? AND workspace_revision<? AND status='pending'", [stamp, paperId, revision])
    this.database().run("UPDATE global_paper_states SET status='stale',updated_at=? WHERE paper_id=?", [stamp, paperId])
    await this.persist()
  }

  async setCompiledPdf(id: string, sourcePdf: string): Promise<void> {
    const destination = this.resolveCompiledPdf(id); await fs.copyFile(sourcePdf, destination); this.database().run('UPDATE papers SET compiled_pdf=?, updated_at=? WHERE id=?', [destination, now(), id]); await this.persist()
  }

  async registerCompiledPdf(id: string): Promise<void> { const destination = this.resolveCompiledPdf(id); await fs.access(destination); this.database().run('UPDATE papers SET compiled_pdf=?, updated_at=? WHERE id=?', [destination, now(), id]); await this.persist() }
  async updatePaperSource(id: string, mainFile: string, contentHash: string): Promise<Paper> { this.database().run("UPDATE papers SET main_file=?, source_mode='editable', content_hash=?, updated_at=? WHERE id=?", [mainFile, contentHash, now(), id]); await this.persist(); await this.writeMetadata(id); return this.getPaper(id) }
  async saveArxivVersion(input: { paperId: string; arxivId: string; version: number; submittedAt: string; updatedAt: string; title: string; abstract: string; contentHash?: string; pdfPath?: string; sourcePath?: string }): Promise<void> { this.database().run('INSERT INTO arxiv_versions VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', [randomUUID(), input.paperId, input.arxivId, input.version, input.submittedAt, input.updatedAt, input.title, input.abstract, input.contentHash ?? null, input.pdfPath ?? null, input.sourcePath ?? null, now()]); await this.persist() }

  async createSelection(input: Omit<SourceSelection, 'id' | 'paperVersionId' | 'workspaceRevision' | 'contentHash' | 'createdAt' | 'stale'>): Promise<SourceSelection> {
    const file = await this.readFile(input.paperId, input.sourceFile); const id = randomUUID(); const versionId = file.hash; const stamp = now()
    const snapshotPath = path.join(this.papersRoot, input.paperId, 'snapshots', `selection-${id}.tex`); await fs.writeFile(snapshotPath, file.content, 'utf8')
    this.database().run(`INSERT INTO selections(id,paper_id,paper_version_id,source_file,workspace_revision,start_line,end_line,start_column,end_column,selected_text,content_hash,snapshot_path,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, input.paperId, versionId, input.sourceFile, file.workspaceRevision, input.startLine, input.endLine, input.startColumn, input.endColumn, input.selectedText, hashText(input.selectedText), snapshotPath, stamp])
    await this.persist(); return { ...input, id, paperVersionId: versionId, workspaceRevision: file.workspaceRevision, contentHash: hashText(input.selectedText), createdAt: stamp, stale: false }
  }

  async getSelection(id: string): Promise<SourceSelection & { snapshotPath: string; fullSnapshot: string }> {
    const row = this.one('SELECT * FROM selections WHERE id=?', [id]); if (!row) throw new Error('Selection not found')
    const fullSnapshot = await fs.readFile(String(row.snapshot_path), 'utf8'); const current = await this.readFile(String(row.paper_id), String(row.source_file))
    return {
      id: String(row.id), paperId: String(row.paper_id), paperVersionId: String(row.paper_version_id), workspaceRevision: Number(row.workspace_revision), sourceFile: String(row.source_file),
      startLine: Number(row.start_line), endLine: Number(row.end_line), startColumn: Number(row.start_column), endColumn: Number(row.end_column),
      selectedText: String(row.selected_text), contentHash: String(row.content_hash), createdAt: String(row.created_at),
      stale: current.hash !== String(row.paper_version_id) || current.workspaceRevision !== Number(row.workspace_revision), snapshotPath: String(row.snapshot_path), fullSnapshot
    }
  }

  listReviewAnnotations(paperId: string): ReviewAnnotation[] {
    this.getPaper(paperId)
    return this.rows('SELECT * FROM review_annotations WHERE paper_id=? ORDER BY created_at DESC', [paperId]).map((row) => this.rowToReviewAnnotation(row))
  }

  async createReviewAnnotation(input: Omit<ReviewAnnotation, 'id' | 'createdAt' | 'updatedAt'>): Promise<ReviewAnnotation> {
    this.getPaper(input.paperId)
    const id = randomUUID(); const stamp = now()
    this.database().run(`INSERT INTO review_annotations(id,paper_id,anchor_json,source_file,source_line,source_column,title,body,severity,status,workspace_revision,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, input.paperId, JSON.stringify(input.anchor), input.sourceFile ?? null, input.sourceLine ?? null, input.sourceColumn ?? null, input.title, input.body, input.severity, input.status, input.workspaceRevision, stamp, stamp])
    await this.persist()
    return this.getReviewAnnotation(id)
  }

  getReviewAnnotation(id: string): ReviewAnnotation {
    const row = this.one('SELECT * FROM review_annotations WHERE id=?', [id])
    if (!row) throw new Error('PDF annotation not found')
    return this.rowToReviewAnnotation(row)
  }

  async updateReviewAnnotation(id: string, input: Partial<Pick<ReviewAnnotation, 'title' | 'body' | 'severity' | 'status'>>): Promise<ReviewAnnotation> {
    this.getReviewAnnotation(id)
    this.database().run('UPDATE review_annotations SET title=COALESCE(?,title),body=COALESCE(?,body),severity=COALESCE(?,severity),status=COALESCE(?,status),updated_at=? WHERE id=?', [input.title ?? null, input.body ?? null, input.severity ?? null, input.status ?? null, now(), id])
    await this.persist()
    return this.getReviewAnnotation(id)
  }

  async removeReviewAnnotation(id: string): Promise<boolean> {
    const exists = Boolean(this.one('SELECT id FROM review_annotations WHERE id=?', [id]))
    this.database().run('DELETE FROM review_annotations WHERE id=?', [id])
    await this.persist()
    return exists
  }

  private rowToReviewAnnotation(row: Row): ReviewAnnotation {
    return {
      id: String(row.id), paperId: String(row.paper_id), anchor: JSON.parse(String(row.anchor_json)) as ReviewAnnotation['anchor'],
      sourceFile: row.source_file ? String(row.source_file) : undefined, sourceLine: row.source_line ? Number(row.source_line) : undefined,
      sourceColumn: row.source_column === null || row.source_column === undefined ? undefined : Number(row.source_column),
      title: String(row.title), body: String(row.body), severity: row.severity as ReviewAnnotation['severity'], status: row.status as ReviewAnnotation['status'],
      workspaceRevision: Number(row.workspace_revision), createdAt: String(row.created_at), updatedAt: String(row.updated_at)
    }
  }

  async saveSnapshot(paperId: string, sourceFile: string, content: string, reason: string): Promise<string> {
    const id = randomUUID(); const snapshotPath = path.join(this.papersRoot, paperId, 'snapshots', `${Date.now()}-${id}.tex`); await fs.writeFile(snapshotPath, content, 'utf8')
    this.database().run('INSERT INTO snapshots(id,paper_id,source_file,content_hash,snapshot_path,reason,created_at) VALUES(?,?,?,?,?,?,?)', [id, paperId, sourceFile, hashText(content), snapshotPath, reason, now()]); await this.persist(); return id
  }

  async createPatch(patch: EditPatch): Promise<EditPatch> {
    this.database().run(`INSERT INTO patches(id,paper_id,source_file,selection_id,base_hash,before_text,after_text,unified_diff,user_instruction,model,created_at,applied_at,status)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, [patch.id, patch.paperId, patch.sourceFile, patch.selectionId, patch.baseHash, patch.beforeText, patch.afterText, patch.unifiedDiff, patch.userInstruction, patch.model, patch.createdAt, patch.appliedAt ?? null, patch.status]); await this.persist(); return patch
  }
  getPatch(id: string): EditPatch { const row = this.one('SELECT * FROM patches WHERE id=?', [id]); if (!row) throw new Error('Patch not found'); return this.rowToPatch(row) }
  listPatches(paperId: string): EditPatch[] { return this.rows('SELECT * FROM patches WHERE paper_id=? ORDER BY created_at DESC', [paperId]).map((row) => this.rowToPatch(row)) }
  private rowToPatch(row: Row): EditPatch { return { id: String(row.id), paperId: String(row.paper_id), sourceFile: String(row.source_file), selectionId: String(row.selection_id), baseHash: String(row.base_hash), beforeText: String(row.before_text), afterText: String(row.after_text), unifiedDiff: String(row.unified_diff), userInstruction: String(row.user_instruction), model: String(row.model), createdAt: String(row.created_at), appliedAt: row.applied_at ? String(row.applied_at) : undefined, status: row.status as EditPatch['status'] } }
  async updatePatch(id: string, status: EditPatch['status'], afterText?: string): Promise<EditPatch> { this.database().run('UPDATE patches SET status=?, after_text=COALESCE(?,after_text), applied_at=? WHERE id=?', [status, afterText ?? null, status === 'accepted' || status === 'partially_accepted' ? now() : null, id]); await this.persist(); return this.getPatch(id) }

  async createPendingTask(input: { paperId: string; selectionId: string; instruction: string; mode: PendingTask['mode']; workspaceRevision: number; fileVersionHash: string; baseSelectionContentHash: string }): Promise<PendingTask> {
    const stamp = now(); const id = randomUUID()
    this.database().run(`INSERT INTO pending_tasks(id,paper_id,selection_id,instruction,mode,status,workspace_revision,file_version_hash,base_selection_content_hash,candidate_id,analysis_id,created_at,updated_at,stale_reason)
      VALUES(?,?,?,?,?,'pending',?,?,?,?,?,?,?,?)`, [id, input.paperId, input.selectionId, input.instruction, input.mode, input.workspaceRevision, input.fileVersionHash, input.baseSelectionContentHash, null, null, stamp, stamp, null])
    await this.persist(); return this.getPendingTask(id)
  }
  getPendingTask(id: string): PendingTask {
    const row = this.one('SELECT * FROM pending_tasks WHERE id=?', [id]); if (!row) throw new Error('Pending task not found')
    const current = this.getWorkspaceState(String(row.paper_id)); const isTaskCurrent = current.workspaceRevision === Number(row.workspace_revision)
    return { id: String(row.id), paperId: String(row.paper_id), selectionId: String(row.selection_id), instruction: String(row.instruction), mode: row.mode as PendingTask['mode'], status: row.status as PendingTask['status'], workspaceRevision: Number(row.workspace_revision), fileVersionHash: String(row.file_version_hash), baseSelectionContentHash: String(row.base_selection_content_hash), candidateId: row.candidate_id ? String(row.candidate_id) : undefined, analysisId: row.analysis_id ? String(row.analysis_id) : undefined, createdAt: String(row.created_at), updatedAt: String(row.updated_at), isTaskCurrent, staleReason: row.stale_reason ? String(row.stale_reason) : !isTaskCurrent ? 'Workspace revision changed' : undefined }
  }
  getLatestPendingTask(paperId: string): PendingTask | undefined { const row = this.one('SELECT id FROM pending_tasks WHERE paper_id=? ORDER BY created_at DESC LIMIT 1', [paperId]); return row ? this.getPendingTask(String(row.id)) : undefined }
  async updatePendingTask(id: string, status: PendingTask['status'], fields: { candidateId?: string; analysisId?: string; staleReason?: string } = {}): Promise<PendingTask> {
    this.getPendingTask(id); this.database().run('UPDATE pending_tasks SET status=?,candidate_id=COALESCE(?,candidate_id),analysis_id=COALESCE(?,analysis_id),stale_reason=COALESCE(?,stale_reason),updated_at=? WHERE id=?', [status, fields.candidateId ?? null, fields.analysisId ?? null, fields.staleReason ?? null, now(), id]); await this.persist(); return this.getPendingTask(id)
  }
  async createCandidate(candidate: CandidateEdit): Promise<CandidateEdit> {
    const existing = this.one('SELECT id FROM candidate_edits WHERE client_request_id=? OR task_id=?', [candidate.clientRequestId, candidate.taskId]); if (existing) return this.getCandidate(String(existing.id))
    this.database().run(`INSERT INTO candidate_edits(id,client_request_id,task_id,paper_id,selection_id,source_file,replacement_text,summary,workspace_revision,file_version_hash,base_selection_content_hash,patch_id,status,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [candidate.id, candidate.clientRequestId, candidate.taskId, candidate.paperId, candidate.selectionId, candidate.sourceFile, candidate.replacementText, candidate.summary, candidate.workspaceRevision, candidate.fileVersionHash, candidate.baseSelectionContentHash, candidate.patchId, candidate.status, candidate.createdAt, candidate.updatedAt]); await this.persist(); return candidate
  }
  getCandidate(id: string): CandidateEdit { const row = this.one('SELECT * FROM candidate_edits WHERE id=?', [id]); if (!row) throw new Error('Candidate not found'); return this.rowToCandidate(row) }
  getCandidateForTask(taskId: string): CandidateEdit | undefined { const row = this.one('SELECT * FROM candidate_edits WHERE task_id=?', [taskId]); return row ? this.rowToCandidate(row) : undefined }
  private rowToCandidate(row: Row): CandidateEdit { return { id: String(row.id), clientRequestId: String(row.client_request_id), taskId: String(row.task_id), paperId: String(row.paper_id), selectionId: String(row.selection_id), sourceFile: String(row.source_file), replacementText: String(row.replacement_text), summary: String(row.summary), workspaceRevision: Number(row.workspace_revision), fileVersionHash: String(row.file_version_hash), baseSelectionContentHash: String(row.base_selection_content_hash), patchId: String(row.patch_id), status: row.status as CandidateEdit['status'], createdAt: String(row.created_at), updatedAt: String(row.updated_at) } }
  async updateCandidate(id: string, status: CandidateEdit['status'], replacementText?: string): Promise<CandidateEdit> { this.database().run('UPDATE candidate_edits SET status=?,replacement_text=COALESCE(?,replacement_text),updated_at=? WHERE id=?', [status, replacementText ?? null, now(), id]); await this.persist(); return this.getCandidate(id) }
  async createAnalysis(input: Omit<AnalysisResult, 'id' | 'createdAt'>): Promise<AnalysisResult> {
    const existing = this.one('SELECT * FROM analysis_results WHERE task_id=?', [input.taskId]); if (existing) return this.rowToAnalysis(existing)
    const result: AnalysisResult = { ...input, id: randomUUID(), createdAt: now() }; this.database().run('INSERT INTO analysis_results VALUES(?,?,?,?,?,?,?)', [result.id, result.taskId, result.summary, result.details, result.severity, result.workspaceRevision, result.createdAt]); await this.persist(); return result
  }
  getAnalysisForTask(taskId: string): AnalysisResult | undefined { const row = this.one('SELECT * FROM analysis_results WHERE task_id=?', [taskId]); return row ? this.rowToAnalysis(row) : undefined }
  private rowToAnalysis(row: Row): AnalysisResult { return { id: String(row.id), taskId: String(row.task_id), summary: String(row.summary), details: String(row.details), severity: row.severity as AnalysisResult['severity'], workspaceRevision: Number(row.workspace_revision), createdAt: String(row.created_at) } }
  async addMcpAudit(tool: string, taskId: string | undefined, outcome: McpAuditEvent['outcome'], detail: string): Promise<McpAuditEvent> { const event: McpAuditEvent = { id: randomUUID(), tool, taskId, outcome, detail: detail.slice(0, 2_000), createdAt: now() }; this.database().run('INSERT INTO mcp_audit VALUES(?,?,?,?,?,?)', [event.id, event.tool, event.taskId ?? null, event.outcome, event.detail, event.createdAt]); await this.persist(); return event }
  listMcpAudit(taskId: string): McpAuditEvent[] { return this.rows('SELECT * FROM mcp_audit WHERE task_id=? ORDER BY created_at DESC LIMIT 100', [taskId]).map((row) => ({ id: String(row.id), tool: String(row.tool), taskId: row.task_id ? String(row.task_id) : undefined, outcome: row.outcome as McpAuditEvent['outcome'], detail: String(row.detail), createdAt: String(row.created_at) })) }

  listConversations(): Conversation[] { return this.rows('SELECT * FROM conversations ORDER BY updated_at DESC').map((row) => ({ id: String(row.id), title: String(row.title), paperIds: JSON.parse(String(row.paper_ids_json)), createdAt: String(row.created_at), updatedAt: String(row.updated_at) })) }
  async createConversation(title: string, paperIds: string[]): Promise<Conversation> { paperIds.forEach((id) => this.getPaper(id)); const stamp = now(); const conversation = { id: randomUUID(), title, paperIds: [...new Set(paperIds)], createdAt: stamp, updatedAt: stamp }; this.database().run('INSERT INTO conversations VALUES(?,?,?,?,?)', [conversation.id, conversation.title, JSON.stringify(conversation.paperIds), stamp, stamp]); await this.persist(); return conversation }
  getConversation(id: string): Conversation { const row = this.one('SELECT * FROM conversations WHERE id=?', [id]); if (!row) throw new Error('Conversation not found'); return { id: String(row.id), title: String(row.title), paperIds: JSON.parse(String(row.paper_ids_json)), createdAt: String(row.created_at), updatedAt: String(row.updated_at) } }
  async bindConversation(id: string, paperIds: string[]): Promise<Conversation> { paperIds.forEach((paperId) => this.getPaper(paperId)); const current = this.getConversation(id); const merged = [...new Set([...current.paperIds, ...paperIds])]; this.database().run('UPDATE conversations SET paper_ids_json=?,updated_at=? WHERE id=?', [JSON.stringify(merged), now(), id]); await this.persist(); return this.getConversation(id) }
  listMessages(conversationId: string): ChatMessage[] { this.getConversation(conversationId); return this.rows('SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at', [conversationId]).map((row) => ({ id: String(row.id), conversationId: String(row.conversation_id), role: row.role as ChatMessage['role'], content: String(row.content), citations: JSON.parse(String(row.citations_json)), createdAt: String(row.created_at) })) }
  async addMessage(message: ChatMessage): Promise<ChatMessage> { this.database().run('INSERT INTO messages VALUES(?,?,?,?,?,?)', [message.id, message.conversationId, message.role, message.content, JSON.stringify(message.citations), message.createdAt]); this.database().run('UPDATE conversations SET updated_at=? WHERE id=?', [message.createdAt, message.conversationId]); await this.persist(); return message }
  async saveProofCheck(selectionId: string, result: unknown): Promise<void> { this.database().run('INSERT INTO proof_checks VALUES(?,?,?,?)', [randomUUID(), selectionId, JSON.stringify(result), now()]); await this.persist() }

  getGlobalPaperState(paperId: string): GlobalPaperState | undefined {
    const row = this.one('SELECT state_json,status FROM global_paper_states WHERE paper_id=?', [paperId])
    if (!row) return undefined
    const state = JSON.parse(String(row.state_json)) as GlobalPaperState
    return { ...state, status: String(row.status) as GlobalPaperState['status'] }
  }
  async saveGlobalPaperState(state: GlobalPaperState): Promise<GlobalPaperState> {
    this.getPaper(state.paperId)
    this.database().run(`INSERT INTO global_paper_states(paper_id,workspace_revision,status,state_json,updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(paper_id) DO UPDATE SET workspace_revision=excluded.workspace_revision,status=excluded.status,state_json=excluded.state_json,updated_at=excluded.updated_at`, [state.paperId, state.workspaceRevision, state.status, JSON.stringify(state), state.updatedAt])
    await this.persist(); return state
  }

  listResearchConversations(paperId?: string): ResearchConversation[] {
    const rows = paperId
      ? this.rows('SELECT * FROM research_conversations WHERE paper_id=? ORDER BY updated_at DESC', [paperId])
      : this.rows('SELECT * FROM research_conversations ORDER BY updated_at DESC')
    return rows.map((row) => this.rowToResearchConversation(row))
  }
  getResearchConversation(id: string): ResearchConversation {
    const row = this.one('SELECT * FROM research_conversations WHERE id=?', [id]); if (!row) throw new Error('Research conversation not found')
    return this.rowToResearchConversation(row)
  }
  async createResearchConversation(input: { workspaceId: string; paperId?: string; codexThreadId?: string; title: string }): Promise<ResearchConversation> {
    if (input.paperId) this.getPaper(input.paperId)
    const stamp = now(); const id = randomUUID()
    this.database().run('INSERT INTO research_conversations VALUES(?,?,?,?,?,?,?)', [id, input.workspaceId, input.paperId ?? null, input.codexThreadId ?? null, input.title.trim(), stamp, stamp])
    await this.persist(); return this.getResearchConversation(id)
  }
  listResearchMessages(conversationId: string): ResearchMessage[] {
    this.getResearchConversation(conversationId)
    return this.rows('SELECT * FROM research_messages WHERE conversation_id=? ORDER BY created_at', [conversationId]).map((row) => ({
      id: String(row.id), conversationId: String(row.conversation_id), role: row.role as ResearchMessage['role'], provider: row.provider as ResearchMessage['provider'], content: String(row.content),
      workspaceRevision: Number(row.workspace_revision), skillId: row.skill_id ? String(row.skill_id) : undefined, createdAt: String(row.created_at)
    }))
  }
  async addResearchMessage(input: Omit<ResearchMessage, 'id' | 'createdAt'>): Promise<ResearchMessage> {
    this.getResearchConversation(input.conversationId); const message: ResearchMessage = { ...input, id: randomUUID(), createdAt: now() }
    this.database().run('INSERT INTO research_messages VALUES(?,?,?,?,?,?,?,?)', [message.id, message.conversationId, message.role, message.provider, message.content, message.workspaceRevision, message.skillId ?? null, message.createdAt])
    this.database().run('UPDATE research_conversations SET updated_at=? WHERE id=?', [message.createdAt, message.conversationId]); await this.persist(); return message
  }
  private rowToResearchConversation(row: Row): ResearchConversation {
    return {
      id: String(row.id), workspaceId: String(row.workspace_id), paperId: row.paper_id ? String(row.paper_id) : undefined,
      codexThreadId: row.codex_thread_id ? String(row.codex_thread_id) : undefined, title: String(row.title),
      messages: this.listResearchMessagesRaw(String(row.id)), createdAt: String(row.created_at), updatedAt: String(row.updated_at)
    }
  }
  private listResearchMessagesRaw(conversationId: string): ResearchMessage[] {
    return this.rows('SELECT * FROM research_messages WHERE conversation_id=? ORDER BY created_at', [conversationId]).map((row) => ({
      id: String(row.id), conversationId: String(row.conversation_id), role: row.role as ResearchMessage['role'], provider: row.provider as ResearchMessage['provider'], content: String(row.content),
      workspaceRevision: Number(row.workspace_revision), skillId: row.skill_id ? String(row.skill_id) : undefined, createdAt: String(row.created_at)
    }))
  }

  listProviderConfigs(): ProviderConfig[] {
    return this.rows('SELECT * FROM provider_configs ORDER BY name').map((row) => ({
      id: String(row.id), name: String(row.name), protocol: row.protocol as ProviderConfig['protocol'], baseUrl: String(row.base_url), model: String(row.model),
      enabled: Boolean(row.enabled), hasCredential: Boolean(row.encrypted_key), builtIn: false, updatedAt: String(row.updated_at)
    }))
  }
  getProviderRecord(id: string): { config: ProviderConfig; encryptedKey?: string } | undefined {
    const row = this.one('SELECT * FROM provider_configs WHERE id=?', [id]); if (!row) return undefined
    return { config: { id: String(row.id), name: String(row.name), protocol: row.protocol as ProviderConfig['protocol'], baseUrl: String(row.base_url), model: String(row.model), enabled: Boolean(row.enabled), hasCredential: Boolean(row.encrypted_key), builtIn: false, updatedAt: String(row.updated_at) }, encryptedKey: row.encrypted_key ? String(row.encrypted_key) : undefined }
  }
  async saveProviderConfig(config: Omit<ProviderConfig, 'hasCredential' | 'builtIn' | 'updatedAt'>, encryptedKey?: string): Promise<ProviderConfig> {
    const stamp = now(); const existing = this.getProviderRecord(config.id)
    this.database().run(`INSERT INTO provider_configs(id,name,protocol,base_url,model,enabled,encrypted_key,updated_at) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,protocol=excluded.protocol,base_url=excluded.base_url,model=excluded.model,enabled=excluded.enabled,encrypted_key=COALESCE(excluded.encrypted_key,provider_configs.encrypted_key),updated_at=excluded.updated_at`,
    [config.id, config.name, config.protocol, config.baseUrl, config.model, config.enabled ? 1 : 0, encryptedKey ?? existing?.encryptedKey ?? null, stamp])
    await this.persist(); return this.getProviderRecord(config.id)!.config
  }
  async removeProviderConfig(id: string): Promise<boolean> { const exists = Boolean(this.getProviderRecord(id)); this.database().run('DELETE FROM provider_configs WHERE id=?', [id]); await this.persist(); return exists }

  getSettings(): AppSettings { const row = this.one("SELECT value_json FROM settings WHERE key='app'"); return AppSettingsSchema.parse(row ? JSON.parse(String(row.value_json)) : {}) }
  async saveSettings(settings: AppSettings): Promise<AppSettings> { const parsed = AppSettingsSchema.parse(settings); this.database().run("INSERT INTO settings(key,value_json) VALUES('app',?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json", [JSON.stringify(parsed)]); await this.persist(); return parsed }
  getCache<T>(key: string): T | undefined { const row = this.one('SELECT payload_json,expires_at FROM arxiv_cache WHERE cache_key=?', [key]); if (!row || new Date(String(row.expires_at)).getTime() < Date.now()) return undefined; return JSON.parse(String(row.payload_json)) as T }
  async setCache(key: string, payload: unknown, ttlHours: number): Promise<void> { const expires = new Date(Date.now() + ttlHours * 3_600_000).toISOString(); this.database().run('INSERT INTO arxiv_cache VALUES(?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET payload_json=excluded.payload_json,expires_at=excluded.expires_at,created_at=excluded.created_at', [key, JSON.stringify(payload), expires, now()]); await this.persist() }

  async importPath(sourcePath: string): Promise<{ paper?: Paper; duplicatePaperId?: string }> {
    const stat = await fs.stat(sourcePath); let bytes: Uint8Array; let kind: Paper['kind'] = 'latex'; let mainFile: string | undefined
    if (stat.isDirectory()) { const files = await this.collectFiles(sourcePath); bytes = Buffer.from(files.map((file) => file.path + hashText(file.content)).join('|')); mainFile = this.detectMain(files.map((file) => file.path)) }
    else { bytes = await fs.readFile(sourcePath); const extension = path.extname(sourcePath).toLowerCase(); kind = extension === '.pdf' ? 'pdf' : 'latex'; mainFile = extension === '.tex' ? path.basename(sourcePath) : undefined }
    const contentHash = hashText(bytes); const duplicate = this.one('SELECT id FROM papers WHERE content_hash=?', [contentHash]); if (duplicate) return { duplicatePaperId: String(duplicate.id) }
    const paper = await this.createPaper({ displayName: path.basename(sourcePath, path.extname(sourcePath)), kind, mainFile, sourceMode: kind === 'pdf' ? 'pdf_only' : 'editable', contentHash })
    const workspace = this.paperWorkspace(paper.id)
    if (stat.isDirectory()) await fs.cp(sourcePath, workspace, { recursive: true, filter: (source) => !source.split(path.sep).some((part) => ['.git', 'node_modules', 'out'].includes(part)) })
    else if (path.extname(sourcePath).toLowerCase() === '.zip') { await this.extractZip(sourcePath, workspace); const extracted = await this.collectFiles(workspace); const detected = this.detectMain(extracted.map((file) => file.path)); if (detected) await this.updatePaperSource(paper.id, detected, hashText(Buffer.from(extracted.map((file) => file.path + hashText(file.content)).join('|')))) }
    else if (kind === 'pdf') { await fs.copyFile(sourcePath, this.resolveCompiledPdf(paper.id)); this.database().run('UPDATE papers SET compiled_pdf=? WHERE id=?', [this.resolveCompiledPdf(paper.id), paper.id]); await this.persist() }
    else await fs.copyFile(sourcePath, this.resolvePaperFile(paper.id, path.basename(sourcePath)))
    await this.captureWorkspaceVersion(paper.id, this.getWorkspaceState(paper.id).workspaceRevision, 'import', 'Imported workspace')
    await this.writeMetadata(paper.id); return { paper: this.getPaper(paper.id) }
  }

  private async extractZip(zipPath: string, destination: string): Promise<void> {
    const zip = new AdmZip(zipPath); let total = 0
    for (const entry of zip.getEntries()) { const normalized = path.posix.normalize(entry.entryName.replace(/\\/g, '/')); if (normalized.startsWith('../') || path.isAbsolute(normalized)) throw new Error('Unsafe ZIP path'); total += entry.header.size; if (total > 250 * 1024 * 1024) throw new Error('ZIP exceeds the 250 MB safety limit') }
    zip.extractAllTo(destination, true)
  }
  private async collectVersionFiles(paperId: string): Promise<WorkspaceVersion['files']> {
    const excluded = /(?:^|\/)(?:\.git|node_modules|out)(?:\/|$)|\.(?:aux|bbl|bcf|blg|fdb_latexmk|fls|log|out|synctex\.gz|toc)$/i
    const files = await this.collectFiles(this.paperWorkspace(paperId))
    return files.filter((file) => !excluded.test(file.path.replace(/\\/g, '/'))).map((file) => ({ path: file.path.replace(/\\/g, '/'), hash: hashText(file.content), size: file.content.byteLength }))
  }
  private async pruneWorkspaceVersions(paperId: string): Promise<void> {
    const obsolete = this.rows('SELECT id FROM workspace_versions WHERE paper_id=? ORDER BY workspace_revision DESC LIMIT -1 OFFSET 20', [paperId])
    for (const row of obsolete) this.database().run('DELETE FROM workspace_versions WHERE id=?', [String(row.id)])
    if (!obsolete.length) return
    const referenced = new Set<string>()
    for (const row of this.rows('SELECT manifest_json FROM workspace_versions WHERE paper_id=?', [paperId])) {
      for (const file of JSON.parse(String(row.manifest_json)) as WorkspaceVersion['files']) referenced.add(file.hash)
    }
    const blobRoot = path.join(this.papersRoot, paperId, 'versions', 'blobs')
    for (const entry of await fs.readdir(blobRoot).catch(() => [])) if (!referenced.has(entry)) await fs.rm(path.join(blobRoot, entry), { force: true })
  }
  private async collectFiles(root: string): Promise<Array<{ path: string; content: Uint8Array }>> { const result: Array<{ path: string; content: Uint8Array }> = []; const visit = async (directory: string): Promise<void> => { for (const entry of await fs.readdir(directory, { withFileTypes: true })) { if (['.git', 'node_modules', 'out'].includes(entry.name)) continue; const full = path.join(directory, entry.name); if (entry.isDirectory()) await visit(full); else if ((await fs.stat(full)).size < 20 * 1024 * 1024) result.push({ path: path.relative(root, full), content: await fs.readFile(full) }) } }; await visit(root); return result.sort((a, b) => a.path.localeCompare(b.path)) }
  private detectMain(files: string[]): string | undefined { const main = files.find((file) => /^main\.tex$/i.test(path.basename(file))) ?? files.find((file) => file.endsWith('.tex')); return main?.replace(/\\/g, '/') }
  private async writeMetadata(id: string): Promise<void> { await fs.writeFile(path.join(this.papersRoot, id, 'metadata.json'), JSON.stringify(this.getPaper(id), null, 2), 'utf8') }
}

export { EXAMPLE_TEX }
