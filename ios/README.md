# App iPhone HV Plastics

App mở web bán hàng (mặc định `https://hv-plastics-store.onrender.com`) toàn màn hình và **in thẳng tới máy in WiFi / LAN** (địa chỉ IP, cổng 9100) trong mạng của cửa hàng. Không cần máy tính, không cần Cầu nối in: chỉ cần iPhone bắt cùng WiFi với máy in.

## 1. Lấy file .ipa

File được build trên máy Mac của GitHub (không cần máy Mac riêng).

1. Push code lên nhánh `main`. Mỗi lần thư mục `ios/` thay đổi, GitHub tự build.
   Muốn build lại bằng tay hoặc đổi địa chỉ web: GitHub › tab **Actions** › **iOS app** › **Run workflow**.
2. Chờ khoảng 5–10 phút tới khi lần chạy có dấu ✓ xanh.
3. Bấm vào lần chạy đó, kéo xuống mục **Artifacts**, tải **HVPlastics-ipa** (file .zip), giải nén ra `HVPlastics.ipa`.

File .ipa này **chưa ký**: phải ký bằng Apple ID khi cài (bước 2).

## 2. Cài lên iPhone bằng Sideloadly (trên máy tính Windows)

1. Cài **iTunes** bản tải từ trang apple.com (không dùng bản Microsoft Store) và **Sideloadly** từ trang sideloadly.io.
2. Cắm iPhone vào máy tính bằng dây, mở khóa iPhone, bấm **Tin cậy** nếu được hỏi.
3. Mở Sideloadly: kéo file `HVPlastics.ipa` vào, ô **Apple account** nhập Apple ID của bạn, bấm **Start**. Nhập mật khẩu Apple ID khi được hỏi (nên dùng một Apple ID phụ).
4. Trên iPhone:
   - **Cài đặt › Cài đặt chung › Quản lý VPN & Thiết bị** › chọn Apple ID vừa dùng › **Tin cậy**.
   - iOS 16 trở lên: **Cài đặt › Quyền riêng tư & Bảo mật › Chế độ nhà phát triển** › bật, iPhone khởi động lại.
5. Mở app **HV Plastics**, đăng nhập như trên web.

**Apple ID miễn phí**: app chạy được **7 ngày**. Hết hạn (app không mở được) thì cắm iPhone vào máy tính, mở Sideloadly bấm **Start** lại với cùng file .ipa: dữ liệu đăng nhập vẫn giữ. Mỗi Apple ID miễn phí cài được tối đa 3 app tự ký.
**Tài khoản Apple Developer (99 USD/năm)**: app chạy 1 năm.

## 3. Cài máy in trong app

1. Lần đầu bấm In, iPhone hỏi **"Tìm và kết nối thiết bị trong mạng cục bộ"**: bấm **Cho phép**. Lỡ bấm "Không cho phép": Cài đặt iPhone › **HV Plastics** › bật **Mạng cục bộ**.
2. Trong app: nút máy in ở màn Bán hàng (hoặc Cài đặt › Máy in) › chọn **WiFi / LAN** › nhập IP máy in (vd `192.168.1.15`), cổng `9100` › **Kiểm tra kết nối** › **In thử**.
3. Chọn **Bề rộng in** đúng giấy: máy in khổ 80mm (vùng in 72mm) chọn 80mm.

Trong app chỉ in được qua WiFi / LAN (iPhone không có Bluetooth / USB cho web và không có hộp thoại in của trình duyệt).

## Ghi chú kỹ thuật

- `project.yml`: project tạo bằng [XcodeGen](https://github.com/yonaskolb/XcodeGen); `HV_SERVER_URL` là địa chỉ web.
- Web nhận biết đang chạy trong app qua `window.HVNativePrinter` và gửi lệnh in bằng
  `window.webkit.messageHandlers.hvprint.postMessage({ host, port, data })` (`data` là ESC/POS dạng base64, rỗng = chỉ thử kết nối). App trả về Promise: thành công hoặc lỗi kèm lý do tiếng Việt.
- File tải về (Excel, ảnh bảng kê) mở bảng chia sẻ của iPhone để lưu hoặc gửi Zalo.
