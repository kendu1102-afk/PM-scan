# Kế hoạch Hiếu Scan

## 1. Quyết định chính

| Vấn đề | Chọn | Lý do |
|---|---|---|
| Nền tảng | Một mã nguồn web (TypeScript, Preact), đóng gói APK bằng Capacitor | Android cài APK; iPhone và máy tính dùng bản web, cùng dữ liệu |
| Nơi lưu | Google Drive của người dùng, quyền `drive.file` | Ứng dụng chỉ thấy tệp do nó tạo, không đọc được tệp khác trong Drive |
| Xử lý ảnh | Mô hình AI DocCornerNet (scanic, MIT) tìm 4 góc; OpenCV nắn phẳng và lọc; đều chạy trên máy | Không gửi hồ sơ qua máy chủ thứ ba, dùng được khi mất mạng |
| Nhận dạng chữ | Tesseract tiếng Việt + Anh, cài kèm ứng dụng | Như trên |
| Sửa trang | Chỉ lưu thông số cắt, màu, ghi chú; ảnh gốc giữ nguyên | Luôn quay lại được ảnh gốc khi cần đối chiếu |

## 2. Đồng bộ hoạt động thế nào

1. Mọi thao tác ghi vào máy trước, nên chụp được ở nơi không có sóng.
2. Khi có mạng, ứng dụng so mã phiên bản từng hồ sơ với Drive rồi đẩy lên hoặc tải về phần thay đổi.
3. Hai máy cùng sửa một hồ sơ: giữ **cả hai** bản, bản kia có thêm chữ "(bản sửa song song)".
4. Một máy xóa, một máy sửa: giữ bản sửa.
5. Đăng nhập tài khoản Google khác: dừng lại hỏi, không trộn dữ liệu.

Trên Drive có thư mục `Hiếu Scan`:

- Các tệp PDF xếp theo đúng thư mục trong ứng dụng, mở được trực tiếp từ Drive. Đây là bản xuất một chiều: sửa PDF trên Drive không làm đổi hồ sơ trong ứng dụng.
- `Dữ liệu đồng bộ (không xóa)`: ảnh gốc và thông tin để các máy đồng bộ với nhau.

## 3. Phạm vi tính năng

| Nhóm | Đã có |
|---|---|
| Quét | Tự dò mép, tự chụp, chụp nhiều trang, đèn, lưới, thủy bình, thẻ hai mặt ghép A4, tách đôi trang sách, mã QR, nhập ảnh, nhập PDF |
| Chỉnh | Kéo góc có kính lúp, nắn phẳng, xóa bóng, 7 chế độ màu (thêm tiết kiệm mực, đảo ngược), so sánh với ảnh gốc, xóa vết bẩn, độ sáng, tương phản, xoay |
| Ghi chú | Bút, bút dạ quang, chữ, ngày giờ (kèm tọa độ GPS), che trắng, ảnh chữ ký (vẽ tay hoặc lấy từ ảnh) |
| Nhận dạng chữ | Tiếng Việt và Anh, sửa được, PDF tìm kiếm được |
| Xuất | PDF (A4, A3, Letter, mật khẩu, dấu chìm), JPG, ảnh dài, Word, Excel, văn bản |
| Quản lý | Thư mục lồng nhau, nhãn, đánh dấu sao, tìm theo nội dung, gộp, tách, sắp xếp trang, thùng rác |
| Khác | Tự đồng bộ, chỉ dùng Wi-Fi, khóa PIN, giao diện tối |

### Chưa có so với CamScanner, Adobe Scan

- Chia sẻ bằng liên kết và cùng ghi chú trực tuyến (tạm thời chia sẻ tệp PDF ngay trên Drive).
- Chữ ký số có giá trị pháp lý. Ảnh chữ ký trong ứng dụng **không** phải chữ ký số.
- Dịch, tóm tắt bằng AI; tự nhận ra ngón tay, vết bẩn (hiện phải tô tay); xuất PowerPoint; nắn trang giấy cong; đọc chữ viết tay.
- Mở khóa bằng vân tay; fax; in trực tiếp (in qua nút Chia sẻ).

## 4. Các bước tiếp theo

1. Dùng thử trên điện thoại thật: chất lượng ảnh, tốc độ, tự chụp trong điều kiện công trường.
2. Đưa bản web lên một địa chỉ `https` cho iPhone và máy tính.
3. Bổ sung theo nhu cầu: mẫu tên hồ sơ theo công trình và lý trình, mở khóa vân tay.

## 5. Giới hạn cần biết

- Chữ và số nhận dạng từ ảnh có thể sai. Phải đối chiếu bản gốc trước khi đưa vào hồ sơ thanh toán, quyết toán.
- Ảnh gốc lưu tối đa 3500 px cạnh dài (khoảng 210 dpi với khổ A3). Bản vẽ A1, A0 nên chụp từng phần.
- PIN chỉ khóa màn hình ứng dụng, không mã hóa dữ liệu.
- Hai máy bấm đồng bộ cùng một hồ sơ trong đúng vài giây thì bản lên sau có thể đè bản trước; bản bị đè vẫn còn trong lịch sử phiên bản tệp trên Drive một thời gian.
- Bản web giữ phiên đăng nhập khoảng 1 giờ, sau đó cần chạm nút đồng bộ. Bản Android tự gia hạn.
