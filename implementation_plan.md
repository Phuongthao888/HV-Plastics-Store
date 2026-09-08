# Implementation Plan - Store Management Web Application (Ứng Dụng Quản Lý Cửa Hàng)

Thiết kế và phát triển ứng dụng web Quản lý cửa hàng theo kịch bản yêu cầu (`kịch bản.docx`), với phong cách thiết kế đơn sắc đen-trắng (Monochromatic Black & White) sang trọng, cân bằng thị giác (không quá chói, không quá tối), hỗ trợ chuyển đổi giao diện Sáng / Tối (Light / Dark mode).

## User Review Required

> [!IMPORTANT]
> **Cấu hình Google Sheets Integration**: 
> Ứng dụng sẽ có trang Cấu hình (Settings) để người dùng tự nhập `CLIENT_ID`, `CLIENT_SECRET`, và `SPREADSHEET_ID`. 
> Ứng dụng sẽ hoạt động mượt mà với **LocalStorage / Demo State** mặc định để người dùng trải nghiệm ngay lập tức, đồng thời cung cấp bộ đồng bộ API trực tiếp tới Google Sheets khi được điền đầy đủ Credentials.

> [!NOTE]
> **Chủ đề màu sắc Trắng - Đen**: 
> Giao diện tuân thủ bảng màu đơn sắc trung tính cao cấp (Monochromatic Slate/Obsidian & Off-white/Porcelain):
> - **Light Mode**: Nền trắng ngà (`#F8F9FA`), thẻ xám nhạt (`#FFFFFF`, viền `#E2E8F0`), chữ xám đen đậm (`#0F172A`).
> - **Dark Mode**: Nền than chì tối nhẹ (`#121417`), thẻ đen xám (`#1E2025`, viền `#2D3139`), chữ trắng xám (`#F1F5F9`).
> - Công tắc chuyển đổi Light/Dark Mode trực quan trên thanh tiêu đề.

---

## Proposed Changes

### Core Structure & Modules

#### [NEW] [index.html](file:///d:/IMV/dashboard-HV/index.html)
- Khung giao diện chính Single Page Application (SPA).
- Header với Tiêu đề, Badge trạng thái kết nối Google Sheets, Bộ chuyển đổi chủ đề Sáng/Tối (Light/Dark Toggle), và Thanh điều hướng các Phân hệ (Modules):
  1. **Dashboard** (Báo cáo doanh số theo ngày/tháng/năm).
  2. **Quản lý sản phẩm** (Danh sách, Nhập từ Excel, Đổi giá, Số lượng/Kho).
  3. **Tạo đơn hàng** (Tìm kiếm không dấu, Chọn/Nhập tay, Giá tùy chỉnh, Xem trước hóa đơn, QR/Công nợ, In hóa đơn).
  4. **Quản lý thanh toán** (Phân loại Tiền mặt / Chuyển khoản / Công nợ x Đã thanh toán / Chưa thanh toán, Chuyển đổi trạng thái 1-click).
  5. **Cấu hình** (Google Sheets API Settings, Quản lý ảnh mã QR ngân hàng).

#### [NEW] [styles.css](file:///d:/IMV/dashboard-HV/styles.css)
- Bộ biến CSS Design System (CSS Custom Properties) quản lý 2 chủ đề Light Mode & Dark Mode.
- Hiệu ứng chuyển động mượt mà (smooth transitions), glassmorphism nhẹ nhàng, đường nét sắc sảo, typography hiện đại (`Inter` / `Plus Jakarta Sans`).
- Định dạng riêng cho trang in `@media print` giúp in hóa đơn bán hàng đúng khổ chuẩn (Thermal 80mm / A5 receipt layout) đẹp mắt.

#### [NEW] [app.js](file:///d:/IMV/dashboard-HV/app.js)
- Quản lý trạng thái ứng dụng (State Store): Products, Orders, Payments, Settings, Google Sheets Sync status.
- Bộ lọc tìm kiếm tiếng Việt không dấu (`removeVietnameseAccents`), hỗ trợ tìm kiếm sản phẩm thông minh không phân biệt in hoa/thường.
- Xuất/nhập file Excel (`xlsx.full.min.js`) cho danh sách sản phẩm.
- Tích hợp biểu đồ doanh số bằng `Chart.js` (tùy biến màu đơn sắc tương thích cả Light & Dark mode).
- Logic tạo đơn hàng, tính tổng tiền, chọn hình thức thanh toán (Tiền mặt, Chuyển khoản + chọn mã QR, Công nợ + ghi chú công nợ trên hóa đơn).
- Logic Quản lý thanh toán: Phân nhóm theo Remark (Phương thức) và Status (Thanh toán / Chưa thanh toán), cập nhật danh sách tức thì khi đổi status.
- Trình xử lý kết nối đồng bộ Google Sheets API (OAuth/Client ID Settings).

---

## Verification Plan

### Automated Verification
- Kiểm tra tính hợp lệ của HTML/CSS/JS không có lỗi syntax.
- Đảm bảo script đọc/ghi dữ liệu `localStorage` hoạt động hoàn hảo khi chưa có Google Sheets credentials.

### Manual Verification
1. **Thử nghiệm Theme Light/Dark**:
   - Nhấp vào nút chuyển Theme ở Header.
   - Kiểm tra tương phản màu sắc, chữ rõ ràng, độ tối/sáng hài hòa không bị quá chói hay quá tối.
2. **Thử nghiệm Phân hệ Sản phẩm & Import Excel**:
   - Thêm/Sửa giá/Sửa số lượng tồn kho sản phẩm.
   - Tải file Excel mẫu và thực hiện Nhập file Excel sản phẩm.
3. **Thử nghiệm Tạo đơn hàng & In hóa đơn**:
   - Gõ tìm kiếm tên sản phẩm không dấu (ví dụ: gõ "ca phe" tìm "Cà phê Sữa").
   - Nhập sản phẩm tùy chỉnh bằng tay và tùy chỉnh giá.
   - Thay đổi số lượng, chỉnh sửa giá từng món trực tiếp.
   - Chọn phương thức "Chuyển khoản" -> Chọn ảnh QR ngân hàng -> Hóa đơn hiển thị ảnh QR.
   - Chọn phương thức "Công nợ" -> Hóa đơn hiển thị dòng chữ "CÔNG NỢ - Thanh toán sau".
   - Bấm "In hóa đơn" -> Kiểm tra giao diện in preview.
4. **Thử nghiệm Quản lý thanh toán**:
   - Đơn hàng mới tạo sẽ xuất hiện đúng theo Phương thức thanh toán (Tiền mặt / Chuyển khoản / Công nợ).
   - Chuyển trạng thái đơn hàng từ "Chưa thanh toán" sang "Đã thanh toán" -> Kiểm tra đơn hàng lập tức chuyển sang tab/danh sách tương ứng.
5. **Thử nghiệm Dashboard & Cấu hình GSheet**:
   - Chuyển đổi xem Báo cáo theo Ngày / Tháng / Năm.
   - Kiểm tra thông số tổng doanh số, tổng số đơn, chưa thanh toán.
   - Nhập thông tin cấu hình Google Sheets trong tab Settings.
