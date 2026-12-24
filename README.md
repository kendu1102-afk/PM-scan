# Hiếu Scan

Ứng dụng quét tài liệu cho điện thoại, lưu và đồng bộ qua Google Drive của chính người dùng. Không có máy chủ riêng.

- Kế hoạch, kiến trúc, phạm vi tính năng: [docs/KE-HOACH.md](docs/KE-HOACH.md)
- Cài đặt và bật đăng nhập Google: [docs/CAI-DAT.md](docs/CAI-DAT.md)

## Dành cho người phát triển

Cần Node 24, JDK 21, Android SDK.

| Lệnh | Việc |
|---|---|
| `npm ci` | Cài thư viện |
| `npm run assets && npm run dev` | Chạy thử trên trình duyệt |
| `npm test` | Kiểm thử đồng bộ, xử lý ảnh, dựng bảng |
| `node e2e/detect.mjs` | So độ chính xác dò mép trên các cảnh khó (cần Playwright) |
| `npm run build && npm run e2e` | Chạy thử toàn bộ luồng trong Chromium, hai thiết bị (cần Playwright) |
| `npx cap sync android && cd android && ./gradlew assembleRelease` | Tạo APK (cần `android/keystore.properties`) |

Mã nguồn chính: `src/lib/sync.ts` (đồng bộ), `src/lib/cvops.ts` (xử lý ảnh), `src/lib/pdf.ts` (PDF), `src/screens/` (giao diện).

**Không đưa khóa ký (`*.keystore`, `keystore.properties`) lên git.** Mất khóa thì không phát hành được bản cập nhật cài đè.
