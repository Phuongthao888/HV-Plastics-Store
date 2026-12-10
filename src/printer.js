'use strict';
const net = require('node:net');
// Máy in phía máy chủ: hóa đơn dạng văn bản (receipt.txt) và chuyển tiếp lệnh in tới máy in WiFi / LAN.
// Kết nối Bluetooth, cáp USB, cổng COM do trình duyệt làm trực tiếp (public/js/printer.js).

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
function receiptCols(s) {
  if (s.paper === '58mm') return 32;
  if (s.paper !== 'custom') return 48;
  const print = Math.min(Number(s.paper_width) || 80, Math.max(30, Number(s.print_width) || 72));
  return Math.max(20, Math.floor((Math.floor(print) * 8) / 12));
}

function buildReceiptText(order, settings, width = receiptCols(settings)) {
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

// ---------- máy in WiFi / LAN ----------
// Trình duyệt không mở được kết nối TCP, nên máy chủ chuyển tiếp lệnh ESC/POS (đã dựng sẵn ở trình duyệt) tới máy in.
// Chỉ cho phép địa chỉ IP trong mạng nội bộ để máy chủ không bị dùng gửi dữ liệu ra ngoài.
const PRIVATE = [/^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^127\./];
function checkTarget(host, port) {
  host = String(host || '').trim();
  port = Number(port) || 9100;
  if (!net.isIPv4(host)) throw httpError(400, 'Địa chỉ máy in phải là IP dạng 192.168.x.x');
  if (!PRIVATE.some((re) => re.test(host))) throw httpError(400, 'Chỉ in được tới máy in trong mạng nội bộ (192.168.x.x, 10.x.x.x, 172.16–31.x.x)');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw httpError(400, 'Cổng máy in không hợp lệ');
  return { host, port };
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

const NET_ERRORS = {
  ECONNREFUSED: 'Máy in từ chối kết nối: kiểm tra đúng IP và cổng (thường là 9100).',
  EHOSTUNREACH: 'Không tìm thấy máy in trong mạng: kiểm tra máy in đã bật và cùng mạng WiFi với máy chủ.',
  ENETUNREACH: 'Máy chủ không ở cùng mạng với máy in.',
  ETIMEDOUT: 'Hết thời gian chờ máy in: kiểm tra máy in đã bật và cùng mạng.',
};

/** Gửi dữ liệu thô tới máy in mạng. data rỗng = chỉ thử kết nối. */
function sendRaw(host, port, data) {
  const t = checkTarget(host, port);
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: t.host, port: t.port });
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      sock.destroy();
      if (!err) return resolve({ ok: true, bytes: data ? data.length : 0 });
      const code = err.code || (err.message === 'timeout' ? 'ETIMEDOUT' : '');
      reject(httpError(502, NET_ERRORS[code] || `Không gửi được tới máy in ${t.host}:${t.port} (${err.message})`));
    };
    sock.setTimeout(8000, () => finish(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    sock.on('error', finish);
    sock.on('connect', () => {
      if (!data || !data.length) return finish();
      sock.end(data, () => setTimeout(() => finish(), 300));
    });
  });
}

module.exports = { buildReceiptText, sendRaw, checkTarget };
