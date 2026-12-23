import type { Store } from './db'

interface Lock { salt: string; hash: string }
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map(x => x.toString(16).padStart(2, '0')).join('')
async function digest(pin: string, salt: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 200_000 }, k, 256))
}
export const hasPin = async (s: Store) => !!(await s.meta<Lock>('lock'))
export async function setPin(s: Store, pin: string | null) {
  if (!pin) return s.setMeta('lock', undefined)
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
  await s.setMeta('lock', { salt, hash: await digest(pin, salt) })
}
export async function checkPin(s: Store, pin: string) {
  const l = await s.meta<Lock>('lock')
  return !l || (await digest(pin, l.salt)) === l.hash
}
