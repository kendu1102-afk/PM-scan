import { useState } from 'preact/hooks'
import type { Doc, Folder } from '../types'
import { copyPages, editTags, exportDoc, importFiles, isDoc, isFolder, pickFolder } from '../actions'
import { back, go, plain, runSync, setSettings, settings, store, syncState, useRecs, useWatch } from '../state'
import { confirm, fail, Icon, IconBtn, menu, PageImg, prompt, Tabs, toast } from '../ui'

const day = (t: number) => new Date(t).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export async function docMenu(d: Doc): Promise<void> {
  const v = await menu(d.name, [
    { v: 'export', label: 'Xuất và chia sẻ', icon: 'share' },
    { v: 'rename', label: 'Đổi tên', icon: 'pen' },
    { v: 'star', label: d.starred ? 'Bỏ đánh dấu sao' : 'Đánh dấu sao', icon: 'star' },
    { v: 'tags', label: 'Sửa nhãn', icon: 'tag' },
    { v: 'move', label: 'Chuyển thư mục', icon: 'folder' },
    { v: 'copy', label: 'Tạo bản sao', icon: 'copy' },
    { v: 'trash', label: 'Bỏ vào thùng rác', icon: 'trash', danger: true },
  ])
  if (v === 'export') return d.pages.length ? exportDoc(d) : toast('Hồ sơ chưa có trang nào')
  if (v === 'rename') { const n = await prompt('Tên hồ sơ', d.name); if (n) await store.updateDoc(d.id, x => ({ ...x, name: n })) }
  if (v === 'star') await store.updateDoc(d.id, x => ({ ...x, starred: !x.starred }))
  if (v === 'tags') await editTags(d)
  if (v === 'move') { const f = await pickFolder('Chuyển tới'); if (f !== undefined) await store.updateDoc(d.id, x => ({ ...x, folderId: f })) }
  if (v === 'copy') await store.newDoc(`${d.name} (bản sao)`, d.folderId, copyPages(d.pages))
  if (v === 'trash') { await store.trash(d.id); toast('Đã bỏ vào thùng rác'); if (location.hash.includes(d.id)) back() }
}

async function folderMenu(f: Folder, inside: number) {
  const v = await menu(f.name, [
    { v: 'rename', label: 'Đổi tên', icon: 'pen' },
    { v: 'move', label: 'Chuyển thư mục', icon: 'folder' },
    { v: 'del', label: 'Xóa thư mục', icon: 'trash', danger: true },
  ])
  if (v === 'rename') { const n = await prompt('Tên thư mục', f.name); if (n) await store.update<Folder>(f.id, x => ({ ...x, name: n })) }
  if (v === 'move') { const p = await pickFolder('Chuyển tới', f.id); if (p !== undefined) await store.update<Folder>(f.id, x => ({ ...x, parentId: p })) }
  if (v === 'del') {
    if (inside) return toast('Thư mục còn hồ sơ bên trong. Chuyển hoặc xóa chúng trước.')
    await store.purge(f.id)
  }
}

const pick = (accept: string) => () => importFiles(accept, null).catch(fail)
const SHORTCUTS = [
  ['camera', 'Quét', () => go('/cam')], ['grid', 'Công cụ', () => go('/tools')], ['image', 'Nhập ảnh', pick('image/*')], ['file', 'Nhập PDF', pick('application/pdf')],
  ['card', 'Thẻ ID', () => go('/cam/m/card')], ['text', 'Lấy chữ', () => go('/cam/m/text')], ['qr', 'Mã QR', () => go('/cam/m/qr')], ['list', 'Tất cả', () => go('/files')],
] as const

export function Library({ folderId, trash, home, picking }: { folderId: string | null; trash: boolean; home?: boolean; picking?: boolean }) {
  useWatch()
  const recs = useRecs()
  const [q, setQ] = useState(''), [tag, setTag] = useState('')
  const [picked, setPicked] = useState<string[] | null>(picking ? [] : null)
  if (!recs) return null
  const folder = recs.find(r => r.id === folderId) as Folder | undefined
  const allDocs = recs.filter(trash ? (r): r is Doc => r.kind === 'doc' && !!r.deletedAt && !r.purged : isDoc)
  const folders = trash ? [] : recs.filter(isFolder)
  const ids = new Set(folders.map(f => f.id))
  const tags = trash ? [] : [...new Set(allDocs.flatMap(d => d.tags))].sort((a, b) => a.localeCompare(b, 'vi'))
  const needle = plain(q.trim()), searching = !!needle || !!tag
  // Hồ sơ có thư mục cha đã bị máy khác xóa thì hiện ở gốc, không để thất lạc
  const at = (id: string | null) => (id && ids.has(id) ? id : null)
  const match = (d: Doc) => (!tag || (tag === '*' ? d.starred : d.tags.includes(tag)))
    && (!needle || plain([d.name, ...d.tags, ...d.pages.map(p => p.text ?? '')].join('\n')).includes(needle))
  const recent = !!home && !searching && !picked
  let docs = allDocs.filter(d => (trash || searching ? match(d) : recent || at(d.folderId) === folderId))
    .sort((a, b) => (!recent && settings.sort === 'name' ? a.name.localeCompare(b.name, 'vi', { numeric: true }) : b.updatedAt - a.updatedAt))
  if (recent) docs = docs.slice(0, 5)
  const subs = recent ? [] : folders.filter(f => (searching ? !tag && plain(f.name).includes(needle) : at(f.parentId) === folderId)).sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }))
  const count = (id: string) => allDocs.filter(d => d.folderId === id).length + folders.filter(f => f.parentId === id).length

  const tap = async (d: Doc) => {
    if (picked) return setPicked(picked.includes(d.id) ? picked.filter(x => x !== d.id) : [...picked, d.id])
    if (!trash) return go(`/doc/${d.id}`)
    const v = await menu(d.name, [{ v: 'back', label: 'Khôi phục', icon: 'undo' }, { v: 'del', label: 'Xóa hẳn', icon: 'trash', danger: true }])
    if (v === 'back') await store.restore(d.id)
    if (v === 'del' && await confirm('Xóa hẳn hồ sơ?', `"${d.name}" sẽ bị xóa trên mọi thiết bị.`, 'Xóa hẳn')) await store.purge(d.id)
  }
  const merge = async () => {
    const list = picked!.map(id => allDocs.find(d => d.id === id)!)
    const name = await prompt('Tên hồ sơ gộp', list[0].name, 'Gộp', { hint: 'Các trang xếp theo thứ tự bạn đã chọn. Hồ sơ cũ vẫn giữ nguyên.' })
    if (!name) return
    const d = await store.newDoc(name, folderId, list.flatMap(x => copyPages(x.pages)))
    setPicked(null)
    go(`/doc/${d.id}`)
  }
  const pickedMenu = async () => {
    const v = await menu(`Đã chọn ${picked!.length}`, [picked!.length > 1 && { v: 'merge', label: 'Gộp thành một hồ sơ', icon: 'copy' }, { v: 'move', label: 'Chuyển thư mục', icon: 'folder' }, { v: 'trash', label: 'Bỏ vào thùng rác', icon: 'trash', danger: true }])
    if (v === 'merge') return merge()
    if (v === 'move') { const f = await pickFolder('Chuyển tới'); if (f === undefined) return; for (const id of picked!) await store.updateDoc(id, x => ({ ...x, folderId: f })) }
    if (v === 'trash') for (const id of picked!) await store.trash(id)
    if (v) setPicked(null)
  }
  const more = async () => {
    const v = await menu('Thư viện', [
      { v: 'folder', label: 'Tạo thư mục', icon: 'folder' }, { v: 'pick', label: 'Chọn nhiều hồ sơ', icon: 'check' },
      { v: 'view', label: settings.view === 'list' ? 'Xem dạng lưới' : 'Xem dạng danh sách', icon: settings.view === 'list' ? 'grid' : 'list' },
      { v: 'sort', label: settings.sort === 'new' ? 'Sắp xếp theo tên' : 'Sắp xếp mới nhất trước', icon: 'list' },
      { v: 'trash', label: 'Thùng rác', icon: 'trash' }, { v: 'settings', label: 'Cài đặt', icon: 'gear' },
    ])
    if (v === 'folder') { const n = await prompt('Tên thư mục', '', 'Tạo'); if (n) await store.newFolder(n, folderId) }
    if (v === 'pick') setPicked([])
    if (v === 'view') setSettings({ view: settings.view === 'list' ? 'grid' : 'list' })
    if (v === 'sort') setSettings({ sort: settings.sort === 'new' ? 'name' : 'new' })
    if (v === 'trash' || v === 'settings') go(`/${v}`)
  }
  const add = async () => {
    const v = await menu('Nhập tệp có sẵn', [{ v: 'image/*', label: 'Ảnh trong máy', icon: 'image' }, { v: 'application/pdf', label: 'Tệp PDF', icon: 'file' }])
    if (v) await importFiles(v, folderId).catch(fail)
  }
  const syncLabel = { off: 'Đăng nhập Google Drive', idle: 'Đồng bộ ngay', busy: syncState.msg, error: syncState.msg, login: 'Đăng nhập lại Google' }[syncState.status]

  return <div class="screen">
    <header class="bar">
      {picked ? <IconBtn n="close" label="Bỏ chọn" onClick={() => setPicked(null)} /> : (folderId || trash) && <IconBtn n="back" label="Quay lại" onClick={back} />}
      <h1>{picked ? `Đã chọn ${picked.length}` : trash ? 'Thùng rác' : folder?.name ?? 'Hiếu Scan'}</h1>
      {picked ? <IconBtn n="more" label="Thao tác" disabled={!picked.length} onClick={pickedMenu} />
        : !trash && <>
          <IconBtn n="sync" label={syncLabel} on={syncState.status === 'busy' || syncState.status === 'login'} onClick={() => (syncState.status === 'off' ? go('/settings') : runSync(true))} />
          <IconBtn n="more" label="Thêm" onClick={more} />
        </>}
    </header>
    <main class="body">
      {(syncState.status === 'busy' || syncState.status === 'error' || syncState.status === 'login') && <p role="status"><small>{syncState.msg}</small></p>}
      <div class="search"><Icon n="search" /><input type="search" placeholder="Tìm theo tên, nhãn hoặc nội dung" aria-label="Tìm kiếm" value={q} onInput={e => setQ(e.currentTarget.value)} /></div>
      {recent && <>
        <div class="shortcuts">{SHORTCUTS.map(([n, l, f]) => <button key={l} onClick={f}><span><Icon n={n} /></span>{l}</button>)}</div>
        <div class="head"><h2>Gần đây</h2><button onClick={() => go('/files')}>Xem tất cả</button></div>
      </>}
      {!recent && !trash && (tags.length > 0 || allDocs.some(d => d.starred)) && <div class="chips">
        {['*', ...tags].map(t => <button key={t} class={tag === t ? 'on' : ''} aria-pressed={tag === t} onClick={() => setTag(tag === t ? '' : t)}>{t === '*' ? 'Có sao' : t}</button>)}
      </div>}
      <div class="items">{!picked && subs.map(f => <div key={f.id} class="item" role="button" tabIndex={0} onClick={() => go(`/f/${f.id}`)}>
        <Icon n="folder" /><div class="grow"><b>{f.name}</b><small>{count(f.id)} mục</small></div>
        <IconBtn n="more" label={`Thao tác với ${f.name}`} onClick={e => { e.stopPropagation(); folderMenu(f, count(f.id)) }} />
      </div>)}</div>
      <div class={`items ${recent ? 'recent' : settings.view}`}>{docs.map(d => <div key={d.id} class={recent ? 'card' : 'wrap'}>
        <div class="item" role="button" tabIndex={0} onClick={() => tap(d)}>
          {picked && <input type="checkbox" checked={picked.includes(d.id)} tabIndex={-1} aria-label={d.name} style={{ pointerEvents: 'none' }} />}
          <div class="thumb">{d.pages[0] && <PageImg page={d.pages[0]} alt="" />}</div>
          <div class="grow"><b>{d.starred && '★ '}{d.name}</b><small>{day(d.updatedAt)}, {d.pages.length} trang{d.rev !== d.baseRev && syncState.account ? ', chưa đồng bộ' : ''}{d.tags.length ? ` · ${d.tags.join(', ')}` : ''}</small></div>
          {!picked && !trash && <IconBtn n="more" label={`Thao tác với ${d.name}`} onClick={e => { e.stopPropagation(); docMenu(d).catch(fail) }} />}
        </div>
        {recent && <div class="acts">
          <button disabled={!d.pages.length} onClick={() => exportDoc(d)}>Chia sẻ</button>
          <button disabled={!d.pages.length} onClick={() => exportDoc(d, undefined, 'docx')}>Thành Word</button>
          <button onClick={() => go(`/doc/${d.id}`)}>Xem</button>
        </div>}
      </div>)}</div>
      {!docs.length && !subs.length && <div class="empty">
        {searching ? <><b>Không tìm thấy</b>Chỉ tìm được nội dung của những trang đã nhận dạng chữ.</>
          : trash ? <><b>Thùng rác trống</b></>
          : <><b>Chưa có hồ sơ nào</b>Bấm Quét để chụp giấy tờ, hoặc nhập ảnh và PDF có sẵn.</>}
      </div>}
    </main>
    {!trash && !picked && <div class={`fab${home || !folderId ? ' up' : ''}`}>
      {!home && <button aria-label="Nhập ảnh hoặc PDF" onClick={add}><Icon n="image" /></button>}
      <button class="main round" aria-label={home ? 'Chụp mới' : 'Quét'} onClick={() => go(folderId ? `/cam/f/${folderId}` : '/cam')}><Icon n="camera" /></button>
    </div>}
    {!trash && !folderId && !picked && <Tabs on={home ? '' : 'files'} />}
  </div>
}
