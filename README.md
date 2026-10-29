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

Biến môi trường: `PORT` (mặc định 3000), `HOST` (mặc định `0.0.0.0`; đặt `127.0.0.1` để chỉ dùng trên máy này), `DATA_DIR` (thư mục chứa `store.db`).

> Ứng dụng chưa có đăng nhập. Chỉ chạy trong mạng nội bộ tin cậy của cửa hàng.

## Nhập Excel không cố định cột

- File có cột gì thì hệ thống tạo đúng cột đó trong bảng `products` của SQLite (ví dụ "Màu sắc", "Kích thước", "Nhà cung cấp"…). Cột đã có (trùng tên, không phân biệt dấu/hoa thường) thì được cập nhật.
- Tự nhận dòng tiêu đề (bỏ qua dòng tiêu đề lớn phía trên) và tự gợi ý cột nào là **Tên / Giá bán / Tồn kho / Mã / Danh mục / ĐVT**. Người dùng có thể đổi lại trước khi nhập. Các vai trò này giúp màn hình Bán hàng biết lấy tên, giá và trừ tồn kho từ cột nào.
- 3 cách nhập: *Gộp & cập nhật* (theo Mã, hoặc Tên nếu không có mã), *Thêm mới tất cả*, *Thay thế toàn bộ*.
- Sau khi nhập, mọi cột đều dùng được ngay: hiển thị trong bảng sản phẩm, sửa trực tiếp, lọc, tìm kiếm không dấu ở cả màn hình Bán hàng, xuất lại Excel. Mục **Quản lý cột** để đổi tên, gán vai trò, ẩn/hiện, sắp xếp, thêm hoặc xóa cột.

## In hóa đơn & kết nối máy in sau này

Mọi thao tác in đều đi qua `printOrder()` trong [public/js/printer.js](public/js/printer.js), có 2 driver:

- `browser` (mặc định): mở hộp thoại in của trình duyệt với hóa đơn khổ 80mm / 58mm / A5.
- `server`: gọi `POST /api/orders/:id/print`, máy chủ chuyển cho `send()` trong [src/printer.js](src/printer.js).

Để kết nối máy in nhiệt thực tế: hiện thực hàm `send(order, settings)` trong `src/printer.js` (ví dụ gửi lệnh ESC/POS qua TCP cổng 9100 tới `settings.printer_address`), rồi chọn "Gửi thẳng tới máy in" trong Cài đặt. Nội dung hóa đơn dạng văn bản cho máy in nhiệt đã có sẵn ở `buildReceiptText()`; xem thử tại `GET /api/orders/:id/receipt.txt`.

## Cấu trúc

```
server.js            HTTP server + REST API (không dùng framework)
src/db.js            Lược đồ SQLite, cột động, đơn hàng, tồn kho, thống kê
src/printer.js       Điểm nối máy in (văn bản hóa đơn + hàm send chờ hiện thực)
public/              Giao diện (HTML/CSS/JS module, không cần build)
  js/views/          Tổng quan, Bán hàng, Thanh toán, Sản phẩm, Import Excel, Cài đặt
data/store.db        Dữ liệu (tự tạo, không đưa lên git)
```

Sao lưu: Cài đặt → "Tải bản sao lưu (.db)", hoặc copy file `data/store.db` khi server đã tắt.
