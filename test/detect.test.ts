import { expect, test } from 'vitest'
import { refineQuad } from '../src/lib/refine'
import { Tracker } from '../src/lib/track'
import type { Quad } from '../src/types'

const rect = (x: number, y: number, w = 0.6, h = 0.7): Quad => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]

test('khung xem trước: rung nhẹ thì đứng yên, nhảy một lần thì bỏ qua, mất thoáng qua thì giữ', () => {
  const t = new Tracker()
  t.push(rect(0.2, 0.15))
  for (let i = 0; i < 6; i++) t.push(rect(0.2 + (i % 2 ? 0.004 : -0.004), 0.15))
  expect(Math.abs(t.quad![0][0] - 0.2)).toBeLessThan(0.002)
  expect(t.still).toBeGreaterThanOrEqual(6)
  expect(t.push(rect(0.35, 0.3, 0.3, 0.3))![0][0]).toBeLessThan(0.21) // nhận nhầm một khung
  expect(t.push(null)).not.toBeNull()
  t.push(rect(0.35, 0.3)); expect(t.push(rect(0.35, 0.3))![0][0]).toBeCloseTo(0.35) // đổi thật
  for (let i = 0; i < 4; i++) t.push(null)
  expect(t.quad).toBeNull()
})

test('tinh chỉnh kéo góc lệch về đúng mép giấy', () => {
  const W = 600, H = 800, data = new Uint8ClampedArray(W * H * 4)
  const want = [[100, 120], [500, 120], [500, 680], [100, 680]]
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const paper = x >= 100 && x <= 500 && y >= 120 && y <= 680
    data.set(paper ? [230, 230, 225, 255] : [90, 70, 50, 255], (y * W + x) * 4)
  }
  const off = want.map(([x, y], i) => [(x + (i % 2 ? 9 : -11)) / 599, (y + (i < 2 ? 10 : -8)) / 799]) as Quad
  const got = refineQuad({ data, width: W, height: H }, off)
  got.forEach((p, i) => expect(Math.hypot(p[0] * 599 - want[i][0], p[1] * 799 - want[i][1])).toBeLessThan(3))
})
