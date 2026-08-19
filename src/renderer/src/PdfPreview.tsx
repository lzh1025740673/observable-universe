import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { AnnotationMode, GlobalWorkerOptions, TextLayer, getDocument, type PDFDocumentProxy } from 'pdfjs-dist'
import type { PdfAnchor, ReviewAnnotation } from '../../shared/contracts'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import 'pdfjs-dist/web/pdf_viewer.css'

GlobalWorkerOptions.workerSrc = workerUrl

const PDF_TO_CSS = 96 / 72
const MIN_OUTPUT_SCALE = 2.5
const MAX_OUTPUT_SCALE = 3
const PAGE_RELEASE_DELAY = 60_000

type Props = {
  paperId: string
  dataUrl: string
  zoom: number
  fitRequest: number
  onFitZoom: (zoom: number) => void
  onInverseSearch: (page: number, x: number, y: number, selectedText: string) => Promise<unknown>
  tool: 'navigate' | 'text' | 'region'
  annotations: ReviewAnnotation[]
  focusedAnnotationId?: string
  onAnchorDraft: (anchor: PdfAnchor) => void
  onSelectAnnotation: (annotation: ReviewAnnotation) => void
}

type PageMeta = { pageNumber: number; width: number; height: number }
type PreviewState = 'loading' | 'rendering' | 'ready' | 'locating' | 'error'

type PageProps = {
  paperId: string
  pdfDocument: PDFDocumentProxy
  meta: PageMeta
  zoom: number
  scrollRoot: HTMLDivElement
  onRendered: (pageNumber: number, zoom: number, renderer: 'poppler' | 'canvas') => void
  onRenderError: (message: string) => void
  annotations: ReviewAnnotation[]
  focusedAnnotationId?: string
  draftAnchor?: PdfAnchor
  onSelectAnnotation: (annotation: ReviewAnnotation) => void
}

function HighDpiPage({ paperId, pdfDocument, meta, zoom, scrollRoot, onRendered, onRenderError, annotations, focusedAnnotationId, draftAnchor, onSelectAnnotation }: PageProps) {
  const pageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const releaseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [retained, setRetained] = useState(false)
  const cssScale = PDF_TO_CSS * zoom / 100

  useEffect(() => {
    const element = pageRef.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        clearTimeout(releaseTimer.current)
        setRetained(true)
      } else {
        clearTimeout(releaseTimer.current)
        releaseTimer.current = setTimeout(() => setRetained(false), PAGE_RELEASE_DELAY)
      }
    }, { root: scrollRoot, rootMargin: '120% 0px' })
    observer.observe(element)
    return () => { observer.disconnect(); clearTimeout(releaseTimer.current) }
  }, [scrollRoot])

  useEffect(() => {
    const canvas = canvasRef.current; const image = imageRef.current; const textContainer = textRef.current; const pageElement = pageRef.current
    if (!canvas || !image || !textContainer || !pageElement) return
    if (!retained) {
      canvas.width = 1; canvas.height = 1; image.removeAttribute('src'); textContainer.replaceChildren()
      pageElement.classList.remove('rendered')
      return
    }

    let disposed = false
    let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined
    let textLayer: TextLayer | undefined
    void pdfDocument.getPage(meta.pageNumber).then(async (page) => {
      if (disposed) return
      const viewport = page.getViewport({ scale: cssScale })
      const outputScale = Math.min(MAX_OUTPUT_SCALE, Math.max(MIN_OUTPUT_SCALE, window.devicePixelRatio || 1))
      canvas.style.width = `${viewport.width}px`
      canvas.style.height = `${viewport.height}px`
      image.style.width = `${viewport.width}px`
      image.style.height = `${viewport.height}px`
      pageElement.dataset.pdfScale = String(cssScale)
      pageElement.style.setProperty('--scale-factor', String(viewport.scale))
      pageElement.classList.add('rendering')
      pageElement.classList.remove('rendered')
      let renderer: 'poppler' | 'canvas' = 'poppler'
      try {
        const dpi = Math.max(96, Math.min(600, Math.ceil(96 * zoom / 100 * outputScale)))
        const rendered = await window.paperProof.papers.renderPdfPage(paperId, meta.pageNumber, dpi)
        if (disposed) return
        image.src = `data:image/png;base64,${rendered.base64}`
        await image.decode()
        if (disposed) return
        image.style.display = 'block'; canvas.style.display = 'none'
      } catch {
        renderer = 'canvas'
        image.style.display = 'none'; canvas.style.display = 'block'
        const context = canvas.getContext('2d', { alpha: false })
        if (!context) throw new Error('无法创建 PDF 高清画布')
        canvas.width = Math.max(1, Math.ceil(viewport.width * outputScale))
        canvas.height = Math.max(1, Math.ceil(viewport.height * outputScale))
        renderTask = page.render({ canvasContext: context, viewport, annotationMode: AnnotationMode.DISABLE, transform: [outputScale, 0, 0, outputScale, 0, 0] })
        await renderTask.promise
      }
      if (disposed) return
      const textContent = await page.getTextContent()
      if (disposed) return
      textContainer.replaceChildren()
      textLayer = new TextLayer({ textContentSource: textContent, container: textContainer, viewport })
      await textLayer.render()
      if (disposed) return
      pageElement.classList.remove('rendering')
      pageElement.classList.add('rendered')
      pageElement.dataset.renderer = renderer
      onRendered(meta.pageNumber, zoom, renderer)
    }).catch((error) => {
      if (!disposed && String(error).toLowerCase().includes('cancel') === false) onRenderError(`第 ${meta.pageNumber} 页渲染失败：${String(error)}`)
    })
    return () => {
      disposed = true
      renderTask?.cancel()
      textLayer?.cancel()
      pageElement.classList.remove('rendering')
    }
  }, [cssScale, meta.pageNumber, onRenderError, onRendered, paperId, pdfDocument, retained, zoom])

  return <div
    ref={pageRef}
    className="tex-pdf-page"
    data-page-number={meta.pageNumber}
    data-pdf-scale={cssScale}
    style={{ width: meta.width * zoom / 100, height: meta.height * zoom / 100 }}
  >
    <canvas ref={canvasRef} className="tex-pdf-canvas" />
    <img ref={imageRef} className="tex-pdf-image" alt={`PDF 第 ${meta.pageNumber} 页`} draggable={false} />
    <div ref={textRef} className="textLayer" />
    <div className="pdf-anchor-layer">
      {annotations.map((annotation) => <button key={annotation.id} data-annotation-id={annotation.id} className={`pdf-anchor ${annotation.severity} ${annotation.status} ${focusedAnnotationId === annotation.id ? 'focused' : ''}`} title={annotation.title} style={anchorStyle(annotation.anchor, cssScale)} onMouseUp={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); onSelectAnnotation(annotation) }}><span>{annotation.status === 'resolved' ? '✓' : annotation.severity === 'error' ? '!' : '●'}</span></button>)}
      {draftAnchor && <div className="pdf-anchor draft" style={anchorStyle(draftAnchor, cssScale)} />}
    </div>
    <span className="tex-pdf-page-number">{meta.pageNumber}</span>
  </div>
}

export function PdfPreview({ paperId, dataUrl, zoom, fitRequest, onFitZoom, onInverseSearch, tool, annotations, focusedAnnotationId, onAnchorDraft, onSelectAnnotation }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const previousZoom = useRef(zoom)
  const autoFitDocument = useRef('')
  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy>()
  const [pages, setPages] = useState<PageMeta[]>([])
  const [state, setState] = useState<PreviewState>('loading')
  const [detail, setDetail] = useState('正在打开 PDF…')
  const [draftAnchor, setDraftAnchor] = useState<PdfAnchor>()
  const dragStart = useRef<{ page: number; x: number; y: number; element: HTMLElement } | undefined>(undefined)
  const suppressMouseUp = useRef(false)

  useEffect(() => {
    if (!dataUrl) return
    let disposed = false
    setPdfDocument(undefined); setPages([]); setState('loading'); setDetail('正在读取 PDF 文档…')
    const comma = dataUrl.indexOf(',')
    const binary = atob(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
    const loadingTask = getDocument({ data: bytes })
    void loadingTask.promise.then(async (document) => {
      if (disposed) return void document.destroy()
      const firstPage = await document.getPage(1)
      if (disposed) return void document.destroy()
      const firstViewport = firstPage.getViewport({ scale: PDF_TO_CSS })
      const initialPages = Array.from({ length: document.numPages }, (_, index) => ({ pageNumber: index + 1, width: firstViewport.width, height: firstViewport.height }))
      setPdfDocument(document); setPages(initialPages); setDetail(`正在绘制第 1 页，共 ${document.numPages} 页…`)

      const measured = [...initialPages]
      for (let pageNumber = 2; pageNumber <= document.numPages && !disposed; pageNumber += 1) {
        const page = await document.getPage(pageNumber)
        const viewport = page.getViewport({ scale: PDF_TO_CSS })
        measured[pageNumber - 1] = { pageNumber, width: viewport.width, height: viewport.height }
      }
      if (!disposed) setPages(measured)
    }).catch((error) => {
      if (!disposed) { setState('error'); setDetail(`PDF 打开失败：${String(error)}`) }
    })
    return () => {
      disposed = true
      void loadingTask.destroy()
    }
  }, [dataUrl])

  useEffect(() => {
    const container = containerRef.current
    const firstPage = pages[0]
    if (!container || !firstPage || autoFitDocument.current === dataUrl) return
    autoFitDocument.current = dataUrl
    const fittedZoom = Math.max(25, Math.min(180, Math.floor((container.clientWidth - 24) / firstPage.width * 100)))
    onFitZoom(fittedZoom)
  }, [dataUrl, onFitZoom, pages])

  useEffect(() => {
    const container = containerRef.current
    const firstPage = pages[0]
    if (!fitRequest || !container || !firstPage) return
    const fittedZoom = Math.max(25, Math.min(180, Math.floor((container.clientWidth - 24) / firstPage.width * 100)))
    if (fittedZoom === zoom) {
      setState('ready'); setDetail(`高清 PDF · 已适合窗口（${fittedZoom}%）· 单击或框选即可定位 LaTeX`)
    } else {
      setState('rendering'); setDetail(`正在以适合窗口的比例高清重绘（${fittedZoom}%）…`); onFitZoom(fittedZoom)
    }
  }, [fitRequest, onFitZoom, pages])

  useLayoutEffect(() => {
    const container = containerRef.current
    const before = previousZoom.current
    if (container && before !== zoom) {
      const factor = zoom / before
      container.scrollTop *= factor
      container.scrollLeft *= factor
      previousZoom.current = zoom
    }
  }, [zoom])

  useEffect(() => {
    if (!focusedAnnotationId) return
    containerRef.current?.querySelector<HTMLElement>(`[data-annotation-id="${CSS.escape(focusedAnnotationId)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' })
  }, [focusedAnnotationId])

  useEffect(() => {
    if (!pdfDocument || !pages.length) return
    setState((current) => current === 'loading' || current === 'locating' ? current : 'rendering')
    setDetail(`正在按 ${zoom}% 高清重绘可见页面…`)
  }, [pages.length, pdfDocument, zoom])

  const pageRendered = useCallback((pageNumber: number, renderedZoom: number, renderer: 'poppler' | 'canvas') => {
    if (renderedZoom !== zoom) return
    setState((current) => {
      if (current === 'locating' || current === 'error') return current
      setDetail(`${renderer === 'poppler' ? 'Poppler/Cairo 原生高清' : '兼容画布'} · 第 ${pageNumber} 页已就绪 · 单击或框选即可定位 LaTeX`)
      return 'ready'
    })
  }, [zoom])

  const renderError = useCallback((message: string) => { setState('error'); setDetail(message) }, [])

  const locateSelection = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (suppressMouseUp.current) { suppressMouseUp.current = false; return }
    const clickX = event.clientX; const clickY = event.clientY
    setTimeout(() => {
      const selection = window.getSelection()
      const selectedText = selection?.toString().trim() || ''
      const range = selectedText && selection?.rangeCount ? selection.getRangeAt(0) : undefined
      const rangeElement = range ? (range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer as Element : range.startContainer.parentElement) : undefined
      const selectedPage = rangeElement?.closest<HTMLElement>('.tex-pdf-page')
      const rect = selectedPage && range ? range.getClientRects()[0] ?? range.getBoundingClientRect() : undefined
      const clientX = rect && (rect.width || rect.height) ? rect.left + Math.min(rect.width / 2, 4) : clickX
      const clientY = rect && (rect.width || rect.height) ? rect.top + rect.height / 2 : clickY
      const pageElement = selectedPage ?? document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('.tex-pdf-page')
      const page = Number(pageElement?.dataset.pageNumber)
      const scale = Number(pageElement?.dataset.pdfScale)
      if (!pageElement || !Number.isInteger(page) || page < 1 || !Number.isFinite(scale) || scale <= 0) return
      const pageRect = pageElement.getBoundingClientRect()
      const x = Math.max(0, (clientX - pageRect.left) / scale)
      const y = Math.max(0, (clientY - pageRect.top) / scale)
      if (tool === 'text') {
        const anchorRect = rect && selectedPage === pageElement ? rect : undefined
        const anchor: PdfAnchor = anchorRect ? { page, x: Math.max(0, (anchorRect.left - pageRect.left) / scale), y: Math.max(0, (anchorRect.top - pageRect.top) / scale), width: anchorRect.width / scale, height: anchorRect.height / scale, kind: 'text', selectedText }
          : { page, x, y, width: 8, height: 8, kind: 'point', selectedText: '' }
        onAnchorDraft(anchor); selection?.removeAllRanges(); setDetail('已创建 PDF 锚点草稿，请填写任务内容'); return
      }
      if (tool === 'region') return
      setState('locating'); setDetail(`正在定位第 ${page} 页${selectedText ? '选区' : '点击位置'}…`)
      void onInverseSearch(page, x, y, selectedText)
        .then(() => { setState('ready'); setDetail('已跳转到对应 LaTeX 源码 · 可继续单击或框选') })
        .catch((error) => { setState('error'); setDetail(String(error).replace(/^Error:\s*/, '')) })
    }, 0)
  }

  const regionPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (tool !== 'region' || event.button !== 0) return
    const pageElement = (event.target as Element).closest<HTMLElement>('.tex-pdf-page')
    const page = Number(pageElement?.dataset.pageNumber); const scale = Number(pageElement?.dataset.pdfScale)
    if (!pageElement || !Number.isInteger(page) || !Number.isFinite(scale) || scale <= 0) return
    const rect = pageElement.getBoundingClientRect()
    dragStart.current = { page, x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale, element: pageElement }
    suppressMouseUp.current = true; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId)
    setDraftAnchor({ page, x: dragStart.current.x, y: dragStart.current.y, width: 0, height: 0, kind: 'region', selectedText: '' })
  }
  const regionPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragStart.current; if (!start) return
    const scale = Number(start.element.dataset.pdfScale); const rect = start.element.getBoundingClientRect()
    const x = Math.max(0, (event.clientX - rect.left) / scale); const y = Math.max(0, (event.clientY - rect.top) / scale)
    setDraftAnchor({ page: start.page, x: Math.min(start.x, x), y: Math.min(start.y, y), width: Math.abs(x - start.x), height: Math.abs(y - start.y), kind: 'region', selectedText: '' })
  }
  const regionPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragStart.current; if (!start) return
    const scale = Number(start.element.dataset.pdfScale); const rect = start.element.getBoundingClientRect()
    const x = Math.max(0, (event.clientX - rect.left) / scale); const y = Math.max(0, (event.clientY - rect.top) / scale)
    const completed: PdfAnchor = { page: start.page, x: Math.min(start.x, x), y: Math.min(start.y, y), width: Math.abs(x - start.x), height: Math.abs(y - start.y), kind: 'region', selectedText: '' }
    event.currentTarget.releasePointerCapture(event.pointerId); dragStart.current = undefined
    if (completed.width >= 3 && completed.height >= 3) { onAnchorDraft(completed); setDetail('已框选公式或图形区域，请填写任务内容') }
    setDraftAnchor(undefined)
  }

  return <div className="pdfjs-shell texstudio-pdf-shell">
    <div className={`pdf-selection-status ${state}`}>{detail}</div>
    {state === 'loading' && <div className="pdf-render-overlay"><i /><b>{detail}</b><span>只加载一次，随后按需绘制当前页面</span></div>}
    <div className={`pdfjs-container pdf-tool-${tool}`} ref={containerRef} onMouseUp={locateSelection} onPointerDown={regionPointerDown} onPointerMove={regionPointerMove} onPointerUp={regionPointerUp}>
      <div className="tex-pdf-pages">
        {pdfDocument && containerRef.current && pages.map((meta) => <HighDpiPage key={meta.pageNumber} paperId={paperId} pdfDocument={pdfDocument} meta={meta} zoom={zoom} scrollRoot={containerRef.current!} onRendered={pageRendered} onRenderError={renderError} annotations={annotations.filter((annotation) => annotation.anchor.page === meta.pageNumber)} focusedAnnotationId={focusedAnnotationId} draftAnchor={draftAnchor?.page === meta.pageNumber ? draftAnchor : undefined} onSelectAnnotation={onSelectAnnotation} />)}
      </div>
    </div>
  </div>
}

function anchorStyle(anchor: PdfAnchor, scale: number) {
  const pointSize = anchor.kind === 'point' ? 14 : 0
  return { left: anchor.x * scale - pointSize / 2, top: anchor.y * scale - pointSize / 2, width: Math.max(pointSize, anchor.width * scale), height: Math.max(pointSize, anchor.height * scale) }
}
