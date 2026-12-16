'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const path = require('node:path');
const db = require('./db');
const printer = require('./printer');
const agent = require('./agent');
const { makeZip } = require('./zip');
const ios = require('./ios');
const auth = require('./auth');
const sheets = require('./sheets');
const productSheet = require('./product-sheet');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const MAX_BODY = 30 * 1024 * 1024;

const STATIC = {
  '/vendor/xlsx.full.min.js': path.join(ROOT, 'node_modules', 'xlsx', 'dist', 'xlsx.full.min.js'),
};
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

// ---------- phân quyền ----------
// Mặc định mọi API chỉ dành cho chủ cửa hàng. Nhân viên bán hàng chỉ gọi được các API dưới đây:
// bán hàng, in, thu tiền, xem sản phẩm, thêm/sửa khách hàng. Không xóa, không sửa giá, không xem báo cáo.
const STAFF_ROUTES = new Set([
  'POST /api/login', 'POST /api/logout', 'POST /api/undo/:token', 'GET /api/me', 'GET /api/bootstrap', 'GET /api/sync', 'POST /api/sync',
  'GET /api/products', 'GET /api/products/:id/moves', 'GET /api/columns', 'GET /api/qr', 'GET /api/settings',
  'GET /api/orders', 'POST /api/orders', 'POST /api/orders/status', 'GET /api/orders/:id', 'PUT /api/orders/:id', 'PUT /api/orders/:id/edit',
  'POST /api/orders/:id/payments', 'POST /api/orders/:id/printed', 'POST /api/printer/raw', 'POST /api/printer/ping', 'GET /api/printer/agent', 'GET /api/printer/kiosk/download', 'GET /api/agent/next', 'POST /api/agent/done/:id', 'GET /api/orders/:id/receipt.txt',
  'GET /api/customers', 'POST /api/customers', 'GET /api/customers/:id', 'PUT /api/customers/:id',
  'GET /api/debts', 'GET /api/debts/orders', 'POST /api/debts/collect',
]);
const isOwner = (user) => user?.role === 'owner';
function forbid(msg = 'Tài khoản nhân viên không có quyền thực hiện thao tác này') {
  throw db.httpError(403, msg);
}

// ---------- router tối giản ----------
const routes = [];
/** opts.raw: nhận thân yêu cầu dạng nhị phân (Buffer) thay cho JSON, giới hạn opts.max byte. */
function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, staff: STAFF_ROUTES.has(`${method} ${pattern}`), ...opts });
}

function readRaw(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { reject(db.httpError(413, 'Dữ liệu gửi lên quá lớn')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readBody(req) {
  const buf = await readRaw(req);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch { throw db.httpError(400, 'JSON không hợp lệ'); }
}

function send(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function serveFile(res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Không tìm thấy'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

// ---------- hoàn tác ----------
// Giữ bản chụp dữ liệu trước thao tác trong 15 giây (trong bộ nhớ) để nút "Hoàn tác" trên toast dùng được.
const UNDO_TTL = 15 * 1000;
const undos = new Map();
function offerUndo(label, fn) {
  const token = crypto.randomUUID();
  undos.set(token, { label, fn, timer: setTimeout(() => undos.delete(token), UNDO_TTL).unref() });
  return { token, ttl: UNDO_TTL };
}
route('POST', '/api/undo/:token', ({ params }) => {
  const u = undos.get(params.token);
  if (!u) throw db.httpError(410, 'Đã hết thời gian hoàn tác');
  undos.delete(params.token);
  clearTimeout(u.timer);
  const result = u.fn();
  return { ok: true, label: u.label, result };
});
function clearUndos() {
  for (const u of undos.values()) clearTimeout(u.timer);
  undos.clear();
}

// ---------- đăng nhập ----------
route('POST', '/api/login', ({ req, res, body }) => auth.login(req, res, body));
route('POST', '/api/logout', ({ req, res }) => auth.logout(req, res));
route('GET', '/api/me', ({ user }) => ({ user, authEnabled: auth.ENABLED }));

// ---------- tài khoản (chỉ chủ cửa hàng) ----------
route('GET', '/api/users', () => ({ users: db.listUsers(), main: auth.USER, authEnabled: auth.ENABLED, roles: auth.ROLES }));
route('POST', '/api/users', ({ body }) => auth.createUser(body));
route('PUT', '/api/users/:id', ({ params, body, user }) => auth.updateUser(params.id, body, user));
route('DELETE', '/api/users/:id', ({ params, user }) => auth.deleteUser(params.id, user));

// ---------- API ----------
route('GET', '/api/bootstrap', ({ user }) => ({
  columns: db.getColumns(), products: db.listProducts(), qr: db.listQr(), settings: db.getSettings(), roles: db.ROLES,
  customers: db.listCustomers(),
  user, authEnabled: auth.ENABLED, sync: sheets.status(),
}));
route('GET', '/api/sync', () => sheets.status());
route('POST', '/api/sync', async () => { sheets.schedule(); await sheets.flush(); return sheets.status(); });

route('GET', '/api/products', () => ({ columns: db.getColumns(), products: db.listProducts() }));
// Thêm / sửa / xóa sản phẩm trong app: Google Sheet sản phẩm (nếu có) tự cập nhật theo, chạy nền.
route('POST', '/api/products', ({ body }) => { const p = db.createProduct(body); productSheet.mirror({ upsert: [p.id] }); return p; });
route('PUT', '/api/products/:id', ({ params, body }) => { const p = db.updateProduct(params.id, body); productSheet.mirror({ upsert: [p.id] }); return p; });
route('DELETE', '/api/products/:id', ({ params }) => { db.deleteProducts([params.id]); productSheet.mirror({ remove: [Number(params.id)] }); return { ok: true }; });
// Gộp sản phẩm trùng tên: giữ một, bỏ các sản phẩm còn lại (đơn hàng cũ chuyển sang sản phẩm giữ lại).
route('POST', '/api/products/merge', ({ body }) => {
  const { snap, ...r } = db.mergeProducts(body.keep, body.remove);
  productSheet.mirror({ upsert: [r.product.id], remove: r.removed });
  return { ...r, undo: offerUndo('Gộp sản phẩm', () => { const x = db.restoreMerge(snap); productSheet.mirror({ upsert: x.restored }); return x; }) };
});
route('POST', '/api/products/usage', ({ body }) => db.productUsage(body.ids));
route('POST', '/api/products/delete', ({ body }) => {
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number);
  db.deleteProducts(ids);
  productSheet.mirror({ remove: ids });
  return { ok: true };
});
route('POST', '/api/products/:id/stock', ({ params, body }) => db.adjustStock(params.id, body));
route('GET', '/api/products/:id/moves', ({ params }) => db.stockMoves(params.id));
route('POST', '/api/products/import', ({ body }) => { const r = db.importProducts(body); productSheet.mirror({ upsert: db.listProducts().map((p) => p.id) }); return r; });

// Google Sheet sản phẩm: chủ cửa hàng nhập / sửa sản phẩm trên Sheet rồi bấm "Cập nhật từ Sheet".
route('GET', '/api/product-sheet', () => productSheet.info());
route('PUT', '/api/product-sheet', async ({ body }) => productSheet.connect(body.url));
route('POST', '/api/product-sheet/push', async () => productSheet.push());
route('POST', '/api/product-sheet/pull', async () => productSheet.pull());
route('POST', '/api/product-sheet/removed', async ({ body }) => productSheet.resolveRemoved(body));

route('GET', '/api/columns', () => db.getColumns());
route('POST', '/api/columns', ({ body }) => { const col = db.addColumn(body.label, body.type, body.role); return db.getColumns().find((c) => c.col === col); });
route('PUT', '/api/columns/order', ({ body }) => { db.reorderColumns(Array.isArray(body.order) ? body.order : []); return db.getColumns(); });
route('PUT', '/api/columns/:col', ({ params, body }) => db.updateColumn(params.col, body));
route('DELETE', '/api/columns/:col', ({ params }) => { db.dropColumn(params.col); return { ok: true }; });

route('GET', '/api/orders', ({ query }) => ({ orders: db.listOrders(query), counts: db.orderCounts() }));
route('POST', '/api/orders', ({ body, user }) => db.createOrder(body, { lockPrice: !isOwner(user) }));
route('POST', '/api/orders/status', ({ body, user }) => {
  if (!isOwner(user) && body.status === 'unpaid') forbid('Nhân viên không được chuyển đơn về “chưa thanh toán”');
  const before = db.bulkStatus(Array.isArray(body.ids) ? body.ids : [], body.status);
  return { ok: true, changed: before.length, undo: before.length ? offerUndo('Đổi trạng thái', () => db.restoreStatus(before)) : null };
});
route('GET', '/api/orders/:id', ({ params }) => {
  const o = db.getOrder(params.id);
  if (!o) throw db.httpError(404, 'Không tìm thấy đơn hàng');
  return o;
});
route('PUT', '/api/orders/:id', ({ params, body, user }) => {
  const prev = db.getOrder(params.id);
  if (!isOwner(user) && body.status === 'unpaid' && prev?.status !== 'unpaid') forbid('Nhân viên không được chuyển đơn về “chưa thanh toán”');
  const before = prev && body.status !== undefined && prev.status !== body.status ? [db.paymentSnapshot(prev)] : null;
  const o = db.updateOrder(params.id, body);
  if (before && prev.status !== o.status) o.undo = offerUndo('Đổi trạng thái', () => db.restoreStatus(before));
  return o;
});
// Sửa toàn bộ đơn đã lưu (lưu / in nhầm). Nhân viên: giá theo niêm yết, không chuyển đơn đã thanh toán về chưa thanh toán.
route('PUT', '/api/orders/:id/edit', ({ params, body, user }) => {
  const prev = db.getOrder(params.id);
  if (!isOwner(user) && body.status === 'unpaid' && prev?.status !== 'unpaid') forbid('Nhân viên không được chuyển đơn về “chưa thanh toán”');
  const { order, snap } = db.editOrder(params.id, body, { lockPrice: !isOwner(user) });
  return { ...order, undo: offerUndo('Sửa đơn', () => db.restoreEditedOrder(snap)) };
});
route('DELETE', '/api/orders/:id', ({ params, query }) => {
  const snap = db.deleteOrder(params.id, query.restore !== '0');
  return { ok: true, undo: offerUndo('Hủy đơn', () => db.restoreOrder(snap)) };
});
// Xóa nhiều hóa đơn (chủ cửa hàng). Hoàn tác được trong thời gian hiện nút Hoàn tác.
route('POST', '/api/orders/delete', ({ body }) => {
  const snaps = db.deleteOrders(body.ids, body.restore !== false);
  return { ok: true, deleted: snaps.length, undo: offerUndo(`Xóa ${snaps.length} hóa đơn`, () => db.restoreOrders(snaps)) };
});
route('POST', '/api/orders/:id/payments', ({ params, body }) => {
  const { order, snap } = db.addPayment(params.id, body);
  return { ...order, undo: offerUndo('Thu tiền', () => db.restoreOrderPayments(snap)) };
});
route('DELETE', '/api/orders/:id/payments/:pid', ({ params }) => {
  const { order, snap } = db.deletePayment(params.id, params.pid);
  return { ...order, undo: offerUndo('Xóa lần thu tiền', () => db.restoreOrderPayments(snap)) };
});
route('POST', '/api/orders/:id/printed', ({ params }) => db.markPrinted(params.id));
route('GET', '/api/orders/:id/receipt.txt', ({ params, res }) => {
  const o = db.getOrder(params.id);
  if (!o) throw db.httpError(404, 'Không tìm thấy đơn hàng');
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(printer.buildReceiptText(o, db.getSettings()));
});

route('GET', '/api/customers', () => db.listCustomers());
route('POST', '/api/customers', ({ body }) => db.createCustomer(body));
route('GET', '/api/customers/:id', ({ params }) => db.customerDetail(params.id));
route('PUT', '/api/customers/:id', ({ params, body }) => db.updateCustomer(params.id, body));
route('DELETE', '/api/customers/:id', ({ params }) => {
  const snap = db.deleteCustomer(params.id);
  return { ok: true, undo: offerUndo('Xóa khách hàng', () => db.restoreCustomer(snap)) };
});

route('GET', '/api/receipts', ({ query }) => db.listReceipts(query));
route('GET', '/api/receipts/suppliers', () => db.listSuppliers());
route('POST', '/api/receipts', ({ body }) => db.createReceipt(body));
route('GET', '/api/receipts/:id', ({ params }) => {
  const r = db.getReceipt(params.id);
  if (!r) throw db.httpError(404, 'Không tìm thấy phiếu nhập');
  return r;
});
route('DELETE', '/api/receipts/:id', ({ params }) => {
  const snap = db.deleteReceipt(params.id);
  return { ok: true, undo: offerUndo('Hủy phiếu nhập', () => db.restoreReceipt(snap)) };
});

route('GET', '/api/debts', () => db.debtSummary());
route('GET', '/api/debts/orders', ({ query }) => db.debtOrders(query.customer_id));
route('POST', '/api/debts/collect', ({ body }) => {
  const { allocations, snaps } = db.collectDebt(body);
  return { allocations, undo: offerUndo('Thu nợ', () => db.restoreDebt(snaps)) };
});

route('GET', '/api/stats', ({ query }) => db.stats(query));
route('GET', '/api/reports', ({ query }) => db.report(query));
route('GET', '/api/closing', ({ query }) => db.closing(query.date));

route('GET', '/api/qr', () => db.listQr());
route('POST', '/api/qr', ({ body }) => db.saveQr(null, body));
route('PUT', '/api/qr/:id', ({ params, body }) => db.saveQr(params.id, body));
route('DELETE', '/api/qr/:id', ({ params }) => { db.deleteQr(params.id); return { ok: true }; });

route('GET', '/api/settings', () => db.getSettings());
route('PUT', '/api/settings', ({ body }) => db.saveSettings(body));

route('GET', '/api/backup', ({ res }) => {
  const file = path.join(os.tmpdir(), `hv-store-backup-${process.pid}.db`);
  db.backupTo(file);
  const stamp = db.now().replace(/[: ]/g, '-');
  res.writeHead(200, { 'Content-Type': 'application/vnd.sqlite3', 'Content-Disposition': `attachment; filename="hv-store-${stamp}.db"` });
  fs.createReadStream(file).on('close', () => fs.unlink(file, () => {})).pipe(res);
});

route('GET', '/api/backup/tables', () => db.exportTables());

// Khôi phục hai bước: tải file lên để kiểm tra và xem tóm tắt, rồi xác nhận mới thay dữ liệu.
const RESTORE_TTL = 10 * 60 * 1000;
const uploads = new Map();
function dropUpload(token) {
  const u = uploads.get(token);
  if (!u) return;
  clearTimeout(u.timer);
  uploads.delete(token);
  fs.rm(u.file, { force: true }, () => {});
}
route('POST', '/api/restore/upload', ({ body, query }) => {
  if (!body.length) throw db.httpError(400, 'Chưa chọn file sao lưu');
  const token = crypto.randomUUID();
  const file = path.join(os.tmpdir(), `hv-store-restore-${token}.db`);
  fs.writeFileSync(file, body);
  let backup;
  try { backup = db.inspectBackup(file); } catch (e) { fs.rmSync(file, { force: true }); throw e; }
  uploads.set(token, { file, timer: setTimeout(() => dropUpload(token), RESTORE_TTL).unref() });
  return { token, name: String(query.name || '').slice(0, 200), size: body.length, backup, current: db.currentSummary() };
}, { raw: true, max: 200 * 1024 * 1024 });
route('DELETE', '/api/restore/:token', ({ params }) => { dropUpload(params.token); return { ok: true }; });
route('POST', '/api/restore/:token', ({ params }) => {
  const u = uploads.get(params.token);
  if (!u) throw db.httpError(410, 'File tải lên đã hết hạn, vui lòng chọn lại');
  const result = db.restoreFrom(u.file);
  dropUpload(params.token);
  clearUndos();
  return result;
});

// Máy in WiFi / LAN: nhận lệnh ESC/POS từ trình duyệt và chuyển tới IP:cổng của máy in.
// Máy chủ chạy trên Render (Internet) thì không với tới mạng nội bộ của cửa hàng: lệnh in đi qua "Cầu nối in".
const HOSTED = Boolean(process.env.RENDER);
function printNetwork(host, port, data) {
  if (agent.status().online) {
    printer.checkTarget(host, port);
    return agent.submit(String(host).trim(), Number(port) || 9100, data);
  }
  if (HOSTED) {
    throw db.httpError(503, 'Ứng dụng đang chạy trên Internet nên cần “Cầu nối in” chạy trên một máy tính ở cửa hàng để in qua WiFi/LAN. Chủ cửa hàng tải ở Cài đặt › Cầu nối in. Hoặc dùng Bluetooth / cáp USB.');
  }
  return printer.sendRaw(host, port, data);
}
route('POST', '/api/printer/raw', ({ body, query }) => {
  if (!body.length) throw db.httpError(400, 'Không có dữ liệu in');
  return printNetwork(query.host, query.port, body);
}, { raw: true, max: 8 * 1024 * 1024 });
route('POST', '/api/printer/ping', ({ body }) => printNetwork(body.host, body.port, null));
route('GET', '/api/printer/agent', () => ({ hosted: HOSTED, ...agent.status() }));
route('GET', '/api/printer/agent/token', () => ({ token: agent.getToken() }));
route('POST', '/api/printer/agent/token', () => ({ token: agent.newToken() }));
route('GET', '/api/printer/agent/download', ({ req, res }) => {
  const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim();
  const server = `${proto}://${req.headers.host}`;
  const config = JSON.stringify({ server, token: agent.getToken(), name: '' }, null, 2);
  const bat = [
    '@echo off', 'chcp 65001 >nul', 'title Cau noi in HV Plastics', 'cd /d "%~dp0"',
    'where node >nul 2>nul || (echo Chua cai Node.js. Tai ban LTS tai https://nodejs.org roi chay lai file nay. & pause & exit /b 1)',
    ':loop', 'node agent.js', 'if %errorlevel%==3 (pause & exit /b 0)', 'echo.', 'echo Cau noi in da dung. Tu khoi dong lai sau 10 giay (dong cua so de thoat)...',
    'timeout /t 10 >nul', 'goto loop', '',
  ].join('\r\n');
  // Chạy ngầm: vòng lặp tự khởi động lại, cửa sổ ẩn (qua .vbs), nhật ký ở agent.log.
  const hiddenCmd = [
    '@echo off', 'cd /d "%~dp0"', ':loop', 'node agent.js --log', 'if %errorlevel%==3 exit /b 0',
    'ping -n 11 127.0.0.1 >nul', 'goto loop', '',
  ].join('\r\n');
  const hiddenVbs = [
    'Set sh = CreateObject("WScript.Shell")',
    'd = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)',
    'sh.CurrentDirectory = d',
    'sh.Run "cmd /c """"" & d & "\\chay-ngam.cmd""""", 0, False', '',
  ].join('\r\n');
  const LNK = "[Environment]::GetFolderPath('Startup') + '\\Cau noi in HV Plastics.lnk'";
  const stopPs = "Get-CimInstance Win32_Process | ? { ($_.Name -eq 'cmd.exe' -and $_.CommandLine -like '*chay-ngam.cmd*') -or ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*agent.js*--log*') } | % { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }";
  const install = [
    '@echo off', 'chcp 65001 >nul', 'title Cai cau noi in tu chay khi bat may', 'cd /d "%~dp0"',
    'where node >nul 2>nul || (echo Chua cai Node.js. Tai ban LTS tai https://nodejs.org roi chay lai file nay. & pause & exit /b 1)',
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = (New-Object -ComObject WScript.Shell).CreateShortcut(${LNK}); $s.TargetPath = 'wscript.exe'; $s.Arguments = '\\"%~dp0chay-ngam.vbs\\"'; $s.WorkingDirectory = '%~dp0'; $s.Description = 'Cau noi in HV Plastics (chay ngam)'; $s.Save()"`,
    'if errorlevel 1 (echo Khong tao duoc loi tat tu chay. & pause & exit /b 1)',
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "${stopPs}"`,
    'start "" wscript.exe "%~dp0chay-ngam.vbs"',
    'echo.', 'echo Da cai xong. Cau noi in dang chay ngam va se tu chay moi khi bat may tinh.',
    'echo Kiem tra: trong ung dung vao Cai dat ^> Cau noi in, thay "Dang chay" la duoc.',
    'echo Khong di chuyen hay xoa thu muc nay. Muon go: chay "Go tu chay.bat".', 'echo.', 'pause', '',
  ].join('\r\n');
  const uninstall = [
    '@echo off', 'chcp 65001 >nul', 'title Go cau noi in tu chay',
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "Remove-Item -LiteralPath (${LNK}) -ErrorAction SilentlyContinue; ${stopPs}"`,
    'echo Da tat cau noi in chay ngam va bo tu chay khi bat may.', 'pause', '',
  ].join('\r\n');
  const guide = [
    'CẦU NỐI IN HV PLASTICS',
    '',
    'Dùng khi ứng dụng chạy trên Internet (Render) và cửa hàng có máy in WiFi / LAN.',
    '',
    '1. Cài Node.js bản LTS trên một máy tính Windows ở cửa hàng: https://nodejs.org',
    '2. Giải nén thư mục này ra ổ đĩa (vd: C:\\CauNoiIn).',
    '3. Bấm đúp "Cai tu chay khi bat may.bat". Cầu nối chạy ngầm ngay (không có cửa sổ)',
    '   và tự chạy lại mỗi khi bật máy tính. Trong ứng dụng: Cài đặt > Cầu nối in hiện "Đang chạy" là xong.',
    '4. Trên điện thoại / máy tính bán hàng: Cài đặt máy in > WiFi / LAN > nhập IP máy in > In thử.',
    '',
    'Sau khi cài, không di chuyển hay xóa thư mục này (lối tắt tự chạy trỏ vào đây).',
    'Nhật ký in: file agent.log trong thư mục này.',
    'Gỡ tự chạy: bấm đúp "Go tu chay.bat".',
    'Muốn xem trực tiếp trong cửa sổ (để dò lỗi): chạy "Go tu chay.bat" trước, rồi "Chay cau noi in.bat".',
    '',
    'Máy tính này phải bật và cùng mạng WiFi/LAN với máy in.',
    'File config.json chứa mã bí mật của cửa hàng: không gửi cho người khác.',
    'Nếu lộ mã: vào Cài đặt > Cầu nối in > "Tạo mã mới", rồi tải lại gói này.',
    '',
  ].join('\r\n');
  const zip = makeZip([
    { name: 'CauNoiIn/agent.js', data: fs.readFileSync(path.join(ROOT, 'print-agent', 'agent.js')) },
    { name: 'CauNoiIn/config.json', data: config },
    { name: 'CauNoiIn/Chay cau noi in.bat', data: bat },
    { name: 'CauNoiIn/Cai tu chay khi bat may.bat', data: install },
    { name: 'CauNoiIn/Go tu chay.bat', data: uninstall },
    { name: 'CauNoiIn/chay-ngam.cmd', data: hiddenCmd },
    { name: 'CauNoiIn/chay-ngam.vbs', data: hiddenVbs },
    { name: 'CauNoiIn/HUONG DAN.txt', data: '\ufeff' + guide },
  ]);
  res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="CauNoiIn-HVPlastics.zip"', 'Cache-Control': 'no-store' });
  res.end(zip);
});

// File .bat tạo lối tắt mở ứng dụng bằng Chrome/Edge với --kiosk-printing:
// bấm In là in thẳng ra máy in mặc định của Windows, không hiện hộp thoại, không cần Cầu nối in.
route('GET', '/api/printer/kiosk/download', ({ req, res }) => {
  const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim() === 'https' ? 'https' : 'http';
  const host = String(req.headers.host || '').replace(/[^A-Za-z0-9.:\-[\]]/g, '');
  const bat = [
    '@echo off', 'setlocal', 'title Tao loi tat in thang - HV Plastics',
    `set "APPURL=${proto}://${host}/"`,
    'set "SCNAME=HV Plastics (in thang)"',
    'set "PROFILE=%LOCALAPPDATA%\\HVPlastics\\in-thang"',
    'set "BROWSER="',
    'for %%P in ("%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" "%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe" "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe") do if not defined BROWSER if exist %%P set "BROWSER=%%~P"',
    'if not defined BROWSER (echo Khong tim thay Chrome hoac Edge tren may nay. & pause & exit /b 1)',
    'powershell -NoProfile -ExecutionPolicy Bypass -Command "$q=[char]34; $s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath(\'Desktop\')+\'\\\'+$env:SCNAME+\'.lnk\'); $s.TargetPath=$env:BROWSER; $s.Arguments=\'--kiosk-printing --user-data-dir=\'+$q+$env:PROFILE+$q+\' --app=\'+$env:APPURL; $s.IconLocation=$env:BROWSER+\',0\'; $s.Description=\'HV Plastics - in thang ra may in mac dinh\'; $s.Save()"',
    'if errorlevel 1 (echo Khong tao duoc loi tat. & pause & exit /b 1)',
    'echo.',
    'echo Da tao loi tat "%SCNAME%" tren man hinh Desktop.',
    'echo - Dat may in hoa don lam MAY IN MAC DINH cua Windows (Settings ^> Printers).',
    'echo - Luon mo ung dung bang loi tat nay: bam In la in thang, khong hien hop thoai.',
    'echo - Lan dau mo can dang nhap lai.',
    'echo.',
    'start "" "%BROWSER%" --kiosk-printing --user-data-dir="%PROFILE%" --app=%APPURL%',
    'pause', '',
  ].join('\r\n');
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="Tao loi tat in thang.bat"', 'Cache-Control': 'no-store' });
  res.end(bat);
});

// API cho Cầu nối in: xác thực bằng mã cầu nối thay cho đăng nhập.
route('GET', '/api/agent/next', ({ req, res, query }) => { agent.checkToken(req); return agent.next(req, res, query.name, query.v); });
route('POST', '/api/agent/done/:id', ({ req, params, body }) => { agent.checkToken(req); return agent.done(params.id, body); });

const NO_SYNC = new Set(['/api/login', '/api/logout', '/api/sync', '/api/products/usage', '/api/restore/upload', '/api/printer/raw', '/api/printer/ping']);

// ---------- máy chủ ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);
  try {
    // Kiểm tra sống: Render (healthCheckPath) và UptimeRobot gọi mỗi 5 phút để dịch vụ gói Free không ngủ.
    if (pathname === '/healthz' || pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      return res.end(req.method === 'HEAD' ? undefined : 'ok');
    }
    // Cài app iPhone: không cần đăng nhập (trình cài đặt của iPhone không gửi cookie).
    if (await ios.handle(req, res, pathname)) return;
    const user = auth.currentUser(req);
    if (pathname === '/login' || pathname === '/login.html') {
      if (user) return redirect(res, '/');
      return serveFile(res, path.join(PUBLIC_DIR, 'login.html'));
    }
    if (!user && !auth.isPublic(pathname) && !pathname.startsWith('/api/agent/')) {
      if (pathname.startsWith('/api/')) return send(res, 401, { error: 'Vui lòng đăng nhập', login: true });
      return redirect(res, '/login');
    }
    if (pathname.startsWith('/api/')) {
      const r = routes.find((x) => x.method === req.method && x.re.test(pathname));
      if (!r) return send(res, 404, { error: 'API không tồn tại' });
      const m = pathname.match(r.re);
      const params = Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]]));
      if (!r.staff && !isOwner(user)) return send(res, 403, { error: 'Tài khoản nhân viên không có quyền thực hiện thao tác này' });
      const body = r.raw ? await readRaw(req, r.max) : req.method === 'POST' || req.method === 'PUT' ? await readBody(req) : {};
      const result = await r.handler({ req, res, user, params, body, query: Object.fromEntries(url.searchParams) });
      if (!res.headersSent) send(res, 200, result ?? { ok: true });
      if (req.method !== 'GET' && !NO_SYNC.has(pathname) && !pathname.startsWith('/api/agent/') && !pathname.startsWith('/api/printer/')) sheets.schedule();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' });
    if (STATIC[pathname]) return serveFile(res, STATIC[pathname]);
    const file = path.normalize(path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
    serveFile(res, file);
  } catch (e) {
    const status = e.status || (/constraint|SQLITE/i.test(e.message) ? 400 : 500);
    if (status === 500) console.error(e);
    if (!res.headersSent) send(res, status, { error: e.message || 'Lỗi máy chủ' });
    else res.end();
  }
});

function start() {
  return new Promise((resolve) => server.listen(PORT, HOST, () => {
    console.log(`HV Plastics Store đang chạy:`);
    console.log(`  Máy này:   http://localhost:${PORT}`);
    if (HOST === '0.0.0.0') {
      for (const list of Object.values(os.networkInterfaces())) {
        for (const n of list || []) if (n.family === 'IPv4' && !n.internal) console.log(`  Mạng LAN:  http://${n.address}:${PORT}`);
      }
    }
    console.log(`  Dữ liệu:   ${db.DB_PATH}`);
    const sync = sheets.status();
    console.log(`  Lưu trữ:   ${sync.enabled ? 'Google Sheet ' + sync.sheetUrl : 'chỉ trên máy này (chưa cấu hình Google Sheet)'}`);
    console.log(`  Đăng nhập: ${auth.ENABLED ? 'bật (tài khoản ' + auth.USER + ')' : 'TẮT — đặt APP_PASSWORD để bật'}`);
    resolve(server);
  }));
}

module.exports = { start, server };
