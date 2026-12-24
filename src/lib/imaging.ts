import type { Annot, Page, Quad } from '../types'
import type { Raw, RenderOpts } from './cvops'
import { uid, type Rendered, type Store } from './db'
import { flatSize, FULL_QUAD, validQuad } from './geometry'

const MAX_SIDE = 3500 // đủ khoảng 200 dpi cho khổ A3
const url = new URL('opencv/opencv.js', document.baseURI).href

let worker: Worker | undefined
let seq = 0
const waiting = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>()
function call(img?: Raw, opts?: RenderOpts, live?: boolean, mask?: Raw): Promise<any> {
  if (!worker) {
    worker = new Worker(new URL('./cv.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = e => {
      const w = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      e.data.error ? w?.fail(new Error(e.data.error)) : w?.ok(e.data.out)
    }
    worker.onerror = () => {
      for (const w of waiting.values()) w.fail(new Error('Bộ xử lý ảnh bị dừng, thử lại'))
      waiting.clear()
      worker?.terminate()
      worker = undefined
    }
  }
  return new Promise((ok, fail) => {
    const id = ++seq
    waiting.set(id, { ok, fail })
    worker!.postMessage({ id, url, img, opts, mask, live }, img ? [img.data.buffer] : [])
  })
}
export const warmUp = () => { call().catch(() => {}) }

export function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h))
  return c
}
export const ctx2d = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!
export const toBlob = (c: HTMLCanvasElement, type = 'image/jpeg', q = 0.88) =>
  new Promise<Blob>((ok, fail) => c.toBlob(b => (b ? ok(b) : fail(new Error('Không tạo được ảnh, máy có thể thiếu bộ nhớ'))), type, q))

export async function draw(src: Blob | HTMLVideoElement | HTMLCanvasElement, maxSide: number) {
  const bmp = src instanceof Blob ? await createImageBitmap(src, { imageOrientation: 'from-image' }) : null
  const s = bmp ?? (src as HTMLVideoElement | HTMLCanvasElement)
  const [w, h] = s instanceof HTMLVideoElement ? [s.videoWidth, s.videoHeight] : [s.width, s.height]
  const k = Math.min(1, maxSide / Math.max(w, h))
  const c = canvas(w * k, h * k), g = ctx2d(c)
  g.imageSmoothingQuality = 'high'
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(s, 0, 0, c.width, c.height)
  bmp?.close()
  return c
}
const raw = (c: HTMLCanvasElement): Raw => {
  const d = ctx2d(c).getImageData(0, 0, c.width, c.height)
  return { data: d.data as Uint8ClampedArray, width: d.width, height: d.height }
}

export const detectQuad = async (src: Blob | HTMLVideoElement | HTMLCanvasElement, live = false): Promise<Quad | null> =>
  call(raw(await draw(src, live ? 640 : 1000)), undefined, live)

/** Lưu ảnh gốc và tạo trang mới, tự dò mép giấy. */
export async function makePage(store: Store, src: Blob | HTMLVideoElement | HTMLCanvasElement, o: { crop?: boolean; filter?: Page['filter'] } = {}): Promise<Page> {
  const c = await draw(src, MAX_SIDE)
  const quad = o.crop === false ? null : await detectQuad(c).catch(() => null)
  const blob = await store.putBlob(await toBlob(c, 'image/jpeg', 0.9))
  return { id: uid(), blob, w: c.width, h: c.height, quad: quad && validQuad(quad) ? quad : FULL_QUAD, rot: 0, filter: o.filter ?? 'magic', bright: 0, contrast: 0, annots: [] }
}

export async function drawAnnots(g: CanvasRenderingContext2D, W: number, H: number, annots: Annot[], store: Store) {
  const L = Math.max(W, H)
  for (const a of annots) {
    if (a.type === 'erase') continue // đã xử lý lên điểm ảnh trong eraseSpots
    g.save()
    if (a.type === 'box' || a.type === 'pen') {
      g.beginPath()
      a.pts.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H)))
      if (a.type === 'box') { g.fillStyle = a.color; g.fill() }
      else {
        if (a.pts.length === 1) g.lineTo(a.pts[0][0] * W + 0.1, a.pts[0][1] * H)
        g.strokeStyle = a.color; g.lineWidth = a.size * L; g.lineCap = g.lineJoin = 'round'
        if (a.alpha < 1) { g.globalAlpha = a.alpha; g.globalCompositeOperation = 'multiply' }
        g.stroke()
      }
    } else {
      g.translate(a.at[0] * W, a.at[1] * H)
      g.rotate((a.angle * Math.PI) / 180)
      if (a.type === 'text') {
        g.fillStyle = a.color
        g.textAlign = 'center'; g.textBaseline = 'middle'
        g.font = `600 ${a.size * L}px Roboto, "Segoe UI", "DejaVu Sans", sans-serif`
        const lines = a.text.split('\n')
        lines.forEach((t, i) => g.fillText(t, 0, (i - (lines.length - 1) / 2) * a.size * L * 1.25))
      } else {
        const b = await store.getBlob(a.blob)
        if (b) {
          const bmp = await createImageBitmap(b), w = a.w * L, h = w / a.ratio
          g.drawImage(bmp, -w / 2, -h / 2, w, h)
          bmp.close()
        }
      }
    }
    g.restore()
  }
}

/** Xóa các vùng đã tô khỏi ảnh trang, trước khi vẽ chú thích. */
async function eraseSpots(c: HTMLCanvasElement, annots: Annot[]) {
  const spots = annots.filter(a => a.type === 'erase')
  if (!spots.length) return
  const mask = canvas(c.width, c.height), g = ctx2d(mask)
  g.fillStyle = '#000'
  g.fillRect(0, 0, c.width, c.height)
  g.strokeStyle = '#fff'; g.lineCap = g.lineJoin = 'round'
  for (const a of spots) {
    g.lineWidth = a.size * Math.max(c.width, c.height)
    g.beginPath()
    a.pts.forEach(([x, y], i) => (i ? g.lineTo(x * c.width, y * c.height) : g.moveTo(x * c.width, y * c.height)))
    g.lineTo(a.pts[a.pts.length - 1][0] * c.width + 0.1, a.pts[a.pts.length - 1][1] * c.height)
    g.stroke()
  }
  const out: Raw = await call(raw(c), undefined, false, raw(mask))
  ctx2d(c).putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, out.width, out.height), 0, 0)
}

export class MissingImage extends Error { constructor() { super('Ảnh gốc chưa tải về máy, hãy đồng bộ khi có mạng') } }

/** Dựng trang đã nắn, lọc, xoay và chú thích. */
export async function renderPage(store: Store, p: Page, maxSide = MAX_SIDE, annots = true, filter: RenderOpts['filter'] = p.filter): Promise<HTMLCanvasElement> {
  const blob = await store.getBlob(p.blob)
  if (!blob) throw new MissingImage()
  // Không cần giải mã cả ảnh lớn khi chỉ dựng bản xem nhanh
  const [fw, fh] = flatSize(p)
  const k = Math.min(1, maxSide / Math.max(fw, fh))
  const src = await draw(blob, Math.ceil(Math.max(p.w, p.h) * k))
  const out: Raw = await call(raw(src), { quad: p.quad, rot: p.rot, filter, bright: p.bright, contrast: p.contrast, outW: Math.max(1, Math.round(fw * k)), outH: Math.max(1, Math.round(fh * k)) })
  const c = canvas(out.width, out.height), g = ctx2d(c)
  g.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, out.width, out.height), 0, 0)
  await eraseSpots(c, p.annots) // luôn xóa, kể cả khi không vẽ chú thích
  if (annots) await drawAnnots(g, c.width, c.height, p.annots, store)
  return c
}

const renderKey = (p: Page) => JSON.stringify([p.blob, p.quad, p.rot, p.filter, p.bright, p.contrast, p.annots])
let queue: Promise<unknown> = Promise.resolve()

/** Bản dựng đầy đủ có lưu đệm. Dựng lần lượt từng trang để không tràn bộ nhớ điện thoại. */
export async function rendered(store: Store, p: Page): Promise<Rendered> {
  const key = renderKey(p)
  const hit = await store.getRender(p.id)
  if (hit?.key === key) return hit
  const job = queue.then(async () => {
    const again = await store.getRender(p.id)
    if (again?.key === key) return again
    const c = await renderPage(store, p)
    const r = { key, full: await toBlob(c), thumb: await toBlob(await draw(c, 480), 'image/jpeg', 0.8) }
    await store.putRender(p.id, r)
    return r
  })
  queue = job.catch(() => {})
  return job
}

/** Ghép hai mặt thẻ vào một trang A4 đúng kích thước thật (85,6 x 54 mm). */
export async function composeCard(store: Store, sides: Page[]): Promise<Page> {
  const mm = 10, c = canvas(210 * mm, 297 * mm), g = ctx2d(c)
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  for (const [i, s] of sides.entries()) {
    const img = await renderPage(store, s), up = img.height > img.width
    const w = (up ? 54 : 85.6) * mm, h = (up ? 85.6 : 54) * mm
    g.drawImage(img, (c.width - w) / 2, (i ? 160 : 50) * mm, w, h)
  }
  return makePage(store, c, { crop: false, filter: 'original' })
}
