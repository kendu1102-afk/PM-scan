import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Page } from './types'
import { rendered } from './lib/imaging'
import { store } from './state'

const P = {
  back: 'M15 5l-7 7 7 7', camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 100-8 4 4 0 000 8', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4', file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  folder: 'M3 6h7l2 2h9v11H3z', plus: 'M12 5v14M5 12h14', more: 'M12 5.5v.01M12 12v.01M12 18.5v.01', check: 'M5 12l5 5 9-10', close: 'M6 6l12 12M18 6L6 18',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14M16 16l5 5', star: 'M12 4l2.5 5 5.5.8-4 3.9 1 5.5-5-2.7-5 2.7 1-5.5-4-3.9 5.5-.8z', sync: 'M5 9a8 8 0 0114-1l1 2M20 5v5h-5M19 15a8 8 0 01-14 1l-1-2M4 19v-5h5',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5M8 19.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7', text: 'M5 6V4h14v2M12 4v16M9 20h6', crop: 'M7 3v14h14M3 7h14v14', filter: 'M12 4a8 8 0 100 16zM12 4a8 8 0 010 16', rotate: 'M19 12a7 7 0 11-2-5l2 2M19 4v5h-5',
  pen: 'M4 20l1-5L16 4l4 4L9 19z', left: 'M14 6l-6 6 6 6', right: 'M10 6l6 6-6 6', flash: 'M13 3L6 13h5l-1 8 7-10h-5z', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', list: 'M4 6h16M4 12h16M4 18h16',
  home: 'M4 11l8-7 8 7M6 10v10h12V10', card: 'M3 6h18v12H3zM7 10h4v4H7zM14 10h4M14 14h4', book: 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v13c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v13',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2', word: 'M6 3h8l4 4v14H6zM9 12l1.5 6 1.5-4 1.5 4 1.5-6', sign: 'M4 17c3-1 5-9 7-9s0 8 2 8 3-4 4-4 1 2 3 2M4 21h16', eraser: 'M8 20L3 15l10-10 7 7-8 8zM8 10l7 7M12 20h8',
  tag: 'M4 4h8l8 8-8 8-8-8zM8 8v.01', undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 010 10h-4', copy: 'M8 8h11v12H8zM5 16V4h11', lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
}
export const Icon = ({ n, fill }: { n: keyof typeof P; fill?: boolean }) => (
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill={fill ? 'currentColor' : 'none'}><path d={P[n]} /></svg>
)
export const IconBtn = ({ n, label, onClick, on, disabled }: { n: keyof typeof P; label: string; onClick: (e: MouseEvent) => void; on?: boolean; disabled?: boolean }) => (
  <button class={`ib${on ? ' on' : ''}`} aria-label={label} title={label} onClick={onClick as any} disabled={disabled}><Icon n={n} fill={on && n === 'star'} /></button>
)

const TABS = [['', 'home', 'Trang chủ'], ['files', 'folder', 'Tệp'], ['tools', 'grid', 'Công cụ'], ['settings', 'gear', 'Cài đặt']] as const
export const Tabs = ({ on }: { on: (typeof TABS)[number][0] }) => (
  <nav class="dock tabs" aria-label="Điều hướng">{TABS.map(([k, n, l]) => <button key={k} class={k === on ? 'cur' : ''} aria-current={k === on ? 'page' : undefined} onClick={() => k !== on && location.replace(`#/${k}`)}><Icon n={n} />{l}</button>)}</nav>
)

// ---- Hộp thoại gọi bằng hàm ----
type Dialog = { id: number; body: (close: (v?: any) => void) => ComponentChildren; done: (v: any) => void }
let dialogs: Dialog[] = [], redraw = () => {}, nextId = 0
export function open<T>(body: (close: (v?: T) => void) => ComponentChildren): Promise<T | undefined> {
  return new Promise(done => { dialogs = [...dialogs, { id: ++nextId, body, done }]; redraw() })
}
function shut(d: Dialog, v?: unknown) {
  if (!dialogs.includes(d)) return
  dialogs = dialogs.filter(x => x !== d)
  redraw()
  d.done(v)
}
/** Nút Back của Android: đóng hộp thoại trên cùng trước. */
export const closeTop = () => { const d = dialogs.at(-1); if (d) shut(d); return !!d }

let toastMsg = '', toastTimer = 0, busyMsg = '', busyFrom = 0
export function toast(m: string) {
  toastMsg = m; redraw()
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { toastMsg = ''; redraw() }, 3500)
}
export const fail = (e: unknown) => { console.error(e); toast(e instanceof Error && e.message ? e.message : 'Có lỗi, thử lại') }
export async function busy<T>(msg: string, fn: (say: (m: string) => void) => Promise<T>): Promise<T | undefined> {
  busyMsg = msg; busyFrom = nextId; redraw()
  try { return await fn(m => { busyMsg = m; redraw() }) } catch (e) { fail(e) } finally { busyMsg = ''; redraw() }
}
export function Overlays() {
  const [, set] = useState(0)
  redraw = () => set(n => n + 1)
  return <>
    {dialogs.map(d => (
      <div key={d.id} class="scrim" onClick={e => e.target === e.currentTarget && shut(d)}>
        <div class="sheet" role="dialog" aria-modal="true">{d.body(v => shut(d, v))}</div>
      </div>
    ))}
    {/* Nhường chỗ khi việc đang chạy cần hỏi thêm, ví dụ mật khẩu PDF */}
    {busyMsg && !dialogs.some(d => d.id > busyFrom) && <div class="scrim mid"><div class="busy" role="status"><i class="spin" />{busyMsg}</div></div>}
    {toastMsg && <div class="toast" role="status">{toastMsg}</div>}
  </>
}
export const menu = <T extends string>(title: string, items: ({ v: T; label: string; icon: keyof typeof P; danger?: boolean } | false)[]) =>
  open<T>(close => <><h2>{title}</h2><div class="menu">{items.map(i => i && <button key={i.v} class={i.danger ? 'danger' : ''} onClick={() => close(i.v)}><Icon n={i.icon} />{i.label}</button>)}</div></>)

export const confirm = (title: string, body: string, yes: string) =>
  open<boolean>(close => <><h2>{title}</h2><p>{body}</p><div class="row end"><button onClick={() => close(false)}>Giữ lại</button><button class="danger solid" onClick={() => close(true)}>{yes}</button></div></>)

function Prompt({ title, value, ok, type, hint, multi, close }: { title: string; value: string; ok: string; type?: 'text' | 'password'; hint?: string; multi?: boolean; close: (v?: string) => void }) {
  const [v, set] = useState(value)
  const ref = useRef<any>(null)
  useEffect(() => { ref.current?.focus(); if (value) ref.current?.select() }, [])
  const props = { ref, value: v, 'aria-label': title, onInput: (e: any) => set(e.currentTarget.value) }
  return <form onSubmit={e => { e.preventDefault(); if (v.trim()) close(v.trim()) }}>
    <h2>{title}</h2>{hint && <p>{hint}</p>}
    {multi ? <textarea rows={3} {...props} /> : type === 'password' ? <input type="password" autocomplete="off" {...props} /> : <input type="text" autocomplete="off" {...props} />}
    <div class="row end"><button type="button" onClick={() => close()}>Hủy</button><button class="main" disabled={!v.trim()}>{ok}</button></div>
  </form>
}
export const prompt = (title: string, value = '', ok = 'Lưu', o: { type?: 'text' | 'password'; hint?: string; multi?: boolean } = {}) =>
  open<string>(close => <Prompt {...{ title, value, ok, close }} {...o} />)

export function useUrl(b: Blob | null | undefined) {
  const [u, set] = useState('')
  useEffect(() => {
    if (!b) return set('')
    const x = URL.createObjectURL(b)
    set(x)
    return () => URL.revokeObjectURL(x)
  }, [b])
  return u
}

/** Ảnh trang, chỉ dựng khi cuộn tới. */
export function PageImg({ page, full, alt }: { page: Page; full?: boolean; alt: string }) {
  const [blob, set] = useState<Blob | null>(null)
  const [err, setErr] = useState('')
  const [seen, setSeen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const o = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) { setSeen(true); o.disconnect() } }, { rootMargin: '300px' })
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  useEffect(() => {
    if (!seen) return
    let live = true
    const load = () => rendered(store, page).then(r => { if (live) { set(full ? r.full : r.thumb); setErr('') } }, e => live && setErr(e.message))
    load()
    const off = store.subscribe(() => { if (live && err) load() })
    return () => { live = false; off() }
  }, [seen, page, full, !!err])
  const url = useUrl(blob)
  return <div ref={ref} class="pimg">{url ? <img src={url} alt={alt} draggable={false} /> : err ? <small>{err}</small> : <i class="spin" />}</div>
}
