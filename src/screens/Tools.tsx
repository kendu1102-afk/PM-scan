import { importFiles, exportDoc, type Kind } from '../actions'
import type { Doc } from '../types'
import { go, useRecs } from '../state'
import { fail, Icon, open, PageImg, Tabs, toast } from '../ui'

/** Chọn một hồ sơ có sẵn để dùng công cụ. */
async function withDoc(then: (d: Doc) => unknown, docs: Doc[]) {
  if (!docs.length) return toast('Chưa có hồ sơ nào. Hãy quét hoặc nhập tệp trước.')
  const d = await open<Doc>(close => <><h2>Chọn hồ sơ</h2><div class="menu">{docs.map(x => <button key={x.id} onClick={() => close(x)}>
    <span class="thumb mini"><PageImg page={x.pages[0]} alt="" /></span>{x.name}</button>)}</div></>)
  if (d) then(d)
}

export function ToolsScreen() {
  const docs = (useRecs() ?? []).filter((r): r is Doc => r.kind === 'doc' && !r.deletedAt && !r.purged && r.pages.length > 0).sort((a, b) => b.updatedAt - a.updatedAt)
  const use = (then: (d: Doc) => unknown) => () => withDoc(then, docs)
  const out = (k: Kind) => use(d => exportDoc(d, undefined, k))
  const page = (tool: string) => use(d => go(`/doc/${d.id}/p/${d.pages[0].id}/${tool}`))
  const cam = (m: string) => () => go(`/cam/m/${m}`)
  const pick = (accept: string) => () => importFiles(accept, null).catch(fail)
  const groups = [
    ['Quét', [['camera', 'Tài liệu', cam('doc')], ['card', 'Thẻ ID', cam('card')], ['book', 'Sách', cam('book')], ['text', 'Lấy chữ', cam('text')], ['qr', 'Mã QR', cam('qr')]]],
    ['Nhập', [['image', 'Nhập ảnh', pick('image/*')], ['file', 'Nhập PDF', pick('application/pdf')]]],
    ['Chuyển đổi', [['word', 'Thành Word', out('docx')], ['grid', 'Thành Excel', out('xlsx')], ['image', 'PDF thành ảnh', out('jpg')], ['image', 'Thành ảnh dài', out('long')], ['lock', 'Khóa PDF, dấu chìm', out('pdf')]]],
    ['Chỉnh sửa', [['sign', 'Ký tên', page('sign')], ['eraser', 'Xóa vết', page('erase')], ['copy', 'Gộp hồ sơ', () => go('/files/pick')], ['list', 'Sắp xếp trang', use(d => go(`/doc/${d.id}/select`))]]],
  ] as const
  return <div class="screen">
    <header class="bar"><h1>Công cụ</h1></header>
    <main class="body">{groups.map(([title, items]) => <section key={title}>
      <h3>{title}</h3>
      <div class="shortcuts">{items.map(([n, l, f]) => <button key={l} onClick={f}><span><Icon n={n} /></span>{l}</button>)}</div>
    </section>)}</main>
    <Tabs on="tools" />
  </div>
}
