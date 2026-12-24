// So cách dò mép cũ (đường viền OpenCV) với cách mới (mô hình AI) trên các cảnh khó dựng sẵn.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

let pw
try { pw = createRequire(import.meta.url)('playwright') } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright') }
const shots = []

const W = 1200, H = 1600
const lines = n => Array.from({ length: n }, (_, i) => `<p style="margin:0 0 16px">${'Khối lượng đào đắp nền đường lý trình Km10+500 theo hồ sơ thiết kế '.slice(0, 40 + (i * 7) % 28)}</p>`).join('')
const table = `<table style="border-collapse:collapse;width:100%">${'<tr><td style="border:3px solid #111;padding:14px">1</td><td style="border:3px solid #111">Vá ổ gà mặt đường</td><td style="border:3px solid #111">345,7</td></tr>'.repeat(12)}</table>`
const wood = 'repeating-linear-gradient(93deg,#6b4a2c 0 22px,#8a633d 22px 31px,#5a3c22 31px 70px,#77522f 70px 74px)'
const tile = 'conic-gradient(#8d8a82 25%,#bcb8ae 0 50%,#8d8a82 0 75%,#bcb8ae 0) 0 0/260px 260px'
const junk = `<div style="position:absolute;left:-90px;top:120px;width:380px;height:520px;background:#e9e6dc;transform:rotate(-28deg)"></div>
<div style="position:absolute;right:-60px;bottom:60px;width:330px;height:240px;background:#2b4f7e;transform:rotate(19deg);border-radius:20px"></div>
<div style="position:absolute;left:90px;bottom:120px;width:520px;height:34px;background:#c8262c;transform:rotate(-9deg);border-radius:17px"></div>
<div style="position:absolute;right:80px;top:60px;width:230px;height:230px;border-radius:50%;background:#f2f2f2"></div>`
const finger = '<div style="position:absolute;left:95px;top:1190px;width:260px;height:120px;border-radius:60px;background:#c98f6f;transform:rotate(18deg)"></div>'

const scenes = [
  ['bàn gỗ tối', { bg: '#4a3524' }],
  ['gỗ có vân', { bg: wood }],
  ['nền gạch hoa', { bg: tile }],
  ['bàn bừa bộn', { bg: '#5b5247', under: junk }],
  ['giấy trắng, nền sáng', { bg: '#d9d5cc', paper: '#f6f5f1' }],
  ['trang có bảng kẻ đậm', { bg: '#63584c', body: table }],
  ['bóng đổ mạnh', { bg: '#7a746a', shade: 'linear-gradient(115deg,#0000 35%,#000b 75%)' }],
  ['thiếu sáng', { bg: '#53483c', dim: 0.42 }],
  ['ngón tay giữ giấy', { bg: '#3f4a45', over: finger }],
  ['nghiêng nhiều', { bg: wood, tf: 'rotateX(34deg) rotateZ(14deg)' }],
  ['giấy nằm ngang', { bg: '#394049', tf: 'rotateZ(88deg) rotateY(8deg)', scale: 0.92 }],
  ['không có giấy', { bg: wood, under: junk.split('\n')[1], none: true }],
]
const html = o => `<meta charset=utf8><style>body{margin:0;width:${W}px;height:${H}px;background:${o.bg};overflow:hidden;perspective:2600px;filter:brightness(${o.dim ?? 1})}
.p{position:absolute;left:210px;top:230px;width:780px;height:1100px;background:${o.paper ?? '#efede6'};transform:scale(${o.scale ?? 1}) ${o.tf ?? 'rotateX(12deg) rotateY(-8deg) rotateZ(5deg)'};padding:80px 60px;box-sizing:border-box;font:24px "DejaVu Sans";color:#222;box-shadow:0 8px 18px #0005}
.c{position:absolute;width:0;height:0}.s{position:fixed;inset:0;background:${o.shade ?? 'none'}}</style>${o.under ?? ''}${o.none ? '' : `<div class=p><h2 style="text-align:center">BIÊN BẢN NGHIỆM THU</h2>${o.body ?? lines(16)}
<i class=c style="left:0;top:0"></i><i class=c style="right:0;top:0"></i><i class=c style="right:0;bottom:0"></i><i class=c style="left:0;bottom:0"></i></div>`}${o.over ?? ''}<div class=s></div>`

// Tắt tự tải lại trang để máy chủ thử không ngắt ngang lúc đang đo
const server = await createServer({ server: { port: 4188, hmr: false, watch: null }, optimizeDeps: { include: ['scanic'] }, logLevel: 'error' })
await server.listen()
const browser = await pw.chromium.launch()
try {
  const maker = await browser.newPage({ viewport: { width: W, height: H } })
  const truth = []
  for (const [i, [, o]] of scenes.entries()) {
    await maker.setContent(html(o))
    truth.push(await maker.locator('.c').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y] })))
    shots[i] = await maker.screenshot({ type: 'jpeg', quality: 82 })
  }
  const page = await browser.newPage()
  page.on('pageerror', e => console.error(e.message))
  page.on('console', m => /warn|error/.test(m.type()) && console.error(m.text()))
  await page.route('**/_scenes/*', r => r.fulfill({ contentType: 'image/jpeg', body: shots[+/(\d+)\.jpg/.exec(r.request().url())[1]] }))
  await page.goto('http://localhost:4188/e2e/detect.html')
  await page.waitForFunction(() => window.ready)
  // Sai số = góc lệch nhất, tính bằng % đường chéo ảnh
  const err = (q, t) => !q ? null : Math.max(...t.map(([x, y], i) => Math.hypot(q[i][0] * (W - 1) - x, q[i][1] * (H - 1) - y))) / Math.hypot(W, H) * 100
  const show = (q, t) => !t.length ? (q ? 'BẮT NHẦM' : 'đúng (không có)') : q ? `${err(q, t).toFixed(1)}%` : 'không thấy'
  let good = 0, goodOld = 0
  for (const [i, [name]] of scenes.entries()) {
    const r = await page.evaluate(([u]) => window.run(u, true), [`/_scenes/${i}.jpg`])
    const t = truth[i]
    // Góc theo thứ tự trên-trái, trên-phải… của ảnh; giấy xoay ngang thì xoay danh sách góc thật cho khớp
    const turns = t.length ? [0, 1, 2, 3].map(k => [...t.slice(k), ...t.slice(0, k)]) : [t]
    const best = q => turns.reduce((a, b) => ((err(q, b) ?? 0) < (err(q, a) ?? 0) ? b : a))
    const ok = q => (!t.length ? !q : !!q && err(q, best(q)) < 1.5)
    good += ok(r.now); goodOld += ok(r.old)
    console.log(`${name.padEnd(24)} cũ: ${show(r.old, best(r.old)).padEnd(16)} mới: ${show(r.now, best(r.now)).padEnd(16)} ${r.ms.toFixed(0)} ms`)
  }
  console.log(`Đạt (lệch dưới 1,5%): cũ ${goodOld}/${scenes.length}, mới ${good}/${scenes.length}`)
  assert.ok(good >= scenes.length - 2 && good > goodOld)
} finally {
  await browser.close(); await server.close()
}
