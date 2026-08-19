import { _electron as electron, expect, test } from '@playwright/test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { PaperProofAPI } from '../../src/shared/contracts'

test('packaged Windows Studio boots with bundled research and provider resources', async () => {
  test.skip(process.env.PAPERPROOF_PACKAGED !== '1', 'Set PAPERPROOF_PACKAGED=1 after packaging')
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'paperproof-packaged-'))
  const executablePath = path.resolve(process.env.OBSERVABLE_PACKAGED_PATH || 'release/win-unpacked/Observable Universe.exe')
  const app = await electron.launch({ executablePath, env: { ...process.env, PAPERPROOF_DATA_ROOT: dataRoot, NODE_ENV: 'test' } })
  try {
    const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded')
    await page.evaluate(() => { localStorage.removeItem('paperproof:hidden-panels'); localStorage.removeItem('paperproof:latex-font-size'); localStorage.removeItem('paperproof:ai-advanced-open'); localStorage.setItem('paperproof:layout-locked', 'true') })
    await page.reload(); await page.waitForLoadState('domcontentloaded')
    await expect(page.getByText('Observable Universe', { exact: true })).toBeVisible()
    await expect(page.getByText('Mirror Descent Proof Lab').first()).toBeVisible()
    await expect(page.locator('.editor-panel .monaco-editor')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: '放大 LaTeX 文字' })).toBeVisible()
    await expect(page.locator('.editor-font-controls')).toContainText('15px')
    await page.getByRole('button', { name: '放大 LaTeX 文字' }).click()
    await expect(page.locator('.editor-font-controls')).toContainText('16px')
    await expect.poll(() => page.locator('.editor-panel .view-line').first().evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBe(16)
    await page.reload(); await page.waitForLoadState('domcontentloaded')
    await expect(page.locator('.editor-font-controls')).toContainText('16px')
    await expect(page.getByText('AI 助手', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '交给 Codex' })).toBeVisible()
    await expect(page.locator('.ai-advanced')).not.toHaveAttribute('open', '')
    await page.getByText('高级选项与人工协作', { exact: true }).click()
    await expect(page.getByText(/版本历史（\d+\/20）/)).toBeVisible()
    const state = await page.evaluate(() => (window as unknown as { paperProof: PaperProofAPI }).paperProof.app.bootstrap())
    expect(state.mcp.running).toBe(true)
    expect(state.mcp.endpoint).toContain('127.0.0.1')
    const paper = state.papers[0]!
    const staged = await page.evaluate(async ({ paperId, sourceFile }) => {
      const api = (window as unknown as { paperProof: PaperProofAPI }).paperProof
      const file = await api.papers.readFile(paperId, sourceFile); const lines = file.content.split('\n'); const index = lines.findIndex((line) => line.includes('The last inequality follows immediately.')); const selectedText = lines[index]!
      const selection = await api.selections.create({ paperId, sourceFile, startLine: index + 1, endLine: index + 1, startColumn: 1, endColumn: selectedText.length + 1, selectedText })
      return api.mcp.createTask({ selectionId: selection.id, instruction: 'Packaged MCP transport check.', mode: 'revise' })
    }, { paperId: paper.id, sourceFile: paper.mainFile! })
    const client = new Client({ name: 'packaged-smoke-client', version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(state.mcp.endpoint)))
    const toolResult = await client.callTool({ name: 'paperproof.get_pending_task', arguments: { taskId: staged.snapshot.task.id, shortCode: state.mcp.shortCode } })
    expect(toolResult.isError).not.toBe(true)
    await client.close()
    await page.getByTitle('设置').click()
    await expect(page.getByRole('heading', { name: 'Codex · 使用 ChatGPT 登录' })).toBeVisible()
    await expect(page.getByRole('button', { name: /使用 ChatGPT 登录 Codex|退出登录/ })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'AI Provider' })).toBeVisible()
    await expect(page.getByText('Codex 登录令牌由官方 Codex CLI 管理；Observable Universe 页面不会读取令牌。')).toBeVisible()
    const codex = await page.evaluate(() => (window as unknown as { paperProof: PaperProofAPI }).paperProof.codex.status())
    expect(codex.available).toBe(true)
    expect(codex.running).toBe(true)
  } finally { await app.close(); await rm(dataRoot, { recursive: true, force: true }) }
})

test('selecting PDF text uses SyncTeX to jump back to LaTeX source', async () => {
  test.skip(process.env.PAPERPROOF_PACKAGED !== '1', 'Set PAPERPROOF_PACKAGED=1 after packaging')
  test.setTimeout(120_000)
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'paperproof-pdf-sync-'))
  const executablePath = path.resolve(process.env.OBSERVABLE_PACKAGED_PATH || 'release/win-unpacked/Observable Universe.exe')
  const app = await electron.launch({ executablePath, env: { ...process.env, PAPERPROOF_DATA_ROOT: dataRoot, NODE_ENV: 'test' } })
  try {
    const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded')
    await page.evaluate(() => localStorage.removeItem('paperproof:hidden-panels'))
    await page.reload(); await page.waitForLoadState('domcontentloaded')
    await expect(page.getByText('Mirror Descent Proof Lab').first()).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.editor-panel .monaco-editor')).toBeVisible({ timeout: 20_000 })
    const compile = await page.evaluate(async () => {
      const api = (window as unknown as { paperProof: PaperProofAPI }).paperProof
      const state = await api.app.bootstrap()
      return api.compile.run(state.papers[0]!.id)
    })
    expect(compile.status).toBe('success')
    await page.getByRole('button', { name: '↻ 刷新' }).click()
    await page.waitForFunction(() => [...document.querySelectorAll('.textLayer span')].some((element) => (element.textContent || '').trim().length > 15), undefined, { timeout: 30_000 })
    await page.getByRole('button', { name: '适合窗口' }).click()
    await page.waitForFunction(() => { const container = document.querySelector<HTMLElement>('.pdfjs-container'); const pdfPage = document.querySelector<HTMLElement>('.tex-pdf-page'); return !!container && !!pdfPage && pdfPage.getBoundingClientRect().width <= container.clientWidth }, undefined, { timeout: 30_000 })
    const fitted = await page.evaluate(() => { const container = document.querySelector<HTMLElement>('.pdfjs-container')!; const pdfPage = document.querySelector<HTMLElement>('.tex-pdf-page')!; return { container: container.clientWidth, page: pdfPage.getBoundingClientRect().width } })
    expect(fitted.page).toBeLessThanOrEqual(fitted.container)
    expect(fitted.page).toBeGreaterThan(fitted.container * 0.85)
    await page.waitForFunction(() => document.querySelector('.tex-pdf-page[data-renderer="poppler"] .tex-pdf-image') instanceof HTMLImageElement, undefined, { timeout: 30_000 })
    const rasterRatio = await page.evaluate(() => { const image = document.querySelector<HTMLImageElement>('.tex-pdf-page[data-renderer="poppler"] .tex-pdf-image')!; return image.naturalWidth / image.getBoundingClientRect().width })
    expect(rasterRatio).toBeGreaterThanOrEqual(2.4)
    const targetPageNumber = await page.evaluate(() => Number([...document.querySelectorAll<HTMLElement>('.textLayer span')].find((element) => (element.textContent || '').includes('The last inequality follows immediately.'))?.closest<HTMLElement>('.tex-pdf-page')?.dataset.pageNumber))
    expect(targetPageNumber).toBeGreaterThan(0)
    await page.locator(`.tex-pdf-page[data-page-number="${targetPageNumber}"]`).scrollIntoViewIfNeeded()
    await page.waitForFunction((pageNumber) => { const pdfPage = document.querySelector<HTMLElement>(`.tex-pdf-page[data-page-number="${pageNumber}"]`); const span = [...(pdfPage?.querySelectorAll<HTMLElement>('.textLayer span') || [])].find((element) => (element.textContent || '').includes('The last inequality follows immediately.')); return !!span && pdfPage?.classList.contains('rendered') && !pdfPage.classList.contains('rendering') }, targetPageNumber, { timeout: 30_000 })
    await page.evaluate((pageNumber) => {
      window.getSelection()?.removeAllRanges()
      const pdfPage = document.querySelector<HTMLElement>(`.tex-pdf-page[data-page-number="${pageNumber}"]`)!
      const span = [...pdfPage.querySelectorAll<HTMLElement>('.textLayer span')].find((element) => (element.textContent || '').includes('The last inequality follows immediately.'))!
      const rect = span.getBoundingClientRect()
      pdfPage.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: rect.left + 3, clientY: rect.top + rect.height / 2 }))
    }, targetPageNumber)
    await expect(page.getByText(/已从 PDF 点击定位到 .*\.tex:\d+/)).toBeVisible({ timeout: 30_000 })
    await page.evaluate((pageNumber) => {
      const pdfPage = document.querySelector<HTMLElement>(`.tex-pdf-page[data-page-number="${pageNumber}"]`)!
      const span = [...pdfPage.querySelectorAll<HTMLElement>('.textLayer span')].find((element) => (element.textContent || '').includes('The last inequality follows immediately.'))
      if (!span) throw new Error('PDF text layer is empty')
      const range = document.createRange(); range.selectNodeContents(span)
      const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range)
      const rect = span.getBoundingClientRect()
      pdfPage.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: rect.left + 3, clientY: rect.top + rect.height / 2 }))
    }, targetPageNumber)
    await expect(page.getByText(/已从 PDF 定位到 .*\.tex:\d+/)).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.editor-panel .monaco-editor textarea.inputarea')).toBeFocused()
  } finally { await app.close(); await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) }
})
