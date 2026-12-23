import { DriveError, type DriveApi, type DriveFile } from '../src/lib/drive'

export class FakeDrive implements DriveApi {
  files = new Map<string, DriveFile & { body?: Blob; trashed?: boolean }>()
  email = 'a@test'
  failAfter = Infinity
  writes = 0
  private n = 0
  private tick() { return new Date(1.7e12 + ++this.n * 1000).toISOString() }
  private write() { if (++this.writes > this.failAfter) throw new DriveError(403, 'đứt giữa chừng') }
  account = async () => this.email
  list = async () => [...this.files.values()].filter(f => !f.trashed).map(({ body: _, ...f }) => ({ ...f }))
  async createFolder(name: string, parent: string | null, properties: Record<string, string>) {
    this.write()
    const t = this.tick(), f = { id: `f${this.n}`, name, parents: parent ? [parent] : [], properties, createdTime: t, modifiedTime: t }
    this.files.set(f.id, f)
    return f
  }
  async upload(u: Parameters<DriveApi['upload']>[0]) {
    this.write()
    const t = this.tick(), old = u.id ? this.files.get(u.id) : undefined
    const f = { id: old?.id ?? `f${this.n}`, name: u.name, parents: old?.parents ?? [u.parent!], properties: u.props, createdTime: old?.createdTime ?? t, modifiedTime: t, body: u.body }
    this.files.set(f.id, f)
    return f
  }
  async patch(id: string, c: Parameters<DriveApi['patch']>[1]) {
    this.write()
    const f = this.files.get(id)!
    if (c.name) f.name = c.name
    if (c.trashed) f.trashed = true
    if (c.addParent) f.parents = [...(f.parents ?? []).filter(p => !c.removeParents?.includes(p)), c.addParent]
  }
  download = async (id: string) => this.files.get(id)!.body!
  of = (pm: string) => [...this.files.values()].filter(f => f.properties?.pm === pm && !f.trashed)
}
