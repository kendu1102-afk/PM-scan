// Chạy thử toàn bộ luồng trong Chromium: chụp, OCR, xuất, ghi chú, đồng bộ hai thiết bị.
// Cần đã chạy "npm run build".
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { preview } from 'vite'
import { fakeDrive, GIS, photo } from './fixtures.mjs'

let pw
try { pw = createRequire(import.meta.url)('playwright') } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright') }
const OUT = 'e2e/out'
mkdirSync(OUT, { recursive: true })
// Phục vụ ở đường dẫn con, giống GitHub Pages
const server = await preview({ base: '/PM-scan/', preview: { port: 4199 } }), URL_ = 'http://localhost:4199/PM-scan/'
let b = await pw.chromium.launch()
await photo(b, `${OUT}/photo.jpg`)
await b.close()
writeFileSync(`${OUT}/cam.mjpeg`, readFileSync(`${OUT}/photo.jpg`))
b = await pw.chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' }, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${OUT}/cam.mjpeg`] })
const drive = fakeDrive(), errors = []

async function device(name) {
  const c = await b.newContext({ ...pw.devices['Pixel 7'], permissions: ['camera', 'clipboard-read', 'clipboard-write'], acceptDownloads: true, serviceWorkers: 'block' })
  await c.route('https://www.googleapis.com/**', drive.handle)
  await c.route('https://accounts.google.com/**', r => r.fulfill({ contentType: 'text/javascript', body: GIS }))
  await c.addInitScript(() => { localStorage['pmscan.clientId'] = 'x'; Navigator.prototype.canShare = undefined })
  c.setDefaultTimeout(12000)
  const p = await c.newPage()
  p.on('pageerror', e => errors.push(`${name}: ${e.stack}`))
  p.on('console', m => m.type() === 'error' && !/Parameter not found|Estimating resolution/.test(m.text()) && errors.push(`${name}: ${m.text()}`))
  await p.goto(URL_)
  return p
}
const step = async (name, fn) => { const t = Date.now(); await fn(); console.log(`✓ ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`) }
const btn = (p, n, exact = true) => p.getByRole('button', { name: n, exact })
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` })
const login = async p => {
  await p.goto(`${URL_}#/settings`)
  await p.getByRole('button', { name: /Đăng nhập Google|Đồng bộ ngay/ }).click()
  await p.locator('.dot.idle').waitFor({ timeout: 40000 })
}
const ready = async p => { await p.getByText('Tệp đã sẵn sàng').waitFor({ timeout: 20000 }); await btn(p, 'Lưu vào máy').last().click() }
const save = async (p, kind) => {
  await p.locator('.dock').getByRole('button', { name: 'Chia sẻ' }).click()
  await btn(p, kind).click()
  const [d] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), (async () => { await btn(p, 'Lưu vào máy').first().click(); await ready(p) })()])
  const f = `${OUT}/${d.suggestedFilename()}`
  await d.saveAs(f)
  return f
}

let A, B, docUrl
try {
  A = await device('A')
  await step('màn hình trống', () => A.getByText('Chưa có hồ sơ nào').waitFor())
  await step('máy ảnh thấy mép giấy, chụp 2 trang', async () => {
    await btn(A, 'Quét').click()
    await A.locator('svg.live polygon').waitFor({ timeout: 30000 })
    await shot(A, '1-camera')
    for (let i = 0; i < 2; i++) { await btn(A, 'Chụp').click(); await btn(A, `Xong (${i + 1})`).waitFor({ timeout: 20000 }) }
    await btn(A, 'Xong (2)').click()
    await A.locator('.page').nth(1).scrollIntoViewIfNeeded(); await A.locator('.page img').nth(1).waitFor({ timeout: 20000 })
    docUrl = A.url()
  })
  await step('nhập ảnh, tự cắt', async () => {
    const [fc] = await Promise.all([A.waitForEvent('filechooser'), (async () => { await btn(A, 'Thêm').last().click(); await btn(A, 'Ảnh trong máy').click() })()])
    await fc.setFiles(`${OUT}/photo.jpg`)
    await A.locator('.page').nth(2).scrollIntoViewIfNeeded(); await A.locator('.page img').nth(2).waitFor({ timeout: 20000 })
    await shot(A, '2-document')
  })
  await step('giữ trang nhập, xóa 2 trang đầu', async () => {
    await btn(A, 'Chọn trang').click()
    await A.locator('.page').nth(0).click(); await A.locator('.page').nth(1).click()
    await btn(A, 'Xóa').click(); await A.locator('.sheet').getByRole('button', { name: 'Xóa' }).click()
    await A.waitForFunction(() => document.querySelectorAll('.page').length === 1)
  })
  await step('đổi tên', async () => {
    await A.getByTitle('Đổi tên').click(); await A.locator('.sheet input').fill('Nghiệm thu Km10'); await btn(A, 'Lưu').click()
    await A.getByRole('heading', { name: 'Nghiệm thu Km10' }).waitFor()
  })
  await step('nhận dạng chữ tiếng Việt', async () => {
    await btn(A, 'Lấy chữ').click()
    await A.locator('textarea').waitFor({ timeout: 60000 })
    const t = await A.locator('textarea').inputValue()
    writeFileSync(`${OUT}/ocr.txt`, t)
    for (const s of ['NGHIỆM THU', 'Đào nền đường', '1250,5', 'Phát quang cây cỏ']) assert.ok(t.includes(s), `OCR thiếu "${s}":\n${t}`)
    await shot(A, '3-ocr')
    await btn(A, 'Quay lại').click()
  })
  await step('sửa trang: cắt, màu, bút, chữ, che, chữ ký', async () => {
    await A.locator('.page').click()
    await A.locator('.stage img').waitFor({ timeout: 20000 })
    await shot(A, '4-page')
    await btn(A, 'Cắt').click(); await A.locator('[data-corner="0"]').waitFor(); await A.waitForTimeout(400)
    const c = await A.locator('[data-corner="0"]').boundingBox()
    await A.mouse.move(c.x + 13, c.y + 13); await A.mouse.down(); await A.mouse.move(c.x + 16, c.y + 17, { steps: 3 }); await shot(A, '5-crop'); await A.mouse.up()
    await btn(A, 'Bỏ thay đổi').click()
    await btn(A, 'Màu').click(); await btn(A, 'Đen trắng').click(); await A.waitForTimeout(1500); await shot(A, '6-filter'); await btn(A, 'Lưu').click()
    await btn(A, 'Ghi chú, ký').click(); await A.waitForTimeout(1200)
    const s = await A.locator('.fitbox').boundingBox(), at = (x, y) => [s.x + s.width * x, s.y + s.height * y]
    const drag = async (x, y, x2, y2) => { await A.mouse.move(...at(x, y)); await A.mouse.down(); await A.mouse.move(...at(x2, y2), { steps: 6 }); await A.mouse.up() }
    await btn(A, 'Bút dạ quang').click(); await drag(0.2, 0.32, 0.5, 0.32)
    await btn(A, 'Che trắng').click(); await drag(0.05, 0.12, 0.95, 0.18)
    await btn(A, 'Chữ').click(); await A.locator('.sheet textarea').fill('Lý trình Km10+500'); await btn(A, 'Đặt lên trang').click()
    await btn(A, 'Xong').click()
    await btn(A, 'Chữ ký').click(); const pad = await A.locator('.pad').boundingBox()
    await A.mouse.move(pad.x + 40, pad.y + 120); await A.mouse.down()
    for (let i = 0; i < 30; i++) await A.mouse.move(pad.x + 40 + i * 8, pad.y + 100 + Math.sin(i / 2) * 45)
    await A.mouse.up(); await btn(A, 'Lưu và dùng').click(); await A.waitForTimeout(600)
    await shot(A, '7-annotate')
    await btn(A, 'Lưu').click(); await btn(A, 'Quay lại').click()
    await A.waitForTimeout(1500); await shot(A, '8-done')
  })
  await step('xuất PDF, Excel, Word, JPG', async () => {
    await A.goto(docUrl)
    await btn(A, 'Lấy chữ').click(); await A.locator('textarea').waitFor({ timeout: 60000 })
    assert.ok(!(await A.locator('textarea').inputValue()).includes('Bảo dưỡng'), 'chữ đã che vẫn bị đọc ra')
    await btn(A, 'Quay lại').click()
    for (const k of ['PDF', 'Excel', 'Word', 'Ảnh JPG', 'Ảnh dài', 'Văn bản']) console.log('   ', k, await save(A, k))
  })
  await step('Excel chia đúng cột', async () => {
    const cells = execFileSync('unzip', ['-p', `${OUT}/Nghiệm thu Km10.xlsx`, 'xl/sharedStrings.xml'], { encoding: 'utf8' })
    for (const v of ['Đào nền đường', 'm3', '1250,5', '345,7']) assert.ok(cells.includes(`>${v}<`), `thiếu ô "${v}": ${cells}`)
  })
  await step('PDF có mật khẩu mở lại được', async () => {
    await A.locator('.dock').getByRole('button', { name: 'Chia sẻ' }).click()
    await btn(A, 'PDF').click()
    await A.getByLabel('Mật khẩu mở tệp').fill('1234'); await A.getByLabel('Dấu chìm').fill('BẢN NHÁP')
    const [d] = await Promise.all([A.waitForEvent('download'), (async () => { await btn(A, 'Lưu vào máy').first().click(); await ready(A) })()])
    await d.saveAs(`${OUT}/locked.pdf`)
    const [fc] = await Promise.all([A.waitForEvent('filechooser'), (async () => { await btn(A, 'Thêm').last().click(); await btn(A, 'Tệp PDF').click() })()])
    await fc.setFiles(`${OUT}/locked.pdf`)
    await A.locator('.sheet input').fill('1234'); await btn(A, 'Mở').click()
    await A.locator('.page').nth(1).scrollIntoViewIfNeeded(); await A.locator('.page img').nth(1).waitFor({ timeout: 20000 })
  })
  await step('đăng nhập và đẩy lên Drive', async () => {
    await login(A)
    const names = [...drive.files.values()].map(f => f.name)
    assert.ok(names.includes('Nghiệm thu Km10.pdf') && names.includes('Hiếu Scan'), names.join())
    await shot(A, '9-settings')
  })
  await step('máy B đăng nhập cùng tài khoản: thấy đủ, tìm theo nội dung', async () => {
    B = await device('B')
    await login(B); await B.goto(URL_)
    await B.getByPlaceholder('Tìm theo').fill('dao nen duong')
    await B.getByText('Nghiệm thu Km10').click()
    await B.locator('.page').nth(1).scrollIntoViewIfNeeded(); await B.locator('.page img').nth(1).waitFor({ timeout: 20000 })
    await shot(B, '10-device-b')
  })
  await step('B đổi tên, A nhận được', async () => {
    await B.getByTitle('Đổi tên').click(); await B.locator('.sheet input').fill('Đã duyệt'); await btn(B, 'Lưu').click()
    await login(B); await login(A); await A.goto(URL_)
    await A.getByText('Đã duyệt').waitFor(); await A.locator('.thumb img').first().waitFor(); await shot(A, '11-library')
    assert.equal([...drive.files.values()].filter(f => f.name.endsWith('.pdf') && !f.trashed).length, 1)
  })
  await step('chế độ thẻ: ghép hai mặt vào A4', async () => {
    await btn(A, 'Quét').click(); await btn(A, 'Thẻ').click()
    await A.locator('svg.live polygon').waitFor({ timeout: 20000 })
    await btn(A, 'Chụp').click(); await A.getByText('Lật thẻ').waitFor({ timeout: 20000 })
    await btn(A, 'Chụp').click(); await btn(A, 'Xong (1)').click({ timeout: 20000 })
    await A.locator('.page img').waitFor({ timeout: 20000 }); await shot(A, '12-card')
  })
  assert.deepEqual(errors, [])
  console.log('ĐẠT')
} catch (e) {
  console.error('HỎNG:', e.message, '\n', errors.join('\n'))
  await A?.screenshot({ path: `${OUT}/fail-A.png` }); await B?.screenshot({ path: `${OUT}/fail-B.png` })
  process.exitCode = 1
} finally {
  await b.close(); await server.close()
}
