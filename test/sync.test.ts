import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'vitest'
import { blobsOf, Store } from '../src/lib/db'
import { FULL_QUAD } from '../src/lib/geometry'
import { AccountMismatch, decide, sync } from '../src/lib/sync'
import type { Doc, Page } from '../src/types'
import { FakeDrive } from './fakeDrive'

let n = 0, A: Store, B: Store, drive: FakeDrive
const makePdf = async () => new Blob(['pdf'])
const run = (s: Store) => sync(s, drive, { makePdf })
const pause = () => new Promise(r => setTimeout(r, 3))
const page = async (s: Store, txt = 'x'): Promise<Page> => ({
  id: crypto.randomUUID(), blob: await s.putBlob(new Blob([txt])), w: 100, h: 100, quad: FULL_QUAD, rot: 0, filter: 'magic', bright: 0, contrast: 0, annots: [],
})
const docs = async (s: Store) => ((await s.all()).filter(r => r.kind === 'doc') as Doc[]).filter(d => !d.purged)

beforeEach(async () => {
  n++
  ;[A, B] = [await Store.open(`a${n}`), await Store.open(`b${n}`)]
  drive = new FakeDrive()
})

test('bảng quyết định', () => {
  expect(decide(undefined, 'r1')).toBe('pull')
  expect(decide({ rev: 'a' }, undefined)).toBe('push')
  expect(decide({ rev: 'a', baseRev: 'a' }, undefined)).toBe('push')
  expect(decide({ rev: 'a', baseRev: 'a' }, 'a')).toBe('none')
  expect(decide({ rev: 'b', baseRev: 'a' }, 'a')).toBe('push')
  expect(decide({ rev: 'a', baseRev: 'a' }, 'b')).toBe('pull')
  expect(decide({ rev: 'c', baseRev: 'a' }, 'b')).toBe('conflict')
  expect(decide({ rev: 'c', baseRev: 'a' }, 'c')).toBe('mark')
})

test('máy B nhận đủ hồ sơ, thư mục và ảnh; chạy lại không ghi thêm', async () => {
  const f = await A.newFolder('QL2: Km10', null)
  const d = await A.newDoc('Biên bản/01', f.id, [await page(A, 'ảnh')])
  await run(A); await run(B)
  expect((await B.doc(d.id))?.name).toBe('Biên bản/01')
  expect(await (await B.getBlob(d.pages[0].blob))!.text()).toBe('ảnh')
  const pdf = drive.of('pdf')[0]
  expect(pdf.name).toBe('Biên bản-01.pdf')
  expect(drive.files.get(pdf.parents![0])!.name).toBe('QL2- Km10')
  const w = drive.writes
  await run(A); await run(B); await run(A)
  expect(drive.writes).toBe(w)
})

test('sửa song song: giữ cả hai bản trên cả hai máy', async () => {
  const d = await A.newDoc('Gốc', null, [await page(A)])
  await run(A); await run(B)
  const pa = await page(A, 'từ A'), pb = await page(B, 'từ B')
  await A.updateDoc(d.id, x => ({ ...x, pages: [...x.pages, pa] }))
  await pause()
  await B.updateDoc(d.id, x => ({ ...x, pages: [...x.pages, pb] }))
  await run(A); await run(B); await run(A)
  for (const s of [A, B]) {
    const all = await docs(s)
    expect(all.map(x => x.name).sort()).toEqual(['Gốc', 'Gốc (bản sửa song song)'])
    for (const id of all.flatMap(blobsOf)) expect(await s.hasBlob(id)).toBe(true)
    expect(new Set(all.flatMap(blobsOf))).toEqual(new Set([d.pages[0].blob, pa.blob, pb.blob]))
  }
})

test('sửa song song khi bản trên máy mới hơn', async () => {
  const d = await A.newDoc('Gốc', null, [await page(A)])
  await run(A); await run(B)
  const pb = await page(B), pa = await page(A)
  await B.updateDoc(d.id, x => ({ ...x, pages: [pb] }))
  await run(B); await pause()
  await A.updateDoc(d.id, x => ({ ...x, pages: [pa] }))
  await run(A); await run(B)
  for (const s of [A, B]) {
    expect((await s.doc(d.id))!.pages[0].blob).toBe(pa.blob)
    expect((await docs(s)).length).toBe(2)
  }
})

test('một máy xóa, máy kia sửa: bản sửa được giữ', async () => {
  const d = await A.newDoc('Hồ sơ', null, [await page(A)])
  await run(A); await run(B)
  await A.updateDoc(d.id, x => ({ ...x, name: 'Đã sửa' }))
  await pause()
  await B.trash(d.id); await B.purge(d.id)
  await run(B); await run(A); await run(B)
  for (const s of [A, B]) {
    const x = await s.doc(d.id)
    expect([x?.name, x?.purged, x?.deletedAt]).toEqual(['Đã sửa', undefined, undefined])
    expect(await s.hasBlob(x!.pages[0].blob)).toBe(true)
  }
})

test('xóa hẳn lan sang máy khác và gỡ PDF', async () => {
  const d = await A.newDoc('Bỏ', null, [await page(A)])
  await run(A); await run(B)
  await A.trash(d.id); await A.purge(d.id)
  await run(A); await run(B)
  expect(await docs(B)).toEqual([])
  expect(await B.hasBlob(d.pages[0].blob)).toBe(false)
  expect(drive.of('pdf').length).toBe(0)
})

test('đứt mạng ở mọi thời điểm rồi chạy lại vẫn đủ, không trùng', async () => {
  for (let stop = 1; stop <= 9; stop++) {
    const a = await Store.open(`cut-a${stop}`), b = await Store.open(`cut-b${stop}`)
    drive = new FakeDrive()
    const f = await a.newFolder('TM', null)
    await a.newDoc('1', f.id, [await page(a), await page(a)])
    await a.newDoc('2', null, [await page(a)])
    drive.failAfter = stop
    await run(a).catch(() => {})
    drive.failAfter = Infinity
    await run(a); await run(b)
    expect((await docs(b)).map(d => d.name).sort()).toEqual(['1', '2'])
    expect([drive.of('rec').length, drive.of('blob').length, drive.of('pdf').length, drive.of('root').length]).toEqual([3, 3, 2, 1])
  }
})

test('xóa tay dữ liệu trên Drive không làm mất hồ sơ trên máy', async () => {
  await A.newDoc('Quan trọng', null, [await page(A)])
  await run(A)
  drive.files.clear()
  await run(A); await run(B)
  expect((await docs(B))[0].name).toBe('Quan trọng')
})

test('đổi tài khoản thì dừng, không trộn dữ liệu', async () => {
  await A.newDoc('Của A', null, [await page(A)])
  await run(A)
  drive = new FakeDrive(); drive.email = 'b@test'
  await expect(run(A)).rejects.toThrow(AccountMismatch)
  expect(drive.writes).toBe(0)
})
