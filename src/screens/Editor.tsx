import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Annot, Doc, Filter, Page, Pt, Quad, Signature } from '../types'
import { pickFiles } from '../actions'
import { FULL_QUAD, pageSize, remapAnnots, validQuad } from '../lib/geometry'
import { canvas, ctx2d, detectQuad, draw, drawAnnots, renderPage, toBlob } from '../lib/imaging'
import { back, go, store, useRecs } from '../state'
import { busy, fail, Icon, IconBtn, open, PageImg, prompt, toast, useUrl } from '../ui'
import { turn } from './DocScreen'

type Tab = 'view' | 'crop' | 'filter' | 'draw'
const FILTERS: [Filter, string][] = [['magic', 'Rõ nét'], ['bw', 'Đen trắng'], ['gray', 'Xám'], ['light', 'Dịu'], ['eco', 'Tiết kiệm mực'], ['invert', 'Đảo ngược'], ['original', 'Ảnh gốc']]

/** Khung vừa khít vùng xem, giữ đúng tỉ lệ. */
function useFit(ratio: number, zoom = 1) {
  const ref = useRef<HTMLDivElement>(null)
  const [s, set] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current!
    const f = () => {
      const W = el.clientWidth - 32, H = el.clientHeight - 32, w = Math.min(W, H * ratio) * zoom
      set({ width: w, height: w / ratio })
    }
    f()
    const o = new ResizeObserver(f)
    o.observe(el)
    return () => o.disconnect()
  }, [ratio, zoom])
  // Preact 11 không tự thêm đơn vị px
  return [ref, { ...s, css: { width: `${s.width}px`, height: `${s.height}px` } }] as const
}
const clamp = (v: number) => Math.max(0, Math.min(1, v))
const at = (e: PointerEvent, el: Element): Pt => { const r = el.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)] }

export function Editor({ docId, pageId, start: from }: { docId: string; pageId: string; start?: string }) {
  const doc = useRecs()?.find(r => r.id === docId) as Doc | undefined
  const page = doc?.pages.find(p => p.id === pageId)
  const [tab, setTab] = useState<Tab>('view')
  const [draft, setDraft] = useState<Page | null>(null)
  // Mở thẳng vào ký tên hoặc xóa vết từ Công cụ, máy ảnh
  useEffect(() => { if (page && (from === 'sign' || from === 'erase')) { setDraft(page); setTab('draw') } }, [!!page])
  if (!doc || !page) return null
  const i = doc.pages.indexOf(page), jump = (n: number) => go(`/doc/${docId}/p/${doc.pages[n].id}`, true)
  const start = (t: Tab) => { setDraft(page); setTab(t) }
  const stop = () => { setTab('view'); setDraft(null) }
  const save = async () => {
    if (tab === 'crop') {
      if (!validQuad(draft!.quad)) return toast('Khung cắt bị chéo hoặc quá nhỏ, kéo lại các góc')
      if (JSON.stringify(draft!.quad) !== JSON.stringify(page.quad) || draft!.rot !== page.rot)
        await store.updatePage(docId, pageId, p => { const n = { ...p, quad: draft!.quad, rot: draft!.rot, text: undefined, words: undefined }; return { ...n, annots: remapAnnots(p, n) } })
    } else if (tab === 'filter') await store.updatePage(docId, pageId, p => ({ ...p, filter: draft!.filter, bright: draft!.bright, contrast: draft!.contrast }))
    else {
      // Vùng che thay đổi thì bỏ chữ đã nhận dạng, kẻo chữ bị che vẫn nằm ẩn trong PDF
      const boxes = (a: Annot[]) => JSON.stringify(a.filter(x => x.type === 'box' || x.type === 'erase'))
      const redo = boxes(draft!.annots) !== boxes(page.annots)
      await store.updatePage(docId, pageId, p => ({ ...p, annots: draft!.annots, ...(redo && { text: undefined, words: undefined }) }))
    }
    stop()
  }
  const all = async () => {
    await store.updateDoc(docId, d => ({ ...d, pages: d.pages.map(p => ({ ...p, filter: draft!.filter, bright: draft!.bright, contrast: draft!.contrast })) }))
    toast(`Đã áp dụng cho ${doc.pages.length} trang`); stop()
  }
  return <div class={`screen${tab === 'view' ? '' : ' editing'}`}>
    {tab === 'view' && <header class="bar"><IconBtn n="back" label="Quay lại" onClick={back} /><h1>Trang {i + 1}/{doc.pages.length}</h1>
      <IconBtn n="left" label="Trang trước" disabled={!i} onClick={() => jump(i - 1)} /><IconBtn n="right" label="Trang sau" disabled={i === doc.pages.length - 1} onClick={() => jump(i + 1)} /></header>}
    {tab === 'view' && <><Viewer page={page} />
      <nav class="dock">
        <button onClick={() => start('crop')}><Icon n="crop" />Cắt</button>
        <button onClick={() => store.updatePage(docId, pageId, turn)}><Icon n="rotate" />Xoay</button>
        <button onClick={() => start('filter')}><Icon n="filter" />Màu</button>
        <button onClick={() => start('draw')}><Icon n="pen" />Ghi chú, ký</button>
      </nav></>}
    {tab === 'crop' && draft && <Crop page={draft} set={c => setDraft({ ...draft, ...c })} />}
    {tab === 'filter' && draft && <Colors page={draft} set={c => setDraft({ ...draft, ...c })} all={doc.pages.length > 1 ? all : undefined} />}
    {tab === 'draw' && draft && <Draw page={draft} set={annots => setDraft({ ...draft, annots })} from={from} />}
    {tab !== 'view' && <div class="confirm">
      <IconBtn n="close" label="Bỏ thay đổi" onClick={stop} /><h1>{{ crop: 'Cắt', filter: 'Bộ lọc', draw: 'Ghi chú' }[tab]}</h1><IconBtn n="check" label="Lưu" onClick={() => save().catch(fail)} />
    </div>}
  </div>
}

function Viewer({ page }: { page: Page }) {
  const [zoom, setZoom] = useState(1)
  const [w, h] = pageSize(page), [ref, box] = useFit(w / h, zoom)
  const pinch = useRef<[number, number] | null>(null)
  const span = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)
  useEffect(() => {
    const el = ref.current!
    // Cần passive: false để chặn trình duyệt tự phóng cả màn hình
    const move = (e: TouchEvent) => { if (e.touches.length === 2 && pinch.current) { e.preventDefault(); setZoom(Math.max(1, Math.min(6, (pinch.current[1] * span(e)) / pinch.current[0]))) } }
    el.addEventListener('touchmove', move, { passive: false })
    return () => el.removeEventListener('touchmove', move)
  }, [])
  return <div class="stage" ref={ref} onDblClick={() => setZoom(zoom > 1 ? 1 : 2.5)} onTouchStart={e => { if (e.touches.length === 2) pinch.current = [span(e), zoom] }} onTouchEnd={() => { pinch.current = null }}>
    <div class="fitbox" style={box.css}><PageImg page={page} full alt="Trang đã quét" /></div>
  </div>
}

/** Đổi điểm trên màn hình sang điểm trên ảnh gốc (chưa xoay) và ngược lại. */
const unturn = ([x, y]: Pt, rot: number): Pt => (rot === 90 ? [y, 1 - x] : rot === 180 ? [1 - x, 1 - y] : rot === 270 ? [1 - y, x] : [x, y])
const turned = (p: Pt, rot: number) => unturn(p, (360 - rot) % 360)

function Crop({ page, set }: { page: Page; set: (c: Partial<Page>) => void }) {
  const rot = page.rot, side = rot % 180 !== 0
  const [ref, box] = useFit(side ? page.h / page.w : page.w / page.h)
  const W = side ? box.height : box.width, H = side ? box.width : box.height // cỡ ảnh trước khi xoay
  const [blob, setBlob] = useState<Blob | null>(null), [drag, setDrag] = useState<number | null>(null)
  const area = useRef<HTMLDivElement>(null), url = useUrl(blob)
  useEffect(() => { store.getBlob(page.blob).then(b => setBlob(b ?? null)) }, [page.blob])
  const q = page.quad, mid = q.map((p, i): Pt => [(p[0] + q[(i + 1) % 4][0]) / 2, (p[1] + q[(i + 1) % 4][1]) / 2])
  const where = (e: PointerEvent) => unturn(at(e, area.current!), rot)
  const down = (e: PointerEvent) => {
    const [x, y] = where(e), near = (p: Pt) => Math.hypot((p[0] - x) * W, (p[1] - y) * H)
    const pts = [...q, ...mid], best = pts.reduce((b, p, i) => (near(p) < near(pts[b]) ? i : b), 0)
    if (near(pts[best]) > 48) return
    setDrag(best)
    ref.current!.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    if (drag === null) return
    const p = where(e), n = q.map(x => [...x]) as Quad
    if (drag < 4) n[drag] = p
    else for (const k of [drag - 4, (drag - 3) % 4]) n[k] = [clamp(n[k][0] + p[0] - mid[drag - 4][0]), clamp(n[k][1] + p[1] - mid[drag - 4][1])]
    set({ quad: n })
  }
  const f = drag === null ? null : drag < 4 ? q[drag] : mid[drag - 4], Z = 2.5
  const pt = ([x, y]: Pt) => `${x * W},${y * H}`
  const rotate = (by: number) => set({ rot: ((rot + by) % 360) as Page['rot'] })
  return <>
    <div class="stage fixed" ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)}>
      <div class="fitbox" ref={area} style={box.css}>
        <div class="turned" style={{ width: `${W}px`, height: `${H}px`, left: `${(box.width - W) / 2}px`, top: `${(box.height - H) / 2}px`, transform: `rotate(${rot}deg)` }}>
          {url && <img src={url} alt="Ảnh gốc" draggable={false} />}
          <svg><path fill="#0007" fill-rule="evenodd" d={`M0 0H${W}V${H}H0ZM${q.map(pt).join('L')}Z`} /><polygon points={q.map(pt).join(' ')} fill="none" stroke="#f5b700" stroke-width="2.5" />
            {mid.map(([x, y], i) => <circle key={`m${i}`} cx={x * W} cy={y * H} r="9" fill="#fff" stroke="#f5b700" stroke-width="3" />)}
            {q.map(([x, y], i) => <circle key={i} data-corner={i} cx={x * W} cy={y * H} r="13" fill="#fff" stroke="#f5b700" stroke-width="4" />)}</svg>
        </div>
      </div>
      {f && url && <div class="loupe" style={{ transform: `rotate(${rot}deg)`, ...(turned(f, rot)[0] < 0.5 ? { right: '8px' } : { left: '8px' }) }}>
        <img src={url} alt="" style={{ position: 'absolute', maxWidth: 'none', width: `${W * Z}px`, height: `${H * Z}px`, left: `${57 - f[0] * W * Z}px`, top: `${57 - f[1] * H * Z}px` }} />
        <svg viewBox="0 0 114 114" style={{ position: 'absolute', inset: 0 }}><path d="M57 40v34M40 57h34" stroke="#f5b700" stroke-width="2" /></svg></div>}
    </div>
    <nav class="dock">
      <button onClick={() => rotate(270)}><Icon n="undo" />Xoay trái</button>
      <button onClick={() => rotate(90)}><Icon n="rotate" />Xoay phải</button>
      <button onClick={async () => { const r = blob && await busy('Đang dò mép giấy…', () => detectQuad(blob)); r ? set({ quad: r }) : toast('Không thấy rõ mép giấy, hãy kéo tay') }}><Icon n="crop" />Tự động cắt</button>
      <button onClick={() => set({ quad: FULL_QUAD })}><Icon n="grid" />Cả ảnh</button>
    </nav>
  </>
}

const Slide = ({ label, v, min, max, on }: { label: string; v: number; min: number; max: number; on: (v: number) => void }) =>
  <label class="slide">{label}<input type="range" min={min} max={max} value={v} onInput={e => on(+e.currentTarget.value)} /><output>{v}</output></label>

/** Dựng trang xem trước; bỏ qua kết quả cũ khi người dùng đã đổi tiếp. */
function usePreview(page: Page, annots: boolean) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let live = true
    const t = setTimeout(() => renderPage(store, page, 1500, annots).then(c => {
      if (!live || !ref.current) return
      ref.current.width = c.width; ref.current.height = c.height
      ctx2d(ref.current).drawImage(c, 0, 0)
    }).catch(fail), 60)
    return () => { live = false; clearTimeout(t) }
  }, [page.filter, page.bright, page.contrast, JSON.stringify(page.annots.filter(a => a.type === 'erase'))])
  return ref
}

/** Ô xem trước nhỏ của từng bộ lọc. */
function FilterThumb({ page, filter }: { page: Page; filter: Filter }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let live = true
    renderPage(store, { ...page, filter, bright: 0, contrast: 0 }, 180, false).then(c => {
      if (!live || !ref.current) return
      ref.current.width = c.width; ref.current.height = c.height
      ctx2d(ref.current).drawImage(c, 0, 0)
    }).catch(e => console.error(e))
    return () => { live = false }
  }, [page.blob, filter])
  return <canvas ref={ref} aria-hidden="true" />
}

function Colors({ page, set, all }: { page: Page; set: (c: Partial<Page>) => void; all?: () => void }) {
  const [w, h] = pageSize(page), [ref, box] = useFit(w / h)
  const [before, setBefore] = useState(false)
  const cv = usePreview(before ? { ...page, filter: 'original', bright: 0, contrast: 0 } : page, true)
  return <>
    <div class="stage fixed" ref={ref}><div class="fitbox" style={box.css}><canvas ref={cv} /></div></div>
    <div class="tools">
      <div class="scroll filters">{FILTERS.map(([k, l]) => <button key={k} class={page.filter === k ? 'on' : ''} aria-pressed={page.filter === k} onClick={() => set({ filter: k })}><FilterThumb page={page} filter={k} /><span>{l}</span></button>)}</div>
      <Slide label="Độ sáng" v={page.bright} min={-100} max={100} on={bright => set({ bright })} />
      <Slide label="Tương phản" v={page.contrast} min={-100} max={100} on={contrast => set({ contrast })} />
      <div class="seg">
        <button class={before ? 'on' : ''} aria-pressed={before} onClick={() => setBefore(!before)}>So sánh với ảnh gốc</button>
        {all && <button onClick={all}>Áp dụng cho tất cả trang</button>}
      </div>
    </div>
  </>
}

const COLORS = ['#12389e', '#c4161c', '#111111', '#1c7a43', '#ffd400']
type Tool = 'move' | 'pen' | 'mark' | 'hide' | 'erase'

function Draw({ page, set, from }: { page: Page; set: (a: Annot[]) => void; from?: string }) {
  const [w, h] = pageSize(page), [ref, box] = useFit(w / h), base = usePreview(page, false), L = Math.max(w, h)
  const top = useRef<HTMLCanvasElement>(null), live = useRef<{ from: Pt; orig?: Pt; moved?: boolean } | null>(null)
  const [tool, setTool] = useState<Tool>(from === 'erase' ? 'erase' : 'pen'), [color, setColor] = useState(COLORS[0]), [size, setSize] = useState(4), [sel, setSel] = useState<number | null>(null)
  const [temp, setTemp] = useState<Annot | null>(null)
  const list = page.annots, cur = sel === null ? undefined : list[sel]

  useEffect(() => {
    let ok = true
    const k = Math.min(1, 1500 / L), c = canvas(w * k, h * k)
    drawAnnots(ctx2d(c), c.width, c.height, temp ? [...list, temp] : list, store).then(() => {
      if (!ok || !top.current) return
      top.current.width = c.width; top.current.height = c.height
      const g = ctx2d(top.current)
      g.drawImage(c, 0, 0)
      if (temp?.type === 'erase') { // vệt đỏ cho biết đang tô chỗ nào
        g.strokeStyle = 'rgba(220,40,40,.45)'; g.lineWidth = temp.size * Math.max(c.width, c.height); g.lineCap = g.lineJoin = 'round'
        g.beginPath()
        temp.pts.forEach(([x, y], i) => (i ? g.lineTo(x * c.width, y * c.height) : g.moveTo(x * c.width, y * c.height)))
        g.stroke()
      }
    })
    return () => { ok = false }
  }, [list, temp])

  const boxOf = (a: Annot) => a.type === 'image' ? [a.w * L, (a.w * L) / a.ratio]
    : a.type === 'text' ? [Math.max(...a.text.split('\n').map(t => t.length)) * a.size * L * 0.6, a.text.split('\n').length * a.size * L * 1.25] : [0, 0]
  const hit = ([x, y]: Pt) => list.findLastIndex(a => {
    if (a.type !== 'text' && a.type !== 'image') return false
    const dx = (x - a.at[0]) * w, dy = (y - a.at[1]) * h, r = (-a.angle * Math.PI) / 180, [bw, bh] = boxOf(a), pad = L * 0.015
    return Math.abs(dx * Math.cos(r) - dy * Math.sin(r)) < bw / 2 + pad && Math.abs(dx * Math.sin(r) + dy * Math.cos(r)) < bh / 2 + pad
  })
  const down = (e: PointerEvent) => {
    const p = at(e, top.current!)
    ref.current!.setPointerCapture(e.pointerId)
    const k = hit(p)
    if (tool === 'move') {
      setSel(k < 0 ? null : k)
      const a = list[k]
      live.current = a && (a.type === 'text' || a.type === 'image') ? { from: p, orig: a.at } : null
      return
    }
    setSel(null)
    live.current = { from: p }
    setTemp(tool === 'erase' ? { type: 'erase', size: (size * 6) / 1500, pts: [p] } : tool === 'hide' ? { type: 'box', color: '#ffffff', pts: [p, p, p, p] } : { type: 'pen', color, size: (tool === 'mark' ? size * 4 : size) / 1500, alpha: tool === 'mark' ? 0.4 : 1, pts: [p] })
  }
  const change = (c: Record<string, unknown>) => set(list.map((a, i) => (i === sel ? ({ ...a, ...c } as Annot) : a)))
  const move = (e: PointerEvent) => {
    const s = live.current
    if (!s) return
    const p = at(e, top.current!)
    if (s.orig) return change({ at: [clamp(s.orig[0] + p[0] - s.from[0]), clamp(s.orig[1] + p[1] - s.from[1])] })
    setTemp(t => t?.type === 'pen' || t?.type === 'erase' ? { ...t, pts: [...t.pts, p] } : t?.type === 'box' ? { ...t, pts: [s.from, [p[0], s.from[1]], p, [s.from[0], p[1]]] } : t)
  }
  const up = () => {
    live.current = null
    if (temp && !(temp.type === 'box' && Math.abs((temp.pts[2][0] - temp.pts[0][0]) * (temp.pts[2][1] - temp.pts[0][1])) < 1e-5)) set([...list, temp])
    setTemp(null)
  }
  const place = (a: Annot) => { set([...list, a]); setSel(list.length); setTool('move') }
  const addText = async (value = '') => { const t = await prompt('Thêm chữ', value, 'Đặt lên trang', { multi: true }); if (t) place({ type: 'text', at: [0.5, 0.5], text: t, color: color === '#ffd400' ? COLORS[0] : color, size: 0.02, angle: 0 }) }
  const addSign = async () => { const s = await open<Signature>(close => <SignSheet close={close} />); if (s) place({ type: 'image', at: [0.5, 0.75], blob: s.blob, w: 0.2, ratio: s.ratio, angle: 0 }) }
  const now = () => new Date().toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  const stamp = () => addText(now())
  useEffect(() => { if (from === 'sign') addSign() }, [])
  /** Ngày giờ kèm tọa độ GPS nơi đang đứng, dùng cho ảnh hiện trường. */
  const stampGps = async () => {
    const at = await busy('Đang lấy tọa độ…', () => new Promise<GeolocationPosition>((ok, no) =>
      navigator.geolocation.getCurrentPosition(ok, () => no(new Error('Không lấy được tọa độ. Hãy bật định vị và cho phép ứng dụng dùng vị trí.')), { enableHighAccuracy: true, timeout: 20000 })))
    if (at) await addText(`${now()}\n${at.coords.latitude.toFixed(6)}, ${at.coords.longitude.toFixed(6)} (±${Math.round(at.coords.accuracy)} m)`)
  }

  return <>
    <div class="stage fixed" ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div class="fitbox" style={box.css}><canvas ref={base} /><canvas ref={top} />
        {cur && (cur.type === 'text' || cur.type === 'image') && box.width > 0 && (() => { const s = box.width / w, [bw, bh] = boxOf(cur).map(v => v * s); return <svg><rect x={-bw / 2 - 6} y={-bh / 2 - 6} width={bw + 12} height={bh + 12} fill="none" stroke="#f5b700" stroke-width="2" stroke-dasharray="6 4" transform={`translate(${cur.at[0] * box.width} ${cur.at[1] * box.height}) rotate(${cur.angle})`} /></svg> })()}
      </div>
    </div>
    <div class="tools">
      {cur && (cur.type === 'text' || cur.type === 'image') ? <>
        <Slide label="Cỡ" v={Math.round(cur.type === 'text' ? cur.size * 1000 : cur.w * 100)} min={5} max={100} on={v => change(cur.type === 'text' ? { size: v / 1000 } : { w: v / 100 })} />
        <Slide label="Góc" v={Math.round(cur.angle)} min={-180} max={180} on={angle => change({ angle })} />
        <div class="seg"><button class="danger" onClick={() => { set(list.filter((_, i) => i !== sel)); setSel(null) }}>Xóa</button><button onClick={() => setSel(null)}>Xong</button></div>
      </> : <>
        {tool === 'erase' && <><Slide label="Cỡ tẩy" v={size} min={1} max={20} on={setSize} /><small>Tô lên vết bẩn, lỗ ghim, ngón tay. Hợp với nền giấy trơn.</small></>}
        {tool !== 'hide' && tool !== 'move' && tool !== 'erase' && <><div class="scroll">{COLORS.map(c => <button key={c} class={`swatch${c === color ? ' on' : ''}`} style={{ background: c }} aria-label={`Màu ${c}`} aria-pressed={c === color} onClick={() => setColor(c)} />)}</div>
          <Slide label="Nét" v={size} min={1} max={20} on={setSize} /></>}
        {tool === 'move' && <small>Chạm vào chữ hoặc chữ ký để di chuyển, đổi cỡ, xoay.</small>}
        {tool === 'hide' && <small>Kéo để che trắng một vùng. Ảnh gốc vẫn được giữ trên máy và Drive.</small>}
      </>}
      <div class="scroll">
        {([['pen', 'Bút'], ['mark', 'Bút dạ quang'], ['hide', 'Che trắng'], ['erase', 'Xóa vết'], ['move', 'Di chuyển']] as [Tool, string][]).map(([k, l]) => <button key={k} class={tool === k ? 'on' : ''} aria-pressed={tool === k} onClick={() => { setTool(k); setSel(null); if (k === 'mark') setColor('#ffd400'); else if (k === 'pen' && color === '#ffd400') setColor(COLORS[0]) }}>{l}</button>)}
        <button onClick={() => addText()}>Chữ</button><button onClick={addSign}>Chữ ký</button><button onClick={stamp}>Ngày giờ</button><button onClick={() => stampGps().catch(fail)}>Giờ + tọa độ</button>
        <IconBtn n="undo" label="Bỏ ghi chú cuối" disabled={!list.length} onClick={() => { set(list.slice(0, -1)); setSel(null) }} />
      </div>
    </div>
  </>
}

/** Cắt sát nét ký, nền trong suốt. */
async function trim(c: HTMLCanvasElement): Promise<{ blob: string; ratio: number } | null> {
  const { data, width: W, height: H } = ctx2d(c).getImageData(0, 0, c.width, c.height)
  let x0 = W, y0 = H, x1 = -1, y1 = -1
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] > 40) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  if (x1 - x0 < 8) return null
  const o = canvas(x1 - x0 + 9, y1 - y0 + 9)
  ctx2d(o).drawImage(c, 4 - x0, 4 - y0)
  return { blob: await store.putBlob(await toBlob(o, 'image/png')), ratio: o.width / o.height }
}

function SigImg({ s }: { s: Signature }) {
  const [b, set] = useState<Blob>()
  useEffect(() => { store.getBlob(s.blob).then(set) }, [s.blob])
  const u = useUrl(b)
  return u ? <img src={u} alt="Chữ ký đã lưu" /> : null
}

function SignSheet({ close }: { close: (s?: Signature) => void }) {
  const sigs = (useRecs() ?? []).filter((r): r is Signature => r.kind === 'signature' && !r.purged)
  const ref = useRef<HTMLCanvasElement>(null), last = useRef<Pt | null>(null)
  const [color, setColor] = useState(COLORS[0]), [del, setDel] = useState(false)
  const clear = () => { const c = ref.current!; c.width = c.clientWidth * 3; c.height = c.clientHeight * 3 }
  useLayoutEffect(clear, [])
  const stroke = (e: PointerEvent) => {
    if (!last.current) return
    const c = ref.current!, g = ctx2d(c), p = at(e, c)
    g.strokeStyle = color; g.lineWidth = 9; g.lineCap = 'round'
    g.beginPath(); g.moveTo(last.current[0] * c.width, last.current[1] * c.height); g.lineTo(p[0] * c.width, p[1] * c.height); g.stroke()
    last.current = p
  }
  const save = async (c: HTMLCanvasElement) => {
    const t = await trim(c)
    t ? close(await store.newSignature(t.blob, t.ratio)) : toast('Chưa có nét ký')
  }
  /** Lấy nét mực từ ảnh chụp chữ ký trên giấy trắng. */
  const fromPhoto = async () => {
    const [f] = await pickFiles('image/*', false)
    if (!f) return
    await busy('Đang tách nét ký…', async () => {
      const c = await draw(f, 1400), g = ctx2d(c), d = g.getImageData(0, 0, c.width, c.height), px = d.data
      const lum: number[] = []
      for (let i = 0; i < px.length; i += 4) lum.push(Math.min(px[i], px[i + 1], px[i + 2]))
      const paper = [...lum].sort((a, b) => a - b)[Math.floor(lum.length * 0.6)]
      lum.forEach((v, i) => { px[i * 4 + 3] = Math.max(0, Math.min(255, ((paper * 0.8 - v) / (paper * 0.25)) * 255)) })
      g.putImageData(d, 0, 0)
      await save(c)
    })
  }
  return <>
    <h2>Chữ ký</h2>
    {sigs.length > 0 && <><div class="sigs">{sigs.map(s => <button key={s.id} aria-label={del ? 'Xóa chữ ký này' : 'Dùng chữ ký này'} style={del ? { borderColor: 'var(--bad)' } : {}} onClick={() => (del ? store.purge(s.id) : close(s))}><SigImg s={s} /></button>)}</div>
      <p><button onClick={() => setDel(!del)}>{del ? 'Thôi xóa' : 'Xóa chữ ký đã lưu'}</button></p></>}
    <p><small>Ký vào ô dưới. Đây là ảnh chữ ký, không phải chữ ký số.</small></p>
    <canvas class="pad" ref={ref} onPointerDown={e => { last.current = at(e, ref.current!); ref.current!.setPointerCapture(e.pointerId) }} onPointerMove={stroke} onPointerUp={() => { last.current = null }} />
    <div class="row" style={{ marginTop: '10px' }}>{COLORS.slice(0, 3).map(c => <button key={c} class={`swatch${c === color ? ' on' : ''}`} style={{ background: c }} aria-label={`Mực ${c}`} onClick={() => setColor(c)} />)}<span class="grow" /><button onClick={clear}>Ký lại</button><button onClick={fromPhoto}>Từ ảnh</button></div>
    <div class="row end"><button onClick={() => close()}>Hủy</button><button class="main" onClick={() => save(ref.current!)}>Lưu và dùng</button></div>
  </>
}
