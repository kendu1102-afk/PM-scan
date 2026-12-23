import type { Doc, Page } from '../types'
import type { Store } from './db'
import { canvas, ctx2d, draw, toBlob } from './imaging'
import { pageJpeg, type PdfOpts } from './pdf'
import { toGrid } from './table'

export interface OutFile { name: string; blob: Blob }
export const safeFile = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim() || 'Scan'

export async function toJpegs(store: Store, d: Doc, pages: Page[], q: PdfOpts['quality'], watermark?: string): Promise<OutFile[]> {
  const out: OutFile[] = []
  for (const [i, p] of pages.entries())
    out.push({ name: `${safeFile(d.name)}${pages.length > 1 ? `_${String(i + 1).padStart(2, '0')}` : ''}.jpg`, blob: (await pageJpeg(store, p, q, watermark)).blob })
  return out
}

/** Ghép dọc mọi trang thành một ảnh dài, tiện gửi Zalo. */
export async function toLongImage(store: Store, d: Doc, pages: Page[], watermark?: string): Promise<OutFile> {
  const imgs = []
  for (const p of pages) imgs.push(await pageJpeg(store, p, 'low', watermark))
  const W = Math.min(1100, 14000 / imgs.reduce((s, i) => s + i.h / i.w, 0)) // trình duyệt giới hạn khoảng 16000 px
  const c = canvas(W, imgs.reduce((s, i) => s + (i.h / i.w) * W, 0)), g = ctx2d(c)
  let y = 0
  for (const i of imgs) {
    const h = (i.h / i.w) * W
    g.drawImage(await draw(i.blob, 4000), 0, y, W, h)
    y += h
  }
  return { name: `${safeFile(d.name)}_anh dai.jpg`, blob: await toBlob(c, 'image/jpeg', 0.82) }
}

export async function toWord(d: Doc, pages: Page[]): Promise<OutFile> {
  const { Document, Packer, Paragraph, TextRun } = await import('docx')
  const children = pages.flatMap((p, i) => (p.text ?? '').split('\n').map((t, j) => new Paragraph({ pageBreakBefore: i > 0 && j === 0, children: [new TextRun(t)] })))
  const doc = new Document({ styles: { default: { document: { run: { font: 'Times New Roman', size: 26 } } } }, sections: [{ children }] })
  return { name: `${safeFile(d.name)}.docx`, blob: await Packer.toBlob(doc) }
}

/** Mọi ô để dạng chữ: "1.234" có thể là 1234 hoặc 1,234 nên không tự đoán số. */
export async function toExcel(d: Doc, pages: Page[]): Promise<OutFile> {
  const write = (await import('write-excel-file/browser')).default
  const sheets = pages.map((p, i) => ({
    sheet: `Trang ${i + 1}`,
    data: toGrid(p.words ?? []).map(r => r.map(v => (v ? { value: v, type: String as StringConstructor } : null))),
  }))
  for (const s of sheets) if (!s.data.length) s.data.push([null])
  return { name: `${safeFile(d.name)}.xlsx`, blob: await write(sheets as any).toBlob() }
}

export const toText = (d: Doc, pages: Page[]): OutFile =>
  ({ name: `${safeFile(d.name)}.txt`, blob: new Blob(['\ufeff' + pages.map(p => p.text ?? '').join('\n\n')], { type: 'text/plain;charset=utf-8' }) })
