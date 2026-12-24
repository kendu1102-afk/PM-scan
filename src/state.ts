import { useEffect, useState } from 'preact/hooks'
import type { Rec } from './types'
import type { Store } from './lib/db'
import { AuthError, getToken, signOut } from './lib/auth'
import { GoogleDrive } from './lib/drive'
import { buildPdf, DEFAULT_PDF } from './lib/pdf'
import { AccountMismatch, sync } from './lib/sync'

export let store: Store
export const setStore = (s: Store) => { store = s }

export function useRecs(): Rec[] | null {
  const [recs, set] = useState<Rec[] | null>(null)
  useEffect(() => {
    let live = true
    const load = () => { store.all().then(r => live && set(r)) }
    load()
    const off = store.subscribe(load)
    return () => { live = false; off() }
  }, [])
  return recs
}

// ---- Cài đặt ----
export interface Settings { autoSync: boolean; wifiOnly: boolean; autoOcr: boolean; autoShot: boolean; grid: boolean; level: boolean; theme: 'auto' | 'light' | 'dark'; view: 'list' | 'grid'; sort: 'new' | 'name'; batch: boolean; sound: boolean; autoCrop: boolean; docGrid: boolean }
const KEY = 'pmscan.settings'
export const settings: Settings = { autoSync: true, wifiOnly: false, autoOcr: false, autoShot: false, grid: false, level: false, theme: 'auto', view: 'list', sort: 'new', batch: true, sound: true, autoCrop: true, docGrid: false, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
const watchers = new Set<() => void>()
export function setSettings(c: Partial<Settings>) {
  Object.assign(settings, c)
  localStorage.setItem(KEY, JSON.stringify(settings))
  applyTheme()
  watchers.forEach(f => f())
}
export function useWatch() {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick(n => n + 1); watchers.add(f); return () => { watchers.delete(f) } }, [])
}
export const applyTheme = () => { document.documentElement.dataset.theme = settings.theme }

// ---- Đồng bộ ----
export const syncState = { status: 'off' as 'off' | 'idle' | 'busy' | 'error' | 'login', msg: '', account: '', last: 0 }
const report = (c: Partial<typeof syncState>) => { Object.assign(syncState, c); watchers.forEach(f => f()) }
let running = false, timer = 0
/** Hỏi người dùng khi đổi tài khoản Google; giao diện gán vào. */
export const hooks = { onMismatch: async (_e: AccountMismatch): Promise<'merge' | 'wipe' | null> => null }

export async function runSync(interactive: boolean): Promise<void> {
  if (running) return
  running = true
  clearTimeout(timer)
  report({ status: 'busy', msg: 'Đang kết nối Google Drive…' })
  try {
    await getToken(interactive)
    await store.setMeta('signedOut', false)
    const drive = new GoogleDrive(expired => getToken(interactive, expired))
    const go = () => sync(store, drive, { onProgress: msg => report({ msg }), makePdf: d => buildPdf(store, d.name, d.pages, DEFAULT_PDF) })
    let r
    try { r = await go() } catch (e) {
      if (!(e instanceof AccountMismatch) || !interactive) throw e
      const pick = await hooks.onMismatch(e)
      if (!pick) { await signOut(); throw e }
      if (pick === 'wipe') await store.wipe()
      else await store.setMeta('account', undefined)
      r = await go()
    }
    report({
      status: r.failed.length ? 'error' : 'idle', last: Date.now(), account: (await store.meta<string>('account')) ?? '',
      msg: r.failed.length ? `${r.failed.length} mục chưa đồng bộ được. ${r.failed[0]}` : 'Đã đồng bộ',
    })
  } catch (e) {
    const auth = e instanceof AuthError || (e as { status?: number }).status === 401
    report({ status: auth ? 'login' : 'error', msg: e instanceof TypeError ? 'Mất mạng, sẽ đồng bộ lại sau' : (e as Error).message })
  } finally {
    running = false
  }
  if (syncState.status === 'idle') schedule() // có thay đổi trong lúc đang chạy
}

const allowed = () => settings.autoSync && !!syncState.account && navigator.onLine
  && !(settings.wifiOnly && (navigator as any).connection?.type === 'cellular')
async function schedule() {
  if (running || !allowed()) return
  if (!(await store.all()).some(r => r.rev !== r.baseRev)) return
  clearTimeout(timer)
  timer = window.setTimeout(() => runSync(false), 5000)
}
export async function startSync() {
  const account = (await store.meta('signedOut')) ? '' : (await store.meta<string>('account')) ?? ''
  report({ account, last: (await store.meta<number>('lastSync')) ?? 0, status: account ? 'idle' : 'off' })
  store.subscribe(schedule)
  const kick = () => { if (allowed() && document.visibilityState === 'visible' && Date.now() - syncState.last > 60_000) runSync(false) }
  addEventListener('online', kick)
  document.addEventListener('visibilitychange', kick)
  setInterval(kick, 5 * 60_000)
  kick()
}
export async function logout() {
  await signOut()
  await store.setMeta('signedOut', true)
  report({ status: 'off', account: '', msg: '' })
}

// ---- Điều hướng ----
export const go = (path: string, replace = false) => { replace ? location.replace(`#${path}`) : (location.hash = path) }
export const back = () => { history.length > 1 && location.hash.length > 2 ? history.back() : go('/') }
export function useRoute(): string[] {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  const [r, set] = useState(read)
  useEffect(() => { const f = () => set(read()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return r
}
export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()
export const stampName = (prefix = 'Scan') => {
  const d = new Date(), p = (n: number) => String(n).padStart(2, '0')
  return `${prefix} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`
}
