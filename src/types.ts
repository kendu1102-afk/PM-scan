export type Pt = [number, number]
export type Quad = [Pt, Pt, Pt, Pt] // trên-trái, trên-phải, dưới-phải, dưới-trái; tọa độ 0..1 trên ảnh gốc
export type Filter = 'original' | 'magic' | 'light' | 'gray' | 'bw' | 'eco' | 'invert'

/** Tọa độ 0..1 trên trang đã nắn; kích thước tính theo cạnh dài nên không đổi khi xoay. */
export type Annot =
  | { type: 'pen'; color: string; size: number; alpha: number; pts: Pt[] }
  | { type: 'box'; color: string; pts: Pt[] } // che trắng / bôi đen, 4 góc
  | { type: 'erase'; size: number; pts: Pt[] } // tô lên vết bẩn, ngón tay để xóa
  | { type: 'text'; at: Pt; text: string; color: string; size: number; angle: number }
  | { type: 'image'; at: Pt; blob: string; w: number; ratio: number; angle: number }

/** b = [x0, y0, x1, y1] theo tỉ lệ trang, l = số thứ tự dòng */
export interface Word { t: string; b: [number, number, number, number]; l: number }

export interface Page {
  id: string
  blob: string // ảnh gốc, không bao giờ bị sửa
  w: number
  h: number
  quad: Quad
  rot: 0 | 90 | 180 | 270
  filter: Filter
  bright: number
  contrast: number
  annots: Annot[]
  text?: string
  words?: Word[]
}

interface Base {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  rev: string // đổi sau mỗi lần sửa
  baseRev?: string // rev ở lần đồng bộ gần nhất; khác rev = còn thay đổi chưa đẩy lên
  device: string
  deletedAt?: number // đang ở thùng rác
  purged?: boolean // đã xóa hẳn, giữ lại dấu vết để thiết bị khác xóa theo
}
export interface Doc extends Base { kind: 'doc'; folderId: string | null; tags: string[]; starred: boolean; pages: Page[] }
export interface Folder extends Base { kind: 'folder'; parentId: string | null }
export interface Signature extends Base { kind: 'signature'; blob: string; ratio: number }
export type Rec = Doc | Folder | Signature
