// Google Drive REST v3, quyền drive.file: ứng dụng chỉ thấy các tệp do chính nó tạo.
export interface DriveFile {
  id: string
  name: string
  parents?: string[]
  modifiedTime: string
  createdTime: string
  properties?: Record<string, string>
}
export interface DriveApi {
  account(): Promise<string>
  list(): Promise<DriveFile[]>
  createFolder(name: string, parent: string | null, props: Record<string, string>): Promise<DriveFile>
  /** Tạo mới, hoặc ghi đè khi có `id`. */
  upload(f: { id?: string; name: string; parent?: string; props: Record<string, string>; body: Blob }): Promise<DriveFile>
  patch(id: string, change: { name?: string; trashed?: boolean; props?: Record<string, string>; addParent?: string; removeParents?: string[] }): Promise<void>
  download(id: string): Promise<Blob>
}

const API = 'https://www.googleapis.com/drive/v3'
const UP = 'https://www.googleapis.com/upload/drive/v3'
const FIELDS = 'id,name,parents,modifiedTime,createdTime,properties'
const FOLDER = 'application/vnd.google-apps.folder'

export class DriveError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export class GoogleDrive implements DriveApi {
  /** getToken(expired): expired là token vừa bị từ chối, cần xin token mới. */
  constructor(private getToken: (expired?: string) => Promise<string>) {}

  private async req(url: string, init: RequestInit = {}): Promise<Response> {
    let token = await this.getToken()
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } })
      if (res.ok) return res
      const body = await res.text()
      if (res.status === 401 && attempt === 0) {
        token = await this.getToken(token)
        continue
      }
      const busy = res.status === 429 || res.status >= 500 || (res.status === 403 && /rateLimit/i.test(body))
      if (busy && attempt < 4) {
        await new Promise(r => setTimeout(r, 2 ** attempt * 700 + Math.random() * 400))
        continue
      }
      throw new DriveError(res.status, /storageQuota/i.test(body) ? 'Google Drive đã đầy dung lượng' : `Google Drive báo lỗi ${res.status}: ${body.slice(0, 200)}`)
    }
  }
  private json = async (url: string, init?: RequestInit) => (await this.req(url, init)).json()
  private send = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })

  async account() {
    return (await this.json(`${API}/about?fields=user(emailAddress)`)).user.emailAddress as string
  }

  async list() {
    const out: DriveFile[] = []
    let page = ''
    do {
      const q = new URLSearchParams({ q: 'trashed = false', pageSize: '1000', spaces: 'drive', fields: `nextPageToken,files(${FIELDS})` })
      if (page) q.set('pageToken', page)
      const r = await this.json(`${API}/files?${q}`)
      out.push(...r.files)
      page = r.nextPageToken ?? ''
    } while (page)
    return out
  }

  createFolder(name: string, parent: string | null, props: Record<string, string>) {
    return this.json(`${API}/files?fields=${FIELDS}`, this.send('POST', { name, mimeType: FOLDER, properties: props, ...(parent && { parents: [parent] }) }))
  }

  async upload({ id, name, parent, props, body }: Parameters<DriveApi['upload']>[0]) {
    const meta = { name, properties: props, ...(!id && parent && { parents: [parent] }) }
    const method = id ? 'PATCH' : 'POST'
    const url = `${UP}/files${id ? `/${id}` : ''}?fields=${FIELDS}&uploadType=`
    const type = body.type || 'application/octet-stream'
    if (body.size > 4_500_000) {
      // Tệp lớn: Drive yêu cầu tải lên theo phiên
      const start = await this.req(url + 'resumable', { method, body: JSON.stringify(meta), headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': type } })
      return this.json(start.headers.get('Location')!, { method: 'PUT', body, headers: { 'Content-Type': type } })
    }
    const b = `pmscan${crypto.randomUUID()}`
    const multi = new Blob([
      `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`,
      body, `\r\n--${b}--`,
    ])
    return this.json(url + 'multipart', { method, body: multi, headers: { 'Content-Type': `multipart/related; boundary=${b}` } })
  }

  async patch(id: string, c: Parameters<DriveApi['patch']>[1]) {
    const q = new URLSearchParams()
    if (c.addParent) q.set('addParents', c.addParent)
    if (c.removeParents?.length) q.set('removeParents', c.removeParents.join(','))
    await this.req(`${API}/files/${id}?${q}`, this.send('PATCH', { name: c.name, trashed: c.trashed, properties: c.props }))
  }

  download = async (id: string) => (await this.req(`${API}/files/${id}?alt=media`)).blob()
}
