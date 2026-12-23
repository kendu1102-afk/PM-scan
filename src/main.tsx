import { render } from 'preact'
import { Capacitor } from '@capacitor/core'
import { App as Native } from '@capacitor/app'
import './style.css'
import { App } from './app'
import { Store } from './lib/db'
import { applyTheme, back, setStore, startSync } from './state'
import { closeTop } from './ui'

async function boot() {
  applyTheme()
  setStore(await Store.open())
  navigator.storage?.persist?.() // xin trình duyệt không tự xóa dữ liệu khi máy đầy
  render(<App />, document.getElementById('app')!)
  await startSync()
  if (Capacitor.isNativePlatform())
    Native.addListener('backButton', () => { if (!closeTop()) location.hash.length > 2 ? back() : Native.exitApp() })
  else if (import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js')
}
boot().catch(e => { document.getElementById('app')!.textContent = `Không mở được dữ liệu trên máy: ${e.message}` })
