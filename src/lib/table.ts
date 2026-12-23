import type { Word } from '../types'

const mid = (w: Word) => (w.b[1] + w.b[3]) / 2

/** Số cụm chữ cách nhau bởi khoảng trống rộng: dòng văn thường có 1 cụm, hàng của bảng có từ 2. */
function segments(row: Word[]) {
  const h = row.reduce((s, w) => s + w.b[3] - w.b[1], 0) / row.length
  return row.reduce((n, w, i) => n + (i && w.b[0] - row[i - 1].b[2] > h * 1.5 ? 1 : 0), 1)
}

/** Vị trí chia cột: các khe trắng dọc xuyên qua (gần) hết các hàng. */
function columnCuts(rows: Word[][]): number[] {
  const N = 500, cover = new Uint16Array(N), limit = Math.floor(rows.length * 0.12)
  for (const r of rows) {
    const hit = new Set<number>()
    for (const w of r) for (let i = Math.max(0, Math.floor(w.b[0] * N)); i < Math.min(N, Math.ceil(w.b[2] * N)); i++) hit.add(i)
    hit.forEach(i => cover[i]++)
  }
  const cuts: number[] = []
  let start = -1, seen = false
  for (let i = 0; i < N; i++) {
    if (cover[i] <= limit) { if (start < 0) start = i; continue }
    if (seen && start >= 0 && i - start >= 6) cuts.push((start + i) / 2 / N)
    start = -1
    seen = true
  }
  return cuts
}

/** Dựng lại hàng/cột từ vị trí chữ. Mỗi bảng trên trang được chia cột riêng, dòng văn nằm trọn ở ô đầu. */
export function toGrid(words: Word[]): string[][] {
  const rows: Word[][] = []
  for (const w of [...words].sort((a, b) => mid(a) - mid(b))) {
    const row = rows.at(-1)
    const y = row && row.reduce((s, x) => s + mid(x), 0) / row.length
    const h = row && row.reduce((s, x) => s + x.b[3] - x.b[1], 0) / row.length
    if (row && mid(w) - y! < h! * 0.55) row.push(w)
    else rows.push([w])
  }
  for (const r of rows) r.sort((a, b) => a.b[0] - b.b[0])

  // Một hàng đơn lẻ kẹp giữa bảng thường là chữ xuống dòng trong ô, chưa phải hết bảng
  const multi = rows.map(r => segments(r) > 1)
  const inTable = rows.map((_, i) => multi[i] || (multi[i - 1] && multi[i + 1]))
  const out: string[][] = []
  for (let i = 0; i < rows.length;) {
    if (!inTable[i]) { out.push([rows[i++].map(w => w.t).join(' ')]); continue }
    let end = i
    while (inTable[end]) end++
    const cuts = columnCuts(rows.slice(i, end))
    for (; i < end; i++) {
      const cells = Array<string>(cuts.length + 1).fill('')
      for (const w of rows[i]) {
        const c = cuts.filter(x => x < (w.b[0] + w.b[2]) / 2).length
        cells[c] = cells[c] ? `${cells[c]} ${w.t}` : w.t
      }
      out.push(cells)
    }
  }
  return out
}
