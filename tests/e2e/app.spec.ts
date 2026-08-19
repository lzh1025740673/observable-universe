import { _electron as electron, expect, test } from '@playwright/test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { PaperProofAPI } from '../../src/shared/contracts'

test('completes selection → task → ChatGPT MCP candidate → local confirmation', async () => {
  test.setTimeout(90_000)
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'paperproof-mcp-e2e-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, PAPERPROOF_DATA_ROOT: dataRoot, NODE_ENV: 'test' } })
  try {
    const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded')
    await page.evaluate(() => { localStorage.removeItem('paperproof:hidden-panels'); localStorage.removeItem('paperproof:layout-locked'); localStorage.removeItem('paperproof:mcp-font-scale'); localStorage.removeItem('paperproof:ai-advanced-open') })
    await page.reload(); await page.waitForLoadState('domcontentloaded')
    await expect(page.getByText('Observable Universe', { exact: true })).toBeVisible()
    await expect(page.getByText('Mirror Descent Proof Lab').first()).toBeVisible()

    await page.locator('.editor-panel .monaco-editor').click()
    await page.keyboard.press('Control+A')
    await expect(page.getByText(/选区已进入右上窗口/)).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('选区', { exact: true })).toBeVisible()
    await page.getByText('高级选项与人工协作', { exact: true }).click()
    await page.getByLabel('处理要求').fill('在全文末尾增加一个测试注释，保持其他内容不变。')
    await page.getByRole('button', { name: '创建待处理任务' }).click()
    await expect(page.getByText('发送给 ChatGPT 的固定触发语')).toBeVisible()

    const state = await page.evaluate(() => (window as unknown as { paperProof: PaperProofAPI }).paperProof.app.bootstrap())
    const paperId = state.papers[0]!.id
    const snapshot = await page.evaluate((id) => (window as unknown as { paperProof: PaperProofAPI }).paperProof.mcp.getLatestTask(id), paperId)
    expect(snapshot).toBeTruthy()
    const source = await page.evaluate(({ paperId: id, file }) => (window as unknown as { paperProof: PaperProofAPI }).paperProof.papers.readFile(id, file), { paperId, file: snapshot!.selection.sourceFile })

    const client = new Client({ name: 'paperproof-e2e-client', version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(state.mcp.endpoint)))
    await client.callTool({ name: 'paperproof.get_pending_task', arguments: { taskId: snapshot!.task.id, shortCode: state.mcp.shortCode } })
    await client.callTool({ name: 'paperproof.submit_candidate_edit', arguments: {
      taskId: snapshot!.task.id, shortCode: state.mcp.shortCode, clientRequestId: 'playwright-candidate-1',
      replacementText: `${snapshot!.selection.selectedText}\n% MCP candidate verified`, summary: 'Append a harmless test comment.',
      workspaceRevision: snapshot!.task.workspaceRevision, fileVersionHash: snapshot!.task.fileVersionHash,
      baseSelectionContentHash: snapshot!.task.baseSelectionContentHash
    } })
    await client.close()

    await expect(page.getByRole('button', { name: /^候选/ })).toContainText('●', { timeout: 15_000 })
    await expect(page.getByText('候选可在本地继续编辑；尚未修改源文件')).toBeVisible()
    await page.screenshot({ path: 'test-results/paperproof-mcp-candidate.png', fullPage: true })
    const unchanged = await page.evaluate(({ paperId: id, file }) => (window as unknown as { paperProof: PaperProofAPI }).paperProof.papers.readFile(id, file), { paperId, file: snapshot!.selection.sourceFile })
    expect(unchanged.content).toBe(source.content)
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: '✓ 确认替换' }).click()
    await expect(page.getByText(/候选已确认替换/)).toBeVisible({ timeout: 30_000 })
    const changed = await page.evaluate(({ paperId: id, file }) => (window as unknown as { paperProof: PaperProofAPI }).paperProof.papers.readFile(id, file), { paperId, file: snapshot!.selection.sourceFile })
    expect(changed.content).toContain('% MCP candidate verified')
    expect(changed.workspaceRevision).toBe(snapshot!.task.workspaceRevision + 1)
  } finally { await app.close(); await rm(dataRoot, { recursive: true, force: true }) }
})

test('locks both horizontal and vertical window proportions and can hide every panel', async () => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'paperproof-layout-e2e-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, PAPERPROOF_DATA_ROOT: dataRoot, NODE_ENV: 'test' } })
  try {
    const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded')
    await page.evaluate(() => { localStorage.removeItem('paperproof:hidden-panels'); localStorage.removeItem('paperproof:layout-locked'); localStorage.removeItem('paperproof:mcp-font-scale'); localStorage.removeItem('paperproof:ai-advanced-open'); localStorage.setItem('paperproof:right-split', '70') })
    await page.reload(); await page.waitForLoadState('domcontentloaded')
    await expect(page.locator('.resizer.locked')).toHaveCount(3)
    await expect(page.locator('.horizontal-resizer.locked')).toHaveCount(1)
    await expect(page.locator('.font-controls')).toContainText('120%')
    await page.getByRole('button', { name: '放大 AI 文字' }).click()
    await expect(page.locator('.font-controls')).toContainText('130%')
    await page.getByRole('button', { name: '解锁窗口布局' }).click()
    await expect(page.locator('.resizer.locked')).toHaveCount(0)
    await expect(page.locator('.horizontal-resizer.locked')).toHaveCount(0)
    await expect(page.locator('.mcp-upper')).toHaveAttribute('style', /70%/)
    await page.locator('.horizontal-resizer').dblclick()
    await expect(page.locator('.mcp-upper')).toHaveAttribute('style', /56%/)
    await expect.poll(() => page.evaluate(() => localStorage.getItem('paperproof:right-split'))).toBe('56')
    await page.getByText('高级选项与人工协作', { exact: true }).click()
    await expect(page.locator('.ai-advanced')).toHaveAttribute('open', '')
    await page.reload(); await page.waitForLoadState('domcontentloaded')
    await expect(page.locator('.ai-advanced')).toHaveAttribute('open', '')
    await page.getByRole('button', { name: '锁定窗口布局' }).click()
    await page.getByText('▦ 窗口', { exact: true }).click()
    await page.getByRole('button', { name: '仅代码 + PDF' }).click()
    await expect(page.locator('.library')).toBeHidden(); await expect(page.locator('.mcp-panel')).toBeHidden()
    await expect(page.locator('.editor-panel')).toBeVisible(); await expect(page.locator('.preview-panel')).toBeVisible()
    await page.getByRole('checkbox', { name: 'LaTeX 代码' }).uncheck(); await page.getByRole('checkbox', { name: 'PDF 预览' }).uncheck()
    await expect(page.locator('.panel:visible')).toHaveCount(0)
  } finally { await app.close(); await rm(dataRoot, { recursive: true, force: true }) }
})

test('previews a deterministic version diff before offering full workspace restore', async () => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'paperproof-history-e2e-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, PAPERPROOF_DATA_ROOT: dataRoot, NODE_ENV: 'test' } })
  try {
    const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded')
    await page.evaluate(() => { localStorage.removeItem('paperproof:ai-advanced-open'); localStorage.removeItem('paperproof:hidden-panels'); localStorage.setItem('paperproof:right-split', '35') })
    const unchanged = await page.evaluate(async () => {
      const api = (window as unknown as { paperProof: PaperProofAPI }).paperProof
      const state = await api.app.bootstrap(); const paper = state.papers[0]!; const file = await api.papers.readFile(paper.id, paper.mainFile!)
      await api.papers.writeFile(paper.id, paper.mainFile!, `${file.content}\n% history preview marker`)
      const versions = await api.history.list(paper.id)
      return { paperId: paper.id, sourceFile: paper.mainFile!, content: `${file.content}\n% history preview marker`, versionCount: versions.length }
    })
    expect(unchanged.versionCount).toBeGreaterThanOrEqual(2)
    await page.reload(); await page.waitForLoadState('domcontentloaded')
    await page.getByText('高级选项与人工协作', { exact: true }).click()
    await page.getByText(/版本历史（\d+\/20）/).click()
    await expect(page.locator('.version-row')).toHaveCount(unchanged.versionCount)
    const previewButton = page.getByRole('button', { name: '预览' }).first()
    await previewButton.scrollIntoViewIfNeeded(); await previewButton.click()
    await expect(page.getByText(/恢复预览：当前 r\d+ → 内容取自 r\d+/)).toBeVisible()
    await expect(page.getByText('下列红/绿色完全来自文件哈希差异，不包含 AI 推测。')).toBeVisible()
    await expect(page.locator('.diff-file-list.changed')).toContainText(unchanged.sourceFile)
    await expect(page.getByRole('button', { name: `只恢复 ${unchanged.sourceFile}` })).toBeVisible()
    const afterPreview = await page.evaluate(({ paperId, sourceFile }) => (window as unknown as { paperProof: PaperProofAPI }).paperProof.papers.readFile(paperId, sourceFile), unchanged)
    expect(afterPreview.content).toBe(unchanged.content)
  } finally { await app.close(); await rm(dataRoot, { recursive: true, force: true }) }
})

test('encrypts provider credentials in the main process and never returns the plaintext key', async () => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'paperproof-provider-e2e-'))
  let authorization = ''
  const server = createServer((request, response) => { authorization = String(request.headers.authorization || ''); response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ choices: [{ message: { content: 'Mock provider completed' } }] })) })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address(); const port = typeof address === 'object' && address ? address.port : 0
  const app = await electron.launch({ args: ['.'], env: { ...process.env, PAPERPROOF_DATA_ROOT: dataRoot, NODE_ENV: 'test' } })
  try {
    const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded')
    const result = await page.evaluate(async ({ port }) => {
      const api = (window as unknown as { paperProof: PaperProofAPI }).paperProof
      await api.providers.save({ id: 'custom', name: 'Custom / Local', protocol: 'openai-chat', baseUrl: `http://127.0.0.1:${port}/v1/chat/completions`, model: 'mock-model', enabled: true, apiKey: 'test-secret-never-return' })
      const providers = await api.providers.list()
      const reply = await api.providers.send({ requestId: crypto.randomUUID(), providerId: 'custom', skillId: 'verify-proof', workspaceRevision: 1, prompt: 'test prompt', outputType: 'analysis' })
      await api.providers.remove('custom'); return { config: providers.find((item) => item.id === 'custom'), reply }
    }, { port })
    expect(result.config).toMatchObject({ hasCredential: true, model: 'mock-model' })
    expect(JSON.stringify(result)).not.toContain('test-secret-never-return')
    expect(result.reply).toMatchObject({ content: 'Mock provider completed', stopped: true })
    expect(authorization).toBe('Bearer test-secret-never-return')
  } finally { await app.close(); await new Promise<void>((resolve) => server.close(() => resolve())); await rm(dataRoot, { recursive: true, force: true }) }
})

test('persists a PDF anchored task card and updates its review status', async () => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'paperproof-pdf-task-e2e-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, PAPERPROOF_DATA_ROOT: dataRoot, NODE_ENV: 'test' } })
  try {
    const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded')
    const created = await page.evaluate(async () => {
      const api = (window as unknown as { paperProof: PaperProofAPI }).paperProof
      const state = await api.app.bootstrap(); const paper = state.papers[0]!; const file = await api.papers.readFile(paper.id, paper.mainFile!)
      return api.annotations.create({ paperId: paper.id, anchor: { page: 1, x: 80, y: 120, width: 180, height: 24, kind: 'text', selectedText: 'The last inequality' }, sourceFile: paper.mainFile, sourceLine: 38, sourceColumn: 1, title: 'Verify the final inequality', body: 'Check the constant and cite the assumption.', severity: 'warning', status: 'open', workspaceRevision: file.workspaceRevision })
    })
    await page.reload(); await page.waitForLoadState('domcontentloaded')
    await page.getByRole('button', { name: '任务 1' }).click()
    await expect(page.getByText('Verify the final inequality', { exact: true })).toBeVisible()
    await expect(page.locator('.annotation-card-main')).toContainText('main.tex:38')
    await page.getByLabel('任务状态').selectOption('resolved')
    await expect.poll(() => page.evaluate(async (id) => {
      const api = (window as unknown as { paperProof: PaperProofAPI }).paperProof
      const paper = (await api.app.bootstrap()).papers[0]!
      return (await api.annotations.list(paper.id)).find((item) => item.id === id)?.status
    }, created.id)).toBe('resolved')
  } finally { await app.close(); await rm(dataRoot, { recursive: true, force: true }) }
})
