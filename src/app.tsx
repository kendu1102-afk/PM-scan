import { useEffect, useState } from 'preact/hooks'
import { checkPin, hasPin } from './lib/lock'
import { Camera } from './screens/Camera'
import { DocScreen } from './screens/DocScreen'
import { Editor } from './screens/Editor'
import { Library } from './screens/Library'
import { SettingsScreen } from './screens/Settings'
import { TextScreen } from './screens/TextScreen'
import { ToolsScreen } from './screens/Tools'
import { hooks, store, useRoute } from './state'
import { Icon, open, Overlays } from './ui'

hooks.onMismatch = e => open<'merge' | 'wipe'>(close => <>
  <h2>Tài khoản Google khác</h2>
  <p>Hồ sơ trên máy đang gắn với {e.previous}. Bạn vừa đăng nhập {e.current}.</p>
  <div class="menu">
    <button onClick={() => close('merge')}><Icon n="copy" />Chép hồ sơ trên máy sang {e.current}</button>
    <button class="danger" onClick={() => close('wipe')}><Icon n="trash" />Xóa hồ sơ trên máy, chỉ lấy của {e.current}</button>
    <button onClick={() => close()}><Icon n="close" />Hủy, chưa đồng bộ</button>
  </div>
</>).then(v => v ?? null)

function Lock({ onOk }: { onOk: () => void }) {
  const [pin, set] = useState(''), [msg, setMsg] = useState('')
  return <form class="lock" onSubmit={async e => {
    e.preventDefault()
    if (await checkPin(store, pin)) onOk()
    else { set(''); setMsg('Sai mã PIN') }
  }}>
    <h2>Nhập mã PIN</h2>
    <input type="password" inputMode="numeric" autoFocus aria-label="Mã PIN" value={pin} onInput={e => set(e.currentTarget.value)} />
    <small role="alert">{msg}</small>
    <button class="main">Mở khóa</button>
  </form>
}

export function App() {
  const [a, b, c, d, e] = useRoute()
  const [locked, setLocked] = useState<boolean | null>(null)
  useEffect(() => {
    hasPin(store).then(setLocked)
    let left = 0
    const f = async () => {
      if (document.visibilityState === 'hidden') left = Date.now()
      else if (left && Date.now() - left > 60_000 && await hasPin(store)) setLocked(true)
    }
    document.addEventListener('visibilitychange', f)
    return () => document.removeEventListener('visibilitychange', f)
  }, [])
  if (locked === null) return null
  if (locked) return <Lock onOk={() => setLocked(false)} />
  return <>
    {a === 'cam' ? <Camera folderId={b === 'f' ? c : null} docId={b === 'd' ? c : undefined} start={b === 'm' ? c : undefined} />
      : a === 'doc' && c === 'p' ? <Editor key={d} docId={b} pageId={d} start={e} />
      : a === 'doc' && c === 'text' ? <TextScreen docId={b} />
      : a === 'doc' ? <DocScreen key={b} id={b} select={c === 'select'} />
      : a === 'settings' ? <SettingsScreen />
      : a === 'tools' ? <ToolsScreen />
      : <Library key={`${a}${b}`} folderId={a === 'f' ? b : null} trash={a === 'trash'} home={!a} picking={a === 'files' && b === 'pick'} />}
    <Overlays />
  </>
}
