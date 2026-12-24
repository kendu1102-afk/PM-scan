// Giữ khung xem trước đứng yên giữa các khung hình.
import type { Quad } from '../types'

const gap = (a: Quad, b: Quad) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])))

export class Tracker {
  quad: Quad | null = null
  private pending: Quad | null = null
  private lost = 0
  still = 0

  push(next: Quad | null): Quad | null {
    if (!next) {
      this.still = 0
      this.pending = null
      if (++this.lost >= 4) this.quad = null // mất vài khung hình thì chưa vội bỏ
      return this.quad
    }
    this.lost = 0
    const d = this.quad ? gap(this.quad, next) : Infinity
    if (d < 0.06) {
      // Rung nhẹ thì làm mượt, lệch ít thì gần như đứng yên
      const k = d < 0.008 ? 0.2 : d < 0.025 ? 0.5 : 0.8
      this.quad = this.quad!.map((p, i) => [p[0] + (next[i][0] - p[0]) * k, p[1] + (next[i][1] - p[1]) * k]) as Quad
      this.still = d < 0.015 ? this.still + 1 : 0
      this.pending = null
    } else {
      // Nhảy xa: chỉ tin khi hai khung liên tiếp cùng thấy một chỗ
      if (!this.quad || (this.pending && gap(this.pending, next) < 0.04)) { this.quad = next; this.pending = null }
      else this.pending = next
      this.still = 0
    }
    return this.quad
  }
}
