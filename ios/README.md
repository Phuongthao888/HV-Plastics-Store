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

## Cài thẳng trên iPhone, không cần máy tính (Ad-hoc, cần Apple Developer)

Cần tài khoản **Apple Developer** (99 USD/năm). App dùng được 1 năm, tối đa 100 iPhone. Mỗi iPhone phải được đăng ký mã máy (UDID) trước khi cài.

### Làm một lần
1. Đăng ký tài khoản ở developer.apple.com › Account › **Enroll** (chọn Cá nhân / Individual). Chờ Apple duyệt (thường 1–2 ngày).
2. Lấy **Team ID**: developer.apple.com › Account › Membership details.
3. Tạo khóa API: appstoreconnect.apple.com › **Users and Access** › **Integrations** › **App Store Connect API** › Team Keys › **+**, quyền **Admin**. Ghi lại **Issuer ID** và **Key ID**, tải file **AuthKey_xxxx.p8** (chỉ tải được một lần, cất kỹ, không gửi cho ai).
4. GitHub › repo › **Settings › Secrets and variables › Actions › New repository secret**, tạo 4 secret:
   - `APPLE_TEAM_ID`: Team ID
   - `ASC_KEY_ID`: Key ID
   - `ASC_ISSUER_ID`: Issuer ID
   - `ASC_KEY_P8`: mở file .p8 bằng Notepad, dán **toàn bộ** nội dung (cả dòng BEGIN / END)

### Thêm iPhone
1. Trên iPhone mở **Safari** vào `https://<web của bạn>/ios` › **Lấy mã máy (UDID)** › Cho phép › Cài đặt › bấm **Đã tải về hồ sơ** › Cài đặt. Safari hiện mã máy, bấm **Sao chép** và gửi cho chủ cửa hàng.
2. Thêm dòng đó vào [devices.txt](devices.txt).

### Build và đưa app lên web
1. GitHub › **Actions** › **iOS app (Ad-hoc)** › **Run workflow**. Chờ dấu ✓ xanh (10–15 phút).
2. Tải **HVPlastics-adhoc-ipa** ở mục Artifacts, giải nén ra `HVPlastics.ipa`, chép vào `ios/dist/HVPlastics.ipa` trong project, commit và push để Render cập nhật.
3. Trên iPhone đã đăng ký: Safari mở `https://<web của bạn>/ios` › **Cài app HV Plastics** › Cài đặt.

Thêm iPhone mới: làm lại phần "Thêm iPhone" rồi build lại (bước 1–2). iPhone đã cài thì mở trang /ios cài đè là cập nhật, dữ liệu đăng nhập vẫn giữ.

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
