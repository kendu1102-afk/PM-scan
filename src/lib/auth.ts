import { Capacitor, registerPlugin } from '@capacitor/core'

// Android: dùng dịch vụ Google Play (Google cấm đăng nhập trong WebView).
// Trình duyệt: dùng Google Identity Services, cần Client ID loại "Web application".
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const GoogleAuth = registerPlugin<{
  authorize(o: { interactive: boolean; expired?: string }): Promise<{ token: string }>
  signOut(): Promise<void>
}>('GoogleAuth')

export const isNative = Capacitor.isNativePlatform()
const ID_KEY = 'pmscan.clientId'
export const clientId = {
  get: () => localStorage.getItem(ID_KEY) || (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || '',
  set: (v: string) => localStorage.setItem(ID_KEY, v.trim()),
}

export class AuthError extends Error { name = 'AuthError' }

let cached: { token: string; until: number } | null = null

function loadGis(): Promise<any> {
  const w = window as any
  if (w.google?.accounts?.oauth2) return Promise.resolve(w.google)
  return new Promise((ok, fail) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.onload = () => ok(w.google)
    s.onerror = () => { s.remove(); fail(new AuthError('Không tải được trang đăng nhập Google, kiểm tra mạng')) }
    document.head.append(s)
  })
}

export async function getToken(interactive: boolean, expired?: string): Promise<string> {
  if (expired && cached?.token === expired) cached = null
  if (cached && cached.until > Date.now()) return cached.token
  if (isNative) {
    try {
      const { token } = await GoogleAuth.authorize({ interactive, expired })
      cached = { token, until: Date.now() + 45 * 60e3 }
      return token
    } catch (e) {
      throw new AuthError((e as Error).message || 'Chưa đăng nhập Google')
    }
  }
  const id = clientId.get()
  if (!id) throw new AuthError('Chưa nhập Google Client ID trong Cài đặt')
  if (!interactive) throw new AuthError('Hết phiên đăng nhập, chạm nút đồng bộ để tiếp tục')
  const google = await loadGis()
  return new Promise((ok, fail) => {
    google.accounts.oauth2.initTokenClient({
      client_id: id, scope: SCOPE, prompt: '',
      callback: (r: any) => {
        if (!r.access_token) return fail(new AuthError(r.error_description || r.error || 'Google từ chối đăng nhập'))
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return fail(new AuthError('Bạn chưa tích cho phép lưu tệp vào Google Drive'))
        cached = { token: r.access_token, until: Date.now() + (Number(r.expires_in) - 120) * 1000 }
        ok(r.access_token)
      },
      error_callback: (e: any) => fail(new AuthError(e.type === 'popup_failed_to_open' ? 'Trình duyệt chặn cửa sổ đăng nhập' : 'Đã đóng cửa sổ đăng nhập')),
    }).requestAccessToken()
  })
}

export async function signOut() {
  const token = cached?.token
  cached = null
  if (isNative) await GoogleAuth.signOut()
  else if (token) (window as any).google?.accounts?.oauth2?.revoke(token)
}
