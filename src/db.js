'use strict';
// Tầng dữ liệu SQLite. Bảng `products` có cột động: mỗi cột trong file Excel
// được tạo thành một cột thật trong SQLite, metadata (nhãn, kiểu, vai trò) lưu ở `product_columns`.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const { DATA_DIR, DB_PATH } = require('./paths');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');

// Vai trò nghiệp vụ mà một cột có thể đảm nhận. Mỗi vai trò gán cho tối đa một cột.
const ROLES = ['sku', 'name', 'category', 'unit', 'price', 'stock'];
const METHODS = ['cash', 'transfer', 'debt'];
const STATUSES = ['paid', 'unpaid'];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT,
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS product_columns (
  col TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'TEXT',
  role TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER,
  delta REAL NOT NULL,
  balance REAL,
  reason TEXT,
  order_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL,
  customer_name TEXT,
  customer_phone TEXT,
  customer_address TEXT,
  note TEXT,
  method TEXT NOT NULL CHECK (method IN ('cash','transfer','debt')),
  status TEXT NOT NULL CHECK (status IN ('paid','unpaid')),
  qr_id INTEGER,
  total REAL NOT NULL DEFAULT 0,
  paid_at TEXT,
  print_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_method_status ON orders(method, status);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER,
  name TEXT NOT NULL,
  unit TEXT,
  qty REAL NOT NULL,
  price REAL NOT NULL,
  amount REAL NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE TABLE IF NOT EXISTS bank_qr (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  bank TEXT,
  account_no TEXT,
  account_name TEXT,
  image TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS stock_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL,
  supplier TEXT,
  note TEXT,
  total REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_receipts_created ON stock_receipts(created_at);
CREATE TABLE IF NOT EXISTS stock_receipt_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_id INTEGER NOT NULL REFERENCES stock_receipts(id) ON DELETE CASCADE,
  product_id INTEGER,
  name TEXT NOT NULL,
  unit TEXT,
  qty REAL NOT NULL,
  cost REAL,
  amount REAL NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_receipt_items_receipt ON stock_receipt_items(receipt_id);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  note TEXT,
  created_at TEXT,
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT,
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('owner','staff')),
  pass_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  session_v INTEGER NOT NULL DEFAULT 1,
  created_at TEXT,
  updated_at TEXT
);
`;
db.exec(SCHEMA);

const DEFAULT_SETTINGS = {
  store_name: 'HV PLASTICS',
  store_address: '',
  store_phone: '',
  invoice_title: 'HÓA ĐƠN BÁN HÀNG',
  invoice_footer: 'Cảm ơn quý khách!',
  paper: '80mm',
  paper_width: '80', // khổ tùy chỉnh: bề rộng cuộn giấy (mm)
  print_width: '72', // khổ tùy chỉnh: bề rộng vùng in (mm)
  inv_font: 'M', // cỡ chữ bill: S / M / L
  inv_layout: 'table', // danh sách sản phẩm: table (bảng 4 cột) / lines (tên một dòng, SL × giá dòng dưới)
  inv_feed: '4', // số dòng đẩy giấy trước khi cắt
  inv_show_address: '1',
  inv_show_phone: '1',
  inv_show_customer: '1',
  inv_show_unit: '1',
  inv_show_qty: '1',
  inv_show_words: '1',
  inv_show_status: '1',
  inv_show_qr: '1',
  print_driver: 'browser',
  printer_address: '',
  low_stock: '5',
  track_stock: '0', // mặc định không tính tồn kho (cửa hàng quản lý tồn ở nơi khác)
  product_sheet_url: '', // Google Sheet để nhập / sửa danh sách sản phẩm (Sản phẩm › Google Sheet)
  product_sheet_ids: '', // ID các sản phẩm đang có trên Sheet (lần đồng bộ gần nhất): vắng trên Sheet = đã bị xóa dòng
  dup_ok: '[]', // nhóm sản phẩm trùng tên đã xác nhận "khác nhau": ["tên|id1,id2", …]
};

// ---------- tiện ích ----------
function now() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function stripAccents(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function normLabel(s) {
  return stripAccents(s).toLowerCase().replace(/\s+/g, ' ').trim();
}

function qid(name) {
  if (!/^c_[a-z0-9_]+$/.test(name)) throw httpError(400, `Tên cột không hợp lệ: ${name}`);
  return `"${name}"`;
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// Chuyển "15.000", "15,000đ", "1.234,5" ... thành số. Trả về NaN nếu không phải số.
function parseNumber(v) {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined) return NaN;
  let s = String(v).trim().replace(/\s|₫|vnđ|vnd|đ/gi, '');
  if (s === '') return NaN;
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(s)) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

function coerce(value, type) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  if (type === 'REAL') {
    const n = parseNumber(value);
    return Number.isNaN(n) ? String(value) : n;
  }
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return typeof value === 'number' ? String(value) : String(value).trim();
}

function transaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// ---------- cột sản phẩm ----------
function getColumns() {
  return db.prepare('SELECT col, label, type, role, position, visible FROM product_columns ORDER BY position, col').all();
}

/** Có theo dõi tồn kho không (Cài đặt › Theo dõi tồn kho). Tắt: bán / hủy đơn / nhập hàng không đổi tồn, không ghi lịch sử kho. */
function trackStock() {
  return db.prepare("SELECT value FROM settings WHERE key = 'track_stock'").get()?.value === '1';
}

function roleColumn(role) {
  if (role === 'stock' && !trackStock()) return null;
  const row = db.prepare('SELECT col, type FROM product_columns WHERE role = ?').get(role);
  return row || null;
}

function makeColName(label) {
  const base = 'c_' + (normLabel(label).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'cot');
  const existing = new Set(db.prepare('PRAGMA table_info(products)').all().map((r) => r.name));
  let name = base;
  let i = 2;
  while (existing.has(name)) name = `${base}_${i++}`;
  return name;
}

function addColumn(label, type = 'TEXT', role = null) {
  label = String(label ?? '').trim();
  if (!label) throw httpError(400, 'Tên cột không được để trống');
  type = type === 'REAL' ? 'REAL' : 'TEXT';
  if (role && !ROLES.includes(role)) role = null;
  const col = makeColName(label);
  const pos = (db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM product_columns').get().p);
  db.exec(`ALTER TABLE products ADD COLUMN ${qid(col)} ${type}`);
  db.prepare('INSERT INTO product_columns (col, label, type, role, position) VALUES (?, ?, ?, NULL, ?)').run(col, label, type, pos);
  if (role) setRole(col, role);
  return col;
}

function setRole(col, role) {
  if (role) {
    if (!ROLES.includes(role)) throw httpError(400, 'Vai trò không hợp lệ');
    db.prepare('UPDATE product_columns SET role = NULL WHERE role = ?').run(role);
  }
  db.prepare('UPDATE product_columns SET role = ? WHERE col = ?').run(role || null, col);
  // Giá và tồn kho phải là cột số để tính toán.
  if (role === 'price' || role === 'stock') db.prepare("UPDATE product_columns SET type = 'REAL' WHERE col = ?").run(col);
}

function updateColumn(col, patch) {
  const cur = db.prepare('SELECT * FROM product_columns WHERE col = ?').get(col);
  if (!cur) throw httpError(404, 'Không tìm thấy cột');
  return transaction(() => {
    if (patch.label !== undefined) {
      const label = String(patch.label).trim();
      if (!label) throw httpError(400, 'Tên cột không được để trống');
      db.prepare('UPDATE product_columns SET label = ? WHERE col = ?').run(label, col);
    }
    if (patch.type !== undefined) db.prepare('UPDATE product_columns SET type = ? WHERE col = ?').run(patch.type === 'REAL' ? 'REAL' : 'TEXT', col);
    if (patch.visible !== undefined) db.prepare('UPDATE product_columns SET visible = ? WHERE col = ?').run(patch.visible ? 1 : 0, col);
    if (patch.position !== undefined) db.prepare('UPDATE product_columns SET position = ? WHERE col = ?').run(Number(patch.position) || 0, col);
    if (patch.role !== undefined) setRole(col, patch.role);
    return db.prepare('SELECT * FROM product_columns WHERE col = ?').get(col);
  });
}

function reorderColumns(order) {
  transaction(() => {
    const stmt = db.prepare('UPDATE product_columns SET position = ? WHERE col = ?');
    order.forEach((col, i) => stmt.run(i, String(col)));
  });
}

function dropColumn(col) {
  const cur = db.prepare('SELECT * FROM product_columns WHERE col = ?').get(col);
  if (!cur) throw httpError(404, 'Không tìm thấy cột');
  transaction(() => {
    db.exec(`ALTER TABLE products DROP COLUMN ${qid(col)}`);
    db.prepare('DELETE FROM product_columns WHERE col = ?').run(col);
  });
}

function seedDefaultColumns() {
  if (db.prepare('SELECT COUNT(*) AS n FROM product_columns').get().n > 0) return;
  transaction(() => {
    addColumn('Mã SP', 'TEXT', 'sku');
    addColumn('Tên sản phẩm', 'TEXT', 'name');
    addColumn('ĐVT', 'TEXT', 'unit');
    addColumn('Giá bán', 'REAL', 'price');
    addColumn('Tồn kho', 'REAL', 'stock');
  });
}

// ---------- sản phẩm ----------
function listProducts() {
  return db.prepare('SELECT * FROM products ORDER BY id').all();
}

function getProduct(id) {
  return db.prepare('SELECT * FROM products WHERE id = ?').get(Number(id)) || null;
}

function cleanValues(values) {
  const cols = getColumns();
  const out = {};
  for (const c of cols) {
    if (Object.prototype.hasOwnProperty.call(values || {}, c.col)) out[c.col] = coerce(values[c.col], c.type);
  }
  return out;
}

function insertProduct(values) {
  const keys = Object.keys(values);
  const t = now();
  const sql = `INSERT INTO products (created_at, updated_at${keys.map((k) => ', ' + qid(k)).join('')}) VALUES (?, ?${keys.map(() => ', ?').join('')})`;
  return Number(db.prepare(sql).run(t, t, ...keys.map((k) => values[k])).lastInsertRowid);
}

function patchProduct(id, values) {
  const keys = Object.keys(values);
  if (!keys.length) return;
  const sql = `UPDATE products SET updated_at = ?${keys.map((k) => `, ${qid(k)} = ?`).join('')} WHERE id = ?`;
  db.prepare(sql).run(now(), ...keys.map((k) => values[k]), Number(id));
}

function createProduct(values) {
  const clean = cleanValues(values);
  const name = roleColumn('name');
  if (name && !clean[name.col]) throw httpError(400, 'Vui lòng nhập tên sản phẩm');
  return transaction(() => {
    const id = insertProduct(clean);
    const stock = roleColumn('stock');
    if (stock && typeof clean[stock.col] === 'number' && clean[stock.col] !== 0) {
      logMove(id, clean[stock.col], clean[stock.col], 'Tồn đầu kỳ', null);
    }
    return getProduct(id);
  });
}

function updateProduct(id, values) {
  const cur = getProduct(id);
  if (!cur) throw httpError(404, 'Không tìm thấy sản phẩm');
  const clean = cleanValues(values);
  return transaction(() => {
    const stock = roleColumn('stock');
    if (stock && stock.col in clean) {
      const before = Number(cur[stock.col]) || 0;
      const after = Number(clean[stock.col]) || 0;
      if (after !== before) logMove(cur.id, after - before, after, 'Sửa trực tiếp', null);
    }
    patchProduct(id, clean);
    return getProduct(id);
  });
}

/**
 * Gộp sản phẩm trùng: giữ sản phẩm keep, xóa các sản phẩm remove. Đơn hàng, phiếu nhập, lịch sử kho
 * của sản phẩm bị xóa chuyển sang sản phẩm giữ lại; tồn kho (nếu tính tồn) cộng dồn vào sản phẩm giữ lại.
 */
function mergeProducts(keep, remove) {
  keep = Number(keep);
  const ids = [...new Set((Array.isArray(remove) ? remove : []).map(Number))].filter((id) => id > 0 && id !== keep);
  if (!getProduct(keep)) throw httpError(404, 'Không tìm thấy sản phẩm giữ lại');
  if (!ids.length) throw httpError(400, 'Chưa chọn sản phẩm để bỏ');
  for (const id of ids) if (!getProduct(id)) throw httpError(404, `Không tìm thấy sản phẩm #${id}`);
  return transaction(() => {
    const json = JSON.stringify(ids);
    // Bản chụp để hoàn tác: sản phẩm bị bỏ, sản phẩm giữ lại, các dòng tham chiếu được chuyển sang.
    const snap = {
      keep: db.prepare('SELECT * FROM products WHERE id = ?').get(keep),
      products: db.prepare('SELECT * FROM products WHERE id IN (SELECT value FROM json_each(?))').all(json),
      refs: {},
      moveId: null,
    };
    for (const t of REF_TABLES) snap.refs[t] = db.prepare(`SELECT id, product_id FROM ${t} WHERE product_id IN (SELECT value FROM json_each(?))`).all(json);
    const stock = roleColumn('stock');
    if (stock) {
      const add = ids.reduce((s, id) => s + (Number(getProduct(id)[stock.col]) || 0), 0);
      if (add) {
        const balance = (Number(getProduct(keep)[stock.col]) || 0) + add;
        db.prepare(`UPDATE products SET ${qid(stock.col)} = ? WHERE id = ?`).run(balance, keep);
        logMove(keep, add, balance, 'Gộp sản phẩm trùng', null);
        snap.moveId = db.prepare('SELECT MAX(id) AS id FROM stock_moves').get().id;
      }
    }
    for (const t of REF_TABLES) {
      db.prepare(`UPDATE ${t} SET product_id = ? WHERE product_id IN (SELECT value FROM json_each(?))`).run(keep, json);
    }
    const del = db.prepare('DELETE FROM products WHERE id = ?');
    for (const id of ids) del.run(id);
    return { product: getProduct(keep), removed: ids, snap };
  });
}
const REF_TABLES = ['order_items', 'stock_receipt_items', 'stock_moves'];

/** Hoàn tác gộp sản phẩm: dựng lại các sản phẩm đã bỏ (đúng ID), trả đơn hàng / kho về đúng sản phẩm cũ. */
function restoreMerge(snap) {
  return transaction(() => {
    for (const p of snap.products) {
      if (getProduct(p.id)) throw httpError(409, `Sản phẩm #${p.id} đã có lại, không hoàn tác được`);
    }
    for (const p of snap.products) insertRow('products', p);
    for (const [t, rows] of Object.entries(snap.refs)) {
      const st = db.prepare(`UPDATE ${t} SET product_id = ? WHERE id = ?`);
      for (const r of rows) st.run(r.product_id, r.id);
    }
    if (snap.moveId) db.prepare('DELETE FROM stock_moves WHERE id = ?').run(snap.moveId);
    const stock = roleColumn('stock');
    if (stock && snap.keep && getProduct(snap.keep.id)) {
      db.prepare(`UPDATE products SET ${qid(stock.col)} = ? WHERE id = ?`).run(snap.keep[stock.col], snap.keep.id);
    }
    return { restored: snap.products.map((p) => p.id) };
  });
}

function deleteProducts(ids) {
  transaction(() => {
    const stmt = db.prepare('DELETE FROM products WHERE id = ?');
    for (const id of ids) stmt.run(Number(id));
  });
}

/** Thống kê bán của các sản phẩm (dùng khi xác nhận xóa): số đơn, số lượng, doanh thu, lần bán gần nhất. */
function productUsage(ids) {
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isFinite).slice(0, 5000);
  if (!list.length) return { products: {}, unpaid_orders: 0 };
  const json = JSON.stringify(list);
  const rows = db.prepare(`SELECT i.product_id AS id, COUNT(DISTINCT i.order_id) AS orders, SUM(i.qty) AS qty,
      SUM(i.amount) AS amount, MAX(o.created_at) AS last_sold
    FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE i.product_id IN (SELECT value FROM json_each(?)) GROUP BY i.product_id`).all(json);
  // Đếm đơn chưa thanh toán không trùng (một đơn có thể chứa nhiều sản phẩm đang xét).
  const unpaid = db.prepare(`SELECT COUNT(DISTINCT o.id) AS n FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE o.status = 'unpaid' AND i.product_id IN (SELECT value FROM json_each(?))`).get(json).n;
  return { products: Object.fromEntries(rows.map((r) => [r.id, r])), unpaid_orders: unpaid };
}

function logMove(productId, delta, balance, reason, orderId) {
  db.prepare('INSERT INTO stock_moves (product_id, delta, balance, reason, order_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(productId, delta, balance, reason || null, orderId || null, now());
}

function changeStock(productId, delta, reason, orderId) {
  const stock = roleColumn('stock');
  if (!stock) return null;
  const p = getProduct(productId);
  if (!p) return null;
  const balance = (Number(p[stock.col]) || 0) + delta;
  db.prepare(`UPDATE products SET ${qid(stock.col)} = ?, updated_at = ? WHERE id = ?`).run(balance, now(), p.id);
  logMove(p.id, delta, balance, reason, orderId);
  return balance;
}

function adjustStock(id, { mode, amount, reason }) {
  const stock = roleColumn('stock');
  if (!stock) throw httpError(400, 'Chưa có cột nào được gán vai trò "Tồn kho". Vào Quản lý cột để gán.');
  const p = getProduct(id);
  if (!p) throw httpError(404, 'Không tìm thấy sản phẩm');
  const n = parseNumber(amount);
  if (Number.isNaN(n)) throw httpError(400, 'Số lượng không hợp lệ');
  const cur = Number(p[stock.col]) || 0;
  let delta;
  if (mode === 'in') delta = Math.abs(n);
  else if (mode === 'out') delta = -Math.abs(n);
  else if (mode === 'set') delta = n - cur;
  else throw httpError(400, 'Kiểu điều chỉnh không hợp lệ');
  const label = { in: 'Nhập kho', out: 'Xuất kho', set: 'Kiểm kê' }[mode];
  return transaction(() => {
    if (delta !== 0) changeStock(p.id, delta, reason ? `${label}: ${reason}` : label, null);
    return getProduct(id);
  });
}

function stockMoves(id) {
  return db.prepare(`SELECT m.*, o.code AS order_code FROM stock_moves m LEFT JOIN orders o ON o.id = m.order_id
    WHERE m.product_id = ? ORDER BY m.id DESC LIMIT 100`).all(Number(id));
}

/**
 * Nhập sản phẩm từ dữ liệu Excel đã được trình duyệt đọc ra.
 * columns: [{ header, type: 'TEXT'|'REAL', role, include }], rows: mảng các mảng giá trị theo thứ tự columns.
 * mode: 'merge' (cập nhật theo Mã/Tên, thêm mới nếu chưa có) | 'append' (thêm tất cả) | 'replace' (xóa hết, dựng lại cột theo Excel).
 */
function importProducts({ mode, columns, rows }) {
  if (!Array.isArray(columns) || !Array.isArray(rows)) throw httpError(400, 'Dữ liệu import không hợp lệ');
  if (!['merge', 'append', 'replace'].includes(mode)) mode = 'merge';
  // Kho chưa có sản phẩm nào: dựng cột đúng theo file Excel thay vì giữ các cột mặc định rỗng.
  const rebuild = mode === 'replace' || db.prepare('SELECT COUNT(*) AS n FROM products').get().n === 0;
  const used = columns.map((c, i) => ({ ...c, index: i })).filter((c) => c.include !== false && String(c.header ?? '').trim());
  if (!used.length) throw httpError(400, 'Không có cột nào được chọn để nhập');

  const roleSeen = new Set();
  for (const c of used) {
    if (c.role && !ROLES.includes(c.role)) c.role = null;
    if (c.role && roleSeen.has(c.role)) throw httpError(400, `Vai trò "${c.role}" được gán cho nhiều cột`);
    if (c.role) roleSeen.add(c.role);
  }

  return transaction(() => {
    const stats = { inserted: 0, updated: 0, skipped: 0, columnsAdded: [] };

    if (rebuild) {
      db.exec('DROP TABLE products');
      db.exec('CREATE TABLE products (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, updated_at TEXT)');
      db.exec('DELETE FROM product_columns');
      db.exec('UPDATE order_items SET product_id = NULL');
      db.exec('DELETE FROM stock_moves');
    }

    // Ghép cột Excel với cột có sẵn theo nhãn (không dấu, không phân biệt hoa thường); chưa có thì tạo mới.
    const byLabel = new Map(getColumns().map((c) => [normLabel(c.label), c]));
    for (const c of used) {
      const header = String(c.header).trim();
      const existing = byLabel.get(normLabel(header));
      const type = c.role === 'price' || c.role === 'stock' ? 'REAL' : c.type === 'REAL' ? 'REAL' : 'TEXT';
      if (existing) {
        c.col = existing.col;
        c.colType = existing.type;
        if (c.role && existing.role !== c.role) setRole(existing.col, c.role);
        if (c.role) c.colType = db.prepare('SELECT type FROM product_columns WHERE col = ?').get(existing.col).type;
      } else {
        c.col = addColumn(header, type, c.role || null);
        c.colType = type;
        byLabel.set(normLabel(header), { col: c.col, label: header, type });
        stats.columnsAdded.push(header);
      }
    }

    // Khóa để cập nhật: ưu tiên Mã SP, sau đó Tên SP.
    const keyRole = ['sku', 'name'].map(roleColumn).find((r) => r && used.some((c) => c.col === r.col)) || null;
    const keyUsed = !!keyRole;
    const index = new Map();
    if (mode === 'merge' && keyUsed) {
      for (const p of db.prepare(`SELECT id, ${qid(keyRole.col)} AS k FROM products`).all()) {
        if (p.k !== null && p.k !== undefined) index.set(normLabel(p.k), p.id);
      }
    }
    const stockCol = roleColumn('stock');

    for (const row of rows) {
      if (!Array.isArray(row)) { stats.skipped++; continue; }
      const values = {};
      let hasValue = false;
      for (const c of used) {
        const v = coerce(row[c.index], c.colType);
        if (v !== null) hasValue = true;
        values[c.col] = v;
      }
      if (!hasValue) { stats.skipped++; continue; }

      const key = keyUsed ? values[keyRole.col] : null;
      const existingId = mode === 'merge' && key !== null && key !== undefined ? index.get(normLabel(key)) : undefined;
      if (existingId) {
        // Chỉ ghi đè các ô có giá trị, ô trống trong Excel giữ nguyên dữ liệu cũ.
        const patch = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null));
        if (stockCol && stockCol.col in patch) {
          const before = Number(getProduct(existingId)[stockCol.col]) || 0;
          const after = Number(patch[stockCol.col]) || 0;
          if (before !== after) logMove(existingId, after - before, after, 'Import Excel', null);
        }
        patchProduct(existingId, patch);
        stats.updated++;
      } else {
        const id = insertProduct(values);
        if (stockCol && typeof values[stockCol.col] === 'number' && values[stockCol.col] !== 0) {
          logMove(id, values[stockCol.col], values[stockCol.col], 'Import Excel', null);
        }
        if (key !== null && key !== undefined) index.set(normLabel(key), id);
        stats.inserted++;
      }
    }
    return stats;
  });
}

// ---------- Google Sheet sản phẩm ----------
// Cột đầu "ID" là mã nội bộ của sản phẩm: dòng có ID sửa đúng sản phẩm đó, dòng để trống ID là sản phẩm mới.
// Cột tồn kho không đưa lên Sheet: tồn thay đổi theo từng đơn bán, Sheet cũ ghi đè sẽ làm sai tồn.
const SHEET_ID_HEADER = 'ID';

function sheetColumns() {
  return getColumns().filter((c) => c.role !== 'stock');
}

/** Bảng giá trị để ghi lên Sheet: dòng tiêu đề + mỗi sản phẩm một dòng. */
function productSheetValues() {
  const cols = sheetColumns();
  const rows = listProducts().map((p) => [p.id, ...cols.map((c) => (p[c.col] === null || p[c.col] === undefined ? '' : p[c.col]))]);
  return { header: [SHEET_ID_HEADER, ...cols.map((c) => c.label)], rows, roles: cols.map((c) => c.role) };
}

/** Khóa nhận dạng sản phẩm: Tên + ĐVT, không phân biệt dấu, hoa thường, khoảng trắng. */
function productKey(name, unit) {
  const n = normLabel(name ?? '').replace(/\s+/g, '');
  return n ? `${n}|${normLabel(unit ?? '').replace(/\s+/g, '')}` : '';
}

/** Đổi ID sản phẩm (và mọi dòng tham chiếu). moves: [[cũ, mới]]; các ID mới phải đang trống sau khi dời. */
function renumberProducts(moves) {
  if (!moves.length) return;
  const upd = db.prepare('UPDATE products SET id = ? WHERE id = ?');
  const refs = REF_TABLES.map((t) => db.prepare(`UPDATE ${t} SET product_id = ? WHERE product_id = ?`));
  const step = (from, to) => { upd.run(to, from); for (const r of refs) r.run(to, from); };
  // Hai bước qua ID âm tạm để không đụng nhau khi đổi chéo (5 → 7, 7 → 5).
  for (const [from] of moves) step(from, -from);
  for (const [from, to] of moves) step(-from, to);
}

/**
 * Liên kết lại dòng hóa đơn / phiếu nhập với sản phẩm theo Tên + ĐVT đã lưu trên chính dòng đó,
 * khi sản phẩm đang liên kết không còn đúng tên + ĐVT mà có sản phẩm khác khớp hẳn. Trả về số dòng đã sửa.
 */
function relinkItems() {
  const nameCol = roleColumn('name');
  const unitCol = roleColumn('unit');
  if (!nameCol) return 0;
  const keyOf = new Map();
  const byKey = new Map();
  for (const p of db.prepare(`SELECT id, ${qid(nameCol.col)} AS n${unitCol ? `, ${qid(unitCol.col)} AS u` : ''} FROM products ORDER BY id`).all()) {
    const k = productKey(p.n, p.u);
    keyOf.set(p.id, k);
    if (k && !byKey.has(k)) byKey.set(k, p.id);
  }
  let n = 0;
  for (const t of ['order_items', 'stock_receipt_items']) {
    const st = db.prepare(`UPDATE ${t} SET product_id = ? WHERE id = ?`);
    for (const it of db.prepare(`SELECT id, product_id, name, unit FROM ${t} WHERE product_id IS NOT NULL`).all()) {
      const k = productKey(it.name, it.unit);
      if (!k || keyOf.get(it.product_id) === k) continue;
      const to = byKey.get(k);
      if (to && to !== it.product_id) { st.run(to, it.id); n++; }
    }
  }
  return n;
}

/**
 * Nhập từ Sheet: values là các dòng đọc được (dòng đầu là tiêu đề).
 * Sản phẩm được nhận ra theo Tên + ĐVT (cột ID chỉ là số thứ tự người dùng tự đánh, đánh lại tùy ý):
 *  1. ID trên dòng là sản phẩm có cùng Tên + ĐVT → đúng sản phẩm đó.
 *  2. Không thì sản phẩm có cùng Tên + ĐVT (ID trên Sheet đã được đánh lại).
 *  3. Không thì sản phẩm mang ID đó, nếu tên + ĐVT cũ của nó không còn dòng nào (dòng đã sửa tên / ĐVT).
 *  4. Không thì theo Mã SP; còn lại là sản phẩm mới.
 * Sau đó ID trong app đổi theo số trên Sheet (đơn hàng, phiếu nhập đi theo). Dòng thứ hai trở đi cùng Tên + ĐVT:
 * giống hệt dòng đầu thì xóa khỏi Sheet (dupLines), khác thì bỏ qua và báo lại. Không xóa sản phẩm vắng mặt trên Sheet.
 */
function syncProductsFromSheet(values) {
  if (!Array.isArray(values) || !values.length) throw httpError(400, 'Sheet sản phẩm đang trống: chưa có dòng tiêu đề');
  const header = values[0].map((h) => String(h ?? '').trim());
  const idIdx = header.findIndex((h) => ['id', 'ma he thong'].includes(normLabel(h)));
  const byLabel = new Map(sheetColumns().map((c) => [normLabel(c.label), c]));
  const mapped = [];
  const ignored = [];
  header.forEach((h, i) => {
    if (i === idIdx || !h) return;
    const c = byLabel.get(normLabel(h));
    if (c) mapped.push({ ...c, index: i }); else ignored.push(h);
  });
  if (!mapped.length) throw httpError(400, 'Dòng tiêu đề trên Sheet không khớp cột sản phẩm nào (Tên sản phẩm, ĐVT, Giá bán…)');
  const nameCol = mapped.find((c) => c.role === 'name');
  const unitCol = mapped.find((c) => c.role === 'unit');
  const skuCol = mapped.find((c) => c.role === 'sku');
  const pName = roleColumn('name');
  const pUnit = roleColumn('unit');
  const same = (a, b) => {
    if ((a === null || a === undefined || a === '') && (b === null || b === undefined || b === '')) return true;
    if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
    return String(a).trim() === String(b).trim();
  };
  const keyOfVals = (vals) => (nameCol ? productKey(vals[nameCol.col], unitCol ? vals[unitCol.col] : '') : '');
  const keyOfProduct = (p) => (p && pName ? productKey(p[pName.col], pUnit ? p[pUnit.col] : '') : '');

  return transaction(() => {
    const stats = { inserted: 0, updated: 0, unchanged: 0, skipped: 0, missing: 0, renumbered: 0, relinked: 0, ignored, problems: [], newIds: [], dupLines: [], moved: [], idColumn: idIdx, seen: [] };
    const seen = new Set(); // sản phẩm còn dòng trên Sheet (kể cả dòng đang lỗi): không coi là đã xóa
    const products = new Map(db.prepare('SELECT * FROM products').all().map((p) => [p.id, p]));
    const byKey = new Map();
    for (const p of [...products.values()].sort((a, b) => a.id - b.id)) {
      const k = keyOfProduct(p);
      if (!k) continue;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(p.id);
    }

    // 1. Đọc các dòng hợp lệ.
    const rows = [];
    const firstOfKey = new Map();
    values.slice(1).forEach((row, r) => {
      const line = r + 2; // số dòng trên Sheet
      if (!Array.isArray(row)) return;
      const vals = {};
      let any = false;
      for (const c of mapped) {
        const v = coerce(row[c.index], c.type);
        vals[c.col] = v;
        if (v !== null) any = true;
      }
      const rawText = idIdx >= 0 ? String(row[idIdx] ?? '').trim() : '';
      const rawId = /^\d+$/.test(rawText) && Number(rawText) > 0 ? Number(rawText) : null;
      if (!any) return; // dòng trống
      const errRow = () => { if (rawId && products.has(rawId)) seen.add(rawId); stats.skipped++; };
      if (nameCol && vals[nameCol.col] === null) { errRow(); stats.problems.push(`Dòng ${line}: thiếu tên sản phẩm`); return; }
      const bad = mapped.find((c) => c.type === 'REAL' && typeof vals[c.col] === 'string');
      if (bad) { errRow(); stats.problems.push(`Dòng ${line}: "${bad.label}" = "${vals[bad.col]}" không phải số (chỉ nhập số, vd 46000), bỏ qua dòng này`); return; }
      const key = keyOfVals(vals);
      const first = key ? firstOfKey.get(key) : null;
      if (first) {
        // Cùng Tên + ĐVT với một dòng phía trên: giống hệt thì xóa bớt, khác thì để người dùng tự xem.
        if (mapped.every((c) => same(first.vals[c.col], vals[c.col]))) stats.dupLines.push(line);
        else { stats.skipped++; stats.problems.push(`Dòng ${line}: trùng tên và ĐVT với dòng ${first.line} nhưng khác thông tin, bỏ qua (sửa tên / ĐVT hoặc xóa dòng thừa)`); }
        return;
      }
      const item = { line, rawId, rawText, vals, key, pid: null };
      if (key) firstOfKey.set(key, item);
      rows.push(item);
    });

    // 2. Khớp dòng với sản phẩm.
    const claimed = new Set();
    const claim = (item, pid) => { item.pid = pid; claimed.add(pid); };
    for (const it of rows) {
      if (it.rawId && products.has(it.rawId) && keyOfProduct(products.get(it.rawId)) === it.key) claim(it, it.rawId);
    }
    for (const it of rows) {
      if (it.pid || !it.key) continue;
      const pid = (byKey.get(it.key) || []).find((id) => !claimed.has(id));
      if (pid) claim(it, pid);
    }
    for (const it of rows) {
      if (it.pid || !it.rawId || !products.has(it.rawId) || claimed.has(it.rawId)) continue;
      const oldKey = keyOfProduct(products.get(it.rawId));
      if (!oldKey || !firstOfKey.has(oldKey)) claim(it, it.rawId);
    }
    if (skuCol) {
      const bySku = new Map();
      for (const p of products.values()) if (p[skuCol.col] && !claimed.has(p.id)) bySku.set(normLabel(p[skuCol.col]), p.id);
      for (const it of rows) {
        if (it.pid || !it.vals[skuCol.col]) continue;
        const pid = bySku.get(normLabel(it.vals[skuCol.col]));
        if (pid && !claimed.has(pid)) claim(it, pid);
      }
    }

    // 3. ID mong muốn = số trên Sheet (bỏ qua số bị trùng giữa các dòng).
    const count = new Map();
    for (const it of rows) if (it.rawId) count.set(it.rawId, (count.get(it.rawId) || 0) + 1);
    const dupIds = [...count].filter(([, n]) => n > 1).map(([id]) => id);
    if (dupIds.length) stats.problems.push(`ID bị trùng trên nhiều dòng: ${dupIds.slice(0, 10).join(', ')}${dupIds.length > 10 ? '…' : ''}. App đã tự đổi số cho các dòng sau`);
    for (const it of rows) it.want = it.rawId && count.get(it.rawId) === 1 ? it.rawId : null;

    // 4. Đổi ID trong app theo Sheet. Sản phẩm đang giữ một số được dòng khác cần thì dời sang số mới.
    let next = Math.max(0, ...products.keys(), ...rows.map((it) => it.want || 0)) + 1;
    const wanted = new Set(rows.filter((it) => it.want).map((it) => it.want));
    const moves = [];
    const movedFrom = new Set();
    for (const it of rows) if (it.pid && it.want && it.want !== it.pid) { moves.push([it.pid, it.want]); movedFrom.add(it.pid); }
    const taken = new Map(rows.filter((it) => it.pid).map((it) => [it.pid, it]));
    for (const pid of products.keys()) {
      // Đang chiếm một số mà dòng khác muốn, và bản thân không dời đi: dời sang số mới.
      if (!wanted.has(pid) || movedFrom.has(pid)) continue;
      const it = taken.get(pid);
      if (it && it.want === pid) continue; // đúng chỗ rồi
      moves.push([pid, next]);
      if (it) it.forceId = next;
      next++;
    }
    renumberProducts(moves);
    const mapId = new Map(moves);
    stats.moved = moves;
    stats.renumbered = moves.length;
    for (const it of rows) if (it.pid) it.pid = it.forceId || mapId.get(it.pid) || it.pid;

    // 5. Ghi thay đổi, thêm sản phẩm mới (giữ đúng số trên Sheet nếu số đó còn trống).
    const has = db.prepare('SELECT 1 FROM products WHERE id = ?');
    for (const it of rows) {
      if (it.pid) {
        const cur = getProduct(it.pid);
        const patch = {};
        for (const c of mapped) if (!same(cur[c.col], it.vals[c.col])) patch[c.col] = it.vals[c.col];
        if (Object.keys(patch).length) { patchProduct(it.pid, patch); stats.updated++; } else stats.unchanged++;
      } else {
        const vals = Object.fromEntries(Object.entries(it.vals).filter(([, v]) => v !== null));
        if (it.want && !has.get(it.want)) {
          const keys = Object.keys(vals);
          const t = now();
          db.prepare(`INSERT INTO products (id, created_at, updated_at${keys.map((k) => ', ' + qid(k)).join('')}) VALUES (?, ?, ?${keys.map(() => ', ?').join('')})`)
            .run(it.want, t, t, ...keys.map((k) => vals[k]));
          it.pid = it.want;
        } else {
          it.pid = insertProduct(vals);
        }
        stats.inserted++;
      }
      seen.add(it.pid);
      if (it.pid !== it.rawId) stats.newIds.push({ line: it.line, id: it.pid }); // điền / sửa lại ô ID trên Sheet
    }

    // 6. Đơn hàng cũ trỏ nhầm sản phẩm (do đánh lại ID trước đây): nối lại theo Tên + ĐVT trên đơn.
    stats.relinked = relinkItems();
    if (moves.length) remapDupOk(mapId);

    if (stats.problems.length > 20) stats.problems = [...stats.problems.slice(0, 20), `… và ${stats.problems.length - 20} lỗi khác`];
    stats.seen = [...seen];
    return stats;
  });
}

/** Danh sách "sản phẩm khác nhau" (dup_ok) lưu ID: đổi theo ID mới. */
function remapDupOk(mapId) {
  let list;
  try { list = JSON.parse(getSettings().dup_ok || '[]'); } catch { return; }
  const next = list.map((sig) => {
    const i = sig.lastIndexOf('|');
    const ids = sig.slice(i + 1).split(',').map(Number).map((id) => mapId.get(id) || id).sort((a, b) => a - b);
    return `${sig.slice(0, i)}|${ids.join(',')}`;
  });
  // Đang trong transaction của lần đồng bộ: ghi thẳng, không qua saveSettings (tự mở transaction).
  db.prepare("INSERT INTO settings (key, value) VALUES ('dup_ok', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(next));
}

// ---------- mã QR ngân hàng ----------
function listQr() {
  return db.prepare(`SELECT b.*, (SELECT COUNT(*) FROM orders o WHERE o.qr_id = b.id) AS order_count,
      (SELECT COUNT(*) FROM orders o WHERE o.qr_id = b.id AND o.status = 'unpaid') AS unpaid_count
    FROM bank_qr b ORDER BY b.is_default DESC, b.id`).all();
}

function getQr(id) {
  return db.prepare('SELECT * FROM bank_qr WHERE id = ?').get(Number(id)) || null;
}

function saveQr(id, data) {
  const label = String(data.label ?? '').trim();
  if (!label) throw httpError(400, 'Vui lòng đặt tên cho mã QR');
  const image = data.image ? String(data.image) : null;
  if (image && !/^data:image\/(png|jpe?g|gif|webp);base64,/.test(image)) throw httpError(400, 'Ảnh QR không hợp lệ');
  return transaction(() => {
    const fields = [label, data.bank || null, data.account_no || null, data.account_name || null];
    if (id) {
      if (!getQr(id)) throw httpError(404, 'Không tìm thấy mã QR');
      if (image) db.prepare('UPDATE bank_qr SET label=?, bank=?, account_no=?, account_name=?, image=? WHERE id=?').run(...fields, image, Number(id));
      else db.prepare('UPDATE bank_qr SET label=?, bank=?, account_no=?, account_name=? WHERE id=?').run(...fields, Number(id));
    } else {
      if (!image) throw httpError(400, 'Vui lòng chọn ảnh mã QR');
      id = Number(db.prepare('INSERT INTO bank_qr (label, bank, account_no, account_name, image, created_at) VALUES (?,?,?,?,?,?)').run(...fields, image, now()).lastInsertRowid);
    }
    const noDefault = db.prepare('SELECT COUNT(*) AS n FROM bank_qr WHERE is_default = 1').get().n === 0;
    if (data.is_default || noDefault) {
      db.exec('UPDATE bank_qr SET is_default = 0');
      db.prepare('UPDATE bank_qr SET is_default = 1 WHERE id = ?').run(Number(id));
    }
    return getQr(id);
  });
}

function deleteQr(id) {
  transaction(() => {
    db.prepare('DELETE FROM bank_qr WHERE id = ?').run(Number(id));
    if (db.prepare('SELECT COUNT(*) AS n FROM bank_qr WHERE is_default = 1').get().n === 0) {
      db.exec('UPDATE bank_qr SET is_default = 1 WHERE id = (SELECT MIN(id) FROM bank_qr)');
    }
  });
}

// ---------- đơn hàng ----------
function nextOrderCode(createdAt) {
  const ymd = createdAt.slice(2, 10).replace(/-/g, '');
  const prefix = `HD${ymd}-`;
  const last = db.prepare('SELECT code FROM orders WHERE code LIKE ? ORDER BY code DESC LIMIT 1').get(prefix + '%');
  const seq = last ? parseInt(last.code.slice(prefix.length), 10) + 1 : 1;
  return prefix + String(seq).padStart(3, '0');
}

function getOrder(id) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(id));
  if (!o) return null;
  o.items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY position, id').all(o.id);
  o.qr = o.qr_id ? getQr(o.qr_id) : null;
  o.payments = orderPayments(o.id);
  return o;
}

/** opts.lockPrice: sản phẩm có giá niêm yết luôn bán theo giá niêm yết (tài khoản nhân viên không được sửa giá). */
/** Số không bắt buộc: rỗng / sai → null. */
function optNumber(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = parseNumber(v);
  return Number.isNaN(n) || n < 0 ? null : n;
}

/** Làm sạch danh sách sản phẩm của đơn; opts.lockPrice: sản phẩm có giá niêm yết bán theo giá niêm yết. */
function cleanOrderItems(data, opts = {}) {
  const items = Array.isArray(data.items) ? data.items : [];
  const priceCol = opts.lockPrice ? roleColumn('price') : null;
  const listPrice = (id) => {
    if (!priceCol || !id) return null;
    const v = db.prepare(`SELECT ${qid(priceCol.col)} AS v FROM products WHERE id = ?`).get(id)?.v;
    const n = parseNumber(v);
    return v === null || v === undefined || v === '' || Number.isNaN(n) ? null : n;
  };
  const clean = items
    .map((it) => {
      const product_id = it.product_id ? Number(it.product_id) : null;
      const locked = listPrice(product_id);
      return {
        product_id,
        name: String(it.name ?? '').trim(),
        unit: it.unit ? String(it.unit).trim() : null,
        qty: parseNumber(it.qty),
        price: locked ?? parseNumber(it.price),
        list_price: locked ?? optNumber(it.list_price),
      };
    })
    .filter((it) => it.name);
  if (!clean.length) throw httpError(400, 'Đơn hàng chưa có sản phẩm');
  for (const it of clean) {
    if (Number.isNaN(it.qty) || it.qty <= 0) throw httpError(400, `Số lượng của "${it.name}" không hợp lệ`);
    if (Number.isNaN(it.price) || it.price < 0) throw httpError(400, `Giá của "${it.name}" không hợp lệ`);
  }
  return clean;
}

/**
 * Chiết khấu trên tổng bill: số tiền trừ cho mỗi sản phẩm (discount_rate) × tổng số lượng.
 * Khác giảm giá từng món (sửa đơn giá). opts.lockPrice (nhân viên): không được tự đặt chiết khấu,
 * giữ mức cũ của đơn (opts.keepRate) khi sửa đơn.
 */
function billDiscount(data, clean, opts = {}) {
  const subtotal = clean.reduce((s, it) => s + Math.round(it.qty * it.price), 0);
  let rate;
  if (opts.lockPrice) rate = Number(opts.keepRate) || 0;
  else {
    const n = parseNumber(data.discount_rate);
    rate = Number.isNaN(n) || n <= 0 ? 0 : n;
  }
  const qty = clean.reduce((s, it) => s + it.qty, 0);
  const discount = Math.round(rate * qty);
  if (discount > subtotal) throw httpError(400, `Chiết khấu ${discount.toLocaleString('vi-VN')} đ lớn hơn tiền hàng ${subtotal.toLocaleString('vi-VN')} đ`);
  return { rate: rate || null, discount, total: subtotal - discount };
}

function createOrder(data, opts = {}) {
  const clean = cleanOrderItems(data, opts);
  const method = METHODS.includes(data.method) ? data.method : 'cash';
  let status = STATUSES.includes(data.status) ? data.status : method === 'debt' ? 'unpaid' : 'paid';
  let qrId = null;
  if (method === 'transfer') {
    qrId = data.qr_id ? Number(data.qr_id) : null;
    if (qrId && !getQr(qrId)) throw httpError(400, 'Mã QR đã chọn không tồn tại');
  }

  return transaction(() => {
    const t = now();
    const code = nextOrderCode(t);
    const customerId = resolveCustomer(data);
    const { rate, discount, total } = billDiscount(data, clean, opts);
    // Khách trả trước một phần (đơn chưa thanh toán). Trả đủ thì coi như đã thanh toán.
    let prepaid = 0;
    if (status === 'unpaid') {
      const n = parseNumber(data.paid_amount);
      prepaid = Number.isNaN(n) || n <= 0 ? 0 : Math.round(n);
      if (prepaid > total) throw httpError(400, 'Số tiền khách trả trước lớn hơn tổng đơn');
      if (total > 0 && prepaid === total) status = 'paid';
    }
    if (status === 'paid') prepaid = total;
    const id = Number(db.prepare(`INSERT INTO orders (code, created_at, customer_name, customer_phone, customer_address, note, method, status, qr_id, total, paid_at, updated_at, customer_id, paid_amount, discount_rate, discount)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      code, t,
      data.customer_name ? String(data.customer_name).trim() : null,
      data.customer_phone ? String(data.customer_phone).trim() : null,
      data.customer_address ? String(data.customer_address).trim() : null,
      data.note ? String(data.note).trim() : null,
      method, status, qrId, total, status === 'paid' ? t : null, t, customerId, prepaid, rate, discount,
    ).lastInsertRowid);
    if (prepaid > 0) insertPayment(id, prepaid, payMethod(method), status === 'paid' ? null : 'Trả trước khi lên đơn', t);
    const ins = db.prepare('INSERT INTO order_items (order_id, product_id, name, unit, qty, price, amount, position, list_price) VALUES (?,?,?,?,?,?,?,?,?)');
    clean.forEach((it, i) => {
      const productId = it.product_id && getProduct(it.product_id) ? it.product_id : null;
      ins.run(id, productId, it.name, it.unit, it.qty, it.price, Math.round(it.qty * it.price), i, it.list_price);
      if (productId) changeStock(productId, -it.qty, 'Bán hàng', id);
    });
    return getOrder(id);
  });
}

/**
 * Sửa toàn bộ đơn đã lưu (sản phẩm, khách, ghi chú, thanh toán); giữ nguyên mã đơn.
 * Ngày lập giữ nguyên, trừ khi data.date_mode = 'now' (lấy ngày sửa làm ngày lập / ngày in trên hóa đơn).
 * Trả về { order, snap } — snap dùng để hoàn tác (restoreEditedOrder).
 * Thanh toán: giữ các lần thu cũ nếu vẫn khớp; không khớp thì ghi lại theo trạng thái mới.
 */
function editOrder(id, data, opts = {}) {
  const o = getOrder(id);
  if (!o) throw httpError(404, 'Không tìm thấy đơn hàng');
  const clean = cleanOrderItems(data, opts);
  const method = METHODS.includes(data.method) ? data.method : o.method;
  let status = STATUSES.includes(data.status) ? data.status : o.status;
  let qrId = null;
  if (method === 'transfer') {
    qrId = data.qr_id ? Number(data.qr_id) : null;
    if (qrId && !getQr(qrId)) throw httpError(400, 'Mã QR đã chọn không tồn tại');
  }
  return transaction(() => {
    const snap = {
      row: db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id),
      items: db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id),
      payments: orderPayments(o.id),
    };
    const t = now();
    const why = `Sửa đơn ${o.code}`;
    // Tồn kho (khi bật tính tồn): trả lại hàng của đơn cũ, trừ hàng của đơn mới.
    for (const it of snap.items) if (it.product_id && getProduct(it.product_id)) changeStock(it.product_id, it.qty, why, o.id);
    db.prepare('DELETE FROM order_items WHERE order_id = ?').run(o.id);
    const ins = db.prepare('INSERT INTO order_items (order_id, product_id, name, unit, qty, price, amount, position, list_price) VALUES (?,?,?,?,?,?,?,?,?)');
    clean.forEach((it, i) => {
      const productId = it.product_id && getProduct(it.product_id) ? it.product_id : null;
      ins.run(o.id, productId, it.name, it.unit, it.qty, it.price, Math.round(it.qty * it.price), i, it.list_price);
      if (productId) changeStock(productId, -it.qty, why, o.id);
    });
    const { rate, discount, total } = billDiscount(data, clean, { ...opts, keepRate: o.discount_rate });

    // Số tiền khách đã trả theo trạng thái mới.
    let paid;
    if (status === 'paid') paid = total;
    else {
      const n = parseNumber(data.paid_amount);
      paid = Number.isNaN(n) || n <= 0 ? 0 : Math.round(n);
      if (paid > total) throw httpError(400, 'Số tiền khách trả trước lớn hơn tổng đơn');
      if (total > 0 && paid === total) status = 'paid';
    }
    const sum = snap.payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    if (Math.round(sum) !== paid) {
      if (status === 'paid' && sum > 0 && sum < paid) {
        insertPayment(o.id, paid - sum, payMethod(method), 'Thu thêm sau khi sửa đơn', t);
      } else {
        db.prepare('DELETE FROM order_payments WHERE order_id = ?').run(o.id);
        if (paid > 0) insertPayment(o.id, paid, payMethod(method), status === 'paid' ? null : 'Trả trước khi lên đơn', o.paid_at || o.created_at);
      }
    }
    const customerId = resolveCustomer(data);
    const str = (v) => (v ? String(v).trim() || null : null);
    const createdAt = data.date_mode === 'now' ? t : o.created_at;
    db.prepare(`UPDATE orders SET created_at = ?, customer_name = ?, customer_phone = ?, customer_address = ?, note = ?, method = ?, status = ?, qr_id = ?,
        total = ?, discount_rate = ?, discount = ?, customer_id = ?, paid_amount = ?, paid_at = ?, updated_at = ? WHERE id = ?`).run(
      createdAt, str(data.customer_name), str(data.customer_phone), str(data.customer_address), str(data.note), method, status, qrId,
      total, rate, discount, customerId, paid, status === 'paid' ? (o.status === 'paid' && o.paid_at ? o.paid_at : t) : null, t, o.id,
    );
    return { order: getOrder(o.id), snap };
  });
}

/** Hoàn tác sửa đơn: trả lại đúng sản phẩm, thông tin, các lần thu tiền và tồn kho như trước khi sửa. */
function restoreEditedOrder({ row, items, payments }) {
  return transaction(() => {
    const cur = getOrder(row.id);
    if (!cur) throw httpError(409, `Đơn ${row.code} đã bị hủy, không hoàn tác được`);
    const why = `Hoàn tác sửa đơn ${row.code}`;
    for (const it of cur.items) if (it.product_id && getProduct(it.product_id)) changeStock(it.product_id, it.qty, why, row.id);
    db.prepare('DELETE FROM order_items WHERE order_id = ?').run(row.id);
    db.prepare('DELETE FROM order_payments WHERE order_id = ?').run(row.id);
    const keys = Object.keys(row).filter((k) => k !== 'id' && /^[a-z_]+$/.test(k));
    const r = row.customer_id && !getCustomer(row.customer_id) ? { ...row, customer_id: null } : row;
    db.prepare(`UPDATE orders SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => r[k]), row.id);
    for (const it of items) {
      const productId = it.product_id && getProduct(it.product_id) ? it.product_id : null;
      insertRow('order_items', { ...it, product_id: productId });
      if (productId) changeStock(productId, -it.qty, why, row.id);
    }
    for (const p of payments) insertRow('order_payments', p);
    return getOrder(row.id);
  });
}

function updateOrder(id, data) {
  const o = getOrder(id);
  if (!o) throw httpError(404, 'Không tìm thấy đơn hàng');
  const t = now();
  return transaction(() => {
    if (data.status !== undefined) {
      if (!STATUSES.includes(data.status)) throw httpError(400, 'Trạng thái không hợp lệ');
      if (data.status !== o.status) setStatus(o, data.status, t);
    }
    if (data.method !== undefined) {
      if (!METHODS.includes(data.method)) throw httpError(400, 'Phương thức không hợp lệ');
      const qrId = data.method === 'transfer' ? (data.qr_id ? Number(data.qr_id) : o.qr_id) : null;
      db.prepare('UPDATE orders SET method = ?, qr_id = ?, updated_at = ? WHERE id = ?').run(data.method, qrId, t, o.id);
    } else if (data.qr_id !== undefined && o.method === 'transfer') {
      db.prepare('UPDATE orders SET qr_id = ?, updated_at = ? WHERE id = ?').run(data.qr_id ? Number(data.qr_id) : null, t, o.id);
    }
    for (const f of ['customer_name', 'customer_phone', 'customer_address', 'note']) {
      if (data[f] !== undefined) db.prepare(`UPDATE orders SET ${f} = ?, updated_at = ? WHERE id = ?`).run(data[f] ? String(data[f]).trim() : null, t, o.id);
    }
    return getOrder(o.id);
  });
}

/** Đổi trạng thái nhiều đơn. Trả về trạng thái cũ của các đơn thực sự thay đổi (để hoàn tác). */
function bulkStatus(ids, status) {
  if (!STATUSES.includes(status)) throw httpError(400, 'Trạng thái không hợp lệ');
  const t = now();
  return transaction(() => {
    const get = db.prepare('SELECT * FROM orders WHERE id = ?');
    const before = [];
    for (const id of ids) {
      const o = get.get(Number(id));
      if (!o || o.status === status) continue;
      before.push(paymentSnapshot(o));
      setStatus(o, status, t);
    }
    return before;
  });
}

/** Hoàn tác đổi trạng thái: trả lại đúng trạng thái, ngày thanh toán và các lần thu tiền cũ. */
function restoreStatus(before) {
  transaction(() => { for (const snap of before) restorePayments(snap); });
}

// ---------- thu tiền (thanh toán một phần) ----------
const PAY_METHODS = { cash: 'Tiền mặt', transfer: 'Chuyển khoản' };
const payMethod = (m) => (m === 'transfer' ? 'transfer' : 'cash');

function insertPayment(orderId, amount, method, note, t = now()) {
  return Number(db.prepare('INSERT INTO order_payments (order_id, amount, method, note, created_at) VALUES (?,?,?,?,?)')
    .run(orderId, amount, payMethod(method), note || null, t).lastInsertRowid);
}

function orderPayments(orderId) {
  return db.prepare('SELECT * FROM order_payments WHERE order_id = ? ORDER BY created_at, id').all(Number(orderId));
}

/** Tính lại số đã trả từ các lần thu; trả đủ thì chuyển "Đã thanh toán", chưa đủ thì "Chưa thanh toán". */
function syncPaid(orderId, t = now()) {
  const o = db.prepare('SELECT id, total, status, paid_at FROM orders WHERE id = ?').get(Number(orderId));
  if (!o) return;
  const { sum, last } = db.prepare('SELECT COALESCE(SUM(amount), 0) AS sum, MAX(created_at) AS last FROM order_payments WHERE order_id = ?').get(o.id);
  const full = o.total > 0 ? sum >= o.total : o.status === 'paid';
  const paidAt = full ? (o.status === 'paid' && o.paid_at ? o.paid_at : last || t) : null;
  db.prepare('UPDATE orders SET paid_amount = ?, status = ?, paid_at = ?, updated_at = ? WHERE id = ?').run(sum, full ? 'paid' : 'unpaid', paidAt, t, o.id);
}

/** Đổi trạng thái bằng nút Đã TT / Chưa TT: Đã TT ghi thêm một lần thu phần còn lại; Chưa TT xóa mọi lần thu. */
function setStatus(o, status, t = now()) {
  if (status === 'paid') {
    const remaining = Math.round((Number(o.total) || 0) - (Number(o.paid_amount) || 0));
    if (remaining > 0) insertPayment(o.id, remaining, o.method, (Number(o.paid_amount) || 0) > 0 ? 'Thu nốt phần còn lại' : null, t);
    db.prepare(`UPDATE orders SET status = 'paid', paid_at = ?, updated_at = ?,
      paid_amount = (SELECT COALESCE(SUM(amount), 0) FROM order_payments WHERE order_id = ?) WHERE id = ?`).run(t, t, o.id, o.id);
  } else {
    db.prepare('DELETE FROM order_payments WHERE order_id = ?').run(o.id);
    db.prepare("UPDATE orders SET status = 'unpaid', paid_at = NULL, paid_amount = 0, updated_at = ? WHERE id = ?").run(t, o.id);
  }
}

function paymentSnapshot(o) {
  return { id: o.id, status: o.status, paid_at: o.paid_at, paid_amount: o.paid_amount, payments: orderPayments(o.id) };
}

function restorePayments(snap) {
  db.prepare('DELETE FROM order_payments WHERE order_id = ?').run(snap.id);
  for (const r of snap.payments || []) insertRow('order_payments', r);
  db.prepare('UPDATE orders SET status = ?, paid_at = ?, paid_amount = ?, updated_at = ? WHERE id = ?')
    .run(snap.status, snap.paid_at, snap.paid_amount || 0, now(), snap.id);
}

/** Ghi một lần thu tiền cho đơn chưa thanh toán đủ. Trả về { order, undo } với undo là bản chụp trước khi thu. */
function addPayment(orderId, { amount, method, note } = {}) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(orderId));
  if (!o) throw httpError(404, 'Không tìm thấy đơn hàng');
  const n = Math.round(parseNumber(amount));
  if (!(n > 0)) throw httpError(400, 'Số tiền thu không hợp lệ');
  const remaining = Math.round(o.total - (o.paid_amount || 0));
  if (remaining <= 0) throw httpError(400, `Đơn ${o.code} đã thanh toán đủ`);
  if (n > remaining) throw httpError(400, `Số tiền thu lớn hơn số còn nợ của đơn ${o.code} (${remaining.toLocaleString('vi-VN')} ₫)`);
  const snap = paymentSnapshot(o);
  transaction(() => {
    const t = now();
    insertPayment(o.id, n, method || o.method, note ? String(note).trim() : null, t);
    syncPaid(o.id, t);
  });
  return { order: getOrder(o.id), snap };
}

/** Xóa một lần thu ghi nhầm. */
function deletePayment(orderId, paymentId) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(orderId));
  if (!o) throw httpError(404, 'Không tìm thấy đơn hàng');
  if (!db.prepare('SELECT 1 FROM order_payments WHERE id = ? AND order_id = ?').get(Number(paymentId), o.id)) throw httpError(404, 'Không tìm thấy lần thu tiền này');
  const snap = paymentSnapshot(o);
  transaction(() => {
    db.prepare('DELETE FROM order_payments WHERE id = ?').run(Number(paymentId));
    syncPaid(o.id);
  });
  return { order: getOrder(o.id), snap };
}

// ---------- phiếu nhập hàng ----------
function nextReceiptCode(createdAt) {
  const prefix = `PN${createdAt.slice(2, 10).replace(/-/g, '')}-`;
  const last = db.prepare('SELECT code FROM stock_receipts WHERE code LIKE ? ORDER BY code DESC LIMIT 1').get(prefix + '%');
  return prefix + String(last ? parseInt(last.code.slice(prefix.length), 10) + 1 : 1).padStart(3, '0');
}

function getReceipt(id) {
  const r = db.prepare('SELECT * FROM stock_receipts WHERE id = ?').get(Number(id));
  if (!r) return null;
  r.items = db.prepare('SELECT * FROM stock_receipt_items WHERE receipt_id = ? ORDER BY position, id').all(r.id);
  return r;
}

function listReceipts(q = {}) {
  const where = [];
  const args = [];
  if (q.from) { where.push('created_at >= ?'); args.push(String(q.from) + ' 00:00:00'); }
  if (q.to) { where.push('created_at <= ?'); args.push(String(q.to) + ' 23:59:59'); }
  let rows = db.prepare(`SELECT r.*, (SELECT COUNT(*) FROM stock_receipt_items i WHERE i.receipt_id = r.id) AS item_count,
      (SELECT SUM(qty) FROM stock_receipt_items i WHERE i.receipt_id = r.id) AS total_qty,
      (SELECT group_concat(name, ', ') FROM (SELECT name FROM stock_receipt_items i WHERE i.receipt_id = r.id ORDER BY position LIMIT 4)) AS item_names
    FROM stock_receipts r ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.created_at DESC, r.id DESC LIMIT 1000`).all(...args);
  if (q.q) {
    const needle = normLabel(q.q);
    rows = rows.filter((r) => normLabel(`${r.code} ${r.supplier || ''} ${r.item_names || ''} ${r.note || ''}`).includes(needle));
  }
  return rows;
}

function listSuppliers() {
  return db.prepare(`SELECT supplier AS name, COUNT(*) AS n, MAX(created_at) AS last FROM stock_receipts
    WHERE supplier IS NOT NULL AND trim(supplier) <> '' GROUP BY lower(supplier) ORDER BY last DESC`).all();
}

/** Tạo phiếu nhập: cộng tồn kho từng sản phẩm, ghi lịch sử kho "Nhập hàng PN…". */
function createReceipt(data = {}) {
  const stock = roleColumn('stock');
  if (!stock) throw httpError(400, 'Chưa có cột nào được gán vai trò "Tồn kho". Vào Sản phẩm › Quản lý cột để gán.');
  const items = (Array.isArray(data.items) ? data.items : []).map((it) => ({
    product_id: Number(it.product_id),
    qty: parseNumber(it.qty),
    cost: it.cost === null || it.cost === undefined || it.cost === '' ? null : parseNumber(it.cost),
  }));
  if (!items.length) throw httpError(400, 'Phiếu nhập chưa có sản phẩm');
  const name = roleColumn('name');
  const unit = roleColumn('unit');
  const lines = items.map((it) => {
    const p = getProduct(it.product_id);
    if (!p) throw httpError(400, 'Có sản phẩm không còn trong danh sách');
    const label = (name && p[name.col]) || `Sản phẩm #${p.id}`;
    if (Number.isNaN(it.qty) || it.qty <= 0) throw httpError(400, `Số lượng nhập của "${label}" không hợp lệ`);
    if (it.cost !== null && (Number.isNaN(it.cost) || it.cost < 0)) throw httpError(400, `Giá nhập của "${label}" không hợp lệ`);
    return { ...it, name: String(label), unit: unit ? p[unit.col] || null : null, amount: it.cost === null ? 0 : Math.round(it.qty * it.cost) };
  });
  return transaction(() => {
    const t = now();
    const code = nextReceiptCode(t);
    const total = lines.reduce((s, l) => s + l.amount, 0);
    const id = Number(db.prepare('INSERT INTO stock_receipts (code, created_at, supplier, note, total) VALUES (?,?,?,?,?)').run(
      code, t, data.supplier ? String(data.supplier).trim() : null, data.note ? String(data.note).trim() : null, total,
    ).lastInsertRowid);
    const ins = db.prepare('INSERT INTO stock_receipt_items (receipt_id, product_id, name, unit, qty, cost, amount, position) VALUES (?,?,?,?,?,?,?,?)');
    lines.forEach((l, i) => {
      ins.run(id, l.product_id, l.name, l.unit, l.qty, l.cost, l.amount, i);
      changeStock(l.product_id, l.qty, `Nhập hàng ${code}`, null);
    });
    return getReceipt(id);
  });
}

/** Hủy phiếu nhập: trừ lại tồn kho đã cộng. Trả về bản chụp để hoàn tác. */
function deleteReceipt(id) {
  const r = getReceipt(id);
  if (!r) throw httpError(404, 'Không tìm thấy phiếu nhập');
  return transaction(() => {
    const reverted = [];
    for (const it of r.items) {
      if (it.product_id && changeStock(it.product_id, -it.qty, `Hủy phiếu nhập ${r.code}`, null) !== null) reverted.push({ product_id: it.product_id, qty: it.qty });
    }
    const row = db.prepare('SELECT * FROM stock_receipts WHERE id = ?').get(r.id);
    const items = db.prepare('SELECT * FROM stock_receipt_items WHERE receipt_id = ?').all(r.id);
    db.prepare('DELETE FROM stock_receipts WHERE id = ?').run(r.id);
    return { row, items, reverted };
  });
}

function restoreReceipt({ row, items, reverted }) {
  if (db.prepare('SELECT 1 FROM stock_receipts WHERE id = ? OR code = ?').get(row.id, row.code)) {
    throw httpError(409, `Mã phiếu ${row.code} đã được dùng, không hoàn tác được`);
  }
  return transaction(() => {
    insertRow('stock_receipts', row);
    for (const it of items) insertRow('stock_receipt_items', { ...it, product_id: it.product_id && getProduct(it.product_id) ? it.product_id : null });
    for (const x of reverted) changeStock(x.product_id, x.qty, `Hoàn tác hủy phiếu nhập ${row.code}`, null);
    return getReceipt(row.id);
  });
}

// ---------- công nợ ----------
/** Tổng hợp công nợ: từng khách còn nợ + nhóm đơn chưa thanh toán không gắn khách. */
function debtSummary() {
  const customers = db.prepare(`SELECT c.id, c.name, c.phone, c.address, COUNT(o.id) AS unpaid_count,
      COALESCE(SUM(o.total - o.paid_amount), 0) AS debt, COALESCE(SUM(o.paid_amount), 0) AS paid,
      MIN(o.created_at) AS oldest, MAX(o.created_at) AS newest
    FROM customers c JOIN orders o ON o.customer_id = c.id AND o.status = 'unpaid'
    GROUP BY c.id HAVING debt > 0 ORDER BY debt DESC`).all();
  const orphan = db.prepare(`SELECT COUNT(*) AS unpaid_count, COALESCE(SUM(total - paid_amount), 0) AS debt,
      COALESCE(SUM(paid_amount), 0) AS paid, MIN(created_at) AS oldest, MAX(created_at) AS newest
    FROM orders WHERE status = 'unpaid' AND (customer_id IS NULL OR customer_id NOT IN (SELECT id FROM customers))`).get();
  return { customers, orphan: orphan.unpaid_count ? orphan : null, today: now().slice(0, 10) };
}

/** Đơn chưa thanh toán của một khách (customerId = 'none': đơn không gắn khách), cũ nhất trước. */
function debtOrders(customerId) {
  const none = customerId === 'none' || customerId === '' || customerId === undefined || customerId === null;
  const where = none ? '(o.customer_id IS NULL OR o.customer_id NOT IN (SELECT id FROM customers))' : 'o.customer_id = ?';
  const rows = db.prepare(`SELECT o.*, (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) AS item_count,
      (SELECT group_concat(name, ', ') FROM (SELECT name FROM order_items i WHERE i.order_id = o.id ORDER BY position LIMIT 4)) AS item_names
    FROM orders o WHERE o.status = 'unpaid' AND ${where} ORDER BY o.created_at, o.id`).all(...(none ? [] : [Number(customerId)]));
  for (const o of rows) {
    o.items = db.prepare('SELECT name, unit, qty, price, list_price, amount FROM order_items WHERE order_id = ? ORDER BY position, id').all(o.id);
    o.payments = orderPayments(o.id);
  }
  return rows;
}

/** Chia số tiền thu cho các đơn theo thứ tự cũ nhất trước. Dùng chung cho xem trước (trình duyệt) và khi ghi. */
function allocate(orders, amount) {
  let left = amount;
  return orders.map((o) => {
    const due = Math.round(o.total - (o.paid_amount || 0));
    const pay = Math.max(0, Math.min(due, left));
    left -= pay;
    return { id: o.id, code: o.code, due, pay, after: due - pay };
  });
}

/** Thu nợ nhiều đơn một lần. Trả về { allocations, snaps } (snaps để hoàn tác). */
function collectDebt({ order_ids: ids, amount, method, note } = {}) {
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isFinite);
  if (!list.length) throw httpError(400, 'Chưa chọn đơn nào để thu nợ');
  const orders = db.prepare(`SELECT * FROM orders WHERE status = 'unpaid' AND id IN (SELECT value FROM json_each(?))
    ORDER BY created_at, id`).all(JSON.stringify(list));
  if (!orders.length) throw httpError(400, 'Các đơn đã chọn đều đã thanh toán');
  const totalDue = orders.reduce((s, o) => s + Math.round(o.total - (o.paid_amount || 0)), 0);
  const n = Math.round(parseNumber(amount));
  if (!(n > 0)) throw httpError(400, 'Số tiền thu không hợp lệ');
  if (n > totalDue) throw httpError(400, `Số tiền thu lớn hơn tổng nợ của các đơn đã chọn (${totalDue.toLocaleString('vi-VN')} ₫)`);
  const snaps = orders.map(paymentSnapshot);
  const allocations = allocate(orders, n);
  transaction(() => {
    const t = now();
    for (const a of allocations) {
      if (a.pay <= 0) continue;
      insertPayment(a.id, a.pay, method, note ? String(note).trim() : 'Thu nợ', t);
      syncPaid(a.id, t);
    }
  });
  return { allocations, snaps };
}

function restoreDebt(snaps) {
  transaction(() => { for (const s of snaps) restorePayments(s); });
}

function restoreOrderPayments(snap) {
  transaction(() => restorePayments(snap));
  return getOrder(snap.id);
}

/** Lần đầu có thanh toán một phần: thêm cột paid_amount, chuyển đơn đã thanh toán cũ thành một lần thu đủ. */
function migratePayments() {
  db.exec(`CREATE TABLE IF NOT EXISTS order_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    amount REAL NOT NULL,
    method TEXT NOT NULL DEFAULT 'cash',
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_order_payments_order ON order_payments(order_id);`);
  if (db.prepare('PRAGMA table_info(orders)').all().some((c) => c.name === 'paid_amount')) return;
  transaction(() => {
    db.exec('ALTER TABLE orders ADD COLUMN paid_amount REAL NOT NULL DEFAULT 0');
    for (const o of db.prepare("SELECT id, total, method, paid_at, created_at FROM orders WHERE status = 'paid' AND total > 0").all()) {
      insertPayment(o.id, o.total, o.method, null, o.paid_at || o.created_at);
    }
    db.exec("UPDATE orders SET paid_amount = total WHERE status = 'paid'");
  });
}

/** Hủy đơn. Trả về bản chụp đơn (dòng gốc, sản phẩm, các dòng đã cộng lại kho) để có thể hoàn tác. */
function deleteOrder(id, restoreStock = true) {
  const o = getOrder(id);
  if (!o) throw httpError(404, 'Không tìm thấy đơn hàng');
  return transaction(() => {
    const restocked = [];
    if (restoreStock) {
      for (const it of o.items) {
        if (it.product_id && changeStock(it.product_id, it.qty, `Hủy đơn ${o.code}`, null) !== null) restocked.push({ product_id: it.product_id, qty: it.qty });
      }
    }
    const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id);
    const payments = orderPayments(o.id);
    db.prepare('UPDATE stock_moves SET order_id = NULL WHERE order_id = ?').run(o.id);
    db.prepare('DELETE FROM orders WHERE id = ?').run(o.id);
    return { row, items, payments, restocked };
  });
}

/** Hủy nhiều đơn cùng lúc (cộng lại tồn kho). Trả về các bản chụp để hoàn tác. */
function deleteOrders(ids, restoreStock = true) {
  const list = [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!list.length) throw httpError(400, 'Chưa chọn hóa đơn nào');
  const missing = list.filter((id) => !db.prepare('SELECT 1 FROM orders WHERE id = ?').get(id));
  if (missing.length) throw httpError(404, `Có ${missing.length} hóa đơn không còn tồn tại, tải lại trang rồi thử lại`);
  return list.map((id) => deleteOrder(id, restoreStock));
}

/** Hoàn tác hủy nhiều đơn. */
function restoreOrders(snaps) {
  return [...snaps].reverse().map((s) => restoreOrder(s));
}

function insertRow(table, row) {
  const keys = Object.keys(row).filter((k) => /^[a-z_]+$/.test(k));
  db.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => row[k]));
}

/** Hoàn tác hủy đơn: ghi lại đơn với đúng mã, sản phẩm; trừ lại phần tồn kho đã cộng khi hủy. */
function restoreOrder({ row, items, payments = [], restocked }) {
  if (db.prepare('SELECT 1 FROM orders WHERE id = ? OR code = ?').get(row.id, row.code)) {
    throw httpError(409, `Mã đơn ${row.code} đã được dùng cho đơn khác, không hoàn tác được`);
  }
  return transaction(() => {
    if (row.customer_id && !getCustomer(row.customer_id)) row = { ...row, customer_id: null };
    insertRow('orders', row);
    for (const it of items) insertRow('order_items', { ...it, product_id: it.product_id && getProduct(it.product_id) ? it.product_id : null });
    for (const pay of payments) insertRow('order_payments', pay);
    for (const r of restocked) changeStock(r.product_id, -r.qty, `Hoàn tác hủy đơn ${row.code}`, row.id);
    return getOrder(row.id);
  });
}

function markPrinted(id) {
  db.prepare('UPDATE orders SET print_count = print_count + 1 WHERE id = ?').run(Number(id));
  return getOrder(id);
}

function listOrders(q = {}) {
  const where = [];
  const args = [];
  if (q.method && METHODS.includes(q.method)) { where.push('method = ?'); args.push(q.method); }
  const statuses = String(q.status || '').split(',').filter((s) => STATUSES.includes(s));
  if (statuses.length === 1) { where.push('status = ?'); args.push(statuses[0]); }
  if (q.from) { where.push('created_at >= ?'); args.push(String(q.from) + ' 00:00:00'); }
  if (q.to) { where.push('created_at <= ?'); args.push(String(q.to) + ' 23:59:59'); }
  const sql = `SELECT o.*, (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) AS item_count,
      (SELECT group_concat(name, ', ') FROM (SELECT name FROM order_items i WHERE i.order_id = o.id ORDER BY position LIMIT 4)) AS item_names
    FROM orders o ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.created_at DESC, o.id DESC LIMIT ?`;
  let rows = db.prepare(sql).all(...args, Math.min(Number(q.limit) || 1000, 5000));
  if (q.q) {
    const needle = normLabel(q.q);
    rows = rows.filter((o) => normLabel(`${o.code} ${o.customer_name || ''} ${o.customer_phone || ''} ${o.item_names || ''}`).includes(needle));
  }
  return rows;
}

function orderCounts() {
  return db.prepare(`SELECT method, status, COUNT(*) AS n, COALESCE(SUM(total),0) AS total,
      COALESCE(SUM(total - paid_amount),0) AS due, SUM(CASE WHEN paid_amount > 0 AND status = 'unpaid' THEN 1 ELSE 0 END) AS partial
    FROM orders GROUP BY method, status`).all();
}

// ---------- khách hàng ----------
const digits = (s) => String(s ?? '').replace(/\D/g, '');

function cleanCustomer(data) {
  const str = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
  return { name: str(data.name), phone: str(data.phone), address: str(data.address), note: str(data.note) };
}

/** Tìm khách trùng: ưu tiên số điện thoại; không có SĐT thì so tên (không dấu, không phân biệt hoa thường). */
function findCustomer({ name, phone }) {
  const all = db.prepare('SELECT * FROM customers').all();
  const ph = digits(phone);
  if (ph) {
    const byPhone = all.find((c) => digits(c.phone) === ph);
    if (byPhone) return byPhone;
  }
  const key = normLabel(name);
  if (!key) return null;
  return all.find((c) => normLabel(c.name) === key && (!ph || !digits(c.phone))) || null;
}

function getCustomer(id) {
  return db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(id)) || null;
}

function listCustomers() {
  return db.prepare(`SELECT c.*, COUNT(o.id) AS order_count, COALESCE(SUM(o.total), 0) AS total_spent,
      COALESCE(SUM(CASE WHEN o.status = 'unpaid' THEN o.total - o.paid_amount END), 0) AS debt,
      SUM(CASE WHEN o.status = 'unpaid' THEN 1 ELSE 0 END) AS unpaid_count,
      MIN(CASE WHEN o.status = 'unpaid' THEN o.created_at END) AS oldest_unpaid, MAX(o.created_at) AS last_order
    FROM customers c LEFT JOIN orders o ON o.customer_id = c.id GROUP BY c.id ORDER BY c.name COLLATE NOCASE`).all();
}

function customerDetail(id) {
  const c = listCustomers().find((x) => x.id === Number(id));
  if (!c) throw httpError(404, 'Không tìm thấy khách hàng');
  c.orders = db.prepare(`SELECT id, code, created_at, method, status, total, paid_amount FROM orders WHERE customer_id = ?
    ORDER BY created_at DESC, id DESC LIMIT 100`).all(c.id);
  return c;
}

/** Thêm khách. Nếu đã có khách trùng (SĐT hoặc tên) thì trả về khách đó kèm existing: true. */
function createCustomer(data) {
  const c = cleanCustomer(data);
  if (!c.name) throw httpError(400, 'Vui lòng nhập tên khách hàng');
  const dup = findCustomer(c);
  if (dup) return { ...dup, existing: true };
  const t = now();
  const id = Number(db.prepare('INSERT INTO customers (name, phone, address, note, created_at, updated_at) VALUES (?,?,?,?,?,?)')
    .run(c.name, c.phone, c.address, c.note, t, t).lastInsertRowid);
  return getCustomer(id);
}

function updateCustomer(id, data) {
  const cur = getCustomer(id);
  if (!cur) throw httpError(404, 'Không tìm thấy khách hàng');
  const c = { ...cleanCustomer(cur), ...Object.fromEntries(Object.entries(cleanCustomer(data)).filter(([k]) => k in (data || {}))) };
  if (!c.name) throw httpError(400, 'Vui lòng nhập tên khách hàng');
  db.prepare('UPDATE customers SET name=?, phone=?, address=?, note=?, updated_at=? WHERE id=?').run(c.name, c.phone, c.address, c.note, now(), cur.id);
  return getCustomer(cur.id);
}

/** Xóa khách. Trả về bản chụp khách và các đơn đã gắn để có thể hoàn tác. */
function deleteCustomer(id) {
  const row = getCustomer(id);
  if (!row) throw httpError(404, 'Không tìm thấy khách hàng');
  return transaction(() => {
    const orderIds = db.prepare('SELECT id FROM orders WHERE customer_id = ?').all(row.id).map((r) => r.id);
    db.prepare('UPDATE orders SET customer_id = NULL WHERE customer_id = ?').run(row.id);
    db.prepare('DELETE FROM customers WHERE id = ?').run(row.id);
    return { row, orderIds };
  });
}

/** Hoàn tác xóa khách: thêm lại khách với đúng mã và gắn lại các đơn cũ. */
function restoreCustomer({ row, orderIds }) {
  if (getCustomer(row.id)) throw httpError(409, 'Khách hàng đã tồn tại, không cần hoàn tác');
  return transaction(() => {
    insertRow('customers', row);
    const link = db.prepare('UPDATE orders SET customer_id = ? WHERE id = ? AND customer_id IS NULL');
    for (const id of orderIds) link.run(row.id, id);
    return getCustomer(row.id);
  });
}

/** Gắn đơn hàng với khách: dùng customer_id nếu có, không thì tìm theo SĐT/tên, chưa có thì tạo mới. */
function resolveCustomer(data) {
  const c = cleanCustomer({ name: data.customer_name, phone: data.customer_phone, address: data.customer_address });
  let cust = data.customer_id ? getCustomer(data.customer_id) : null;
  if (!cust) {
    if (!c.name) return null;
    cust = findCustomer(c) || createCustomer(c);
  }
  // Bổ sung thông tin còn trống của khách từ đơn hàng (không ghi đè thông tin đã có).
  const fill = {};
  if (!cust.phone && c.phone) fill.phone = c.phone;
  if (!cust.address && c.address) fill.address = c.address;
  if (Object.keys(fill).length) updateCustomer(cust.id, fill);
  return cust.id;
}

/** Lần đầu có bảng khách hàng: thêm cột customer_id cho đơn và tạo khách từ các đơn cũ. */
function migrateCustomers() {
  const cols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  if (cols.includes('customer_id')) return;
  transaction(() => {
    db.exec('ALTER TABLE orders ADD COLUMN customer_id INTEGER');
    const orders = db.prepare(`SELECT id, customer_name, customer_phone, customer_address FROM orders
      WHERE customer_name IS NOT NULL AND trim(customer_name) <> '' ORDER BY created_at, id`).all();
    const link = db.prepare('UPDATE orders SET customer_id = ? WHERE id = ?');
    for (const o of orders) link.run(resolveCustomer(o), o.id);
  });
  db.exec('CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id)');
}

// ---------- thống kê ----------
function pad(n) { return String(n).padStart(2, '0'); }

function stats({ period = 'day', date }) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? String(date) : now().slice(0, 10);
  const [y, m] = d.split('-').map(Number);
  let from, to, series;
  if (period === 'year') {
    from = `${y}-01-01`; to = `${y}-12-31`;
    series = { group: "substr(created_at,1,7)", keys: Array.from({ length: 12 }, (_, i) => `${y}-${pad(i + 1)}`) };
  } else if (period === 'month') {
    const days = new Date(y, m, 0).getDate();
    from = `${y}-${pad(m)}-01`; to = `${y}-${pad(m)}-${pad(days)}`;
    series = { group: "substr(created_at,1,10)", keys: Array.from({ length: days }, (_, i) => `${y}-${pad(m)}-${pad(i + 1)}`) };
  } else {
    period = 'day';
    from = to = d;
    // Ngày: biểu đồ 14 ngày gần nhất tính đến ngày được chọn.
    const keys = [];
    for (let i = 13; i >= 0; i--) {
      const x = new Date(y, m - 1, Number(d.slice(8, 10)) - i);
      keys.push(`${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`);
    }
    series = { group: "substr(created_at,1,10)", keys };
  }
  const range = [from + ' 00:00:00', to + ' 23:59:59'];
  const summary = db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue,
      COALESCE(SUM(paid_amount),0) AS paid,
      COALESCE(SUM(total - paid_amount),0) AS unpaid
    FROM orders WHERE created_at BETWEEN ? AND ?`).get(...range);
  const byMethod = db.prepare(`SELECT method, status, COUNT(*) AS n, COALESCE(SUM(total),0) AS total, COALESCE(SUM(total - paid_amount),0) AS due
    FROM orders WHERE created_at BETWEEN ? AND ? GROUP BY method, status`).all(...range);
  const sFrom = series.keys[0].length === 7 ? series.keys[0] + '-01 00:00:00' : series.keys[0] + ' 00:00:00';
  const lastKey = series.keys[series.keys.length - 1];
  const sTo = lastKey.length === 7 ? `${lastKey}-31 23:59:59` : lastKey + ' 23:59:59';
  const raw = db.prepare(`SELECT ${series.group} AS k, COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue,
      COALESCE(SUM(paid_amount),0) AS paid
    FROM orders WHERE created_at BETWEEN ? AND ? GROUP BY k`).all(sFrom, sTo);
  const map = new Map(raw.map((r) => [r.k, r]));
  const top = db.prepare(`SELECT i.name, SUM(i.qty) AS qty, SUM(i.amount) AS amount FROM order_items i
    JOIN orders o ON o.id = i.order_id WHERE o.created_at BETWEEN ? AND ? GROUP BY lower(i.name) ORDER BY amount DESC LIMIT 8`).all(...range);
  const debt = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total - paid_amount),0) AS total FROM orders WHERE status = 'unpaid'`).get();
  const recent = db.prepare(`SELECT id, code, created_at, customer_name, method, status, total, paid_amount FROM orders
    WHERE created_at BETWEEN ? AND ? ORDER BY created_at DESC LIMIT 8`).all(...range);
  return {
    period, date: d, from, to, summary, byMethod, top, debt, recent,
    series: series.keys.map((k) => ({ key: k, revenue: map.get(k)?.revenue || 0, paid: map.get(k)?.paid || 0, orders: map.get(k)?.orders || 0 })),
  };
}

// ---------- báo cáo theo khoảng ngày ----------
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

function report({ from, to } = {}) {
  const today = now().slice(0, 10);
  from = isDate(from) ? from : today.slice(0, 8) + '01';
  to = isDate(to) ? to : today;
  if (from > to) [from, to] = [to, from];
  const range = [from + ' 00:00:00', to + ' 23:59:59'];
  const summary = db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue, COALESCE(SUM(paid_amount),0) AS paid,
      COALESCE(SUM(total - paid_amount),0) AS due, COUNT(DISTINCT customer_id) AS customers
    FROM orders WHERE created_at BETWEEN ? AND ?`).get(...range);
  summary.items = db.prepare(`SELECT COALESCE(SUM(i.qty),0) AS q FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE o.created_at BETWEEN ? AND ?`).get(...range).q;
  // Tiền thực thu trong kỳ (kể cả thu nợ của đơn cũ), theo ngày thu.
  summary.collected = db.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM order_payments WHERE created_at BETWEEN ? AND ?').get(...range).s;
  const rows = db.prepare(`SELECT substr(created_at,1,10) AS d, COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue, COALESCE(SUM(paid_amount),0) AS paid
    FROM orders WHERE created_at BETWEEN ? AND ? GROUP BY d`).all(...range);
  const map = new Map(rows.map((r) => [r.d, r]));
  const daily = [];
  const days = Math.round((new Date(to) - new Date(from)) / 86400000);
  if (days <= 400) {
    for (let i = 0; i <= days; i++) {
      const x = new Date(from + 'T00:00:00');
      x.setDate(x.getDate() + i);
      const k = `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
      daily.push({ date: k, orders: map.get(k)?.orders || 0, revenue: map.get(k)?.revenue || 0, paid: map.get(k)?.paid || 0 });
    }
  } else daily.push(...rows.map((r) => ({ date: r.d, orders: r.orders, revenue: r.revenue, paid: r.paid })));
  const products = db.prepare(`SELECT i.name, MAX(i.unit) AS unit, SUM(i.qty) AS qty, SUM(i.amount) AS amount, COUNT(DISTINCT i.order_id) AS orders
    FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.created_at BETWEEN ? AND ?
    GROUP BY lower(i.name) ORDER BY amount DESC LIMIT 200`).all(...range);
  const customers = db.prepare(`SELECT COALESCE(c.name, o.customer_name, 'Khách lẻ') AS name, c.phone, COUNT(*) AS orders,
      SUM(o.total) AS revenue, SUM(o.total - o.paid_amount) AS due
    FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.created_at BETWEEN ? AND ?
    GROUP BY COALESCE(CAST(o.customer_id AS TEXT), 'x' || lower(COALESCE(o.customer_name, ''))) ORDER BY revenue DESC LIMIT 200`).all(...range);
  const methods = db.prepare(`SELECT method, COUNT(*) AS n, COALESCE(SUM(total),0) AS total, COALESCE(SUM(paid_amount),0) AS paid
    FROM orders WHERE created_at BETWEEN ? AND ? GROUP BY method`).all(...range);
  return { from, to, summary, daily, products, customers, methods };
}

// ---------- chốt ngày ----------
/** Tổng kết một ngày: tiền mặt, chuyển khoản theo từng QR, thu nợ đơn cũ, đơn còn nợ, nhập hàng. */
function closing(date) {
  const d = isDate(date) ? date : now().slice(0, 10);
  const range = [d + ' 00:00:00', d + ' 23:59:59'];
  const sales = db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue, COALESCE(SUM(paid_amount),0) AS paid,
      COALESCE(SUM(total - paid_amount),0) AS due FROM orders WHERE created_at BETWEEN ? AND ?`).get(...range);
  const byMethod = db.prepare(`SELECT method, COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM orders
    WHERE created_at BETWEEN ? AND ? GROUP BY method`).all(...range);
  // Tiền thu trong ngày, theo hình thức; chuyển khoản tách theo mã QR của đơn.
  const payments = db.prepare(`SELECT p.*, o.code, o.created_at AS order_created, o.customer_name, o.qr_id, q.label AS qr_label
    FROM order_payments p JOIN orders o ON o.id = p.order_id LEFT JOIN bank_qr q ON q.id = o.qr_id
    WHERE p.created_at BETWEEN ? AND ? ORDER BY p.created_at`).all(...range);
  const cash = payments.filter((p) => p.method !== 'transfer');
  const transfer = payments.filter((p) => p.method === 'transfer');
  const byQr = new Map();
  for (const p of transfer) {
    const k = p.qr_id && p.qr_label ? p.qr_id : 0;
    const cur = byQr.get(k) || { qr_id: k || null, label: p.qr_label || 'Không ghi mã QR', n: 0, amount: 0 };
    cur.n++; cur.amount += p.amount;
    byQr.set(k, cur);
  }
  const sum = (list) => list.reduce((s, p) => s + p.amount, 0);
  const oldDebt = payments.filter((p) => p.order_created < range[0]);
  const unpaid = db.prepare(`SELECT id, code, created_at, customer_name, method, total, paid_amount FROM orders
    WHERE created_at BETWEEN ? AND ? AND status = 'unpaid' ORDER BY created_at`).all(...range);
  const receipts = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM stock_receipts WHERE created_at BETWEEN ? AND ?`).get(...range);
  return {
    date: d, sales, byMethod,
    collected: { total: sum(payments), cash: sum(cash), cash_n: cash.length, transfer: sum(transfer), transfer_n: transfer.length, byQr: [...byQr.values()] },
    old_debt: { n: oldDebt.length, amount: sum(oldDebt), list: oldDebt.map((p) => ({ code: p.code, customer_name: p.customer_name, amount: p.amount, method: p.method })) },
    unpaid, receipts,
  };
}

// ---------- cài đặt ----------
const PAPER_KEYS = ['80mm', '58mm', 'custom'];

function getSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) if (r.key in DEFAULT_SETTINGS) out[r.key] = r.value ?? '';
  if (!PAPER_KEYS.includes(out.paper)) out.paper = '80mm'; // chỉ in giấy cuộn (khổ A5 cũ chuyển về 80mm)
  return out;
}

function saveSettings(patch) {
  transaction(() => {
    const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const [k, v] of Object.entries(patch || {})) {
      if (!(k in DEFAULT_SETTINGS)) continue;
      stmt.run(k, k === 'paper' ? (PAPER_KEYS.includes(v) ? v : '80mm') : v === null || v === undefined ? '' : String(v));
    }
  });
  return getSettings();
}

function backupTo(file) {
  if (fs.existsSync(file)) fs.unlinkSync(file);
  db.prepare('VACUUM INTO ?').run(file);
}

/** Toàn bộ bảng dữ liệu (để xuất Excel). Bảng sản phẩm dùng nhãn cột thay cho tên cột nội bộ. */
function exportTables() {
  const labels = new Map(getColumns().map((c) => [c.col, c.label]));
  return db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid`).all().map(({ name }) => {
    const columns = db.prepare(`PRAGMA table_info("${name}")`).all().map((c) => c.name);
    const rows = db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all().map((r) => columns.map((c) => r[c]));
    return { name, columns: name === 'products' ? columns.map((c) => labels.get(c) || c) : columns, rows };
  });
}

// ---------- tài khoản ----------
const USER_FIELDS = 'id, username, name, role, active, created_at, updated_at';
const listUsers = () => db.prepare(`SELECT ${USER_FIELDS} FROM users ORDER BY role, username`).all();
const getUserAuth = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(Number(id)) || null;
const getUserByName = (username) => db.prepare('SELECT * FROM users WHERE username = ?').get(String(username)) || null;
const USER_ROLES = ['owner', 'staff'];

function createUser({ username, name, role, pass_hash }) {
  if (getUserByName(username)) throw httpError(400, `Tên đăng nhập “${username}” đã có`);
  const t = now();
  const r = db.prepare('INSERT INTO users (username, name, role, pass_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(username, String(name || '').trim() || null, USER_ROLES.includes(role) ? role : 'staff', pass_hash, t, t);
  return db.prepare(`SELECT ${USER_FIELDS} FROM users WHERE id = ?`).get(r.lastInsertRowid);
}

/** Sửa tài khoản. Đổi mật khẩu, quyền hoặc khóa thì tăng session_v để đăng xuất các phiên cũ. */
function updateUser(id, patch) {
  const u = getUserAuth(id);
  if (!u) throw httpError(404, 'Không tìm thấy tài khoản');
  const next = {
    name: patch.name !== undefined ? String(patch.name || '').trim() || null : u.name,
    role: patch.role !== undefined && USER_ROLES.includes(patch.role) ? patch.role : u.role,
    active: patch.active !== undefined ? (patch.active ? 1 : 0) : u.active,
    pass_hash: patch.pass_hash || u.pass_hash,
  };
  const bump = next.role !== u.role || next.active !== u.active || next.pass_hash !== u.pass_hash;
  db.prepare('UPDATE users SET name = ?, role = ?, active = ?, pass_hash = ?, session_v = session_v + ?, updated_at = ? WHERE id = ?')
    .run(next.name, next.role, next.active, next.pass_hash, bump ? 1 : 0, now(), u.id);
  return db.prepare(`SELECT ${USER_FIELDS} FROM users WHERE id = ?`).get(u.id);
}

function deleteUser(id) {
  const r = db.prepare('DELETE FROM users WHERE id = ?').run(Number(id));
  if (!r.changes) throw httpError(404, 'Không tìm thấy tài khoản');
  return { ok: true };
}

// ---------- khôi phục từ bản sao lưu ----------
const REQUIRED_TABLES = ['products', 'product_columns', 'orders', 'order_items', 'settings'];

function countRows(conn, schema = 'main') {
  const tables = conn.prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all().map((t) => t.name);
  const n = (t) => (tables.includes(t) ? Number(conn.prepare(`SELECT COUNT(*) AS n FROM ${schema}."${t}"`).get().n) : 0);
  const last = tables.includes('orders') ? conn.prepare(`SELECT MAX(created_at) AS d FROM ${schema}.orders`).get().d : null;
  return {
    tables, last_order_at: last || null,
    counts: { products: n('products'), orders: n('orders'), customers: n('customers'), payments: n('order_payments'), receipts: n('stock_receipts'), qr: n('bank_qr') },
  };
}

/** Kiểm tra file .db tải lên: đúng SQLite, nguyên vẹn, có các bảng của ứng dụng. Trả về tóm tắt để xác nhận. */
function inspectBackup(file) {
  let src;
  try {
    src = new DatabaseSync(file, { readOnly: true });
    const check = src.prepare('PRAGMA quick_check').get();
    if (Object.values(check)[0] !== 'ok') throw new Error('hỏng');
    const info = countRows(src);
    const missing = REQUIRED_TABLES.filter((t) => !info.tables.includes(t));
    if (missing.length) throw httpError(400, `File không phải bản sao lưu của ứng dụng (thiếu bảng ${missing.join(', ')})`);
    const store = info.tables.includes('settings') ? src.prepare(`SELECT value FROM settings WHERE key = 'store_name'`).get()?.value : null;
    return { ...info, store_name: store || null };
  } catch (e) {
    if (e.status) throw e;
    throw httpError(400, 'File không phải cơ sở dữ liệu SQLite hợp lệ hoặc đã bị hỏng');
  } finally {
    try { src?.close(); } catch { /* bỏ qua */ }
  }
}

/** Dữ liệu hiện tại, để so sánh với bản sắp khôi phục. */
function currentSummary() {
  const info = countRows(db);
  return { ...info, store_name: getSettings().store_name };
}

/**
 * Thay toàn bộ dữ liệu bằng bản sao lưu (ngay trên kết nối đang mở, trong một giao dịch).
 * Trước đó lưu một bản an toàn của dữ liệu hiện tại vào thư mục dữ liệu. Trả về tên file bản an toàn.
 */
function restoreFrom(file) {
  inspectBackup(file);
  const stamp = now().replace(/[: ]/g, '-');
  const safety = path.join(DATA_DIR, `store.before-restore-${stamp}.db`);
  backupTo(safety);
  db.exec('PRAGMA foreign_keys = OFF');
  db.prepare(`ATTACH DATABASE ? AS src`).run(file);
  try {
    transaction(() => {
      const mine = db.prepare(`SELECT type, name FROM main.sqlite_master WHERE type IN ('view','trigger','table') AND name NOT LIKE 'sqlite_%'`).all();
      for (const o of mine.filter((x) => x.type !== 'table')) db.exec(`DROP ${o.type.toUpperCase()} IF EXISTS main."${o.name}"`);
      for (const o of mine.filter((x) => x.type === 'table')) db.exec(`DROP TABLE IF EXISTS main."${o.name}"`);
      const theirs = db.prepare(`SELECT type, name, sql FROM src.sqlite_master
        WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, rowid`).all();
      for (const t of theirs.filter((x) => x.type === 'table')) {
        db.exec(t.sql);
        db.exec(`INSERT INTO main."${t.name}" SELECT * FROM src."${t.name}"`);
      }
      for (const o of theirs.filter((x) => x.type !== 'table')) db.exec(o.sql);
      const hasSeq = (schema) => db.prepare(`SELECT 1 FROM ${schema}.sqlite_master WHERE name = 'sqlite_sequence'`).get();
      if (hasSeq('main') && hasSeq('src')) {
        db.exec('DELETE FROM main.sqlite_sequence');
        db.exec('INSERT INTO main.sqlite_sequence (name, seq) SELECT name, seq FROM src.sqlite_sequence');
      }
    });
  } finally {
    db.exec('DETACH DATABASE src');
    db.exec('PRAGMA foreign_keys = ON');
  }
  // Bản sao lưu cũ có thể thiếu bảng/cột mới: chạy lại khởi tạo và các bước nâng cấp.
  migrate();
  return { safety: path.basename(safety), ...currentSummary() };
}

function migrate() {
  db.exec(SCHEMA);
  seedDefaultColumns();
  migrateCustomers();
  migratePayments();
  migrateListPrice();
  migrateBillDiscount();
}

/** Giá niêm yết lúc bán, để hóa đơn hiện giảm giá (gạch giá cũ). */
/** Chiết khấu tổng bill: mức trừ cho mỗi sản phẩm và số tiền chiết khấu của đơn. */
function migrateBillDiscount() {
  const cols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  if (!cols.includes('discount_rate')) db.exec('ALTER TABLE orders ADD COLUMN discount_rate REAL');
  if (!cols.includes('discount')) db.exec('ALTER TABLE orders ADD COLUMN discount REAL NOT NULL DEFAULT 0');
}

function migrateListPrice() {
  if (db.prepare('PRAGMA table_info(order_items)').all().some((c) => c.name === 'list_price')) return;
  db.exec('ALTER TABLE order_items ADD COLUMN list_price REAL');
}

migrate();

module.exports = {
  conn: db, DB_PATH, DATA_DIR, ROLES, now, httpError, parseNumber,
  getColumns, roleColumn, addColumn, updateColumn, reorderColumns, dropColumn,
  listProducts, getProduct, createProduct, updateProduct, deleteProducts, mergeProducts, restoreMerge, productUsage, adjustStock, stockMoves, importProducts,
  listQr, getQr, saveQr, deleteQr, editOrder, restoreEditedOrder, productSheetValues, syncProductsFromSheet,
  PAY_METHODS, addPayment, deletePayment, restoreOrderPayments, paymentSnapshot,
  debtSummary, debtOrders, collectDebt, restoreDebt,
  listReceipts, getReceipt, listSuppliers, createReceipt, deleteReceipt, restoreReceipt,
  createOrder, getOrder, updateOrder, bulkStatus, restoreStatus, deleteOrder, restoreOrder, deleteOrders, restoreOrders, markPrinted, listOrders, orderCounts,
  listCustomers, customerDetail, createCustomer, updateCustomer, deleteCustomer, restoreCustomer,
  stats, report, closing, getSettings, saveSettings, backupTo,
  exportTables, inspectBackup, currentSummary, restoreFrom,
  listUsers, getUserAuth, getUserByName, createUser, updateUser, deleteUser,
};
