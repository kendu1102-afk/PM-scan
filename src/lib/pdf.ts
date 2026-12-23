import type { Page } from '../types'
import fontUrl from '../assets/pdf-text.ttf?url' // DejaVu Sans đã cắt còn chữ Latin, Việt, Hy Lạp và ký hiệu toán
import type { Store } from './db'
import { canvas, ctx2d, draw, makePage, rendered, toBlob } from './imaging'

export type Paper = 'fit' | 'A4' | 'A3' | 'Letter'
export interface PdfOpts { paper: Paper; quality: 'high' | 'medium' | 'low'; password?: string; watermark?: string; margin?: boolean }
export const DEFAULT_PDF: PdfOpts = { paper: 'A4', quality: 'high' }
const PAPER = { A4: [595.28, 841.89], A3: [841.89, 1190.55], Letter: [612, 792] }
const QUALITY = { high: [3500, 0.85], medium: [1900, 0.72], low: [1250, 0.55] } as const

/** Ảnh trang ở mức chất lượng đã chọn, có đóng dấu chìm nếu cần. */
export async function pageJpeg(store: Store, p: Page, q: PdfOpts['quality'], watermark?: string): Promise<{ blob: Blob; w: number; h: number }> {
  const c = await draw((await rendered(store, p)).full, QUALITY[q][0])
  if (watermark) {
    const g = ctx2d(c), size = Math.max(c.width, c.height) / 28
    g.translate(c.width / 2, c.height / 2)
    g.rotate(-Math.PI / 5)
    g.font = `700 ${size}px Roboto, "Segoe UI", "DejaVu Sans", sans-serif`
    g.fillStyle = 'rgba(90,90,90,.2)'
    g.textAlign = 'center'
    const dx = g.measureText(watermark).width + size * 3, R = Math.hypot(c.width, c.height) / 2
    for (let y = -R; y < R; y += size * 5) for (let x = -Math.ceil(R / dx) * dx; x < R + dx; x += dx) g.fillText(watermark, x, y)
  }
  return { blob: await toBlob(c, 'image/jpeg', QUALITY[q][1]), w: c.width, h: c.height }
}

export async function buildPdf(store: Store, title: string, pages: Page[], o: PdfOpts, onPage?: (i: number) => void): Promise<Blob> {
  const L = await import('@cantoo/pdf-lib')
  const pdf = await L.PDFDocument.create()
  pdf.setTitle(title); pdf.setCreator('Hiếu Scan'); pdf.setProducer('Hiếu Scan')
  let font: import('@cantoo/pdf-lib').PDFFont | undefined
  if (pages.some(p => p.words?.length)) {
    pdf.registerFontkit((await import('@pdf-lib/fontkit')).default as any)
    font = await pdf.embedFont(await (await fetch(fontUrl)).arrayBuffer())
  }
  for (const [i, p] of pages.entries()) {
    onPage?.(i)
    const img = await pageJpeg(store, p, o.quality, o.watermark)
    const land = img.w > img.h
    let [W, H] = o.paper === 'fit'
      ? [595.28 * (land ? img.w / img.h : 1), 595.28 * (land ? 1 : img.h / img.w)]
      : PAPER[o.paper]
    if (o.paper !== 'fit' && land) [W, H] = [H, W]
    const m = o.margin ? 28 : 0
    const k = Math.min((W - 2 * m) / img.w, (H - 2 * m) / img.h)
    const w = img.w * k, h = img.h * k, x0 = (W - w) / 2, y0 = (H - h) / 2
    const page = pdf.addPage([W, H])
    page.drawImage(await pdf.embedJpg(await img.blob.arrayBuffer()), { x: x0, y: y0, width: w, height: h })
    if (font && p.words?.length) {
      // Lớp chữ ẩn đè lên ảnh: tìm kiếm và bôi đen sao chép được trong PDF
      page.setFont(font)
      const key = (page as any).fontKey
      const ops = [L.pushGraphicsState(), L.beginText(), L.setTextRenderingMode(L.TextRenderingMode.Invisible)]
      for (const { t, b } of p.words) {
        const size = Math.max(2, (b[3] - b[1]) * h * 0.85)
        const width = font.widthOfTextAtSize(t, size)
        if (!width) continue
        ops.push(
          L.setFontAndSize(key, size),
          L.setCharacterSqueeze(((b[2] - b[0]) * w * 100) / width),
          L.setTextMatrix(1, 0, 0, 1, x0 + b[0] * w, y0 + (1 - b[3]) * h + size * 0.18),
          L.showText(font.encodeText(t + ' ')),
        )
      }
      page.pushOperators(...ops, L.endText(), L.popGraphicsState())
    }
  }
  if (o.password) pdf.encrypt({ userPassword: o.password, ownerPassword: crypto.randomUUID() })
  return new Blob([(await pdf.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
}

/** Nhập PDF có sẵn: mỗi trang thành một trang ảnh. */
export async function importPdf(store: Store, file: Blob, askPassword: () => Promise<string | null>, onPage?: (i: number, n: number) => void): Promise<Page[]> {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
  lib.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  task.onPassword = async (retry: (p: string) => void) => {
    const p = await askPassword()
    p === null ? task.destroy() : retry(p)
  }
  const pdf = await task.promise
  const out: Page[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    onPage?.(i, pdf.numPages)
    const page = await pdf.getPage(i), v1 = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: 2400 / Math.max(v1.width, v1.height) })
    const c = canvas(viewport.width, viewport.height)
    await page.render({ canvas: c, canvasContext: ctx2d(c), viewport, background: '#fff' }).promise
    out.push(await makePage(store, c, { crop: false, filter: 'original' }))
    page.cleanup()
  }
  await task.destroy()
  return out
}
