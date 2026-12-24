import { createRequire } from 'node:module'
import { beforeAll, expect, test } from 'vitest'
import { detect, erase, render, type Raw } from '../src/lib/cvops'
import { flatSize, FULL_QUAD, pageSize, remapAnnots, splitBook, validQuad } from '../src/lib/geometry'
import type { Page, Pt, Quad } from '../src/types'

let cv: any
beforeAll(async () => {
  cv = createRequire(import.meta.url)('@techstark/opencv-js')
  if (cv.then) cv = await cv
  if (!cv.Mat) await new Promise<void>(f => (cv.onRuntimeInitialized = f))
}, 30000)

/** Tờ giấy có chữ, đặt nghiêng trên mặt bàn, có bóng đổ và nhiễu. */
function photo(q: Pt[], o: { bg: number[]; shadow?: number; paper?: number }): Raw {
  const W = 1200, H = 1600, w = 800, h = 1130
  const paper = new cv.Mat(h, w, cv.CV_8UC4, [o.paper ?? 235, o.paper ?? 235, (o.paper ?? 235) - 5, 255])
  for (let y = 90; y < h - 80; y += 34) for (let x = 70; x < w - 90; x += 62)
    cv.rectangle(paper, new cv.Point(x, y), new cv.Point(x + 46, y + 10), [30, 30, 40, 255], -1)
  const out = new cv.Mat(H, W, cv.CV_8UC4, [...o.bg, 255])
  const s = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w, 0, w, h, 0, h]), d = cv.matFromArray(4, 1, cv.CV_32FC2, q.flat())
  const M = cv.getPerspectiveTransform(s, d)
  cv.warpPerspective(paper, out, M, new cv.Size(W, H), cv.INTER_LINEAR, cv.BORDER_TRANSPARENT)
  const data = new Uint8ClampedArray(out.data)
  let seed = 7
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % W, noise = ((seed = (seed * 16807) % 2147483647) % 13) - 6
    const k = 1 - (o.shadow ?? 0) * (x / W)
    for (let c = 0; c < 3; c++) data[i + c] = data[i + c] * k + noise
  }
  for (const m of [paper, out, s, d, M]) m.delete()
  return { data, width: W, height: H }
}
const Q: Pt[] = [[190, 210], [1010, 150], [1080, 1400], [130, 1340]]
const err = (got: Quad | null, want: Pt[]) => got ? Math.max(...got.map((p, i) => Math.hypot(p[0] * 1200 - want[i][0], p[1] * 1600 - want[i][1]))) : Infinity

test.each([
  ['bàn gỗ tối', { bg: [92, 64, 42] }],
  ['bàn xám, bóng đổ 50%', { bg: [120, 120, 118], shadow: 0.5 }],
  ['bàn sáng gần màu giấy', { bg: [200, 196, 190] }],
])('dò mép: %s', (_n, o) => {
  expect(err(detect(cv, photo(Q, o)), Q)).toBeLessThan(14)
})

test('không có tờ giấy thì không đoán bừa', () => {
  expect(detect(cv, photo([[0, 0], [1, 0], [1, 1], [0, 1]], { bg: [110, 110, 110] }))).toBeNull()
})

const lum = (r: Raw, x: number, y: number) => { const i = (Math.round(y * r.height) * r.width + Math.round(x * r.width)) * 4; return (r.data[i] + r.data[i + 1] + r.data[i + 2]) / 3 }

test.each(['magic', 'gray', 'bw', 'light', 'original'] as const)('nắn phẳng và lọc: %s', filter => {
  const img = photo(Q, { bg: [92, 64, 42], shadow: 0.5 })
  const quad = Q.map(([x, y]) => [x / 1200, y / 1600]) as Quad
  const r = render(cv, img, { quad, rot: 0, filter, bright: 0, contrast: 0, outW: 800, outH: 1130 })
  expect([r.width, r.height]).toEqual([800, 1130])
  const left = lum(r, 0.04, 0.5), right = lum(r, 0.96, 0.5), ink = lum(r, 90 / 800, 95 / 1130)
  if (filter === 'original') return expect(left - right).toBeGreaterThan(50)
  expect(left).toBeGreaterThan(filter === 'light' ? 200 : 240)
  if (filter !== 'light') expect(right).toBeGreaterThan(240) // hết bóng đổ
  expect(ink).toBeLessThan(110)
})

test('xoay trang: kích thước và nội dung đúng chiều', () => {
  const img: Raw = { width: 40, height: 20, data: new Uint8ClampedArray(3200).fill(255) }
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) img.data.set([0, 0, 0, 255], (y * 40 + x) * 4)
  const at = (rot: number) => render(cv, img, { quad: FULL_QUAD, rot, filter: 'original', bright: 0, contrast: 0, outW: 40, outH: 20 })
  expect([at(90).width, at(90).height]).toEqual([20, 40])
  expect(lum(at(90), 0.9, 0.05)).toBeLessThan(20) // góc trên-trái chuyển sang trên-phải
  expect(lum(at(180), 0.9, 0.9)).toBeLessThan(20)
  expect(lum(at(270), 0.05, 0.95)).toBeLessThan(20)
})

test('chú thích bám đúng vị trí khi xoay và cắt lại', () => {
  const p: Page = { id: '', blob: '', w: 1000, h: 2000, quad: FULL_QUAD, rot: 0, filter: 'original', bright: 0, contrast: 0,
    annots: [{ type: 'text', at: [0.25, 0.5], text: 'Km5', color: '', size: 0.05, angle: 0 }] }
  const r = remapAnnots(p, { ...p, rot: 90 })[0] as any
  expect(r.at[0]).toBeCloseTo(0.5); expect(r.at[1]).toBeCloseTo(0.25); expect(r.angle).toBeCloseTo(90); expect(r.size).toBeCloseTo(0.05)
  const cut: Page = { ...p, quad: [[0, 0], [0.5, 0], [0.5, 1], [0, 1]] }
  const c = remapAnnots(p, cut)[0] as any
  expect(c.at[0]).toBeCloseTo(0.5); expect(c.at[1]).toBeCloseTo(0.5); expect(c.size).toBeCloseTo(0.05)
  const back = remapAnnots({ ...p, rot: 90, annots: [r] }, p)[0] as any
  expect(back.at[0]).toBeCloseTo(0.25); expect(back.angle).toBeCloseTo(0)
  expect(pageSize({ ...p, rot: 90 })).toEqual([2000, 1000]); expect(flatSize(cut)).toEqual([500, 2000])
})

test('tách sách và kiểm tra khung cắt', () => {
  const [l, r] = splitBook(FULL_QUAD)
  expect(l[1]).toEqual([0.5, 0]); expect(r[0]).toEqual([0.5, 0]); expect(validQuad(l)).toBe(true)
  expect(validQuad([[0, 0], [1, 1], [1, 0], [0, 1]])).toBe(false)
})

test('xóa vết: chấm đen được lấp theo nền giấy, chỗ không tô giữ nguyên', () => {
  const W = 100, H = 100, data = new Uint8ClampedArray(W * H * 4).fill(230), mask = new Uint8ClampedArray(W * H * 4)
  const px = (a: Uint8ClampedArray, x: number, y: number, v: number) => a.set([v, v, v, 255], (y * W + x) * 4)
  for (let i = 3; i < data.length; i += 4) { data[i] = 255; mask[i] = 255 }
  for (let y = 45; y < 55; y++) for (let x = 45; x < 55; x++) px(data, x, y, 0)
  px(data, 5, 5, 0)
  for (let y = 42; y < 58; y++) for (let x = 42; x < 58; x++) px(mask, x, y, 255)
  const out = erase(cv, { data, width: W, height: H }, { data: mask, width: W, height: H })
  expect(out.data[(50 * W + 50) * 4]).toBeGreaterThan(215)
  expect(out.data[(5 * W + 5) * 4]).toBe(0)
})

test('lọc đảo ngược cho nền tối, tiết kiệm mực cho chữ nhạt hơn đen trắng', () => {
  const W = 200, H = 200, data = new Uint8ClampedArray(W * H * 4).fill(235)
  for (let y = 98; y < 102; y++) for (let x = 40; x < 160; x++) data.set([20, 20, 20, 255], (y * W + x) * 4)
  const run = (filter: 'eco' | 'invert') => render(cv, { data: data.slice(), width: W, height: H }, { quad: FULL_QUAD, rot: 0, filter, bright: 0, contrast: 0, outW: W, outH: H }).data
  const paper = (20 * W + 20) * 4, ink = (100 * W + 100) * 4
  const inv = run('invert'), eco = run('eco')
  expect(inv[paper]).toBeLessThan(40)
  expect(inv[ink]).toBeGreaterThan(215)
  expect(eco[paper]).toBeGreaterThan(215)
  expect(eco[ink]).toBeGreaterThan(70)
  expect(eco[ink]).toBeLessThan(160)
})
