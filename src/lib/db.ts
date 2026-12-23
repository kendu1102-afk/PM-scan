import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Doc, Folder, Page, Rec, Signature } from '../types'

export interface Rendered { key: string; full: Blob; thumb: Blob }
interface Schema extends DBSchema {
  recs: { key: string; value: Rec }
  blobs: { key: string; value: Blob }
  renders: { key: string; value: Rendered }
  meta: { key: string; value: unknown }
}

export const uid = () => crypto.randomUUID()

/** Kho dữ liệu trên máy. Mọi thao tác ghi vào đây trước, đồng bộ Drive chạy sau. */
export class Store {
  private listeners = new Set<() => void>()
  private constructor(private db: IDBPDatabase<Schema>, readonly device: string) {}

  static async open(name = 'pmscan'): Promise<Store> {
    const db = await openDB<Schema>(name, 1, {
      upgrade(d) {
        d.createObjectStore('recs', { keyPath: 'id' })
        d.createObjectStore('blobs')
        d.createObjectStore('renders')
        d.createObjectStore('meta')
      },
    })
    let device = (await db.get('meta', 'device')) as string | undefined
    if (!device) await db.put('meta', (device = uid()), 'device')
    return new Store(db, device)
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }
  private emit() { for (const f of this.listeners) f() }

  meta = <T>(k: string) => this.db.get('meta', k) as Promise<T | undefined>
  setMeta = (k: string, v: unknown) => this.db.put('meta', v, k)

  all = () => this.db.getAll('recs')
  get = (id: string) => this.db.get('recs', id)
  async doc(id: string) {
    const r = await this.get(id)
    return r?.kind === 'doc' ? r : undefined
  }

  private stamp<T extends Rec>(r: T): T {
    return { ...r, rev: uid(), updatedAt: Date.now(), device: this.device }
  }
  private base(name: string) {
    return { id: uid(), name, createdAt: Date.now(), updatedAt: 0, rev: '', device: '' }
  }
  async insert<T extends Rec>(r: T): Promise<T> {
    const s = this.stamp(r)
    await this.db.put('recs', s)
    this.emit()
    return s
  }
  newDoc = (name: string, folderId: string | null, pages: Page[] = []) =>
    this.insert<Doc>({ ...this.base(name), kind: 'doc', folderId, tags: [], starred: false, pages })
  newFolder = (name: string, parentId: string | null) =>
    this.insert<Folder>({ ...this.base(name), kind: 'folder', parentId })
  newSignature = (blob: string, ratio: number) =>
    this.insert<Signature>({ ...this.base('Chữ ký'), kind: 'signature', blob, ratio })

  /** Đọc - sửa - ghi trong một giao dịch, hai thao tác liền nhau không đè lên nhau. */
  async update<T extends Rec>(id: string, fn: (r: T) => T): Promise<void> {
    const tx = this.db.transaction('recs', 'readwrite')
    const cur = await tx.store.get(id)
    if (cur) await tx.store.put(this.stamp(fn(cur as T)))
    await tx.done
    this.emit()
  }
  updateDoc = (id: string, fn: (d: Doc) => Doc) => this.update<Doc>(id, fn)
  updatePage = (id: string, pageId: string, fn: (p: Page) => Page) =>
    this.updateDoc(id, d => ({ ...d, pages: d.pages.map(p => (p.id === pageId ? fn(p) : p)) }))

  trash = (id: string) => this.update(id, r => ({ ...r, deletedAt: Date.now() }))
  restore = (id: string) => this.update(id, r => ({ ...r, deletedAt: undefined }))

  /** Xóa hẳn: bỏ nội dung, giữ dấu vết để đồng bộ sang máy khác. */
  async purge(id: string) {
    const old = await this.get(id)
    if (!old) return
    await this.update(id, r => (r.kind === 'doc'
      ? { ...r, purged: true, pages: [], name: '', tags: [] }
      : { ...r, purged: true, name: '' }))
    await this.dropOrphans(old)
  }

  /** Xóa ảnh của bản cũ nếu không còn hồ sơ nào dùng tới. */
  async dropOrphans(old: Rec) {
    const used = new Set((await this.all()).flatMap(blobsOf))
    for (const b of blobsOf(old)) if (!used.has(b)) await this.db.delete('blobs', b)
    if (old.kind === 'doc') for (const p of old.pages) await this.db.delete('renders', p.id)
  }

  /** Ghi bản tải về từ Drive, chỉ khi trên máy chưa có ai sửa thêm trong lúc tải. */
  async applyRemote(r: Rec, expectedRev: string | undefined): Promise<boolean> {
    const tx = this.db.transaction('recs', 'readwrite')
    const cur = await tx.store.get(r.id)
    const ok = cur?.rev === expectedRev
    if (ok) await tx.store.put({ ...r, baseRev: r.rev })
    await tx.done
    if (ok) this.emit()
    return ok
  }
  async markSynced(id: string, rev: string) {
    const tx = this.db.transaction('recs', 'readwrite')
    const cur = await tx.store.get(id)
    if (cur) await tx.store.put({ ...cur, baseRev: rev })
    await tx.done
    this.emit()
  }

  getBlob = (id: string) => this.db.get('blobs', id)
  hasBlob = async (id: string) => (await this.db.getKey('blobs', id)) !== undefined
  async putBlob(b: Blob, id: string = uid()) {
    await this.db.put('blobs', b, id)
    return id
  }
  async dropBlobs(ids: string[]) { for (const b of ids) await this.db.delete('blobs', b) }
  getRender = (pageId: string) => this.db.get('renders', pageId)
  putRender = (pageId: string, r: Rendered) => this.db.put('renders', r, pageId)

  async wipe() {
    for (const s of ['recs', 'blobs', 'renders'] as const) await this.db.clear(s)
    for (const k of ['account', 'lastSync']) await this.db.delete('meta', k)
    this.emit()
  }
}

/** Mọi ảnh mà một bản ghi cần tới. */
export function blobsOf(r: Rec): string[] {
  if (r.kind === 'signature') return r.purged ? [] : [r.blob]
  if (r.kind !== 'doc') return []
  return [...new Set(r.pages.flatMap(p => [p.blob, ...p.annots.flatMap(a => (a.type === 'image' ? [a.blob] : []))]))]
}
