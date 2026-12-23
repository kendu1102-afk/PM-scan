import { expect, test } from 'vitest'
import { toGrid } from '../src/lib/table'
import type { Word } from '../src/types'

const w = (t: string, x: number, y: number, len = t.length * 0.012): Word => ({ t, l: 0, b: [x, y, x + len, y + 0.02] })
test('dựng bảng khối lượng, giữ ô trống và ô nhiều chữ', () => {
  const g = toGrid([
    w('STT', 0.05, 0.1), w('Hạng', 0.15, 0.101), w('mục', 0.22, 0.099), w('KL', 0.7, 0.1),
    w('1', 0.05, 0.15), w('Đào', 0.15, 0.152), w('nền', 0.2, 0.15), w('đường', 0.25, 0.15), w('1.234,5', 0.68, 0.151),
    w('2', 0.05, 0.2), w('Đắp', 0.15, 0.2), w('K95', 0.2, 0.2),
  ])
  expect(g).toEqual([['STT', 'Hạng mục', 'KL'], ['1', 'Đào nền đường', '1.234,5'], ['2', 'Đắp K95', '']])
  expect(toGrid([])).toEqual([])
})

test('tiêu đề và câu kết luận vắt ngang không làm dồn cột', () => {
  const row = (y: number, ...c: [string, number][]) => c.map(([t, x]) => w(t, x, y))
  const g = toGrid([
    ...row(0.05, ['BIÊN', 0.3], ['BẢN', 0.36], ['NGHIỆM', 0.41], ['THU', 0.49], ['ĐỢT', 0.54], ['MỘT', 0.59]),
    ...row(0.1, ['STT', 0.05], ['Tên', 0.2], ['KL', 0.7]), ...row(0.15, ['1', 0.05], ['Đào', 0.2], ['nền', 0.245], ['12,4', 0.7]),
    ...row(0.2, ['(đất', 0.2], ['cấp', 0.255], ['3)', 0.3]), ...row(0.25, ['2', 0.05], ['Đắp', 0.2], ['8', 0.7]),
    ...row(0.35, ['Kết', 0.05], ['luận:', 0.095], ['đồng', 0.165], ['ý', 0.225], ['nghiệm', 0.245], ['thu', 0.33], ['toàn', 0.375], ['bộ', 0.435], ['khối', 0.47], ['lượng', 0.53], ['đợt', 0.6], ['này', 0.65]),
  ])
  expect(g).toEqual([['BIÊN BẢN NGHIỆM THU ĐỢT MỘT'], ['STT', 'Tên', 'KL'], ['1', 'Đào nền', '12,4'], ['', '(đất cấp 3)', ''], ['2', 'Đắp', '8'], ['Kết luận: đồng ý nghiệm thu toàn bộ khối lượng đợt này']])
})
