// Mô hình AI nhìn ảnh 224 px nên góc còn lệch chừng 1%. Ở đây dò lại từng cạnh trên ảnh
// lớn hơn: tìm điểm đổi màu mạnh nhất hai bên cạnh, khớp đường thẳng rồi lấy giao điểm.
import type { Pt, Quad } from '../types'
import type { Raw } from './cvops'

type Line = [number, number, number] // ax + by = c, (a,b) có độ dài 1

function fit(pts: Pt[], tol: number): { line: Line; inliers: number } | null {
  let best: Pt[] = []
  // Thử mọi cặp điểm, giữ đường có nhiều điểm ủng hộ nhất (loại chữ, ngón tay, vân gỗ)
  for (let i = 0; i < pts.length; i++) for (let j = i + pts.length / 4; j < pts.length; j++) {
    const p = pts[i], q = pts[Math.floor(j)], len = Math.hypot(q[0] - p[0], q[1] - p[1])
    if (!len) continue
    const a = (q[1] - p[1]) / len, b = (p[0] - q[0]) / len, c = a * p[0] + b * p[1]
    const near = pts.filter(r => Math.abs(a * r[0] + b * r[1] - c) < tol)
    if (near.length > best.length) best = near
  }
  if (best.length < 2) return null
  const mx = best.reduce((s, p) => s + p[0], 0) / best.length, my = best.reduce((s, p) => s + p[1], 0) / best.length
  let xx = 0, xy = 0, yy = 0
  for (const [x, y] of best) { xx += (x - mx) ** 2; xy += (x - mx) * (y - my); yy += (y - my) ** 2 }
  const t = Math.atan2(2 * xy, xx - yy) / 2, a = -Math.sin(t), b = Math.cos(t)
  return { line: [a, b, a * mx + b * my], inliers: best.length }
}

function cross([a, b, c]: Line, [d, e, f]: Line): Pt | null {
  const det = a * e - b * d
  return Math.abs(det) < 1e-6 ? null : [(c * e - b * f) / det, (a * f - c * d) / det]
}

/** Chỉ nhận chỗ chỉnh khi cạnh đủ rõ; không rõ thì giữ nguyên kết quả của mô hình. */
export function refineQuad(img: Raw, quad: Quad, reach = 0.025): Quad {
  const { width: W, height: H, data } = img
  const q = quad.map(([x, y]) => [x * (W - 1), y * (H - 1)] as Pt)
  const R = Math.max(4, Math.round(reach * Math.max(W, H)))
  const px = (x: number, y: number, c: number) => data[(Math.round(y) * W + Math.round(x)) * 4 + c]
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x <= W - 1 && y <= H - 1
  const SAMPLES = 40

  const lines = q.map((p, i): { line: Line; moved: boolean } | null => {
    const n = q[(i + 1) % 4], len = Math.hypot(n[0] - p[0], n[1] - p[1])
    if (len < 8) return null
    const ux = (n[0] - p[0]) / len, uy = (n[1] - p[1]) / len, nx = uy, ny = -ux // pháp tuyến hướng ra ngoài
    const pts: Pt[] = []
    for (let s = 0; s < SAMPLES; s++) {
      const t = 0.08 + (0.84 * s) / (SAMPLES - 1)
      const cx = p[0] + (n[0] - p[0]) * t, cy = p[1] + (n[1] - p[1]) * t
      const found: { d: number; g: number }[] = []
      for (let d = -R; d <= R; d++) {
        const ax = cx + nx * (d - 2), ay = cy + ny * (d - 2), bx = cx + nx * (d + 2), by = cy + ny * (d + 2)
        if (!inside(ax, ay) || !inside(bx, by)) continue
        let g = 0
        for (let c = 0; c < 3; c++) g += Math.abs(px(ax, ay, c) - px(bx, by, c))
        found.push({ d, g })
      }
      const max = Math.max(0, ...found.map(f => f.g))
      if (max < 24) continue
      // Trong các bước đổi màu gần mạnh nhất, lấy bước gần dự đoán nhất
      const top = found.filter(f => f.g >= max * 0.75).sort((a, b) => Math.abs(a.d) - Math.abs(b.d))[0]
      const run = found.filter(f => Math.abs(f.d - top.d) <= 3 && f.g >= top.g * 0.9)
      const d = run.reduce((s, f) => s + f.d, 0) / run.length
      pts.push([cx + nx * d, cy + ny * d])
    }
    const r = pts.length >= SAMPLES / 2 ? fit(pts, Math.max(1.5, R / 8)) : null
    if (r && r.inliers >= SAMPLES * 0.45) return { line: r.line, moved: true }
    return { line: [-uy, ux, -uy * p[0] + ux * p[1]], moved: false }
  })

  return q.map((p, i) => {
    const a = lines[(i + 3) % 4], b = lines[i]
    const x = a && b && cross(a.line, b.line)
    const ok = x && Math.hypot(x[0] - p[0], x[1] - p[1]) < R * 2
    const [u, v] = ok ? x : p
    return [Math.max(0, Math.min(1, u / (W - 1))), Math.max(0, Math.min(1, v / (H - 1)))]
  }) as Quad
}
