'use strict';
// Điểm nối máy in. Hiện tại trình duyệt tự in (driver "browser").
// Khi triển khai máy in thật (máy in nhiệt ESC/POS qua mạng LAN/USB), chỉ cần hiện thực hàm `send()`
// bên dưới — phần dựng nội dung hóa đơn dạng văn bản đã sẵn sàng ở `buildReceiptText()`.

const METHOD_LABEL = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', debt: 'Công nợ' };

function money(n) {
  return new Intl.NumberFormat('vi-VN').format(Math.round(Number(n) || 0));
}

function fmtDate(s) {
  if (!s) return '';
  const [d, t] = String(s).split(' ');
  const [y, m, day] = d.split('-');
  return `${day}/${m}/${y} ${(t || '').slice(0, 5)}`;
}

function center(text, width) {
  text = String(text);
  if (text.length >= width) return text.slice(0, width);
  const left = Math.floor((width - text.length) / 2);
  return ' '.repeat(left) + text;
}

function lr(left, right, width) {
  left = String(left);
  right = String(right);
  const space = width - left.length - right.length;
  return space >= 1 ? left + ' '.repeat(space) + right : left + '\n' + ' '.repeat(Math.max(0, width - right.length)) + right;
}

// Hóa đơn dạng văn bản thuần, rộng `width` ký tự (80mm ≈ 48, 58mm ≈ 32).
function buildReceiptText(order, settings, width = settings.paper === '58mm' ? 32 : 48) {
  const line = '-'.repeat(width);
  const out = [];
  out.push(center(settings.store_name || '', width));
  if (settings.store_address) out.push(center(settings.store_address, width));
  if (settings.store_phone) out.push(center('ĐT: ' + settings.store_phone, width));
  out.push(line, center(settings.invoice_title || 'HÓA ĐƠN BÁN HÀNG', width));
  out.push(lr('Số: ' + order.code, fmtDate(order.created_at), width));
  if (order.customer_name) out.push('Khách: ' + order.customer_name);
  if (order.customer_phone) out.push('SĐT: ' + order.customer_phone);
  if (order.customer_address) out.push('Đ/c: ' + order.customer_address);
  out.push(line);
  for (const it of order.items) {
    out.push(it.name + (it.unit ? ` (${it.unit})` : ''));
    out.push(lr(`  ${it.qty} x ${money(it.price)}`, money(it.amount), width));
  }
  out.push(line, lr('TỔNG CỘNG:', money(order.total) + ' đ', width));
  out.push('Thanh toán: ' + METHOD_LABEL[order.method]);
  if (order.method === 'transfer' && order.qr) {
    if (order.qr.bank) out.push('NH: ' + order.qr.bank);
    if (order.qr.account_no) out.push('STK: ' + order.qr.account_no);
    if (order.qr.account_name) out.push('Chủ TK: ' + order.qr.account_name);
    out.push('Nội dung CK: ' + order.code);
  }
  if (order.note) out.push('Ghi chú: ' + order.note);
  if (settings.invoice_footer) out.push(line, center(settings.invoice_footer, width));
  if (order.method === 'debt') out.push(line, center('*** CÔNG NỢ ***', width));
  return out.join('\n') + '\n';
}

// TODO(máy in): kết nối máy in thực tế tại đây, ví dụ gửi lệnh ESC/POS qua TCP cổng 9100
// tới `settings.printer_address`. Ảnh QR (order.qr.image) cần chuyển sang raster ESC/POS.
async function send(/* order, settings */) {
  const err = new Error('Chưa kết nối máy in trực tiếp. Hãy chọn "In qua trình duyệt" trong Cài đặt, chức năng in trực tiếp sẽ được bổ sung sau.');
  err.status = 501;
  throw err;
}

module.exports = { buildReceiptText, send };
