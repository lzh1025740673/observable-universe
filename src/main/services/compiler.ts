import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, promises as fs } from 'node:fs'
import path from 'node:path'
import type { CompileDiagnostic, CompileResult, PdfSourceLocation } from '../../shared/contracts'
import { PaperStore } from './storage'

const iso = (): string => new Date().toISOString()
const IDLE_TIMEOUT_MS = 45_000
const HARD_TIMEOUT_MS = 180_000
type CompileTerminationReason = NonNullable<CompileResult['terminationReason']>
type CompileJob = { child: ChildProcessWithoutNullStreams; terminationReason?: CompileTerminationReason }

export class LatexCompiler {
  private readonly jobs = new Map<string, CompileJob>()
  private readonly results = new Map<string, CompileResult>()
  private readonly pageRenders = new Map<string, Promise<{ base64: string; renderer: 'poppler' }>>()
  readonly executable?: string
  readonly popplerExecutable?: string

  constructor(private readonly store: PaperStore) {
    this.executable = this.findExecutable()
    this.popplerExecutable = this.findPopplerExecutable()
  }

  private findExecutable(): string | undefined {
    const candidates = process.platform === 'win32'
      ? ['latexmk.exe', 'D:\\texlive\\2024\\bin\\windows\\latexmk.exe', 'C:\\texlive\\2025\\bin\\windows\\latexmk.exe', 'C:\\texlive\\2024\\bin\\windows\\latexmk.exe']
      : ['latexmk']
    return candidates.find((candidate) => candidate === 'latexmk' || candidate === 'latexmk.exe' || path.isAbsolute(candidate) && existsSync(candidate))
  }

  async compile(paperId: string): Promise<CompileResult> {
    const startTime = Date.now(); const startedAt = iso(); const paper = this.store.getPaper(paperId)
    if (!paper.mainFile || paper.sourceMode === 'pdf_only') return this.remember(buildCompileResult({ paperId, status: 'unavailable', startedAt, startTime, log: 'No compilable LaTeX source is available.', diagnostics: [], pdfAvailable: Boolean(paper.compiledPdf) }))
    if (!this.executable) {
      const diagnostic = systemDiagnostic('LATEXMK_NOT_FOUND', 'latexmk was not found. Install TeX Live or add latexmk to PATH.')
      return this.remember(buildCompileResult({ paperId, status: 'unavailable', startedAt, startTime, log: diagnostic.message, diagnostics: [diagnostic], pdfAvailable: Boolean(paper.compiledPdf) }))
    }
    await this.cancel(paperId)
    const workspace = this.store.paperWorkspace(paperId); const output = path.join(this.store.dataRoot, 'papers', paperId, 'compiled', 'build')
    await fs.mkdir(output, { recursive: true })
    const args = ['-pdf', '-interaction=nonstopmode', '-halt-on-error', '-file-line-error', '-synctex=1', '-no-shell-escape', `-outdir=${output}`, paper.mainFile]
    let log = ''
    const child = spawn(this.executable, args, { cwd: workspace, windowsHide: true, shell: false, env: { ...process.env, max_print_line: '2000', openin_any: 'p', openout_any: 'p' } })
    const job: CompileJob = { child }; this.jobs.set(paperId, job)
    let idleTimeout: ReturnType<typeof setTimeout> | undefined
    const stopFor = (reason: CompileTerminationReason) => {
      if (job.terminationReason) return
      job.terminationReason = reason
      void this.terminateProcessTree(child)
    }
    const resetIdleTimeout = () => {
      if (idleTimeout) clearTimeout(idleTimeout)
      idleTimeout = setTimeout(() => stopFor('idle_timeout'), IDLE_TIMEOUT_MS)
    }
    const appendOutput = (chunk: Buffer) => { log += chunk.toString(); resetIdleTimeout() }
    child.stdout.on('data', appendOutput)
    child.stderr.on('data', appendOutput)
    resetIdleTimeout()
    const hardTimeout = setTimeout(() => stopFor('hard_timeout'), HARD_TIMEOUT_MS)
    const exitCode = await new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve) }).catch((error: unknown) => {
      job.terminationReason ??= 'process_error'
      log += `\n${error instanceof Error ? error.message : String(error)}`
      return -1
    })
    if (idleTimeout) clearTimeout(idleTimeout); clearTimeout(hardTimeout); this.jobs.delete(paperId)
    const baseName = path.basename(paper.mainFile, path.extname(paper.mainFile)); const generated = path.join(output, `${baseName}.pdf`)
    if (!job.terminationReason && exitCode === 0 && await exists(generated)) {
      await this.store.setCompiledPdf(paperId, generated)
      await Promise.all([
        fs.rm(path.join(this.store.dataRoot, 'papers', paperId, 'compiled', 'poppler-cache'), { recursive: true, force: true }),
        fs.rm(path.join(this.store.dataRoot, 'papers', paperId, 'compiled', 'poppler-cairo-v2-cache'), { recursive: true, force: true })
      ])
    }
    const pdfAvailable = await exists(this.store.resolveCompiledPdf(paperId))
    const timedOut = job.terminationReason === 'idle_timeout' || job.terminationReason === 'hard_timeout'
    const status: CompileResult['status'] = timedOut ? 'timed_out' : job.terminationReason === 'user' ? 'cancelled' : exitCode === 0 ? 'success' : 'failed'
    const diagnostics = parseLatexDiagnostics(log, paper.mainFile, workspace)
    if (job.terminationReason === 'idle_timeout') diagnostics.unshift(systemDiagnostic('BUILD_IDLE_TIMEOUT', `Compilation produced no output for ${IDLE_TIMEOUT_MS / 1000} seconds and was stopped.`))
    if (job.terminationReason === 'hard_timeout') diagnostics.unshift(systemDiagnostic('BUILD_HARD_TIMEOUT', `Compilation exceeded ${HARD_TIMEOUT_MS / 1000} seconds and was stopped.`))
    if (job.terminationReason === 'process_error') diagnostics.unshift(systemDiagnostic('PROCESS_ERROR', 'The LaTeX process could not be started or exited unexpectedly.'))
    if (status === 'failed' && diagnostics.length === 0) diagnostics.push(systemDiagnostic('LATEXMK_FAILED', `latexmk exited with code ${exitCode ?? 'unknown'}. Open the raw log for details.`))
    return this.remember(buildCompileResult({ paperId, status, startedAt, startTime, log: log.slice(-100_000), diagnostics, terminationReason: job.terminationReason, pdfAvailable }))
  }

  getLastResult(paperId: string): CompileResult | undefined { return this.results.get(paperId) }
  private remember(result: CompileResult): CompileResult { this.results.set(result.paperId, result); return result }

  async cancel(paperId: string): Promise<boolean> {
    const job = this.jobs.get(paperId)
    if (!job) return false
    job.terminationReason ??= 'user'
    const result = await this.terminateProcessTree(job.child)
    this.jobs.delete(paperId)
    return result
  }

  private async terminateProcessTree(child: ChildProcessWithoutNullStreams): Promise<boolean> {
    if (child.exitCode !== null) return true
    if (process.platform !== 'win32' || !child.pid) return child.kill()
    const killer = spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, shell: false })
    const exitCode = await new Promise<number | null>((resolve) => {
      killer.once('error', () => resolve(-1))
      killer.once('close', resolve)
    })
    return exitCode === 0 || child.exitCode !== null || child.kill()
  }

  async renderPdfPage(paperId: string, page: number, dpi: number): Promise<{ base64: string; renderer: 'poppler' }> {
    if (!this.popplerExecutable) throw new Error('未找到 Poppler/Cairo（pdftocairo），请确认 TeX Live 已安装。')
    const pdf = this.store.resolveCompiledPdf(paperId)
    const pdfStat = await fs.stat(pdf).catch(() => undefined)
    if (!pdfStat?.isFile()) throw new Error('尚未生成 PDF，请先点击“编译 PDF”。')
    const cacheDirectory = path.join(this.store.dataRoot, 'papers', paperId, 'compiled', 'poppler-cairo-v2-cache')
    const key = `cairo-default-${pdfStat.size}-${Math.trunc(pdfStat.mtimeMs)}-p${page}-r${dpi}`
    const cachedPng = path.join(cacheDirectory, `${key}.png`)
    const existing = this.pageRenders.get(cachedPng)
    if (existing) return existing
    const job = (async (): Promise<{ base64: string; renderer: 'poppler' }> => {
      await fs.mkdir(cacheDirectory, { recursive: true })
      if (!await exists(cachedPng)) {
        const prefix = cachedPng.slice(0, -4)
        // Poppler's explicit `-antialias best` mode corrupts some embedded Type 1
        // glyphs in TeX Live's Windows build. Cairo's default font antialiasing
        // produces complete glyphs and matches the standalone pdftocairo output.
        const child = spawn(this.popplerExecutable!, ['-png', '-singlefile', '-f', String(page), '-l', String(page), '-r', String(dpi), pdf, prefix], { windowsHide: true, shell: false })
        let output = ''
        child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString() })
        child.stderr.on('data', (chunk: Buffer) => { output += chunk.toString() })
        const timeout = setTimeout(() => child.kill(), 30_000)
        const exitCode = await new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve) }).finally(() => clearTimeout(timeout))
        if (exitCode !== 0 || !await exists(cachedPng)) throw new Error(output.trim() || `Poppler 页面 ${page} 渲染失败。`)
      }
      return { base64: (await fs.readFile(cachedPng)).toString('base64'), renderer: 'poppler' as const }
    })()
    this.pageRenders.set(cachedPng, job)
    try { return await job } finally { this.pageRenders.delete(cachedPng) }
  }

  async inverseSearch(paperId: string, page: number, x: number, y: number): Promise<PdfSourceLocation> {
    const paper = this.store.getPaper(paperId)
    if (!paper.mainFile || paper.sourceMode === 'pdf_only') throw new Error('该 PDF 没有可定位的 LaTeX 源文件。')
    const baseName = path.basename(paper.mainFile, path.extname(paper.mainFile))
    const buildDirectory = path.join(this.store.dataRoot, 'papers', paperId, 'compiled', 'build')
    const generatedPdf = path.join(buildDirectory, `${baseName}.pdf`)
    const synctexFile = path.join(buildDirectory, `${baseName}.synctex.gz`)
    if (!existsSync(generatedPdf) || !existsSync(synctexFile)) throw new Error('缺少 SyncTeX 映射，请先重新点击“编译 PDF”。')
    const executable = this.findSynctexExecutable()
    if (!executable) throw new Error('未找到 synctex.exe，请确认 TeX Live 已安装。')
    const specification = `${page}:${x.toFixed(3)}:${y.toFixed(3)}:${generatedPdf}`
    const child = spawn(executable, ['edit', '-o', specification], { cwd: buildDirectory, windowsHide: true, shell: false })
    let output = ''
    child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString() })
    child.stderr.on('data', (chunk: Buffer) => { output += chunk.toString() })
    const exitCode = await new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
    if (exitCode !== 0) throw new Error(output.trim() || 'SyncTeX 反向定位失败。')
    const location = parseSynctexEdit(output)
    if (!location) throw new Error('该位置没有对应的 LaTeX 源码，请尝试框选正文中的文字。')
    const workspace = path.resolve(this.store.paperWorkspace(paperId)); const input = path.resolve(location.input)
    if (input !== workspace && !input.startsWith(`${workspace}${path.sep}`)) throw new Error('SyncTeX 返回了工作区外的文件，已拒绝打开。')
    return { sourceFile: path.relative(workspace, input).replace(/\\/g, '/'), line: Math.max(1, location.line), column: location.column >= 0 ? location.column : undefined }
  }

  private findSynctexExecutable(): string | undefined {
    const configured = process.env.PAPERPROOF_SYNCTEX_PATH
    if (configured && existsSync(configured)) return configured
    const sibling = this.executable && path.isAbsolute(this.executable) ? path.join(path.dirname(this.executable), process.platform === 'win32' ? 'synctex.exe' : 'synctex') : undefined
    if (sibling && existsSync(sibling)) return sibling
    const known = process.platform === 'win32' ? ['D:\\texlive\\2024\\bin\\windows\\synctex.exe', 'C:\\texlive\\2025\\bin\\windows\\synctex.exe', 'C:\\texlive\\2024\\bin\\windows\\synctex.exe'] : []
    return known.find((candidate) => existsSync(candidate)) ?? (process.platform === 'win32' ? 'synctex.exe' : 'synctex')
  }

  private findPopplerExecutable(): string | undefined {
    const configured = process.env.PAPERPROOF_PDFTOCAIRO_PATH
    if (configured && existsSync(configured)) return configured
    const sibling = this.executable && path.isAbsolute(this.executable) ? path.join(path.dirname(this.executable), process.platform === 'win32' ? 'pdftocairo.exe' : 'pdftocairo') : undefined
    if (sibling && existsSync(sibling)) return sibling
    const known = process.platform === 'win32'
      ? ['D:\\texlive\\2026\\bin\\windows\\pdftocairo.exe', 'D:\\texlive\\2025\\bin\\windows\\pdftocairo.exe', 'D:\\texlive\\2024\\bin\\windows\\pdftocairo.exe', 'C:\\texlive\\2026\\bin\\windows\\pdftocairo.exe', 'C:\\texlive\\2025\\bin\\windows\\pdftocairo.exe', 'C:\\texlive\\2024\\bin\\windows\\pdftocairo.exe']
      : ['/usr/bin/pdftocairo', '/opt/homebrew/bin/pdftocairo', '/usr/local/bin/pdftocairo']
    return known.find((candidate) => existsSync(candidate)) ?? (process.platform === 'win32' ? 'pdftocairo.exe' : 'pdftocairo')
  }
}

async function exists(file: string): Promise<boolean> { try { await fs.access(file); return true } catch { return false } }

type BuildCompileResultInput = {
  paperId: string
  status: CompileResult['status']
  startedAt: string
  startTime: number
  log: string
  diagnostics: CompileDiagnostic[]
  terminationReason?: CompileTerminationReason
  pdfAvailable: boolean
}

function buildCompileResult(input: BuildCompileResultInput): CompileResult {
  const diagnostics = deduplicateDiagnostics(input.diagnostics).slice(0, 200)
  const errors = diagnostics.filter((item) => item.severity === 'error').map(({ file, line, message }) => ({ file, line, message })).slice(0, 50)
  return {
    paperId: input.paperId,
    status: input.status,
    startedAt: input.startedAt,
    finishedAt: iso(),
    durationMs: Math.max(0, Date.now() - input.startTime),
    log: input.log,
    errors,
    diagnostics,
    summary: {
      errors: diagnostics.filter((item) => item.severity === 'error').length,
      warnings: diagnostics.filter((item) => item.severity === 'warning').length,
      information: diagnostics.filter((item) => item.severity === 'info').length
    },
    terminationReason: input.terminationReason,
    pdfAvailable: input.pdfAvailable
  }
}

function systemDiagnostic(code: string, message: string): CompileDiagnostic {
  return { id: diagnosticId('system', code, message), severity: 'error', kind: 'system', code, message, source: 'compiler' }
}

export function parseLatexErrors(log: string): CompileResult['errors'] {
  return parseLatexDiagnostics(log).filter((item) => item.severity === 'error').map(({ file, line, message, raw }) => raw?.startsWith('!') ? { message } : { ...(file ? { file } : {}), ...(line ? { line } : {}), message }).slice(0, 50)
}

export function parseLatexDiagnostics(log: string, defaultFile?: string, workspace?: string): CompileDiagnostic[] {
  const diagnostics: CompileDiagnostic[] = []
  const lines = log.split(/\r?\n/)
  let currentFile = defaultFile
  const add = (input: Omit<CompileDiagnostic, 'id' | 'source'> & { source?: string }) => {
    const file = normalizeDiagnosticFile(input.file ?? currentFile, defaultFile, workspace)
    const source = input.source ?? 'latexmk'
    diagnostics.push({ ...input, file, source, id: diagnosticId(input.severity, input.kind, file ?? '', input.line ?? '', input.message) })
  }

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? ''
    const openedFile = raw.match(/(?:^|\()((?:[A-Za-z]:)?[^()\s]+\.(?:tex|sty|cls|bib))(?:\s|$|\))/i)?.[1]
    if (openedFile) currentFile = openedFile

    const structured = raw.match(/^(.+?\.(?:tex|sty|cls|bib)):(\d+)(?::(\d+))?:\s*(.+)$/i)
    if (structured) {
      const message = cleanDiagnosticMessage(structured[4] ?? 'LaTeX error')
      const classified = classifyDiagnostic(message, 'error')
      add({ ...classified, file: structured[1], line: Number(structured[2]), column: structured[3] ? Number(structured[3]) : undefined, message, raw })
      continue
    }

    const warning = raw.match(/^(LaTeX|Package\s+([^\s]+)) Warning:\s*(.+)$/i)
    if (warning) {
      const lineNumber = Number(warning[3]?.match(/on input line\s+(\d+)/i)?.[1]) || undefined
      const message = cleanDiagnosticMessage(warning[3] ?? 'LaTeX warning')
      const classified = classifyDiagnostic(message, 'warning')
      add({ ...classified, line: lineNumber, message, code: warning[2] ? `PACKAGE_${warning[2].toUpperCase()}` : classified.code, raw })
      continue
    }

    const box = raw.match(/^(Over|Under)full \\[hv]box\s+\((.+?)\).*?lines?\s+(\d+)(?:--(\d+))?/i)
    if (box) {
      add({ severity: 'warning', kind: 'layout', line: Number(box[3]), endLine: Number(box[4] ?? box[3]), message: cleanDiagnosticMessage(raw), code: `${box[1]?.toUpperCase()}FULL_BOX`, raw })
      continue
    }

    if (/^(?:Package\s+)?(?:biblatex|BibTeX|Biber) Warning:/i.test(raw) || /^Warning--/i.test(raw)) {
      add({ severity: 'warning', kind: 'bibliography', message: cleanDiagnosticMessage(raw.replace(/^Warning--/i, '')), code: 'BIBLIOGRAPHY_WARNING', raw })
      continue
    }

    if (/^!\s*/.test(raw)) {
      const message = cleanDiagnosticMessage(raw.replace(/^!\s*/, ''))
      let sourceLine: number | undefined
      for (let lookahead = index + 1; lookahead < Math.min(lines.length, index + 6); lookahead += 1) {
        const match = lines[lookahead]?.match(/^l\.(\d+)\s*/)
        if (match) { sourceLine = Number(match[1]); break }
      }
      const classified = classifyDiagnostic(message, 'error')
      add({ ...classified, line: sourceLine, message, raw })
      continue
    }

    const latexmkFailure = raw.match(/^Latexmk:\s*(?:Errors,|Failure in processing|Missing input file)(.+)$/i)
    if (latexmkFailure) add({ severity: 'error', kind: 'system', message: cleanDiagnosticMessage(raw), code: 'LATEXMK_FAILURE', source: 'latexmk', raw })
  }
  return deduplicateDiagnostics(diagnostics)
}

function classifyDiagnostic(message: string, fallback: CompileDiagnostic['severity']): Pick<CompileDiagnostic, 'severity' | 'kind' | 'code'> {
  if (/citation|cite\b/i.test(message)) return { severity: fallback, kind: 'citation', code: /undefined/i.test(message) ? 'UNDEFINED_CITATION' : undefined }
  if (/reference|label\b/i.test(message)) return { severity: fallback, kind: 'reference', code: /undefined/i.test(message) ? 'UNDEFINED_REFERENCE' : undefined }
  if (/bibliograph|bibtex|biber|\.bib\b/i.test(message)) return { severity: fallback, kind: 'bibliography' }
  if (/package\b/i.test(message)) return { severity: fallback, kind: 'package' }
  return { severity: fallback, kind: 'latex' }
}

function cleanDiagnosticMessage(message: string): string {
  return message.replace(/^(?:LaTeX Error:\s*)/i, '').replace(/\s+/g, ' ').trim().replace(/\s+on input line\s+\d+\.?$/i, '') || 'LaTeX diagnostic'
}

function normalizeDiagnosticFile(candidate?: string, fallback?: string, workspace?: string): string | undefined {
  const value = (candidate || fallback)?.trim().replace(/^['"]|['"]$/g, '')
  if (!value) return undefined
  if (!workspace) return path.basename(value)
  const root = path.resolve(workspace)
  const absolute = path.isAbsolute(value) ? path.resolve(value) : path.resolve(root, value)
  if (absolute !== root && !absolute.startsWith(`${root}${path.sep}`)) return fallback ? fallback.replace(/\\/g, '/') : undefined
  return path.relative(root, absolute).replace(/\\/g, '/') || fallback?.replace(/\\/g, '/')
}

function deduplicateDiagnostics(items: CompileDiagnostic[]): CompileDiagnostic[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = `${item.severity}|${item.kind}|${item.file ?? ''}|${item.line ?? ''}|${item.endLine ?? ''}|${item.message}`
    if (seen.has(key)) return false
    seen.add(key); return true
  })
}

function diagnosticId(...parts: Array<string | number>): string {
  let hash = 2166136261
  for (const character of parts.join('|')) { hash ^= character.charCodeAt(0); hash = Math.imul(hash, 16777619) }
  return `diag-${(hash >>> 0).toString(16)}`
}

export function parseSynctexEdit(output: string): { input: string; line: number; column: number } | undefined {
  const input = output.match(/^Input:(.+)$/m)?.[1]?.trim()
  const line = Number(output.match(/^Line:(-?\d+)$/m)?.[1])
  const column = Number(output.match(/^Column:(-?\d+)$/m)?.[1] ?? -1)
  return input && Number.isFinite(line) && line >= 0 ? { input, line, column } : undefined
}
