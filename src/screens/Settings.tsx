import { useEffect, useState } from 'preact/hooks'
import { clientId, isNative } from '../lib/auth'
import { hasPin, setPin } from '../lib/lock'
import { back, logout, runSync, setSettings, settings, store, syncState, useWatch, type Settings } from '../state'
import { IconBtn, prompt, Tabs, toast } from '../ui'

export function SettingsScreen() {
  useWatch()
  const [pin, setHas] = useState(false), [cid, setCid] = useState(clientId.get()), [used, setUsed] = useState('')
  useEffect(() => {
    hasPin(store).then(setHas)
    navigator.storage?.estimate?.().then(e => setUsed(`${((e.usage ?? 0) / 1e6).toFixed(0)} MB`))
  }, [])
  const Switch = ({ k, label, note }: { k: 'autoSync' | 'wifiOnly' | 'autoOcr' | 'autoShot'; label: string; note?: string }) =>
    <label class="switch"><span class="grow">{label}{note && <><br /><small>{note}</small></>}</span><input type="checkbox" checked={settings[k]} onChange={e => setSettings({ [k]: e.currentTarget.checked })} /></label>
  const changePin = async () => {
    if (pin) { await setPin(store, null); setHas(false); return toast('Đã tắt khóa') }
    const a = await prompt('Đặt mã PIN', '', 'Tiếp', { type: 'password', hint: 'Quên mã thì phải xóa dữ liệu ứng dụng rồi đồng bộ lại từ Drive.' })
    if (!a) return
    if (!/^\d{4,}$/.test(a)) return toast('Mã PIN cần ít nhất 4 chữ số')
    if (await prompt('Nhập lại mã PIN', '', 'Đặt mã', { type: 'password' }) !== a) return toast('Hai lần nhập không khớp')
    await setPin(store, a); setHas(true); toast('Đã bật khóa')
  }
  return <div class="screen">
    <header class="bar"><IconBtn n="back" label="Quay lại" onClick={back} /><h1>Cài đặt</h1></header>
    <main class="body">
      <h3 style={{ marginTop: '4px' }}>Google Drive</h3>
      <div class="panel">
        <div class="status"><i class={`dot ${syncState.status}`} /><div class="grow">
          {syncState.account || 'Chưa đăng nhập'}<br />
          <small>{syncState.msg || (syncState.last ? `Đồng bộ lần cuối ${new Date(syncState.last).toLocaleString('vi-VN')}` : 'Đăng nhập để lưu hồ sơ lên Drive và xem trên mọi thiết bị')}</small>
        </div></div>
        {!isNative && <label class="field"><span>Google Client ID (loại Web, xem hướng dẫn cài đặt)</span>
          <input value={cid} placeholder="xxxx.apps.googleusercontent.com" onInput={e => { setCid(e.currentTarget.value); clientId.set(e.currentTarget.value) }} /></label>}
        <div class="row"><button class="main grow" disabled={syncState.status === 'busy'} onClick={() => runSync(true)}>{syncState.account ? 'Đồng bộ ngay' : 'Đăng nhập Google'}</button>
          {syncState.account && <button onClick={() => logout()}>Đăng xuất</button>}</div>
      </div>
      <div class="items" style={{ marginTop: '12px' }}><Switch k="autoSync" label="Tự đồng bộ" /><Switch k="wifiOnly" label="Không tự đồng bộ bằng dữ liệu di động" /></div>
      <h3>Quét</h3>
      <div class="items"><Switch k="autoShot" label="Tự chụp khi giữ yên" /><Switch k="autoOcr" label="Tự nhận dạng chữ" note="Để tìm được theo nội dung. Tốn pin hơn." /></div>
      <h3>Khóa ứng dụng</h3>
      <div class="panel"><p><small>Mã PIN chặn người khác mở ứng dụng, không mã hóa tệp trên máy hay trên Drive.</small></p><button onClick={changePin}>{pin ? 'Tắt mã PIN' : 'Đặt mã PIN'}</button></div>
      <h3>Giao diện</h3>
      <div class="seg">{([['auto', 'Theo máy'], ['light', 'Sáng'], ['dark', 'Tối']] as [Settings['theme'], string][]).map(([k, l]) => <button key={k} class={settings.theme === k ? 'on' : ''} aria-pressed={settings.theme === k} onClick={() => setSettings({ theme: k })}>{l}</button>)}</div>
      <p style={{ marginTop: '24px' }}><small>Hiếu Scan 1.0.2. Dữ liệu trên máy: {used || 'không rõ'}</small></p>
      <p><small><a href="https://kendu1102-afk.github.io/PM-scan/privacy.html" target="_blank" rel="noopener">Chính sách quyền riêng tư</a></small></p>
    </main>
    <Tabs on="settings" />
  </div>
}
