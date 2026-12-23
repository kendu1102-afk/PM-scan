// Dựng ảnh "chụp nghiêng" một bảng khối lượng tiếng Việt để làm dữ liệu thử.
export const SHEET = `<meta charset=utf8><style>body{margin:0;width:1500px;height:2000px;background:#5c4630;overflow:hidden;perspective:3200px}
.p{position:absolute;left:210px;top:190px;width:1080px;height:1527px;background:#f4f2ea;transform:rotateX(14deg) rotateY(-9deg) rotateZ(4deg);padding:90px 80px;box-sizing:border-box;font:30px "DejaVu Sans"}
h1{font-size:38px;text-align:center}table{border-collapse:collapse;width:100%;margin:40px 0}td,th{border:2px solid #222;padding:14px;text-align:left}
.s{position:absolute;inset:0;background:linear-gradient(105deg,#0000 45%,#0007 80%)}</style>
<div class=p><h1>BIÊN BẢN NGHIỆM THU</h1><p>Công trình: Bảo dưỡng thường xuyên quốc lộ</p>
<table><tr><th>STT<th>Hạng mục<th>Đơn vị<th>Khối lượng<tr><td>1<td>Đào nền đường<td>m3<td>1250,5<tr><td>2<td>Đắp đất nền<td>m3<td>980,2<tr><td>3<td>Vá ổ gà mặt đường<td>m2<td>345,7<tr><td>4<td>Phát quang cây cỏ<td>km<td>12,4</table>
<p>Kết luận: Đồng ý nghiệm thu và chuyển bước tiếp theo.</p></div><div class=s></div>`

export async function photo(browser, path) {
  const p = await browser.newPage({ viewport: { width: 1500, height: 2000 } })
  await p.setContent(SHEET)
  await p.screenshot({ path, type: 'jpeg', quality: 90 })
  await p.close()
}

/** Google Drive REST giả lập ở tầng HTTP, dùng chung cho nhiều "thiết bị". */
export function fakeDrive() {
  const files = new Map(); let n = 0
  const now = () => new Date(Date.now() + ++n).toISOString()
  const pub = ({ body, mime, trashed, ...f }) => f
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'Location' }
  const save = (id, meta, body, mime) => {
    const old = files.get(id) ?? { id: `F${++n}`, createdTime: now(), parents: meta.parents ?? [] }
    const f = { ...old, name: meta.name ?? old.name, properties: { ...old.properties, ...meta.properties }, modifiedTime: now(), ...(body && { body, mime }) }
    files.set(f.id, f); return f
  }
  const sessions = new Map()
  const handle = async route => {
    const r = route.request(), u = new URL(r.url()), id = u.pathname.split('/files/')[1]
    const json = (o, h = {}) => route.fulfill({ status: 200, headers: { ...cors, ...h }, contentType: 'application/json', body: JSON.stringify(o) })
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (r.headers().authorization !== 'Bearer tok') return route.fulfill({ status: 401, headers: cors, body: 'unauth' })
    if (u.pathname.endsWith('/about')) return json({ user: { emailAddress: 'thu@example.com' } })
    if (u.searchParams.get('alt') === 'media') return route.fulfill({ status: 200, headers: cors, contentType: files.get(id).mime, body: files.get(id).body })
    if (u.searchParams.get('uploadType') === 'resumable' && r.method() !== 'PUT') { const k = `S${++n}`; sessions.set(k, [id, r.postDataJSON(), r.headers()['x-upload-content-type']]); return json({}, { Location: `https://www.googleapis.com/upload/session?k=${k}` }) }
    if (u.pathname.endsWith('/session')) { const [i, m, t] = sessions.get(u.searchParams.get('k')); return json(pub(save(i, m, r.postDataBuffer(), t))) }
    if (u.searchParams.get('uploadType') === 'multipart') {
      const b = r.postDataBuffer(), bd = '--' + r.headers()['content-type'].split('boundary=')[1]
      const p1 = b.indexOf('\r\n\r\n') + 4, e1 = b.indexOf(`\r\n${bd}`, p1), p2 = b.indexOf('\r\n\r\n', e1) + 4, e2 = b.lastIndexOf(`\r\n${bd}--`)
      return json(pub(save(id, JSON.parse(b.subarray(p1, e1)), b.subarray(p2, e2), /Content-Type: (.+)/.exec(b.subarray(e1 + bd.length, p2).toString())[1])))
    }
    if (r.method() === 'GET') return json({ files: [...files.values()].filter(f => !f.trashed).map(pub) })
    if (r.method() === 'PATCH') { const m = r.postDataJSON(); save(id, m); const f = files.get(id); if (m.trashed) f.trashed = true; if (u.searchParams.get('addParents')) f.parents = [u.searchParams.get('addParents')]; return json(pub(f)) }
    return json(pub(save(null, r.postDataJSON())))
  }
  return { files, handle }
}
export const GIS = `window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,revoke(){},initTokenClient:c=>({requestAccessToken:()=>setTimeout(()=>c.callback({access_token:'tok',expires_in:3600}))})}}}`
