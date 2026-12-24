import type { Annot, Page, Pt, Quad } from '../types'

export const FULL_QUAD: Quad = [[0, 0], [1, 0], [1, 1], [0, 1]]

/** Ma trận phối cảnh 3x3 (8 hệ số) đưa 4 điểm src về 4 điểm dst. */
export function homography(src: Pt[], dst: Pt[]): number[] {
  const m: number[][] = []
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i]
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v])
  }
  for (let c = 0; c < 8; c++) {
    let p = c
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r
    ;[m[c], m[p]] = [m[p], m[c]]
    if (Math.abs(m[c][c]) < 1e-12) throw new Error('Bốn góc không hợp lệ')
    for (let r = 0; r < 8; r++) {
      if (r === c) continue
      const f = m[r][c] / m[c][c]
      for (let k = c; k < 9; k++) m[r][k] -= f * m[c][k]
    }
  }
  return m.map((row, i) => row[8] / row[i])
}

export function project(h: number[], [x, y]: Pt): Pt {
  const w = h[6] * x + h[7] * y + 1
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Kích thước trang sau khi nắn phẳng, trước khi xoay (px). */
export function flatSize(p: Pick<Page, 'w' | 'h' | 'quad'>): [number, number] {
  const q = p.quad.map(([x, y]) => [x * p.w, y * p.h] as Pt)
  return [
    Math.max(1, Math.round(Math.max(dist(q[0], q[1]), dist(q[3], q[2])))),
    Math.max(1, Math.round(Math.max(dist(q[0], q[3]), dist(q[1], q[2])))),
  ]
}

export function pageSize(p: Pick<Page, 'w' | 'h' | 'quad' | 'rot'>): [number, number] {
  const [w, h] = flatSize(p)
  return p.rot % 180 ? [h, w] : [w, h]
}

const rotate = ([x, y]: Pt, rot: number): Pt =>
  rot === 90 ? [1 - y, x] : rot === 180 ? [1 - x, 1 - y] : rot === 270 ? [y, 1 - x] : [x, y]

/** Tứ giác phải lồi và đủ lớn, nếu không ảnh nắn ra sẽ hỏng. */
export function validQuad(q: Quad): boolean {
  let area = 0
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4]
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 1e-5) return false
    area += a[0] * b[1] - b[0] * a[1]
  }
  return area / 2 > 0.002
}

/** Khi đổi khung cắt hoặc xoay, dời chú thích theo để vẫn nằm đúng chỗ trên giấy. */
export function remapAnnots(from: Page, to: Page): Annot[] {
  if (!from.annots.length) return []
  const back = homography(FULL_QUAD, from.quad)
  const fwd = homography(to.quad, FULL_QUAD)
  const map = (p: Pt): Pt => rotate(project(fwd, project(back, rotate(p, (360 - from.rot) % 360))), to.rot)
  const [fw, fh] = pageSize(from), [tw, th] = pageSize(to)
  const fl = Math.max(fw, fh), tl = Math.max(tw, th)
  // Tỉ lệ và góc quay cục bộ quanh một điểm
  const local = (p: Pt) => {
    const d = 0.01 * fl
    const a = map(p), b = map([p[0] + d / fw, p[1]])
    const dx = (b[0] - a[0]) * tw, dy = (b[1] - a[1]) * th
    return { at: a, scale: (Math.hypot(dx, dy) / d) * (fl / tl), turn: (Math.atan2(dy, dx) * 180) / Math.PI }
  }
  return from.annots.map((a): Annot => {
    if (a.type === 'box') return { ...a, pts: a.pts.map(map) }
    if (a.type === 'pen' || a.type === 'erase') return { ...a, pts: a.pts.map(map), size: a.size * local(a.pts[0]).scale }
    const l = local(a.at)
    return a.type === 'text'
      ? { ...a, at: l.at, size: a.size * l.scale, angle: a.angle + l.turn }
      : { ...a, at: l.at, w: a.w * l.scale, angle: a.angle + l.turn }
  })
}

/** Tách ảnh chụp sách mở thành trang trái và trang phải. */
export function splitBook(q: Quad): [Quad, Quad] {
  const h = homography(FULL_QUAD, q)
  const top = project(h, [0.5, 0]), bottom = project(h, [0.5, 1])
  return [[q[0], top, bottom, q[3]], [top, q[1], q[2], bottom]]
}
