// Thao tác dùng chung giữa các màn hình
import { useState } from 'preact/hooks'
import type { Doc, Folder, Page, Rec } from './types'
import { isNative } from './lib/auth'
import { uid } from './lib/db'
import { toExcel, toJpegs, toLongImage, toText, toWord, safeFile, type OutFile } from './lib/exporters'
import { makePage } from './lib/imaging'
import { ocrPage } from './lib/ocr'
import { buildPdf, importPdf, type Paper, type PdfOpts } from './lib/pdf'
import { saveToDevice, shareFiles } from './lib/share'
import { go, stampName, store } from './state'
import { busy, Icon, open, prompt, toast, IconBtn } from './ui'

export const isFolder = (r: Rec): r is Folder => r.kind === 'folder' && !r.deletedAt && !r.purged
export const isDoc = (r: Rec): r is Doc => r.kind === 'doc' && !r.deletedAt && !r.purged

export function pickFiles(accept: string, multiple = true, capture = false): Promise<File[]> {
  return new Promise(ok => {
    const i = document.createElement('input')
    i.type = 'file'; i.accept = accept; i.multiple = multiple
    if (capture) i.setAttribute('capture', 'environment')
    i.onchange = () => ok([...(i.files ?? [])])
    i.oncancel = () => ok([])
    i.click()
  })
}

/** Nhập ảnh/PDF vào hồ sơ có sẵn, hoặc tạo hồ sơ mới. */
export async function importFiles(accept: string, folderId: string | null, docId?: string) {
  const files = await pickFiles(accept)
  if (!files.length) return
  await busy('Đang nhập…', async say => {
    const pages: Page[] = []
    for (const [i, f] of files.entries()) {
      say(`Đang nhập ${i + 1}/${files.length}…`)
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name))
        pages.push(...await importPdf(store, f, async () => (await prompt(`Mật khẩu của ${f.name}`, '', 'Mở', { type: 'password' })) ?? null, (p, n) => say(`${f.name}: trang ${p}/${n}`)))
      else pages.push(await makePage(store, f).catch(() => { throw new Error(`Không đọc được ảnh ${f.name}`) }))
    }
    if (docId) await store.updateDoc(docId, d => ({ ...d, pages: [...d.pages, ...pages] }))
    else {
      const name = files.length === 1 && /\.pdf$/i.test(files[0].name) ? files[0].name.replace(/\.pdf$/i, '') : stampName('Nhập')
      go(`/doc/${(await store.newDoc(name, folderId, pages)).id}`)
    }
  })
}

export const copyPages = (pages: Page[]): Page[] => pages.map(p => ({ ...p, id: uid() }))

/** Chọn thư mục đích. undefined = hủy, null = thư mục gốc. */
export async function pickFolder(title: string, skip?: string): Promise<string | null | undefined> {
  const all = (await store.all()).filter(isFolder)
  const rows: { f: Folder; depth: number }[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const f of all.filter(x => x.parentId === parent && x.id !== skip).sort((a, b) => a.name.localeCompare(b.name, 'vi'))) { rows.push({ f, depth }); walk(f.id, depth + 1) }
  }
  walk(null, 1)
  const r = await open<string>(close => <><h2>{title}</h2><div class="menu">
    <button onClick={() => close('')}><Icon n="folder" />Tất cả hồ sơ</button>
    {rows.map(({ f, depth }) => <button key={f.id} style={{ paddingLeft: `${8 + depth * 18}px` }} onClick={() => close(f.id)}><Icon n="folder" />{f.name}</button>)}
  </div></>)
  return r === undefined ? undefined : r || null
}

/** Nhận dạng chữ cho các trang chưa có. Trả về hồ sơ mới nhất. */
export async function runOcr(id: string, say: (m: string) => void, again?: string[]): Promise<Doc> {
  const todo = (await store.doc(id))!.pages.filter(p => again ? again.includes(p.id) : p.text === undefined)
  for (const [i, p] of todo.entries()) {
    say(`Đang nhận dạng chữ ${i + 1}/${todo.length}…`)
    const r = await ocrPage(store, p)
    // Chỉ ghi nếu trang chưa bị cắt/xoay lại trong lúc chờ
    await store.updatePage(id, p.id, x => (JSON.stringify([x.quad, x.rot, x.annots]) === JSON.stringify([p.quad, p.rot, p.annots]) ? { ...x, ...r } : x))
  }
  return (await store.doc(id))!
}

export type Kind = 'pdf' | 'jpg' | 'long' | 'docx' | 'xlsx' | 'txt'
const KINDS: [Kind, string][] = [['pdf', 'PDF'], ['jpg', 'Ảnh JPG'], ['long', 'Ảnh dài'], ['docx', 'Word'], ['xlsx', 'Excel'], ['txt', 'Văn bản']]
const lastPdf: PdfOpts = { paper: 'A4', quality: 'high' }

function ExportSheet({ doc, ids, start, close }: { doc: Doc; ids?: string[]; start?: Kind; close: () => void }) {
  const [kind, setKind] = useState<Kind | undefined>(start)
  const [o, set] = useState<PdfOpts>({ ...lastPdf, password: '', watermark: '' })
  const upd = (c: Partial<PdfOpts>) => { set({ ...o, ...c }); if (c.paper) lastPdf.paper = c.paper; if (c.quality) lastPdf.quality = c.quality }
  const needText = kind === 'docx' || kind === 'xlsx' || kind === 'txt'
  const count = ids?.length ?? doc.pages.length

  const run = async (deliver: (f: OutFile[]) => Promise<string | void>) => {
    const files = await busy('Đang tạo tệp…', async say => {
      const d = needText ? await runOcr(doc.id, say, ids && doc.pages.filter(p => ids.includes(p.id) && p.text === undefined).map(p => p.id)) : doc
      const pages = d.pages.filter(p => !ids || ids.includes(p.id))
      say('Đang tạo tệp…')
      if (kind === 'pdf') return [{ name: `${safeFile(d.name)}.pdf`, blob: await buildPdf(store, d.name, pages, o, i => say(`Trang ${i + 1}/${pages.length}…`)) }]
      if (kind === 'jpg') return toJpegs(store, d, pages, o.quality, o.watermark)
      if (kind === 'long') return [await toLongImage(store, d, pages, o.watermark)]
      if (kind === 'docx') return [await toWord(d, pages)]
      if (kind === 'xlsx') return [await toExcel(d, pages)]
      return [toText(d, pages)]
    })
    if (!files) return
    const send = async () => { const m = await deliver(files).catch(e => `Không thực hiện được: ${e.message}`); if (m) toast(m); close() }
    if (isNative) return send()
    const size = files.reduce((s, f) => s + f.blob.size, 0) / 1e6
    await open<void>(done => <>
      <h2>Tệp đã sẵn sàng</h2>
      <p>{files.length > 1 ? `${files.length} tệp` : files[0].name}, {size < 0.1 ? `${Math.ceil(size * 1000)} KB` : `${size.toFixed(1).replace('.', ',')} MB`}</p>
      {/* Trình duyệt chỉ cho chia sẻ ngay sau một lần chạm, nên cần bước này */}
      <button class="main" style={{ width: '100%' }} onClick={() => { done(); send() }}>{deliver === shareFiles ? 'Gửi đi' : 'Lưu vào máy'}</button>
    </>)
  }
  const Seg = <T extends string>({ v, items, on }: { v: T; items: [T, string][]; on: (v: T) => void }) =>
    <div class="seg">{items.map(([k, l]) => <button key={k} class={k === v ? 'on' : ''} aria-pressed={k === v} onClick={() => on(k)}>{l}</button>)}</div>
  if (!kind) return <>
    <h2>Chia sẻ {count} trang</h2>
    <div class="menu">{KINDS.map(([k, l]) => <button key={k} onClick={() => setKind(k)}><Icon n={k === 'jpg' || k === 'long' ? 'image' : k === 'docx' ? 'word' : k === 'xlsx' ? 'grid' : k === 'txt' ? 'text' : 'file'} />{l}</button>)}</div>
  </>
  return <>
    <div class="row" style={{ marginBottom: '12px' }}><IconBtn n="back" label="Chọn loại tệp khác" onClick={() => setKind(undefined)} /><h2 style={{ margin: 0 }}>{KINDS.find(k => k[0] === kind)![1]}, {count} trang</h2></div>
    {!needText && kind !== 'long' && <div class="field"><span>Chất lượng</span><Seg v={o.quality} items={[['high', 'Cao'], ['medium', 'Vừa'], ['low', 'Nhẹ']]} on={quality => upd({ quality })} /></div>}
    {kind === 'pdf' && <>
      <div class="field"><span>Khổ giấy</span><Seg<Paper> v={o.paper} items={[['A4', 'A4'], ['A3', 'A3'], ['Letter', 'Letter'], ['fit', 'Theo ảnh']]} on={paper => upd({ paper })} /></div>
      <label class="field"><span>Mật khẩu mở tệp (không bắt buộc)</span><input type="password" autocomplete="new-password" value={o.password} onInput={e => upd({ password: e.currentTarget.value })} /></label>
    </>}
    {!needText && <label class="field"><span>Dấu chìm (không bắt buộc)</span><input value={o.watermark} placeholder="Ví dụ: BẢN NHÁP" onInput={e => upd({ watermark: e.currentTarget.value })} /></label>}
    {kind === 'xlsx' && <p><small>Hàng và cột được dựng lại từ ảnh, mọi ô để dạng chữ. Đối chiếu lại số liệu với bản gốc trước khi dùng.</small></p>}
    {(kind === 'docx' || kind === 'txt') && <p><small>Chữ được nhận dạng từ ảnh, có thể sai. Soát lại trước khi dùng.</small></p>}
    <div class="row"><button class="grow" onClick={() => run(saveToDevice)}>Lưu vào máy</button><button class="main grow" onClick={() => run(shareFiles)}>Chia sẻ</button></div>
  </>
}
export const exportDoc = (doc: Doc, ids?: string[], start?: Kind) => open<void>(close => <ExportSheet doc={doc} ids={ids} start={start} close={() => close()} />)

export async function editTags(d: Doc) {
  const v = await open<string>(close => <form onSubmit={e => { e.preventDefault(); close((e.currentTarget.elements[0] as HTMLInputElement).value) }}>
    <h2>Nhãn</h2><p>Cách nhau bằng dấu phẩy, ví dụ: nghiệm thu, QL2, 2026</p>
    <input aria-label="Nhãn" defaultValue={d.tags.join(', ')} />
    <div class="row end"><button type="button" onClick={() => close()}>Hủy</button><button class="main">Lưu</button></div>
  </form>)
  if (v !== undefined) await store.updateDoc(d.id, x => ({ ...x, tags: [...new Set(v.split(',').map(s => s.trim()).filter(Boolean))] }))
}
