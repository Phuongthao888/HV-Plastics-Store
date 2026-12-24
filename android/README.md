# App Android HV Plastics

App mở web bán hàng toàn màn hình và **in thẳng tới máy in WiFi / LAN** của cửa hàng (không cần Cầu nối in).
File Excel, ảnh hóa đơn được lưu vào **Tải về** và mở bảng chia sẻ (gửi Zalo, Drive…).

## Build

GitHub Actions tự build mỗi khi đẩy thay đổi trong thư mục `android/` lên nhánh `main`
(workflow `.github/workflows/android.yml`). Muốn build lại bất cứ lúc nào: tab **Actions** › **Android app** › **Run workflow**.

## Tải và cài trên điện thoại

1. Trên điện thoại, mở trang GitHub của repo › **Releases** › **App Android (mới nhất)**
   (hoặc tab Actions › lần chạy mới nhất › Artifacts › `HVPlastics-apk`, file nén .zip).
2. Bấm `HVPlastics.apk` để tải về, mở file.
3. Android hỏi cho phép cài app từ nguồn này (Chrome / Trình quản lý file): bật **Cho phép**, quay lại bấm **Cài đặt**.
4. Bản mới hơn cài đè lên bản cũ, không mất đăng nhập (mỗi lần build số phiên bản tự tăng).

## Khóa ký app

Android chỉ cho cài đè bản mới khi bản mới được ký bằng **cùng một khóa** với bản đang cài.

- **Chưa làm gì:** workflow tự tạo khóa lần đầu và giữ trong bộ nhớ đệm của GitHub. Nếu hơn 7 ngày không build,
  bộ nhớ đệm bị xóa, lần build sau ra khóa mới: phải **gỡ app cũ rồi cài lại** (đăng nhập lại, dữ liệu bán hàng không mất).
- **Nên làm (khóa cố định):** tạo khóa một lần rồi lưu vào GitHub Secrets (Settings › Secrets and variables › Actions):

  ```
  keytool -genkeypair -keystore hv.keystore -alias hv -keyalg RSA -keysize 2048 -validity 10000
  base64 -w0 hv.keystore      # macOS: base64 -i hv.keystore
  ```

  | Secret | Giá trị |
  |---|---|
  | `ANDROID_KEYSTORE_BASE64` | chuỗi base64 của file `hv.keystore` |
  | `ANDROID_KEYSTORE_PASSWORD` | mật khẩu khóa |
  | `ANDROID_KEY_ALIAS` | `hv` |
  | `ANDROID_KEY_PASSWORD` | mật khẩu khóa (để trống thì dùng mật khẩu ở trên) |

  Cất file `hv.keystore` và mật khẩu ở nơi an toàn, **không đưa lên git**. Đổi sang khóa cố định lần đầu thì cũng phải gỡ app cũ một lần.

## Ghi chú

- Địa chỉ web mặc định `https://hv-plastics-store.onrender.com` (đổi khi chạy tay workflow, ô "Địa chỉ web bán hàng").
- In: chỉ kiểu **WiFi / LAN (địa chỉ IP)**. Điện thoại phải bắt cùng WiFi với máy in (không dùng 4G).
- Android 7.0 trở lên.
