import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { isNative } from './auth'
import type { OutFile } from './exporters'

const base64 = (b: Blob) => new Promise<string>((ok, fail) => {
  const r = new FileReader()
  r.onload = () => ok((r.result as string).split(',')[1] ?? '')
  r.onerror = () => fail(r.error)
  r.readAsDataURL(b)
})

/** Ghi từng khúc (bội số của 3 byte) để tệp lớn không làm tràn bộ nhớ. */
async function write(path: string, blob: Blob, directory: Directory) {
  const step = 3 * 1024 * 1024
  const { uri } = await Filesystem.writeFile({ path, directory, recursive: true, data: await base64(blob.slice(0, step)) })
  for (let i = step; i < blob.size; i += step) await Filesystem.appendFile({ path, directory, data: await base64(blob.slice(i, i + step)) })
  return uri
}

export function download(files: OutFile[]) {
  for (const f of files) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(f.blob)
    a.download = f.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  }
}

export async function saveToDevice(files: OutFile[]): Promise<string> {
  if (!isNative) { download(files); return 'Đã tải xuống' }
  for (const f of files) {
    const dot = f.name.lastIndexOf('.')
    let path = `Hiếu Scan/${f.name}`
    // Không đè lên tệp đã lưu trước đó
    for (let i = 2; await Filesystem.stat({ path, directory: Directory.Documents }).then(() => true, () => false); i++)
      path = `Hiếu Scan/${f.name.slice(0, dot)} (${i})${f.name.slice(dot)}`
    await write(path, f.blob, Directory.Documents)
  }
  return 'Đã lưu vào Documents/Hiếu Scan'
}

export async function shareFiles(files: OutFile[]): Promise<string | void> {
  if (isNative) {
    await Filesystem.rmdir({ path: 'share', directory: Directory.Cache, recursive: true }).catch(() => {})
    const uris: string[] = []
    for (const f of files) uris.push(await write(`share/${f.name}`, f.blob, Directory.Cache))
    await Share.share({ files: uris }).catch(e => { if (!/cancel/i.test(e?.message ?? '')) throw e })
    return
  }
  const list = files.map(f => new File([f.blob], f.name, { type: f.blob.type }))
  if (navigator.canShare?.({ files: list })) {
    try { return await navigator.share({ files: list }) } catch (e) { if ((e as Error).name === 'AbortError') return }
  }
  download(files)
  return 'Trình duyệt không hỗ trợ chia sẻ, tệp đã được tải xuống'
}
