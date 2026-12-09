'use strict';
// Điểm khởi động: đọc cấu hình, tải dữ liệu từ Google Sheet (nếu có) rồi mới mở SQLite và chạy máy chủ.
const fs = require('node:fs');
const path = require('node:path');

// Biến môi trường khi chạy trên máy: đặt trong file .env cạnh server.js (xem .env.example).
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

// Giờ Việt Nam cho ngày giờ đơn hàng và thống kê, kể cả khi máy chủ cloud chạy giờ UTC.
process.env.TZ = process.env.TZ || 'Asia/Ho_Chi_Minh';

function fail(msg) {
  console.error('\n[LỖI CẤU HÌNH] ' + msg + '\n');
  process.exit(1);
}

const onCloud = Boolean(process.env.RENDER);
if (onCloud && !process.env.APP_PASSWORD) {
  fail('Chạy trên Render bắt buộc đặt APP_PASSWORD (mật khẩu đăng nhập), nếu không ai có link cũng xem và sửa được dữ liệu.');
}
if (onCloud && !process.env.GOOGLE_SHEET_ID && !process.env.DATA_DIR) {
  fail('Render gói Free xóa ổ đĩa mỗi lần khởi động lại. Đặt GOOGLE_SHEET_ID (lưu vào Google Sheet) hoặc DATA_DIR trỏ tới Persistent Disk.');
}

const sheets = require('./src/sheets');

(async () => {
  let result = 'disabled';
  if (sheets.enabled) {
    console.log('Đang tải dữ liệu từ Google Sheet…');
    try {
      result = await sheets.restore();
    } catch (e) {
      // Không chạy tiếp với dữ liệu rỗng: lần ghi đầu tiên sẽ xóa trắng Sheet.
      fail(e.message);
    }
  }

  const app = require('./src/app');
  const db = require('./src/db');
  try {
    await sheets.start(db.conn, result);
  } catch (e) {
    fail('Không ghi được lên Google Sheet: ' + e.message);
  }
  const server = await app.start();

  // Render (và Ctrl+C trên máy) gửi tín hiệu tắt: ghi nốt thay đổi lên Sheet trước khi thoát.
  let closing = false;
  const shutdown = async (sig) => {
    if (closing) return;
    closing = true;
    console.log(`\nNhận ${sig}, đang lưu dữ liệu và tắt máy chủ…`);
    server.close();
    const timeout = new Promise((r) => setTimeout(r, 10000));
    await Promise.race([sheets.flush().catch((e) => console.error(e.message)), timeout]);
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
})();
