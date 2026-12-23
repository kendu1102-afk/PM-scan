// Lưu ứng dụng trên máy để mở được khi mất mạng (chỉ dùng cho bản web).
const CACHE = 'pmscan-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin) return
  const fixed = /\/(assets|opencv|tess)\//.test(u.pathname)
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request)
    if (fixed && hit) return hit
    try {
      const r = await fetch(e.request)
      if (r.ok) c.put(e.request, r.clone())
      return r
    } catch (err) {
      if (hit) return hit
      throw err
    }
  }))
})
