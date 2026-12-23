import { useEffect, useRef, useState } from 'preact/hooks'
import type { Page, Quad } from '../types'
import { composeCard, detectQuad, draw, ctx2d, makePage, warmUp } from '../lib/imaging'
import { splitBook } from '../lib/geometry'
import { uid } from '../lib/db'
import { back, go, setSettings, settings, stampName, store, useWatch } from '../state'
import { pickFiles } from '../actions'
import { busy, fail, IconBtn, open, toast } from '../ui'

type Mode = 'doc' | 'card' | 'book' | 'qr'
const MODES: [Mode, string][] = [['doc', 'Tài liệu'], ['card', 'Thẻ'], ['book', 'Sách'], ['qr', 'Mã QR']]

export function Camera({ folderId, docId }: { folderId: string | null; docId?: string }) {
  useWatch()
  const video = useRef<HTMLVideoElement>(null)
  const track = useRef<MediaStreamTrack | null>(null)
  const target = useRef(docId)
  const side = useRef<Page | null>(null)
  const jobs = useRef<Promise<void>>(Promise.resolve())
  const [mode, setMode] = useState<Mode>('doc')
  const [quad, setQuad] = useState<Quad | null>(null)
  const [dim, setDim] = useState([3, 4])
  const [err, setErr] = useState('')
  const [torch, setTorch] = useState<boolean | null>(null)
  const [count, setCount] = useState(0)
  const [hasFront, setHasFront] = useState(false)
  const shooting = useRef(false)
  const tilt = useTilt(settings.level)

  useEffect(() => {
    let live = true
    warmUp()
    navigator.mediaDevices?.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } }).then(s => {
      if (!live) return s.getTracks().forEach(t => t.stop())
      track.current = s.getVideoTracks()[0]
      video.current!.srcObject = s
      video.current!.play().catch(() => {})
      if ((track.current.getCapabilities?.() as any)?.torch) setTorch(false)
    }, e => live && setErr(e.name === 'NotAllowedError' ? 'Ứng dụng chưa được phép dùng máy ảnh. Bật quyền trong phần cài đặt của điện thoại, hoặc chụp bằng ứng dụng máy ảnh.' : 'Không mở được máy ảnh.'))
      ?? setErr('Trình duyệt này không mở được máy ảnh trực tiếp.')
    return () => { live = false; track.current?.stop() }
  }, [])

  /** Ảnh chụp thật nét hơn khung hình video; máy nào không hỗ trợ thì lấy khung hình. */
  const grab = async (): Promise<Blob | HTMLCanvasElement> => {
    const IC = (window as any).ImageCapture
    if (IC && track.current) {
      const photo: Blob | null = await Promise.race([
        new IC(track.current).takePhoto().catch(() => null),
        new Promise<null>(r => setTimeout(() => r(null), 4000)),
      ])
      if (photo?.size) return photo
    }
    return draw(video.current!, 4000)
  }

  const add = async (pages: Page[]) => {
    if (target.current) await store.updateDoc(target.current, d => ({ ...d, pages: [...d.pages, ...pages] }))
    else target.current = (await store.newDoc(stampName(mode === 'card' ? 'Thẻ' : 'Scan'), folderId, pages)).id
    setCount(n => n + pages.length)
  }
  const process = async (src: Blob | HTMLCanvasElement) => {
    const p = await makePage(store, src)
    if (mode === 'book') {
      const [l, r] = splitBook(p.quad)
      return add([{ ...p, quad: l }, { ...p, id: uid(), quad: r }])
    }
    if (mode !== 'card') return add([p])
    p.filter = 'light'
    if (!side.current) { side.current = p; setHasFront(true); return }
    const front = side.current
    const both = await composeCard(store, [front, p])
    side.current = null; setHasFront(false)
    await add([both])
    await store.dropBlobs([front.blob, p.blob])
  }
  const shoot = async (src?: Blob) => {
    if (shooting.current) return
    shooting.current = true
    try {
      const img = src ?? await grab()
      navigator.vibrate?.(30)
      jobs.current = jobs.current.then(() => process(img)).catch(fail) // xử lý nền, chụp tiếp được ngay
      if (mode === 'card') await jobs.current
    } catch (e) { fail(e) } finally { shooting.current = false }
  }

  // Dò mép giấy liên tục, tự chụp khi giữ yên, hoặc đọc mã QR
  useEffect(() => {
    let live = true, still = 0, last: Quad | null = null, cool = 0
    const loop = async () => {
      const v = video.current
      if (live && v?.videoWidth && document.visibilityState === 'visible' && !shooting.current) {
        setDim(d => (d[0] === v.videoWidth && d[1] === v.videoHeight ? d : [v.videoWidth, v.videoHeight]))
        try {
          if (mode === 'qr') {
            const c = await draw(v, 900), d = ctx2d(c).getImageData(0, 0, c.width, c.height)
            const hit = (await import('jsqr')).default(d.data, d.width, d.height)
            if (hit?.data && live) { navigator.vibrate?.(30); await showCode(hit.data) }
          } else {
            const q = await detectQuad(v)
            if (!live) return
            setQuad(q)
            const moved = q && last ? Math.max(...q.map((p, i) => Math.hypot(p[0] - last![i][0], p[1] - last![i][1]))) : 1
            still = moved < 0.012 ? still + 1 : 0
            if (moved > 0.08) cool = 0 // đã lật sang trang khác
            last = q
            if (settings.autoShot && still >= 5 && !cool) { cool = 1; still = 0; await shoot() }
          }
        } catch { /* khung hình lỗi, thử khung sau */ }
      }
      if (live) setTimeout(loop, 120)
    }
    setQuad(null)
    loop()
    return () => { live = false }
  }, [mode])

  const done = async () => {
    await busy('Đang xử lý trang cuối…', () => jobs.current)
    if (side.current) {
      const p = side.current
      side.current = null
      await add([p])
    }
    if (!target.current) return back()
    docId ? back() : go(`/doc/${target.current}`, true)
  }
  const toggleTorch = async () => {
    await track.current?.applyConstraints({ advanced: [{ torch: !torch } as any] }).then(() => setTorch(!torch), () => toast('Máy không bật được đèn'))
  }
  const tip = mode === 'card' ? (hasFront ? 'Lật thẻ, chụp mặt sau' : 'Chụp mặt trước của thẻ') : mode === 'book' ? 'Mở phẳng sách, chụp cả hai trang' : mode === 'qr' ? 'Đưa mã QR vào khung hình'
    : quad ? (settings.autoShot ? 'Giữ yên để tự chụp' : '') : 'Đặt giấy trên nền khác màu'
  return <div class="cam">
    <header class="bar">
      <IconBtn n="close" label="Đóng máy ảnh" onClick={done} /><h1 />
      {torch !== null && <IconBtn n="flash" label="Đèn" on={torch} onClick={toggleTorch} />}
      <button aria-pressed={settings.grid} onClick={() => setSettings({ grid: !settings.grid })}>Lưới</button>
      <button aria-pressed={settings.level} onClick={() => setSettings({ level: !settings.level })}>Thủy bình</button>
      <button aria-pressed={settings.autoShot} onClick={() => setSettings({ autoShot: !settings.autoShot })}>Tự chụp: {settings.autoShot ? 'bật' : 'tắt'}</button>
    </header>
    <div class="view">
      <video ref={video} playsInline muted />
      {quad && mode !== 'qr' && <svg class="live" viewBox={`0 0 ${dim[0]} ${dim[1]}`}><polygon points={quad.map(([x, y]) => `${x * dim[0]},${y * dim[1]}`).join(' ')} /></svg>}
      {settings.grid && <div class="grid3" />}
      {settings.level && tilt && <div class={`level${Math.hypot(...tilt) < 3 ? ' ok' : ''}`} role="status" aria-label={Math.hypot(...tilt) < 3 ? 'Máy đã thăng bằng' : 'Máy đang nghiêng'}><i style={{ transform: `translate(${Math.max(-24, Math.min(24, tilt[0]))}px, ${Math.max(-24, Math.min(24, tilt[1]))}px)` }} /></div>}
      {err ? <div class="empty" style={{ color: '#ddd' }}>{err}</div> : tip && <div class="hint"><span>{tip}</span></div>}
    </div>
    <div class="modes">{MODES.map(([k, l]) => <button key={k} class={mode === k ? 'on' : ''} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}</div>
    <div class="shoot">
      <IconBtn n="image" label="Chụp bằng ứng dụng máy ảnh" onClick={async () => { for (const f of await pickFiles('image/*', false, true)) await shoot(f) }} />
      <button class="shutter" aria-label="Chụp" disabled={mode === 'qr' || !!err} onClick={() => shoot()} />
      {count > 0 || hasFront ? <button class="main" onClick={done}>Xong{count > 0 && ` (${count})`}</button> : <span />}
    </div>
  </div>
}

/** Độ nghiêng [trái-phải, trước-sau] so với mặt phẳng nằm ngang, tính bằng độ. null = máy không có cảm biến. */
function useTilt(on: boolean) {
  const [t, set] = useState<[number, number] | null>(null)
  useEffect(() => {
    if (!on) return
    const f = (e: DeviceOrientationEvent) => { if (e.beta !== null && e.gamma !== null) set([e.gamma, e.beta]) }
    ;(DeviceOrientationEvent as any).requestPermission?.().catch(() => {}) // iPhone phải xin phép
    addEventListener('deviceorientation', f)
    return () => removeEventListener('deviceorientation', f)
  }, [on])
  return t
}

const showCode = (text: string) => open<void>(close => <>
  <h2>Nội dung mã</h2><p style={{ overflowWrap: 'anywhere', userSelect: 'text' }}>{text}</p>
  <div class="row end">
    <button onClick={() => navigator.clipboard.writeText(text).then(() => toast('Đã sao chép'), fail)}>Sao chép</button>
    {/^https?:\/\//i.test(text) && <a href={text} target="_blank" rel="noopener noreferrer"><button>Mở liên kết</button></a>}
    <button class="main" onClick={() => close()}>Quét tiếp</button>
  </div>
</>)
