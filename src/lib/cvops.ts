// Phép xử lý ảnh bằng OpenCV. Không dùng DOM để chạy được cả trong Web Worker lẫn test Node.
import type { Filter, Pt, Quad } from '../types'

export interface Raw { data: Uint8ClampedArray; width: number; height: number }
export interface RenderOpts { quad: Quad; rot: number; filter: Filter | 'ocr'; bright: number; contrast: number; outW: number; outH: number }

/** Gom các Mat để luôn giải phóng: bộ nhớ WASM không tự thu hồi. */
function scope<T>(fn: (own: <M extends { delete(): void }>(m: M) => M) => T): T {
  const all: { delete(): void }[] = []
  try {
    return fn(m => (all.push(m), m))
  } finally {
    for (const m of all) m.delete()
  }
}

function order(pts: Pt[]): Quad {
  const c = [pts.reduce((s, p) => s + p[0], 0) / 4, pts.reduce((s, p) => s + p[1], 0) / 4]
  const s = [...pts].sort((a, b) => Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0]))
  // Góc trên-trái là góc có x + y nhỏ nhất
  let k = 0
  s.forEach((p, i) => { if (p[0] + p[1] < s[k][0] + s[k][1]) k = i })
  return [0, 1, 2, 3].map(i => s[(k + i) % 4]) as Quad
}

/** 1 = bốn góc vuông; giảm dần khi méo. */
function squareness(q: Pt[]): number {
  let worst = 0
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4]
    const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]]
    worst = Math.max(worst, Math.abs((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]) || 1)))
  }
  return 1 - worst
}

/** Tìm 4 mép tờ giấy. Trả về null nếu không chắc chắn. */
export function detect(cv: any, img: Raw): Quad | null {
  return scope(own => {
    const src = own(cv.matFromImageData(img))
    const k = Math.min(1, 480 / Math.max(img.width, img.height))
    const small = own(new cv.Mat())
    cv.resize(src, small, new cv.Size(Math.round(img.width * k), Math.round(img.height * k)), 0, 0, cv.INTER_AREA)
    const W = small.cols, H = small.rows
    const gray = own(new cv.Mat()), rgb = own(new cv.Mat()), hsv = own(new cv.Mat())
    cv.cvtColor(small, gray, cv.COLOR_RGBA2GRAY)
    cv.cvtColor(small, rgb, cv.COLOR_RGBA2RGB)
    cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV)
    const planes = own(new cv.MatVector())
    cv.split(hsv, planes)
    const sat = own(planes.get(1))
    const k3 = own(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)))
    const k9 = own(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9)))

    let best: { q: Pt[]; score: number } | null = null
    const search = (bin: any) => scope(own2 => {
      const contours = own2(new cv.MatVector()), hier = own2(new cv.Mat())
      cv.findContours(bin, contours, hier, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
      for (let i = 0; i < contours.size(); i++) scope(own3 => {
        const c = own3(contours.get(i))
        const box = cv.boundingRect(c)
        if (box.width * box.height < 0.12 * W * H) return
        const hull = own3(new cv.Mat()), ap = own3(new cv.Mat())
        cv.convexHull(c, hull)
        const per = cv.arcLength(hull, true)
        for (const eps of [0.02, 0.035, 0.05]) {
          cv.approxPolyDP(hull, ap, eps * per, true)
          if (ap.rows === 4) break
        }
        if (ap.rows !== 4) return
        const q = order([0, 1, 2, 3].map(j => [ap.data32S[j * 2], ap.data32S[j * 2 + 1]] as Pt))
        const area = cv.contourArea(ap) / (W * H)
        const sq = squareness(q)
        // Dính đủ 4 mép ảnh thì đó là khung ảnh, không phải tờ giấy
        const onEdge = q.filter(p => (p[0] < 4 || p[0] > W - 5) && (p[1] < 4 || p[1] > H - 5)).length
        if (area < 0.12 || sq < 0.45 || onEdge >= 3) return
        const fill = cv.contourArea(hull) / (area * W * H) // đường bao thật có khớp tứ giác không
        const score = area * sq * Math.min(fill, 1 / fill)
        if (!best || score > best.score) best = { q, score }
      })
    })

    for (const ch of [gray, sat]) {
      const blur = own(new cv.Mat()), bin = own(new cv.Mat())
      cv.morphologyEx(ch, blur, cv.MORPH_CLOSE, k9) // xóa chữ trên trang để chỉ còn mép giấy
      cv.GaussianBlur(blur, blur, new cv.Size(5, 5), 0)
      for (const [lo, hi] of [[20, 60], [50, 150]]) {
        cv.Canny(blur, bin, lo, hi)
        cv.dilate(bin, bin, k3)
        search(bin)
      }
      cv.threshold(blur, bin, 0, 255, (ch === sat ? cv.THRESH_BINARY_INV : cv.THRESH_BINARY) + cv.THRESH_OTSU)
      cv.morphologyEx(bin, bin, cv.MORPH_OPEN, k9)
      search(bin)
    }
    const found = best as { q: Pt[]; score: number } | null
    if (!found) return null
    // Co vào 2 px: nét mép đã bị làm dày khi dò, để nguyên sẽ dính viền mặt bàn
    const cx = found.q.reduce((s, p) => s + p[0], 0) / 4, cy = found.q.reduce((s, p) => s + p[1], 0) / 4
    return found.q.map(([x, y]) => [Math.min(1, (x + 2 * Math.sign(cx - x)) / (W - 1)), Math.min(1, (y + 2 * Math.sign(cy - y)) / (H - 1))]) as Quad
  })
}

/** Chia cho nền giấy ước lượng: xóa bóng tay, bóng đổ và ánh sáng lệch. */
function flatten(cv: any, src: any, dst: any) {
  scope(own => {
    const small = own(new cv.Mat()), bg = own(new cv.Mat())
    const k = Math.min(1, 700 / Math.max(src.cols, src.rows))
    cv.resize(src, small, new cv.Size(Math.max(1, Math.round(src.cols * k)), Math.max(1, Math.round(src.rows * k))), 0, 0, cv.INTER_AREA)
    const el = own(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(9, 9)))
    cv.dilate(small, small, el)
    cv.medianBlur(small, small, 31)
    cv.resize(small, bg, new cv.Size(src.cols, src.rows), 0, 0, cv.INTER_LINEAR)
    cv.divide(src, bg, dst, 255)
  })
}

function levels(cv: any, m: any, fn: (v: number) => number) {
  scope(own => {
    const lut = own(new cv.Mat(1, 256, cv.CV_8U))
    for (let i = 0; i < 256; i++) lut.data[i] = Math.max(0, Math.min(255, Math.round(fn(i))))
    cv.LUT(m, lut, m)
  })
}

/** Xóa đường kẻ bảng: Tesseract coi ô có viền là hình vẽ nên bỏ qua chữ bên trong. */
function eraseRules(cv: any, gray: any) {
  scope(own => {
    const ink = own(new cv.Mat()), lines = own(new cv.Mat()), part = own(new cv.Mat())
    cv.adaptiveThreshold(gray, ink, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, 25, 12)
    const n = Math.round(Math.max(gray.cols, gray.rows) / 45)
    lines.create(gray.rows, gray.cols, cv.CV_8U)
    lines.setTo(new cv.Scalar(0))
    for (const [w, h] of [[n, 1], [1, n]]) {
      const el = own(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(w, h)))
      // Nới theo chiều ngang nét kẻ trước để bắt được đường hơi nghiêng
      const thick = own(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(w > 1 ? 1 : 3, h > 1 ? 1 : 3)))
      cv.dilate(ink, part, thick)
      cv.morphologyEx(part, part, cv.MORPH_OPEN, el)
      cv.bitwise_or(lines, part, lines)
    }
    cv.dilate(lines, lines, own(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3))))
    gray.setTo(new cv.Scalar(255), lines)
  })
}

/** Xóa vùng đã tô (mask khác 0) bằng cách lấp từ xung quanh. */
export function erase(cv: any, img: Raw, mask: Raw): Raw {
  return scope(own => {
    const src = own(cv.matFromImageData(img)), mk = own(cv.matFromImageData(mask)), m = own(new cv.Mat()), one = own(new cv.Mat())
    cv.cvtColor(src, m, cv.COLOR_RGBA2RGB)
    cv.cvtColor(mk, one, cv.COLOR_RGBA2GRAY)
    cv.threshold(one, one, 40, 255, cv.THRESH_BINARY)
    cv.inpaint(m, one, m, 5, cv.INPAINT_TELEA)
    cv.cvtColor(m, m, cv.COLOR_RGB2RGBA)
    return { data: new Uint8ClampedArray(m.data), width: m.cols, height: m.rows }
  })
}

export function render(cv: any, img: Raw, o: RenderOpts): Raw {
  return scope(own => {
    const src = own(cv.matFromImageData(img)), m = own(new cv.Mat())
    const pts = own(cv.matFromArray(4, 1, cv.CV_32FC2, o.quad.flatMap(([x, y]) => [x * img.width, y * img.height])))
    const to = own(cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, o.outW, 0, o.outW, o.outH, 0, o.outH]))
    const M = own(cv.getPerspectiveTransform(pts, to))
    cv.warpPerspective(src, m, M, new cv.Size(o.outW, o.outH), cv.INTER_LINEAR, cv.BORDER_REPLICATE)
    cv.cvtColor(m, m, cv.COLOR_RGBA2RGB)

    if (o.filter === 'magic' || o.filter === 'light') {
      const flat = own(new cv.Mat())
      flatten(cv, m, flat)
      if (o.filter === 'light') cv.addWeighted(m, 0.35, flat, 0.65, 0, m)
      else {
        flat.copyTo(m)
        levels(cv, m, v => ((v - 50) / 180) * 255)
      }
    } else if (o.filter === 'eco' || o.filter === 'invert') {
      cv.cvtColor(m, m, cv.COLOR_RGB2GRAY)
      flatten(cv, m, m)
      // Tiết kiệm mực: nét chữ nhạt đi còn 60%. Đảo ngược: chữ sáng trên nền tối.
      const ink = (v: number) => ((v - 40) / 190) * 255
      levels(cv, m, o.filter === 'eco' ? v => 255 - (255 - Math.max(0, Math.min(255, ink(v)))) * 0.6 : v => 255 - ink(v))
    } else if (o.filter === 'gray' || o.filter === 'bw' || o.filter === 'ocr') {
      cv.cvtColor(m, m, cv.COLOR_RGB2GRAY)
      flatten(cv, m, m)
      if (o.filter === 'ocr') eraseRules(cv, m)
      else if (o.filter === 'gray') levels(cv, m, v => ((v - 40) / 190) * 255)
      else {
        const tmp = own(new cv.Mat())
        const otsu = cv.threshold(m, tmp, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU)
        // Giữ ngưỡng trong khoảng hợp lý để trang gần trắng không biến thành nhiễu
        const t = Math.max(150, Math.min(210, typeof otsu === 'number' ? otsu + 15 : 185))
        cv.threshold(m, m, t, 255, cv.THRESH_BINARY)
      }
    }
    if (o.bright || o.contrast) {
      const c = o.contrast >= 0 ? 1 + o.contrast / 50 : 1 + o.contrast / 125
      levels(cv, m, v => (v - 128) * c + 128 + o.bright * 1.2)
    }
    if (o.rot) cv.rotate(m, m, o.rot === 90 ? cv.ROTATE_90_CLOCKWISE : o.rot === 180 ? cv.ROTATE_180 : cv.ROTATE_90_COUNTERCLOCKWISE)
    cv.cvtColor(m, m, m.channels() === 1 ? cv.COLOR_GRAY2RGBA : cv.COLOR_RGB2RGBA)
    return { data: new Uint8ClampedArray(m.data), width: m.cols, height: m.rows }
  })
}
