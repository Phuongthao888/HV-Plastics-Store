'use strict';
// Lưu trữ bền vững bằng Google Sheets.
// SQLite vẫn là nơi xử lý chính; Google Sheet là bản lưu lâu dài:
//  - Khởi động: tải toàn bộ dữ liệu từ Sheet dựng lại file SQLite (restore).
//  - Sau mỗi thay đổi: chụp các bảng SQLite và ghi lên Sheet (mỗi bảng một tab, chỉ ghi tab có thay đổi).
// Dùng cho môi trường không có ổ đĩa bền vững (Render gói Free). Không dùng thư viện ngoài.
const crypto = require('node:crypto');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { DATA_DIR, DB_PATH } = require('./paths');

const SHEET_ID = (process.env.GOOGLE_SHEET_ID || '').trim();
const SCHEMA_TAB = '_schema';
const BLOB_TAB = '_blobs';
const CELL_MAX = 40000; // Google giới hạn 50.000 ký tự/ô; chuỗi dài hơn (ảnh QR base64) được cắt ra tab _blobs.
const BLOB_PREFIX = '@@blob:';
const DEBOUNCE_MS = 3000;
const MIN_INTERVAL_MS = 5000; // Hạn mức Sheets API: 60 lần ghi/phút.
const RETRY_MS = 30000;

const state = {
  enabled: Boolean(SHEET_ID),
  lastSyncAt: null,
  lastError: null,
  pending: false,
  syncing: null,
  timer: null,
  lastRun: 0,
  hashes: new Map(),
};

// ---------- xác thực service account (JWT RS256) ----------
let credentials = null;
function loadCredentials() {
  if (credentials) return credentials;
  let raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  const file = process.env.GOOGLE_SERVICE_ACCOUNT_FILE;
  if (!raw && file) raw = fs.readFileSync(file, 'utf8');
  if (!raw) throw new Error('Thiếu GOOGLE_SERVICE_ACCOUNT_JSON hoặc GOOGLE_SERVICE_ACCOUNT_FILE');
  // Nhập nhầm đường dẫn thay cho nội dung: đọc file nếu có (vd Secret File của Render ở /etc/secrets/...).
  if (!raw.trim().startsWith('{')) {
    const p = raw.trim();
    if (!fs.existsSync(p)) {
      throw new Error(`GOOGLE_SERVICE_ACCOUNT_JSON phải là toàn bộ nội dung file JSON (bắt đầu bằng "{"), không phải đường dẫn. Không tìm thấy file "${p}" trên máy chủ.`);
    }
    raw = fs.readFileSync(p, 'utf8');
  }
  let j;
  try { j = JSON.parse(raw); } catch { throw new Error('Nội dung service account không phải JSON hợp lệ: hãy dán nguyên văn cả file .json'); }
  if (!j.client_email || !j.private_key) throw new Error('File service account không có client_email / private_key');
  credentials = { email: j.client_email, key: j.private_key.replace(/\\n/g, '\n') };
  return credentials;
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');
let token = null;

async function getToken() {
  if (token && token.exp - 60 > Date.now() / 1000) return token.value;
  const { email, key } = loadCredentials();
  const iat = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: email, scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600,
  }));
  const sig = b64url(crypto.sign('RSA-SHA256', Buffer.from(`${head}.${claim}`), key));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google từ chối đăng nhập service account: ${data.error_description || data.error || res.status}`);
  token = { value: data.access_token, exp: iat + (data.expires_in || 3600) };
  return token.value;
}

async function gapi(method, path, body) {
  return callSheet(SHEET_ID, method, path, body);
}

/** Gọi Google Sheets API cho bảng tính spreadsheetId (cần chia sẻ cho email service account quyền Người chỉnh sửa). */
async function callSheet(spreadsheetId, method, path, body) {
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await getToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.error?.message || res.statusText;
    const hint = res.status === 403 || res.status === 404 ? ' (đã chia sẻ Sheet cho email service account với quyền Người chỉnh sửa chưa?)' : '';
    throw new Error(`Google Sheets ${res.status}: ${msg}${hint}`);
  }
  return data;
}

const a1 = (tab, cell = 'A1') => `'${tab.replace(/'/g, "''")}'!${cell}`;

async function getTabs() {
  const meta = await gapi('GET', '?fields=sheets.properties(sheetId,title,gridProperties)');
  return new Map(meta.sheets.map((s) => [s.properties.title, s.properties]));
}

// ---------- tải về (restore) ----------
function decodeRows(values) {
  const [header = [], ...rows] = values || [];
  return { header, rows: rows.map((r) => header.map((_, i) => (r[i] === undefined || r[i] === '' ? null : r[i]))) };
}

/**
 * Gọi trước khi mở SQLite. Trả về:
 *  'disabled' — không cấu hình Sheet; 'empty' — Sheet chưa có dữ liệu (sẽ đẩy dữ liệu hiện có lên);
 *  'restored' — đã dựng lại store.db từ Sheet.
 * Lỗi mạng/quyền sẽ ném ra để máy chủ không chạy với dữ liệu rỗng rồi ghi đè lên Sheet.
 */
async function restore() {
  if (!state.enabled) return 'disabled';
  const tabs = await getTabs();
  if (!tabs.has(SCHEMA_TAB)) return 'empty';
  const schemaRes = await gapi('GET', `/values/${encodeURIComponent(a1(SCHEMA_TAB, 'A:D'))}?valueRenderOption=UNFORMATTED_VALUE`);
  const schema = decodeRows(schemaRes.values).rows.map(([type, name, tbl, sql]) => ({ type, name, tbl, sql }));
  const tables = schema.filter((s) => s.type === 'table');
  if (!tables.length) return 'empty';

  const ranges = [...tables.map((t) => t.name), BLOB_TAB].filter((n) => tabs.has(n));
  const qs = ranges.map((r) => 'ranges=' + encodeURIComponent(a1(r, 'A:ZZZ'))).join('&');
  const got = await gapi('GET', `/values:batchGet?${qs}&valueRenderOption=UNFORMATTED_VALUE`);
  const byTab = new Map(ranges.map((r, i) => [r, decodeRows(got.valueRanges[i]?.values)]));

  const blobs = new Map();
  for (const [id, part, chunk] of byTab.get(BLOB_TAB)?.rows || []) {
    if (!blobs.has(id)) blobs.set(id, []);
    blobs.get(id)[Number(part)] = chunk ?? '';
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_PATH + '.restore';
  for (const f of [tmp, tmp + '-wal', tmp + '-shm']) fs.rmSync(f, { force: true });
  const db = new DatabaseSync(tmp);
  let total = 0;
  try {
    db.exec('PRAGMA foreign_keys = OFF; BEGIN');
    for (const t of tables) db.exec(t.sql);
    for (const t of tables) {
      const data = byTab.get(t.name);
      if (!data || !data.rows.length) continue;
      const info = new Map(db.prepare(`PRAGMA table_info("${t.name}")`).all().map((c) => [c.name, c]));
      const cols = data.header.filter((h) => info.has(h));
      const idx = cols.map((h) => data.header.indexOf(h));
      const stmt = db.prepare(`INSERT INTO "${t.name}" (${cols.map((c) => `"${c}"`).join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
      for (const r of data.rows) {
        const vals = idx.map((i, k) => {
          let v = r[i];
          if (typeof v === 'string' && v.startsWith(BLOB_PREFIX)) v = (blobs.get(v.slice(BLOB_PREFIX.length)) || []).join('');
          if (typeof v === 'boolean') v = v ? 1 : 0;
          const c = info.get(cols[k]);
          if (v === null && c.notnull && c.dflt_value === null && !c.pk) v = '';
          return v;
        });
        stmt.run(...vals);
        total++;
      }
    }
    for (const s of schema) if (s.type === 'index' && s.sql) db.exec(s.sql);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* bỏ qua */ }
    db.close();
    throw new Error(`Không dựng lại được dữ liệu từ Google Sheet: ${e.message}`);
  }
  db.close();

  // Giữ lại bản cũ phòng khi cần, rồi thay bằng bản vừa tải.
  if (fs.existsSync(DB_PATH)) {
    fs.copyFileSync(DB_PATH, DB_PATH.replace(/\.db$/, '.before-restore.db'));
  }
  for (const f of [DB_PATH, DB_PATH + '-wal', DB_PATH + '-shm']) fs.rmSync(f, { force: true });
  fs.renameSync(tmp, DB_PATH);
  console.log(`  Đã tải ${total} dòng dữ liệu từ Google Sheet.`);
  return 'restored';
}

// ---------- đẩy lên (sync) ----------
let conn = null;

function snapshot() {
  const master = conn.prepare(`SELECT type, name, tbl_name AS tbl, sql FROM sqlite_master
    WHERE type IN ('table','index') AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY type DESC, rowid`).all();
  const tabs = new Map();
  const blobRows = [['id', 'part', 'data']];
  tabs.set(SCHEMA_TAB, [['type', 'name', 'tbl', 'sql'], ...master.map((m) => [m.type, m.name, m.tbl, m.sql])]);
  for (const t of master.filter((m) => m.type === 'table')) {
    const cols = conn.prepare(`PRAGMA table_info("${t.name}")`).all().map((c) => c.name);
    const rows = conn.prepare(`SELECT * FROM "${t.name}" ORDER BY rowid`).all();
    const values = [cols];
    rows.forEach((row, ri) => {
      values.push(cols.map((c) => {
        const v = row[c];
        if (v === null || v === undefined) return '';
        if (typeof v === 'string' && v.length > CELL_MAX) {
          const id = `${t.name}.${ri}.${c}`;
          for (let i = 0, p = 0; i < v.length; i += CELL_MAX, p++) blobRows.push([id, p, v.slice(i, i + CELL_MAX)]);
          return BLOB_PREFIX + id;
        }
        return typeof v === 'bigint' ? Number(v) : v;
      }));
    });
    tabs.set(t.name, values);
  }
  tabs.set(BLOB_TAB, blobRows);
  return tabs;
}

const hashOf = (values) => crypto.createHash('sha1').update(JSON.stringify(values)).digest('hex');

async function push() {
  const tabs = snapshot(); // đọc đồng bộ trong một lần nên các bảng luôn nhất quán với nhau
  const changed = [...tabs].filter(([name, values]) => state.hashes.get(name) !== hashOf(values));
  if (!changed.length) return;

  let meta = await getTabs();
  const missing = changed.filter(([name]) => !meta.has(name));
  if (missing.length) {
    await gapi('POST', ':batchUpdate', { requests: missing.map(([title]) => ({ addSheet: { properties: { title } } })) });
    meta = await getTabs();
  }
  await gapi('POST', '/values:batchUpdate', {
    valueInputOption: 'RAW',
    data: changed.map(([name, values]) => ({ range: a1(name), values })),
  });
  // Co lưới mỗi tab về đúng kích thước dữ liệu: xóa phần thừa khi bảng ít dòng/cột hơn lần trước.
  await gapi('POST', ':batchUpdate', {
    requests: changed.map(([name, values]) => ({
      updateSheetProperties: {
        properties: {
          sheetId: meta.get(name).sheetId,
          gridProperties: {
            rowCount: Math.max(values.length, 1),
            columnCount: Math.max(...values.map((r) => r.length), 1),
            frozenRowCount: values.length > 1 ? 1 : 0,
          },
        },
        fields: 'gridProperties(rowCount,columnCount,frozenRowCount)',
      },
    })),
  });
  for (const [name, values] of changed) state.hashes.set(name, hashOf(values));
}

function run() {
  if (state.syncing) return state.syncing;
  clearTimeout(state.timer);
  state.timer = null;
  state.pending = false;
  state.lastRun = Date.now();
  state.syncing = push()
    .then(() => { state.lastSyncAt = new Date().toISOString(); state.lastError = null; })
    .catch((e) => {
      state.lastError = e.message;
      state.pending = true;
      console.error('[Google Sheet] Đồng bộ lỗi, sẽ thử lại:', e.message);
      state.timer = setTimeout(run, RETRY_MS);
    })
    .finally(() => {
      state.syncing = null;
      if (state.pending && !state.timer) schedule();
    });
  return state.syncing;
}

/** Gọi sau mỗi thao tác ghi dữ liệu. Gom nhiều thay đổi liên tiếp thành một lần ghi. */
function schedule() {
  if (!state.enabled) return;
  state.pending = true;
  if (state.syncing || state.timer) return;
  const wait = Math.max(DEBOUNCE_MS, state.lastRun + MIN_INTERVAL_MS - Date.now());
  state.timer = setTimeout(run, wait);
}

/** Ghi ngay mọi thay đổi còn chờ (dùng khi tắt máy chủ). */
async function flush() {
  if (!state.enabled) return;
  if (state.syncing) await state.syncing;
  if (state.pending) await run();
}

/** Gọi sau khi SQLite đã mở. restored=true: Sheet đang khớp với dữ liệu, chỉ ghi nhận mốc so sánh. */
async function start(dbConn, result) {
  conn = dbConn;
  if (!state.enabled) return;
  if (result === 'restored') {
    for (const [name, values] of snapshot()) state.hashes.set(name, hashOf(values));
    state.lastSyncAt = new Date().toISOString();
  } else {
    console.log('  Google Sheet đang trống: đẩy dữ liệu hiện có lên…');
    await run();
    if (state.lastError) throw new Error(state.lastError);
  }
}

function status() {
  return {
    enabled: state.enabled,
    sheetUrl: state.enabled ? `https://docs.google.com/spreadsheets/d/${SHEET_ID}` : null,
    lastSyncAt: state.lastSyncAt,
    pending: state.pending || Boolean(state.syncing),
    error: state.lastError,
  };
}

/** Email service account (để người dùng chia sẻ Sheet cho nó); null nếu máy chủ chưa cấu hình. */
function serviceEmail() {
  try { return loadCredentials().email; } catch { return null; }
}

module.exports = { restore, start, schedule, flush, status, enabled: state.enabled, callSheet, serviceEmail };
