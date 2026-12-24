/// <reference lib="webworker" />
import { scanDocument } from 'scanic'
import { detect, erase, render, type Raw, type RenderOpts } from './cvops'
import { validQuad } from './geometry'
import { refineQuad } from './refine'
import type { Quad } from '../types'

let ready: Promise<any> | undefined
async function load(url: string) {
  const res = await fetch(url)
  if (!res.ok) throw new Error('Không nạp được bộ xử lý ảnh')
  ;(0, eval)(await res.text()) // opencv.js là script kiểu cũ, không import trực tiếp được
  let cv = (self as any).cv
  if (cv.then) cv = await cv
  if (!cv.Mat) await new Promise<void>(f => (cv.onRuntimeInitialized = f))
  return { cv } // bọc lại: cv có .then nên trả thẳng sẽ bị await lặp
}

let weights: Promise<ArrayBuffer> | undefined
const model = (url: string) => (weights ??= fetch(new URL('../ml/doccornernet_lean.bin', url))
  .then(r => { if (!r.ok) throw new Error('Không nạp được mô hình dò mép giấy'); return r.arrayBuffer() })
  .catch(err => { weights = undefined; throw err }))

/** 4 góc theo mô hình AI, đã dò khít lại. null = không thấy tờ giấy. */
async function findPage(url: string, img: Raw): Promise<Quad | null> {
  const r = await scanDocument(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), {
    detector: 'ml', mode: 'detect', ml: { modelBytes: await model(url), minScore: 0.5 },
  })
  const c = r.success && r.corners
  if (!c) return null
  const quad = [c.topLeft, c.topRight, c.bottomRight, c.bottomLeft].map(p => [p.x / img.width, p.y / img.height]) as Quad
  // Co nhẹ vào trong: để nguyên đúng mép thì hay dính một vệt mặt bàn, in ra xấu và làm sai nhận dạng chữ
  const edge = refineQuad(img, quad)
  const cx = edge.reduce((t, p) => t + p[0], 0) / 4, cy = edge.reduce((t, p) => t + p[1], 0) / 4
  const fine = edge.map(([x, y]) => [x + (cx - x) * 0.008, y + (cy - y) * 0.008]) as Quad
  return validQuad(fine) ? fine : validQuad(quad) ? quad : null
}

self.onmessage = async (e: MessageEvent<{ id: number; url: string; img?: Raw; opts?: RenderOpts; mask?: Raw; live?: boolean }>) => {
  const { id, url, img, opts, mask, live } = e.data
  try {
    const opencv = () => (ready ??= load(url).catch(err => { ready = undefined; throw err }))
    let out: Raw | Quad | null = null
    if (!img) await Promise.all([opencv(), model(url)])
    else if (mask) out = erase((await opencv()).cv, img, mask)
    else if (opts) out = render((await opencv()).cv, img, opts)
    else {
      let failed = false
      out = await findPage(url, img).catch(err => { console.warn(err); failed = true; return null })
      // Ảnh đã chụp mà mô hình không thấy (hoặc máy không chạy được mô hình) thì thử cách dò đường viền.
      // Khi đang ngắm thì không, vì cách này hay bắt nhầm và làm khung nhảy.
      if (!out && (!live || failed)) out = detect((await opencv()).cv, img)
    }
    postMessage({ id, out }, out && 'data' in out ? [out.data.buffer] : [])
  } catch (err) {
    postMessage({ id, error: err instanceof Error ? err.message : `Lỗi xử lý ảnh (${String(err)})` })
  }
}
