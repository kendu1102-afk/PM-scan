// Chép các thư viện nặng (OpenCV, Tesseract) từ node_modules vào public/
// để ứng dụng chạy được khi không có mạng.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const nm = 'node_modules'
for (const d of ['opencv', 'tess']) mkdirSync(`public/${d}`, { recursive: true })

cpSync(`${nm}/@techstark/opencv-js/dist/opencv.js`, 'public/opencv/opencv.js')
cpSync(`${nm}/tesseract.js/dist/worker.min.js`, 'public/tess/worker.min.js')
for (const v of ['relaxedsimd-lstm', 'simd-lstm', 'lstm'])
  cpSync(`${nm}/tesseract.js-core/tesseract-core-${v}.wasm.js`, `public/tess/tesseract-core-${v}.wasm.js`)
// Giải nén sẵn: công cụ đóng gói Android tự bỏ đuôi .gz làm sai đường dẫn.
for (const l of ['vie', 'eng'])
  writeFileSync(`public/tess/${l}.traineddata`, gunzipSync(readFileSync(`${nm}/@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`)))
mkdirSync('public/ml', { recursive: true })
cpSync(`${nm}/scanic-ml/dist/doccornernet_lean.bin`, 'public/ml/doccornernet_lean.bin')
