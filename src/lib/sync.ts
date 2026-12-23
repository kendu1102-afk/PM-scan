import type { Doc, Rec } from '../types'
import { blobsOf, uid, type Store } from './db'
import type { DriveApi, DriveFile } from './drive'

export type Action = 'none' | 'push' | 'pull' | 'mark' | 'conflict'

/** So bản trên máy với bản trên Drive qua `baseRev` (mốc chung gần nhất). */
export function decide(local: Pick<Rec, 'rev' | 'baseRev'> | undefined, remoteRev: string | undefined): Action {
  if (!local) return remoteRev ? 'pull' : 'none'
  if (!remoteRev) return 'push' // chưa có trên Drive, hoặc bị xóa tay trên Drive: đẩy lại, không xóa ở máy
  if (local.rev === remoteRev) return local.baseRev === remoteRev ? 'none' : 'mark'
  const dirty = local.rev !== local.baseRev
  const moved = remoteRev !== local.baseRev
  return dirty && moved ? 'conflict' : dirty ? 'push' : 'pull'
}

export class AccountMismatch extends Error {
  constructor(readonly previous: string, readonly current: string) {
    super(`Dữ liệu trên máy thuộc tài khoản ${previous}, bạn vừa đăng nhập ${current}`)
  }
}

export interface SyncOpts {
  makePdf?: (d: Doc) => Promise<Blob>
  onProgress?: (msg: string) => void
}

const ROOT = 'Hiếu Scan'
const DATA = 'Dữ liệu đồng bộ (không xóa)'
const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim() || 'Không tên'
const alive = (r: Rec) => !r.deletedAt && !r.purged

export async function sync(store: Store, drive: DriveApi, o: SyncOpts = {}): Promise<{ failed: string[] }> {
  const say = o.onProgress ?? (() => {})
  const failed: string[] = []
  const account = await drive.account()
  const previous = await store.meta<string>('account')
  if (previous && previous !== account) throw new AccountMismatch(previous, account)
  await store.setMeta('account', account)

  say('Đang kiểm tra Drive…')
  const files = await drive.list()
  const byKind = (pm: string) => {
    // Hai máy cùng tạo một lúc có thể sinh tệp trùng khóa: lấy tệp sửa sau cùng
    const m = new Map<string, DriveFile>()
    for (const f of files) {
      if (f.properties?.pm !== pm) continue
      const k = f.properties.key ?? '', cur = m.get(k)
      if (!cur || f.modifiedTime > cur.modifiedTime) m.set(k, f)
    }
    return m
  }
  const special = async (pm: string, name: string, parent: string | null) =>
    files.filter(f => f.properties?.pm === pm).sort((a, b) => a.createdTime.localeCompare(b.createdTime))[0]
    ?? drive.createFolder(name, parent, { pm })
  const root = await special('root', ROOT, null)
  const data = await special('data', DATA, root.id)
  const rRecs = byKind('rec'), rBlobs = byKind('blob')

  const push = async (r: Rec) => {
    for (const b of blobsOf(r)) {
      if (rBlobs.has(b)) continue
      const body = await store.getBlob(b)
      if (!body) throw new Error('thiếu ảnh gốc trên máy')
      rBlobs.set(b, await drive.upload({ name: `${b}.${body.type === 'image/png' ? 'png' : 'jpg'}`, parent: data.id, props: { pm: 'blob', key: b }, body }))
    }
    const { baseRev: _, ...clean } = r
    const f = await drive.upload({
      id: rRecs.get(r.id)?.id, name: `${r.id}.json`, parent: data.id, props: { pm: 'rec', key: r.id, rev: r.rev },
      body: new Blob([JSON.stringify(clean)], { type: 'application/json' }),
    })
    rRecs.set(r.id, f)
    await store.markSynced(r.id, r.rev)
  }
  const pull = async (id: string) => JSON.parse(await (await drive.download(rRecs.get(id)!.id)).text()) as Rec

  const locals = new Map((await store.all()).map(r => [r.id, r]))
  const ids = [...new Set([...locals.keys(), ...rRecs.keys()])]
  let n = 0
  for (const id of ids) {
    const local = locals.get(id)
    const act = decide(local, rRecs.get(id)?.properties?.rev)
    n++
    if (act === 'none') continue
    say(`Đang đồng bộ ${n}/${ids.length}…`)
    try {
      if (act === 'mark') await store.markSynced(id, local!.rev)
      else if (act === 'push') await push(local!)
      else if (act === 'pull') {
        const remote = await pull(id)
        if (await store.applyRemote(remote, local?.rev) && remote.purged && local) await store.dropOrphans(local)
      } else await resolve(local!, await pull(id))
    } catch (e) {
      if (isFatal(e)) throw e
      failed.push(`${local?.name || id}: ${(e as Error).message}`)
    }
  }

  /** Hai máy cùng sửa: giữ bản mới hơn làm bản chính, bản kia lưu thành hồ sơ riêng. Không bỏ bản nào. */
  async function resolve(local: Rec, remote: Rec) {
    // Một bên xóa, một bên sửa: ưu tiên bên sửa
    const localWins = alive(local) !== alive(remote) ? alive(local) : local.updatedAt >= remote.updatedAt
    const loser = localWins ? remote : local
    const winner = localWins ? local : remote
    if (loser.kind === 'doc' && winner.kind === 'doc' && alive(loser) && alive(winner) && JSON.stringify(loser.pages) !== JSON.stringify(winner.pages)) {
      if (localWins) await fetchBlobs(loser)
      const copy = await store.insert<Doc>({ ...loser, id: uid(), baseRev: undefined, name: `${loser.name} (bản sửa song song)`, pages: loser.pages.map(p => ({ ...p, id: uid() })) })
      await push(copy)
    }
    if (localWins) await push(local)
    else await store.applyRemote(remote, local.rev)
  }

  async function fetchBlobs(r: Rec) {
    for (const b of blobsOf(r)) {
      if (await store.hasBlob(b)) continue
      const f = rBlobs.get(b)
      if (!f) throw new Error('ảnh gốc chưa có trên Drive')
      await store.putBlob(await drive.download(f.id), b)
    }
  }

  // Tải ảnh còn thiếu để xem được cả khi mất mạng
  const now = await store.all()
  for (const [i, r] of now.entries()) {
    if (r.purged) continue
    try {
      say(`Đang tải ảnh ${i + 1}/${now.length}…`)
      await fetchBlobs(r)
    } catch (e) {
      if (isFatal(e)) throw e
      failed.push(`${r.name}: ${(e as Error).message}`)
    }
  }

  // Dọn ảnh của hồ sơ đã xóa hẳn (vào thùng rác Drive, còn lấy lại được trong 30 ngày).
  // Chỉ dọn khi mọi bản ghi đã khớp, tránh xóa nhầm ảnh mà bản chưa tải về còn dùng.
  if (!failed.length) {
    const used = new Set(now.flatMap(blobsOf))
    const known = now.every(r => rRecs.get(r.id)?.properties?.rev === r.rev)
    const dayAgo = new Date(Date.now() - 864e5).toISOString()
    if (known) for (const [k, f] of rBlobs) if (!used.has(k) && f.createdTime < dayAgo) await drive.patch(f.id, { trashed: true })
  }

  if (o.makePdf) await mirrorPdfs(now)

  /** Bản PDF đọc được ngay trên Drive, xếp đúng cây thư mục trong ứng dụng. */
  async function mirrorPdfs(recs: Rec[]) {
    const dirs = byKind('dir'), pdfs = byKind('pdf')
    const byId = new Map(recs.map(r => [r.id, r]))
    const dirFor = async (id: string | null, depth = 0): Promise<string> => {
      const f = id ? byId.get(id) : undefined
      if (!f || f.kind !== 'folder' || !alive(f) || depth > 20) return root.id
      const parent = await dirFor(f.parentId, depth + 1)
      const cur = dirs.get(f.id)
      const name = safeName(f.name)
      if (!cur) {
        const made = await drive.createFolder(name, parent, { pm: 'dir', key: f.id })
        dirs.set(f.id, made)
        return made.id
      }
      if (cur.name !== name || !cur.parents?.includes(parent)) {
        await drive.patch(cur.id, { name, addParent: parent, removeParents: cur.parents?.filter(p => p !== parent) })
        dirs.set(f.id, { ...cur, name, parents: [parent] })
      }
      return cur.id
    }
    for (const r of recs) {
      if (r.kind === 'folder' && alive(r)) await dirFor(r.id)
      if (r.kind !== 'doc') continue
      const cur = pdfs.get(r.id)
      if (!alive(r)) {
        if (cur) await drive.patch(cur.id, { trashed: true })
        continue
      }
      // Chỉ máy sửa sau cùng mới dựng PDF, tránh hai máy cùng tải lên
      if (r.device !== store.device || r.rev !== r.baseRev || !r.pages.length || cur?.properties?.rev === r.rev) continue
      try {
        say(`Đang tạo PDF: ${r.name}`)
        const parent = await dirFor(r.folderId)
        const f = await drive.upload({ id: cur?.id, name: `${safeName(r.name)}.pdf`, parent, props: { pm: 'pdf', key: r.id, rev: r.rev }, body: await o.makePdf!(r) })
        if (cur && !cur.parents?.includes(parent)) await drive.patch(f.id, { addParent: parent, removeParents: cur.parents })
      } catch (e) {
        if (isFatal(e)) throw e
        failed.push(`PDF ${r.name}: ${(e as Error).message}`)
      }
    }
  }

  await store.setMeta('lastSync', Date.now())
  return { failed }
}

/** Mất mạng, hết phiên đăng nhập, đầy Drive: dừng cả lượt, lần sau chạy tiếp. */
function isFatal(e: unknown) {
  const s = (e as { status?: number }).status
  return e instanceof TypeError || s === 401 || s === 403 || (e as Error).name === 'AuthError'
}
