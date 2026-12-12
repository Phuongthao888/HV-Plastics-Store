# HV Plastics Store — Quản lý cửa hàng

Ứng dụng web quản lý bán hàng: sản phẩm (nhập Excel không cố định cột), bán hàng & in hóa đơn, quản lý thanh toán theo phương thức (Tiền mặt / Chuyển khoản / Công nợ) và trạng thái (Đã / Chưa thanh toán), dashboard doanh số theo ngày/tháng/năm.

Dữ liệu lưu trong SQLite (`data/store.db`), không cần cài cơ sở dữ liệu riêng.

## Chạy

Yêu cầu Node.js **22.13 trở lên** (dùng module `node:sqlite` có sẵn).

**Cách nhanh (Windows):** double-click `start.bat`. Lần đầu tự cài thư viện, sau đó tự mở trình duyệt. Giữ cửa sổ đen mở trong lúc dùng.

> Không mở trực tiếp file `index.html` bằng double-click: ứng dụng cần máy chủ để đọc/ghi SQLite. Nếu lỡ mở, trang sẽ hướng dẫn và tự chuyển sang `http://localhost:3000` khi máy chủ đang chạy.

Hoặc chạy bằng lệnh:

```bash
npm install
npm start
```

Mở http://localhost:3000. Điện thoại/máy tính khác cùng mạng Wi-Fi mở địa chỉ "Mạng LAN" in ra khi khởi động.

Biến môi trường (đặt trong file `.env` cạnh `server.js`, mẫu ở [.env.example](.env.example)):

| Biến | Ý nghĩa |
|---|---|
| `APP_USER`, `APP_PASSWORD` | Tài khoản đăng nhập. `APP_PASSWORD` trống = tắt đăng nhập (chỉ nên dùng trong mạng nội bộ). |
| `SESSION_SECRET` | Chuỗi ngẫu nhiên để ký phiên đăng nhập. |
| `GOOGLE_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_FILE` hoặc `GOOGLE_SERVICE_ACCOUNT_JSON` | Lưu dữ liệu vào Google Sheet (xem bên dưới). |
| `PORT`, `HOST` | Mặc định `3000`, `0.0.0.0` (đặt `127.0.0.1` để chỉ dùng trên máy này). |
| `DATA_DIR` | Thư mục chứa `store.db`. |
| `TZ` | Múi giờ, mặc định `Asia/Ho_Chi_Minh`. |

## Đăng nhập

Đặt `APP_PASSWORD` (và `APP_USER`, mặc định `admin`) là bật đăng nhập. Phiên đăng nhập lưu bằng cookie 30 ngày, vẫn còn sau khi máy chủ khởi động lại. Nhập sai 10 lần trong 15 phút thì IP đó bị khóa tạm. Nút **Đăng xuất** ở cuối thanh bên trái.

### Tài khoản và phân quyền

`APP_USER` / `APP_PASSWORD` là **tài khoản chính** của chủ cửa hàng: luôn có toàn quyền, không xóa được trong ứng dụng, dùng để lấy lại quyền khi quên mật khẩu tài khoản khác.

Thêm tài khoản ở **Cài đặt → Tài khoản** (mật khẩu ít nhất 6 ký tự, lưu dạng băm scrypt). Có hai quyền:

| Quyền | Được làm |
|---|---|
| Chủ cửa hàng | Toàn quyền. |
| Nhân viên bán hàng | Bán hàng, in hóa đơn, thu tiền, xem công nợ, thêm/sửa khách hàng, xem sản phẩm và lịch sử tồn kho. **Không** xóa dữ liệu, không sửa giá (sản phẩm có giá niêm yết luôn bán đúng giá niêm yết), không chuyển đơn đã thu về "chưa thanh toán", không xem Tổng quan/Báo cáo/Chốt ngày, không nhập hàng, không vào Cài đặt. |

Quyền được kiểm tra ở máy chủ, không chỉ ẩn nút. Đổi mật khẩu, đổi quyền hoặc khóa tài khoản sẽ đăng xuất người đó trên mọi máy.

## Sao lưu và khôi phục

Ở **Cài đặt → Dữ liệu** (chỉ chủ cửa hàng):

- **Tải bản sao lưu (.db)**: toàn bộ dữ liệu trong một file SQLite.
- **Xuất Excel toàn bộ**: mỗi bảng một sheet, để xem hoặc lưu trữ (không dùng để khôi phục).
- **Khôi phục từ bản sao lưu…**: chọn file `.db`, ứng dụng kiểm tra file rồi hiện bảng so sánh số sản phẩm, đơn, khách… giữa dữ liệu hiện tại và bản sao lưu để xác nhận. Trước khi thay, dữ liệu hiện tại được lưu thành `store.before-restore-<thời gian>.db` trong thư mục dữ liệu. Nếu bật Google Sheet, Sheet sẽ được ghi đè theo dữ liệu vừa khôi phục.

## Lưu dữ liệu vào Google Sheet

SQLite vẫn là nơi xử lý; Google Sheet là bản lưu bền vững. Khi khởi động, ứng dụng tải dữ liệu từ Sheet dựng lại `store.db`; sau mỗi thay đổi, khoảng 3–5 giây sau sẽ ghi lên Sheet (mỗi bảng một tab, chỉ ghi tab có thay đổi). Lần đầu Sheet trống thì dữ liệu đang có được đẩy lên. Trạng thái và nút **Lưu ngay** ở Cài đặt → Dữ liệu.

Cài đặt một lần:

1. Vào [Google Cloud Console](https://console.cloud.google.com/), tạo project, bật **Google Sheets API**.
2. *IAM & Admin → Service Accounts* → tạo service account → tab *Keys* → *Add key → JSON*, tải file khóa về.
3. Tạo một Google Sheet trống, bấm **Chia sẻ** cho email của service account (dạng `...@...iam.gserviceaccount.com`) với quyền **Người chỉnh sửa**.
4. Lấy ID trong link Sheet: `https://docs.google.com/spreadsheets/d/<ID>/edit`.
5. Trên máy: đặt `GOOGLE_SHEET_ID` và `GOOGLE_SERVICE_ACCOUNT_FILE=đường/dẫn/file.json` trong `.env`. Trên Render: dán **nguyên nội dung** file JSON (bắt đầu bằng `{`) vào `GOOGLE_SERVICE_ACCOUNT_JSON`, không nhập đường dẫn `credentials/...` vì thư mục này không được đưa lên GitHub. Hoặc tải file lên *Environment → Secret Files* của Render (tên `service_account.json`) rồi nhập `/etc/secrets/service_account.json` vào ô đó.

Lưu ý:

- **Chỉ xem trên Sheet, không sửa trực tiếp**: ứng dụng ghi đè các tab mỗi lần đồng bộ. Không đổi tên/xóa các tab `_schema`, `_blobs`.
- **Chỉ chạy một máy chủ cho một Sheet** tại một thời điểm (ví dụ không chạy cùng lúc trên máy và trên Render), nếu không hai bên sẽ ghi đè lẫn nhau.
- Khi khởi động mà không đọc được Sheet (sai quyền, mất mạng) máy chủ sẽ dừng thay vì chạy với dữ liệu rỗng. Bản `store.db` cũ trước lần tải được giữ ở `store.before-restore.db`.
- Phù hợp với cửa hàng nhỏ (vài nghìn sản phẩm/đơn). Dữ liệu lớn hơn nên chuyển sang Persistent Disk hoặc cơ sở dữ liệu thật.

## Deploy lên Render (gói Free)

1. Đẩy mã nguồn lên GitHub.
2. Trên Render: *New → Blueprint*, chọn repo (dùng [render.yaml](render.yaml)).
3. Điền `APP_PASSWORD`, `GOOGLE_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON` khi được hỏi.

Máy chủ từ chối khởi động trên Render nếu thiếu `APP_PASSWORD` hoặc thiếu nơi lưu dữ liệu bền vững. Gói Free tự ngủ sau 15 phút không dùng, lần mở sau chờ khoảng 1 phút; trước khi ngủ ứng dụng ghi nốt dữ liệu lên Sheet. In hóa đơn trên Render: xem mục *In khi deploy trên Render*.

## Khách hàng

- Màn **Khách hàng**: danh sách kèm số đơn, tổng mua, công nợ, ngày mua gần nhất; xem lịch sử đơn của từng khách; thêm / sửa / xóa.
- Ở màn Bán hàng, gõ tên hoặc vài số điện thoại là gợi ý khách cũ. Tìm gần đúng: không dấu, viết tắt đầu chữ (“ng v an”), gõ liền (“glinh”), sai 1 chữ (“lihn”).
- Khách chưa có: chọn “+ Thêm khách hàng mới” để lưu ngay, hoặc cứ lưu đơn — khách được tự thêm vào danh sách. Trùng số điện thoại (hoặc trùng tên khi không có SĐT) thì dùng lại khách cũ.
- Lần đầu chạy bản có khách hàng, khách được tạo tự động từ tên/SĐT trong các đơn cũ.

## Nhập Excel không cố định cột

- File có cột gì thì hệ thống tạo đúng cột đó trong bảng `products` của SQLite (ví dụ "Màu sắc", "Kích thước", "Nhà cung cấp"…). Cột đã có (trùng tên, không phân biệt dấu/hoa thường) thì được cập nhật.
- Tự nhận dòng tiêu đề (bỏ qua dòng tiêu đề lớn phía trên) và tự gợi ý cột nào là **Tên / Giá bán / Tồn kho / Mã / Danh mục / ĐVT**. Người dùng có thể đổi lại trước khi nhập. Các vai trò này giúp màn hình Bán hàng biết lấy tên, giá và trừ tồn kho từ cột nào.
- 3 cách nhập: *Gộp & cập nhật* (theo Mã, hoặc Tên nếu không có mã), *Thêm mới tất cả*, *Thay thế toàn bộ*.
- Sau khi nhập, mọi cột đều dùng được ngay: hiển thị trong bảng sản phẩm, sửa trực tiếp, lọc, tìm kiếm không dấu ở cả màn hình Bán hàng, xuất lại Excel. Mục **Quản lý cột** để đổi tên, gán vai trò, ẩn/hiện, sắp xếp, thêm hoặc xóa cột.

## In hóa đơn & kết nối máy in

Mở **Cài đặt → Cài đặt máy in**, hoặc bấm nút máy in cạnh *Tổng cộng* ở màn Bán hàng (nhân viên cũng dùng được). Cài đặt lưu **riêng trên từng thiết bị**: máy tính quầy và điện thoại có thể nối máy in khác nhau.

| Kiểu kết nối | Dùng khi | Yêu cầu |
|---|---|---|
| Qua trình duyệt | Máy in đã cài driver trên máy (cáp, WiFi hay Bluetooth đều được) | Mọi trình duyệt; bấm thêm "In" trong hộp thoại |
| WiFi / LAN | Máy in nhiệt có cổng LAN/WiFi (ESC/POS, cổng 9100) | Chạy bằng start.bat trên máy ở cửa hàng: in thẳng. Chạy trên Render: cần **Cầu nối in** (bên dưới) |
| Bluetooth (BLE) | Máy in nhiệt cầm tay Bluetooth | Chrome / Edge trên Android, Windows, macOS. iPhone/iPad không hỗ trợ |
| Cáp USB | Máy in cắm USB vào chính thiết bị | Chrome / Edge. Trên Windows nếu đã cài driver máy in thì trình duyệt có thể không mở được: dùng "Cổng COM" hoặc "Qua trình duyệt" |
| Cổng COM | Cáp USB có cổng COM ảo, RS232, hoặc máy in Bluetooth đời cũ đã ghép đôi trong Windows | Chrome / Edge trên máy tính |

- Bluetooth, USB, cổng COM chỉ chạy khi trang mở bằng `https://` hoặc `http://localhost` (trình duyệt chặn khi mở bằng `http://192.168.x.x`).
- **Chế độ ảnh** (mặc định): hóa đơn được vẽ thành ảnh rồi gửi lệnh ESC/POS, in được tiếng Việt có dấu và mã QR trên mọi máy in nhiệt. **Chế độ chữ không dấu** dành cho máy in không in được ảnh.
- Có nút **Kiểm tra kết nối** (WiFi/LAN) và **In thử**. Khi in lỗi, ứng dụng hỏi có in qua trình duyệt không.
- Máy chủ chỉ chuyển lệnh in tới địa chỉ IP trong mạng nội bộ (192.168.x.x, 10.x.x.x, 172.16–31.x.x).
- Hóa đơn và **phiếu chốt ngày** in thẳng ra máy in theo cách kết nối đã chọn. Bảng kê công nợ cũng in ra máy in bill (giấy cuộn). Mọi bản in đều ra giấy cuộn, không dùng khổ A4/A5.

### Mẫu bill và khổ giấy

**Cài đặt → Mẫu bill & khổ giấy** (chủ cửa hàng chỉnh, áp dụng cho mọi thiết bị), có khung xem trước bên phải và nút **Lưu & in thử bill mẫu**:

- **Khổ giấy cuộn**: 80mm (vùng in 72mm), 58mm (vùng in 48mm) hoặc **Tùy chỉnh** (nhập bề rộng cuộn và vùng in theo mm, vd cuộn 76mm).
- **Cỡ chữ**: Nhỏ / Vừa / Lớn.
- **Kiểu danh sách sản phẩm**: bảng 4 cột (Sản phẩm, SL, Đơn giá, T.Tiền) hoặc hai dòng (tên, rồi SL × giá = tiền).
- **Đẩy giấy trước khi cắt**: số dòng trắng cuối bill.
- **Hiện trên bill**: bật/tắt địa chỉ và SĐT cửa hàng, thông tin khách, đơn vị tính, tổng số lượng, số tiền bằng chữ, trạng thái thanh toán, mã QR chuyển khoản.

Tên cửa hàng, tiêu đề hóa đơn và lời chào cuối bill sửa ở phần **Thông tin cửa hàng & hóa đơn** ngay phía trên.

### In khi deploy trên Render

- **Bluetooth, Cáp USB, Cổng COM**: dùng được ngay, vì Render chạy HTTPS và trình duyệt nói chuyện trực tiếp với máy in.
- **Máy in WiFi / LAN / USB đã cài driver trên máy tính Windows, không cần Cầu nối in**: đặt máy in đó làm máy in mặc định của Windows, chọn kiểu **Trình duyệt**, bấm **Tải file tạo lối tắt** trong hộp thoại máy in rồi chạy file `.bat`. File tạo lối tắt *HV Plastics (in thẳng)* trên Desktop, mở Chrome/Edge với `--kiosk-printing` (hồ sơ trình duyệt riêng, lần đầu đăng nhập lại). Mở ứng dụng bằng lối tắt này thì bấm In là in thẳng, không hiện hộp thoại. Chỉ máy tính đó in được; điện thoại thì dùng Bluetooth hoặc Cầu nối in.
- **iPhone in thẳng qua WiFi / LAN, không cần máy tính**: cài app iPhone trong thư mục [ios/](ios/README.md) (file .ipa build tự động trên GitHub Actions, ký và cài bằng Sideloadly). App gửi bill thẳng tới IP máy in, không cần Cầu nối in.
- **WiFi / LAN in từ mọi thiết bị**: máy chủ trên Internet không với tới mạng nội bộ của cửa hàng, nên cần **Cầu nối in**: một chương trình nhỏ chạy trên một máy tính Windows ở cửa hàng (cùng mạng với máy in). Nó hỏi máy chủ liên tục để nhận lệnh in rồi chuyển tới máy in; chỉ kết nối đi ra nên không cần mở cổng router, và mọi thiết bị (kể cả iPhone) đều in được.
  1. Cài [Node.js](https://nodejs.org) bản LTS trên máy tính đó.
  2. Chủ cửa hàng vào **Cài đặt → Cầu nối in → Tải Cầu nối in (.zip)**. Gói đã có sẵn địa chỉ máy chủ và mã bí mật.
  3. Giải nén vào chỗ cố định (vd: `C:\CauNoiIn`), bấm đúp `Cai tu chay khi bat may.bat`. Cầu nối chạy ngầm ngay (không có cửa sổ) và tự chạy mỗi khi bật máy (lối tắt trong thư mục Startup của Windows). Cài đặt › Cầu nối in hiện "Đang chạy" là xong. Nhật ký ở `agent.log`; gỡ bằng `Go tu chay.bat`. Mỗi máy chỉ chạy một cầu nối: mở thêm `Chay cau noi in.bat` khi đang chạy ngầm sẽ báo đã chạy rồi thoát.
  4. Trên máy bán hàng chọn kiểu **WiFi / LAN**, nhập IP máy in, bấm **In thử**.
- Cầu nối in hỏi máy chủ mỗi 25 giây nên dịch vụ Render gói Free sẽ không ngủ khi máy tính cầu nối đang bật (vẫn trong hạn 750 giờ/tháng của gói Free cho một dịch vụ).
- Lộ file `config.json`: bấm **Tạo mã mới** rồi tải lại gói. Mã nằm trong dữ liệu ứng dụng (đồng bộ lên Google Sheet), không cần đặt biến môi trường.

## Cấu trúc

```
server.js            Khởi động: đọc .env, tải dữ liệu từ Google Sheet, chạy máy chủ
src/app.js           HTTP server + REST API (không dùng framework)
src/auth.js          Đăng nhập (cookie ký HMAC, giới hạn số lần sai)
src/sheets.js        Đồng bộ SQLite ⇄ Google Sheet
src/db.js            Lược đồ SQLite, cột động, đơn hàng, tồn kho, thống kê
src/printer.js       Hóa đơn dạng văn bản + chuyển tiếp lệnh in tới máy in WiFi/LAN
public/js/escpos.js  Dựng lệnh ESC/POS (ảnh raster / chữ không dấu)
public/js/printer.js In hóa đơn: trình duyệt, WiFi/LAN, Bluetooth, USB, cổng COM
src/agent.js         Hàng đợi lệnh in cho Cầu nối in (khi chạy trên Render)
print-agent/         Chương trình Cầu nối in chạy trên máy ở cửa hàng
public/              Giao diện (HTML/CSS/JS module, không cần build), login.html
  js/views/          Tổng quan, Bán hàng, Thanh toán, Sản phẩm, Import Excel, Cài đặt
data/store.db        Dữ liệu (tự tạo, không đưa lên git)
```

Sao lưu: Cài đặt → "Tải bản sao lưu (.db)", hoặc copy file `data/store.db` khi server đã tắt.
