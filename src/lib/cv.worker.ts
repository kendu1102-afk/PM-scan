/// <reference lib="webworker" />
import { detect, erase, render, type Raw, type RenderOpts } from './cvops'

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

self.onmessage = async (e: MessageEvent<{ id: number; url: string; img?: Raw; opts?: RenderOpts; mask?: Raw }>) => {
  const { id, url, img, opts, mask } = e.data
  try {
    const { cv } = await (ready ??= load(url).catch(err => { ready = undefined; throw err }))
    const out = !img ? null : mask ? erase(cv, img, mask) : opts ? render(cv, img, opts) : detect(cv, img)
    postMessage({ id, out }, out && 'data' in out ? [out.data.buffer] : [])
  } catch (err) {
    postMessage({ id, error: err instanceof Error ? err.message : `Lỗi xử lý ảnh (${String(err)})` })
  }
}
