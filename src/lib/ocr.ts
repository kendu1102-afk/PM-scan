import type { Page, Word } from '../types'
import { renderPage } from './imaging'
import type { Store } from './db'

let ready: Promise<import('tesseract.js').Worker> | undefined
async function start() {
  const { createWorker, PSM } = await import('tesseract.js')
  const at = (p: string) => new URL(p, document.baseURI).href
  const w = await createWorker(['vie', 'eng'], 1, {
    workerPath: at('tess/worker.min.js'), corePath: at('tess'), langPath: at('tess'),
    gzip: false, workerBlobURL: false, cacheMethod: 'none',
  })
  // Đọc trọn từng hàng ngang: bảng khối lượng ra đúng hàng thay vì bị tách theo cột
  await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_COLUMN })
  return w
}

/** Nhận dạng chữ Việt + Anh ngay trên máy, không gửi ảnh đi đâu. */
export async function ocrPage(store: Store, p: Page): Promise<{ text: string; words: Word[] }> {
  const w = await (ready ??= start().catch(e => { ready = undefined; throw new Error(`Không khởi động được nhận dạng chữ: ${e?.message ?? e}`) }))
  const c = await renderPage(store, { ...p, bright: 0, contrast: 0, annots: p.annots.filter(a => a.type === 'box') }, 2600, true, 'ocr')
  const { data } = await w.recognize(c, {}, { text: true, blocks: true })
  const words: Word[] = []
  let l = 0
  for (const b of data.blocks ?? []) for (const para of b.paragraphs) for (const line of para.lines) {
    for (const x of line.words) if (x.text.trim() && x.confidence > 20)
      words.push({ t: x.text, l, b: [x.bbox.x0 / c.width, x.bbox.y0 / c.height, x.bbox.x1 / c.width, x.bbox.y1 / c.height].map(v => +v.toFixed(4)) as Word['b'] })
    l++
  }
  return { text: data.text.trim(), words }
}
