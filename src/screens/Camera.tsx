import { useEffect, useRef, useState } from 'preact/hooks'
import type { Page, Quad } from '../types'
import { composeCard, detectQuad, draw, ctx2d, makePage, warmUp } from '../lib/imaging'
import { splitBook } from '../lib/geometry'
import { Tracker } from '../lib/track'
import { uid } from '../lib/db'
import { back, go, setSettings, settings, stampName, store, useWatch } from '../state'
import { pickFiles, runOcr } from '../actions'
import { busy, fail, IconBtn, open, toast } from '../ui'

type Mode = 'doc' | 'card' | 'book' | 'qr' | 'text' | 'sign'
const MODES: [Mode, string][] = [['doc', 'Tài liệu'], ['card', 'Thẻ'], ['book', 'Sách'], ['text', 'Lấy chữ'], ['sign', 'Ký tên'], ['qr', 'Mã QR']]

export function Camera({ folderId, docId, start }: { folderId: string | null; docId?: string; start?: string }) {
  useWatch()
  const video = useRef<HTMLVideoElement>(null)
  const track = useRef<MediaStreamTrack | null>(null)
  const target = useRef(docId)
  const side = useRef<Page | null>(null)
  const jobs = useRef<Promise<void>>(Promise.resolve())
  const [mode, setMode] = useState<Mode>(MODES.find(m => m[0] === start)?.[0] ?? 'doc')
  const lastPage = useRef('')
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
    lastPage.current = pages[pages.length - 1].id
    setCount(n => n + pages.length)
  }
  const process = async (src: Blob | HTMLCanvasElement) => {
    const p = await makePage(store, src, { crop: settings.autoCrop })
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
      if (settings.sound) beep()
      jobs.current = jobs.current.then(() => process(img)).catch(fail) // xử lý nền, chụp tiếp được ngay
      if (mode === 'card') await jobs.current
      else if (mode === 'text' || mode === 'sign' || (mode === 'doc' && !settings.batch)) await done()
    } catch (e) { fail(e) } finally { shooting.current = false }
  }

  // Dò mép giấy liên tục, tự chụp khi giữ yên, hoặc đọc mã QR
  useEffect(() => {
    let live = true, cool = false, shotAt: Quad | null = null
    const tracker = new Tracker()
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
            const found = await detectQuad(v, true)
            if (!live) return
            const q = tracker.push(found)
            setQuad(q)
            // Đã chụp trang này thì đợi lật trang (khung đổi hẳn hoặc mất) mới chụp tiếp
            if (cool && (!q || q.some((p, i) => Math.hypot(p[0] - shotAt![i][0], p[1] - shotAt![i][1]) > 0.08))) cool = false
            if (settings.autoShot && q && tracker.still >= 6 && !cool) { cool = true; shotAt = q; tracker.still = 0; await shoot() }
          }
        } catch { /* khung hình lỗi, thử khung sau */ }
      }
      if (live) setTimeout(loop, 60)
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
    const id = target.current
    if (!id) return back()
    if (mode === 'sign' && lastPage.current) return go(`/doc/${id}/p/${lastPage.current}/sign`, true)
    if (mode === 'text' && lastPage.current && await busy('Đang nhận dạng chữ…', say => runOcr(id, say))) return go(`/doc/${id}/text`, true)
    docId ? back() : go(`/doc/${id}`, true)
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
      <IconBtn n="more" label="Cài đặt máy ảnh" onClick={() => open(close => <CamSettings close={() => close()} />)} />
    </header>
    <div class="view">
      <video ref={video} playsInline muted />
      {quad && mode !== 'qr' && settings.autoCrop && <svg class="live" viewBox={`0 0 ${dim[0]} ${dim[1]}`}><polygon points={quad.map(([x, y]) => `${x * dim[0]},${y * dim[1]}`).join(' ')} /></svg>}
      {settings.grid && <div class="grid3" />}
      {settings.level && tilt && <div class={`level${Math.hypot(...tilt) < 3 ? ' ok' : ''}`} role="status" aria-label={Math.hypot(...tilt) < 3 ? 'Máy đã thăng bằng' : 'Máy đang nghiêng'}><i style={{ transform: `translate(${Math.max(-24, Math.min(24, tilt[0]))}px, ${Math.max(-24, Math.min(24, tilt[1]))}px)` }} /></div>}
      {err ? <div class="empty" style={{ color: '#ddd' }}>{err}</div> : tip && <div class="hint"><span>{tip}</span></div>}
    </div>
    {mode === 'doc' && <div class="single">{([[false, 'Đơn'], [true, 'Hàng loạt']] as const).map(([v, l]) => <button key={l} class={settings.batch === v ? 'on' : ''} aria-pressed={settings.batch === v} onClick={() => setSettings({ batch: v })}>{l}</button>)}</div>}
    <div class="modes">{MODES.map(([k, l]) => <button key={k} class={mode === k ? 'on' : ''} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}</div>
    <div class="shoot">
      <IconBtn n="image" label="Chụp bằng ứng dụng máy ảnh" onClick={async () => { for (const f of await pickFiles('image/*', false, true)) await shoot(f) }} />
      <button class="shutter" aria-label="Chụp" disabled={mode === 'qr' || !!err} onClick={() => shoot()} />
      {count > 0 || hasFront ? <button class="main" onClick={done}>Xong{count > 0 && ` (${count})`}</button> : <span />}
    </div>
  </div>
}

let audio: AudioContext | undefined
function beep() {
  try {
    audio ??= new AudioContext()
    const o = audio.createOscillator(), g = audio.createGain()
    o.frequency.value = 1200
    g.gain.value = 0.15
    o.connect(g).connect(audio.destination)
    o.start()
    o.stop(audio.currentTime + 0.05)
  } catch { /* máy không phát được tiếng thì thôi */ }
}

function CamSettings({ close }: { close: () => void }) {
  useWatch()
  return <>
    <h2>Cài đặt máy ảnh</h2>
    {([['autoShot', 'Tự chụp khi giữ yên'], ['autoCrop', 'Tự cắt mép giấy'], ['grid', 'Lưới'], ['level', 'Thủy bình'], ['sound', 'Âm thanh khi chụp']] as const).map(([k, l]) =>
      <label key={k} class="switch"><span class="grow">{l}</span><input type="checkbox" checked={settings[k]} onChange={e => setSettings({ [k]: e.currentTarget.checked })} /></label>)}
    <div class="row end"><button class="main" onClick={close}>Xong</button></div>
  </>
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
