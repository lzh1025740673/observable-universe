import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, promises as fs } from 'node:fs'
import path from 'node:path'
import type { CompileResult, PdfSourceLocation } from '../../shared/contracts'
import { PaperStore } from './storage'

const iso = (): string => new Date().toISOString()

export class LatexCompiler {
  private readonly jobs = new Map<string, ChildProcessWithoutNullStreams>()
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
    const startedAt = iso(); const paper = this.store.getPaper(paperId)
    if (!paper.mainFile || paper.sourceMode === 'pdf_only') return this.remember({ paperId, status: 'unavailable', startedAt, finishedAt: iso(), log: 'No compilable LaTeX source is available.', errors: [], pdfAvailable: Boolean(paper.compiledPdf) })
    if (!this.executable) return this.remember({ paperId, status: 'unavailable', startedAt, finishedAt: iso(), log: 'latexmk was not found. Install TeX Live/MacTeX or configure latexmk on PATH.', errors: [], pdfAvailable: Boolean(paper.compiledPdf) })
    await this.cancel(paperId)
    const workspace = this.store.paperWorkspace(paperId); const output = path.join(this.store.dataRoot, 'papers', paperId, 'compiled', 'build')
    await fs.mkdir(output, { recursive: true })
    const args = ['-pdf', '-interaction=nonstopmode', '-halt-on-error', '-file-line-error', '-synctex=1', '-no-shell-escape', `-outdir=${output}`, paper.mainFile]
    let log = ''; let cancelled = false
    const child = spawn(this.executable, args, { cwd: workspace, windowsHide: true, shell: false, env: { ...process.env, max_print_line: '2000', openin_any: 'p', openout_any: 'p' } })
    this.jobs.set(paperId, child)
    child.stdout.on('data', (chunk: Buffer) => { log += chunk.toString() })
    child.stderr.on('data', (chunk: Buffer) => { log += chunk.toString() })
    const timeout = setTimeout(() => { cancelled = true; void this.terminateProcessTree(child) }, 60_000)
    const exitCode = await new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve) }).catch((error: unknown) => { log += `\n${error instanceof Error ? error.message : String(error)}`; return -1 })
    clearTimeout(timeout); this.jobs.delete(paperId)
    const baseName = path.basename(paper.mainFile, path.extname(paper.mainFile)); const generated = path.join(output, `${baseName}.pdf`)
    if (!cancelled && exitCode === 0 && await exists(generated)) {
      await this.store.setCompiledPdf(paperId, generated)
      await Promise.all([
        fs.rm(path.join(this.store.dataRoot, 'papers', paperId, 'compiled', 'poppler-cache'), { recursive: true, force: true }),
        fs.rm(path.join(this.store.dataRoot, 'papers', paperId, 'compiled', 'poppler-cairo-v2-cache'), { recursive: true, force: true })
      ])
    }
    const pdfAvailable = await exists(this.store.resolveCompiledPdf(paperId))
    return this.remember({ paperId, status: cancelled ? 'cancelled' : exitCode === 0 ? 'success' : 'failed', startedAt, finishedAt: iso(), log: log.slice(-100_000), errors: parseLatexErrors(log), pdfAvailable })
  }

  getLastResult(paperId: string): CompileResult | undefined { return this.results.get(paperId) }
  private remember(result: CompileResult): CompileResult { this.results.set(result.paperId, result); return result }

  async cancel(paperId: string): Promise<boolean> {
    const child = this.jobs.get(paperId)
    if (!child) return false
    const result = await this.terminateProcessTree(child)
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
export function parseLatexErrors(log: string): CompileResult['errors'] {
  const results: CompileResult['errors'] = []
  for (const line of log.split(/\r?\n/)) {
    const structured = line.match(/^(.+?\.tex):(\d+):\s*(?:LaTeX Error:\s*)?(.+)$/i)
    if (structured) results.push({ file: path.basename(structured[1] ?? ''), line: Number(structured[2]), message: structured[3] ?? 'LaTeX error' })
    else if (/^!\s/.test(line)) results.push({ message: line.replace(/^!\s*/, '') })
  }
  return results.filter((item, index, all) => all.findIndex((candidate) => candidate.file === item.file && candidate.line === item.line && candidate.message === item.message) === index).slice(0, 50)
}

export function parseSynctexEdit(output: string): { input: string; line: number; column: number } | undefined {
  const input = output.match(/^Input:(.+)$/m)?.[1]?.trim()
  const line = Number(output.match(/^Line:(-?\d+)$/m)?.[1])
  const column = Number(output.match(/^Column:(-?\d+)$/m)?.[1] ?? -1)
  return input && Number.isFinite(line) && line >= 0 ? { input, line, column } : undefined
}
