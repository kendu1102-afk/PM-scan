import { useEffect, useState } from 'preact/hooks'
import type { Doc, Page } from '../types'
import { copyPages, exportDoc, importFiles, runOcr } from '../actions'
import { remapAnnots } from '../lib/geometry'
import { back, go, settings, store, useRecs } from '../state'
import { busy, confirm, fail, Icon, IconBtn, menu, PageImg, prompt, toast } from '../ui'
import { docMenu } from './Library'

export const turn = (p: Page): Page => {
  const n: Page = { ...p, rot: ((p.rot + 90) % 360) as Page['rot'], text: undefined, words: undefined }
  return { ...n, annots: remapAnnots(p, n) }
}

let autoRunning = false
export function DocScreen({ id }: { id: string }) {
  const recs = useRecs()
  const [sel, setSel] = useState<string[] | null>(null)
  useEffect(() => {
    if (!settings.autoOcr || autoRunning) return
    autoRunning = true
    runOcr(id, () => {}).catch(e => console.error(e)).finally(() => { autoRunning = false })
  }, [id])
  if (!recs) return null
  const d = recs.find(r => r.id === id) as Doc | undefined
  if (!d || d.purged) return <div class="screen"><header class="bar"><IconBtn n="back" label="Quay lại" onClick={back} /><h1>Hồ sơ</h1></header><div class="empty"><b>Hồ sơ không còn</b>Có thể đã bị xóa trên thiết bị khác.</div></div>
  const chosen = sel ? d.pages.filter(p => sel.includes(p.id)) : []
  const edit = (fn: (p: Page[]) => Page[]) => store.updateDoc(id, x => ({ ...x, pages: fn(x.pages) }))
  const shift = (by: -1 | 1) => edit(ps => {
    const a = [...ps], order = by < 0 ? a.map((_, i) => i) : a.map((_, i) => a.length - 1 - i)
    for (const i of order) {
      const j = i + by
      if (sel!.includes(a[i].id) && a[j] && !sel!.includes(a[j].id)) [a[i], a[j]] = [a[j], a[i]]
    }
    return a
  })
  const selMenu = async () => {
    const v = await menu(`Đã chọn ${chosen.length} trang`, [
      { v: 'copy', label: 'Nhân bản', icon: 'copy' }, { v: 'split', label: 'Tách thành hồ sơ mới', icon: 'file' }, { v: 'all', label: 'Chọn tất cả', icon: 'check' },
    ])
    if (v === 'copy') await edit(ps => ps.flatMap(p => (sel!.includes(p.id) ? [p, ...copyPages([p])] : [p])))
    if (v === 'all') setSel(d.pages.map(p => p.id))
    if (v === 'split') {
      const n = await prompt('Tên hồ sơ mới', `${d.name} (tách)`, 'Tách', { hint: 'Các trang đã chọn được chuyển sang hồ sơ mới.' })
      if (!n) return
      await store.newDoc(n, d.folderId, copyPages(chosen)) // tạo bản mới xong mới gỡ bản cũ
      await edit(ps => ps.filter(p => !sel!.includes(p.id)))
      setSel(null)
      toast(`Đã tách ${chosen.length} trang sang "${n}"`)
    }
  }
  const add = async () => {
    const v = await menu('Thêm trang', [{ v: 'cam', label: 'Chụp tiếp', icon: 'camera' }, { v: 'image/*', label: 'Ảnh trong máy', icon: 'image' }, { v: 'application/pdf', label: 'Tệp PDF', icon: 'file' }])
    if (v === 'cam') go(`/cam/d/${id}`)
    else if (v) await importFiles(v, null, id).catch(fail)
  }
  const text = async () => { if (await busy('Đang chuẩn bị nhận dạng chữ…', say => runOcr(id, say))) go(`/doc/${id}/text`) }
  return <div class="screen">
    <header class="bar">
      {sel ? <IconBtn n="close" label="Bỏ chọn" onClick={() => setSel(null)} /> : <IconBtn n="back" label="Quay lại" onClick={back} />}
      <h1>{sel ? `Đã chọn ${sel.length}` : <button title="Đổi tên" onClick={async () => { const n = await prompt('Tên hồ sơ', d.name); if (n) await store.updateDoc(id, x => ({ ...x, name: n })) }}>{d.name}</button>}</h1>
      {!sel && <><IconBtn n="star" label="Đánh dấu sao" on={d.starred} onClick={() => store.updateDoc(id, x => ({ ...x, starred: !x.starred }))} /><IconBtn n="more" label="Thêm" onClick={() => docMenu(d).catch(fail)} /></>}
    </header>
    <main class="body">
      <div class="pages">{d.pages.map((p, i) => <button key={p.id} class={`page${sel?.includes(p.id) ? ' sel' : ''}`} onClick={() => (sel ? setSel(sel.includes(p.id) ? sel.filter(x => x !== p.id) : [...sel, p.id]) : go(`/doc/${id}/p/${p.id}`))}>
        <PageImg page={p} alt={`Trang ${i + 1}`} /><small>{i + 1}</small>{sel && <span class="tick">{sel.includes(p.id) && <Icon n="check" />}</span>}
      </button>)}</div>
      {!d.pages.length && <div class="empty"><b>Chưa có trang nào</b>Bấm Thêm trang để chụp hoặc nhập tệp.</div>}
    </main>
    {sel ? <nav class="dock">
      <button disabled={!sel.length} onClick={() => shift(-1)}><Icon n="left" />Lên trước</button>
      <button disabled={!sel.length} onClick={() => shift(1)}><Icon n="right" />Ra sau</button>
      <button disabled={!sel.length} onClick={() => edit(ps => ps.map(p => (sel.includes(p.id) ? turn(p) : p)))}><Icon n="rotate" />Xoay</button>
      <button disabled={!sel.length} onClick={() => exportDoc(d, sel)}><Icon n="share" />Xuất</button>
      <button disabled={!sel.length} class="danger" onClick={async () => { if (await confirm('Xóa trang?', `${sel.length} trang sẽ bị xóa khỏi hồ sơ, không khôi phục được.`, 'Xóa')) { await edit(ps => ps.filter(p => !sel.includes(p.id))); setSel(null) } }}><Icon n="trash" />Xóa</button>
      <button onClick={() => selMenu().catch(fail)}><Icon n="more" />Thêm</button>
    </nav> : <nav class="dock">
      <button onClick={add}><Icon n="plus" />Thêm trang</button>
      <button disabled={!d.pages.length} onClick={() => setSel([])}><Icon n="check" />Chọn trang</button>
      <button disabled={!d.pages.length} onClick={text}><Icon n="text" />Lấy chữ</button>
      <button disabled={!d.pages.length} onClick={() => exportDoc(d)}><Icon n="share" />Xuất</button>
    </nav>}
  </div>
}
