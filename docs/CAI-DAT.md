# Cài đặt Hiếu Scan

## A. Cài lên điện thoại Android (Android 8 trở lên)

1. Chép tệp APK vào điện thoại rồi mở.
2. Cho phép cài ứng dụng từ nguồn này khi được hỏi. Play Protect có thể cảnh báo vì ứng dụng không phát hành qua CH Play.
3. Mở ứng dụng, cho phép dùng máy ảnh. Quét, sửa, xuất PDF dùng được ngay, chưa cần tài khoản.

## B. Bật đăng nhập Google (làm một lần, khoảng 10 thao tác)

Google bắt buộc mỗi ứng dụng phải đăng ký thì mới cho đăng nhập. Việc này miễn phí nhưng phải do chủ tài khoản làm.

1. Vào <https://console.cloud.google.com>, tạo dự án mới tên `Hiếu Scan`.
2. Vào **APIs & Services > Library**, tìm **Google Drive API**, bấm **Enable**.
3. Vào **Google Auth Platform** (hoặc *OAuth consent screen*), bấm **Get started**: điền tên `Hiếu Scan`, email của bạn, chọn **External**.
4. Mục **Data Access**, thêm quyền `https://www.googleapis.com/auth/drive.file`.
5. Mục **Audience**, bấm **Publish app**. Quyền `drive.file` thuộc loại không nhạy cảm. Nếu để ở chế độ *Testing*, chỉ các email trong danh sách thử mới đăng nhập được.
6. Mục **Clients**, bấm **Create client**, chọn **Android**:
   - Package name: `vn.pmscan.app`
   - SHA-1: `E7:3F:34:0C:7D:C7:EC:D7:CB:24:A9:C2:5C:2C:FB:0D:94:97:F3:9B`
7. Chờ vài phút, mở ứng dụng, vào **Cài đặt > Đăng nhập Google**.

Cài trên điện thoại khác và đăng nhập cùng tài khoản Google là thấy đủ hồ sơ. Không phải làm lại phần B.

## C. Dùng trên iPhone, iPad, máy tính

Bản web tự xuất bản lên GitHub Pages: <https://kendu1102-afk.github.io/PM-scan/>

1. Bật một lần: vào **Settings > Pages** của kho mã, mục **Source** chọn **GitHub Actions**. Sau đó vào **Actions**, mở lần chạy mới nhất, bấm **Re-run jobs**.
2. Trong **cùng dự án Google Cloud** ở phần B, tạo thêm client loại **Web application**, mục *Authorized JavaScript origins* điền `https://kendu1102-afk.github.io` (không có phần `/PM-scan/`).
3. Mở bản web, vào **Cài đặt**, dán Client ID, bấm **Đăng nhập Google**. Muốn khỏi phải dán trên từng máy: thêm biến `GOOGLE_CLIENT_ID` ở **Settings > Secrets and variables > Actions > Variables** rồi chạy lại Actions.
4. iPhone: trong Safari bấm **Chia sẻ > Thêm vào MH chính** để có biểu tượng như ứng dụng.

Phải dùng chung một dự án Google Cloud, vì quyền `drive.file` cấp theo dự án. Khác dự án thì máy này không thấy tệp của máy kia.

## D. Tạo APK tự động trên GitHub (tùy chọn)

Vào **Settings > Secrets and variables > Actions** của kho mã, thêm `KEYSTORE_BASE64` (nội dung tệp khóa ký mã hóa base64) và `KEYSTORE_PASSWORD`. Mỗi lần cập nhật mã, APK nằm trong mục **Actions**. Thiếu hai mục này thì GitHub chỉ chạy kiểm thử.

## Lỗi thường gặp

| Thông báo | Cách xử lý |
|---|---|
| Google chưa nhận ra ứng dụng | Kiểm tra tên gói và SHA-1 ở bước B6, chờ thêm vài phút |
| Bạn chưa cho phép lưu tệp vào Google Drive | Đăng nhập lại và tích vào ô cho phép Drive |
| Ảnh gốc chưa tải về máy | Bấm đồng bộ khi có mạng |
| Không thấy rõ mép giấy | Đặt giấy trên nền khác màu, hoặc kéo tay bốn góc |
