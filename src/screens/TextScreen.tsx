import type { Doc } from '../types'
import { exportDoc, runOcr } from '../actions'
import { back, store, useRecs } from '../state'
import { busy, fail, IconBtn, toast } from '../ui'

export function TextScreen({ docId }: { docId: string }) {
  const d = useRecs()?.find(r => r.id === docId) as Doc | undefined
  if (!d) return null
  return <div class="screen">
    <header class="bar">
      <IconBtn n="back" label="Quay lại" onClick={back} /><h1>Chữ trong hồ sơ</h1>
      <IconBtn n="copy" label="Sao chép tất cả" onClick={() => navigator.clipboard.writeText(d.pages.map(p => p.text ?? '').join('\n\n')).then(() => toast('Đã sao chép'), fail)} />
      <IconBtn n="share" label="Xuất" onClick={() => exportDoc(d)} />
    </header>
    <main class="body ocr">
      <p><small>Máy tự đọc từ ảnh nên có thể sai, nhất là con số. Sửa trực tiếp vào ô bên dưới.</small></p>
      {d.pages.map((p, i) => <section key={p.id}>
        <div class="row"><h3 class="grow">Trang {i + 1}</h3><button onClick={() => busy('Đang nhận dạng lại…', say => runOcr(docId, say, [p.id]))}>Nhận dạng lại</button></div>
        <textarea aria-label={`Chữ trang ${i + 1}`} value={p.text ?? ''} onChange={e => { const text = e.currentTarget.value; store.updatePage(docId, p.id, x => ({ ...x, text })) }} />
      </section>)}
    </main>
  </div>
}
