'use strict';
// Google Sheet sản phẩm: một bảng tính riêng (không phải Sheet sao lưu) để chủ cửa hàng nhập / sửa sản phẩm.
//  - Ghi lên Sheet (push): tab "Sản phẩm" = cột ID + các cột sản phẩm (trừ tồn kho), mỗi sản phẩm một dòng; kèm tab "Hướng dẫn".
//  - Cập nhật từ Sheet (pull): đọc tab "Sản phẩm", sửa / thêm sản phẩm trong app, rồi ghi lại Sheet để dòng mới có ID.
// Dùng chung service account với Sheet sao lưu: người dùng chia sẻ bảng tính cho email service account quyền Người chỉnh sửa.
const db = require('./db');
const sheets = require('./sheets');

const TAB = 'Sản phẩm';
const HELP_TAB = 'Hướng dẫn';
const colName = (i) => { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
const a1 = (tab, cell = 'A1') => `'${tab.replace(/'/g, "''")}'!${cell}`;

/** Lấy ID bảng tính từ link (…/spreadsheets/d/<id>/edit…) hoặc từ chính ID. */
function sheetIdFrom(url) {
  const s = String(url || '').trim();
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/) || s.match(/^([a-zA-Z0-9_-]{20,})$/);
  return m ? m[1] : null;
}

function currentId() {
  return sheetIdFrom(db.getSettings().product_sheet_url);
}

function info() {
  const id = currentId();
  return { url: id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : null, email: sheets.serviceEmail(), error: state.lastError };
}

function needSetup(id) {
  if (!sheets.serviceEmail()) throw db.httpError(400, 'Máy chủ chưa cấu hình Google service account nên chưa dùng được Google Sheet');
  if (!id) throw db.httpError(400, 'Chưa gắn link Google Sheet sản phẩm');
}

const api = (id, method, path, body) => sheets.callSheet(id, method, path, body).catch((e) => { throw db.httpError(502, e.message); });

async function tabsOf(id) {
  const meta = await api(id, 'GET', '?fields=properties.title,sheets.properties(sheetId,title,index)');
  return { title: meta.properties?.title, tabs: meta.sheets.map((s) => s.properties) };
}

const HELP = [
  ['HƯỚNG DẪN NHẬP SẢN PHẨM'],
  [''],
  ['1. Sửa sản phẩm có sẵn: sửa trực tiếp ô cần đổi ở tab "Sản phẩm" (tên, ĐVT, giá…).'],
  ['2. Thêm sản phẩm mới: điền vào dòng trống (cuối bảng hoặc chèn giữa đều được).'],
  ['3. Cột ID là số thứ tự: đánh lại (1, 2, 3…) thoải mái, app nhận ra sản phẩm theo Tên + ĐVT và đổi số theo Sheet.'],
  ['   Dòng mới có thể để trống ID, app tự điền số. Mỗi số chỉ dùng cho một dòng.'],
  ['   Lưu ý: không vừa đổi tên / ĐVT vừa đánh lại ID của cùng một dòng trong một lần (app sẽ hiểu là sản phẩm mới).'],
  ['4. Giá chỉ nhập số, vd 46000 (không cần chữ "đ").'],
  ['5. Điền xong: vào app › Sản phẩm › bấm "Cập nhật từ Sheet" để đưa vào app.'],
  ['6. Xóa sản phẩm: xóa cả dòng trên Sheet; khi bấm "Cập nhật từ Sheet" app sẽ hỏi rồi xóa sản phẩm đó trong app.'],
  ['   Thêm / sửa / xóa sản phẩm ngay trong app thì Sheet cũng tự cập nhật theo.'],
  ['7. Tồn kho không có trên Sheet: nhập / kiểm kê tồn trong app.'],
  ['8. Không đổi tên dòng tiêu đề (dòng 1); muốn thêm cột mới thì tạo cột trong app (Quản lý cột) rồi bấm "Ghi lên Sheet".'],
];

/** Ghi toàn bộ danh sách sản phẩm hiện có lên Sheet (ghi đè tab "Sản phẩm"). */
async function push(id = currentId()) {
  needSetup(id);
  const { header, rows, roles } = db.productSheetValues();
  let { tabs } = await tabsOf(id);
  const add = [TAB, HELP_TAB].filter((t) => !tabs.some((x) => x.title === t));
  if (add.length) {
    await api(id, 'POST', ':batchUpdate', { requests: add.map((title) => ({ addSheet: { properties: { title, index: title === TAB ? 0 : 1 } } })) });
    // Bảng tính mới tạo có sẵn tab trống "Sheet1" / "Trang tính1": bỏ đi cho gọn nếu không có dữ liệu.
    const fresh = (await tabsOf(id)).tabs;
    const extra = fresh.filter((t) => ![TAB, HELP_TAB].includes(t.title) && /^(sheet|trang tính)\s*1$/i.test(t.title));
    for (const t of extra) {
      const v = await api(id, 'GET', `/values/${encodeURIComponent(a1(t.title, 'A1:Z50'))}`);
      if (!v.values?.length && fresh.length > 1) await api(id, 'POST', ':batchUpdate', { requests: [{ deleteSheet: { sheetId: t.sheetId } }] });
    }
    tabs = (await tabsOf(id)).tabs;
  }
  const tab = tabs.find((t) => t.title === TAB);
  await api(id, 'POST', `/values/${encodeURIComponent(a1(TAB, 'A:ZZ'))}:clear`, {});
  await api(id, 'POST', '/values:batchUpdate', {
    valueInputOption: 'RAW',
    data: [{ range: a1(TAB), values: [header, ...rows] }, { range: a1(HELP_TAB), values: HELP }],
  });
  const ncol = header.length;
  const priceIdx = roles.findIndex((r) => r === 'price');
  const help = tabs.find((t) => t.title === HELP_TAB);
  await api(id, 'POST', ':batchUpdate', {
    requests: [
      { updateSheetProperties: { properties: { sheetId: tab.sheetId, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } },
      // Tiêu đề in đậm, nền xám; cột ID (số thứ tự) nền xám nhạt.
      { repeatCell: { range: { sheetId: tab.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: ncol },
        cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.85, green: 0.92, blue: 0.85 } } }, fields: 'userEnteredFormat(textFormat,backgroundColor)' } },
      { repeatCell: { range: { sheetId: tab.sheetId, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 },
        cell: { userEnteredFormat: { backgroundColor: { red: 0.94, green: 0.94, blue: 0.94 }, textFormat: { foregroundColor: { red: 0.4, green: 0.4, blue: 0.4 } } } }, fields: 'userEnteredFormat(backgroundColor,textFormat)' } },
      ...(priceIdx >= 0 ? [{ repeatCell: { range: { sheetId: tab.sheetId, startRowIndex: 1, startColumnIndex: priceIdx + 1, endColumnIndex: priceIdx + 2 },
        cell: { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '#,##0' } } }, fields: 'userEnteredFormat.numberFormat' } }] : []),
      { updateCells: { range: { sheetId: tab.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 },
        rows: [{ values: [{ note: 'Số thứ tự sản phẩm. Có thể đánh lại 1, 2, 3… (mỗi số một dòng). Dòng mới để trống thì app tự điền.' }] }], fields: 'note' } },
      { autoResizeDimensions: { dimensions: { sheetId: tab.sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: ncol } } },
      { repeatCell: { range: { sheetId: help.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 },
        cell: { userEnteredFormat: { textFormat: { bold: true, fontSize: 13 } } }, fields: 'userEnteredFormat.textFormat' } },
    ],
  });
  setKnown(rows.map((r) => r[0]));
  return { ...info(), count: rows.length, pushedAt: db.now() };
}

// ---------- sản phẩm đang có trên Sheet ----------
function getKnown() {
  return new Set(String(db.getSettings().product_sheet_ids || '').split(',').map(Number).filter((n) => n > 0));
}
function setKnown(ids) {
  db.saveSettings({ product_sheet_ids: [...new Set([...ids].map(Number).filter((n) => n > 0))].sort((a, b) => a - b).join(',') });
}

/** Đọc tab sản phẩm: tiêu đề, vị trí cột ID và dòng của từng ID. */
async function readTab(id) {
  const { tabs } = await tabsOf(id);
  const tab = tabs.find((t) => t.title === TAB) || tabs.slice().sort((a, b) => a.index - b.index)[0];
  const r = await api(id, 'GET', `/values/${encodeURIComponent(a1(tab.title, 'A:ZZ'))}?valueRenderOption=UNFORMATTED_VALUE`);
  const values = r.values || [];
  const header = (values[0] || []).map((h) => String(h ?? '').trim());
  const idIdx = header.findIndex((h) => ['id', 'ma he thong'].includes(norm(h)));
  const rowOf = new Map();
  values.forEach((row, i) => { if (i && idIdx >= 0 && Number(row[idIdx]) > 0) rowOf.set(Number(row[idIdx]), i + 1); });
  return { tab, values, header, idIdx, rowOf };
}

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();

/** Một sản phẩm thành một dòng theo đúng thứ tự cột tiêu đề trên Sheet. */
function rowFor(p, header, idIdx) {
  const byLabel = new Map(db.getColumns().filter((c) => c.role !== 'stock').map((c) => [norm(c.label), c]));
  return header.map((h, i) => {
    if (i === idIdx) return p.id;
    const c = byLabel.get(norm(h));
    const v = c ? p[c.col] : '';
    return v === null || v === undefined ? '' : v;
  });
}

/**
 * Đưa thay đổi trong app lên Sheet: upsert = sản phẩm thêm / sửa (sửa đúng dòng, chưa có thì thêm cuối),
 * remove = sản phẩm đã xóa (xóa hẳn dòng). Chạy nền, lần lượt từng việc để số dòng không lệch nhau.
 */
let queue = Promise.resolve();
const state = { lastError: null };
function mirror(change) {
  const id = currentId();
  if (!id || !sheets.serviceEmail()) return Promise.resolve();
  queue = queue.then(() => applyMirror(id, change)).then(() => { state.lastError = null; }, (e) => {
    state.lastError = e.message;
    console.error('  Google Sheet sản phẩm:', e.message);
  });
  return queue;
}

async function applyMirror(id, { upsert = [], remove = [] }) {
  const { tab, values, header, idIdx, rowOf } = await readTab(id);
  if (idIdx < 0 || !header.length) return;
  const data = [];
  let end = values.length;
  const known = getKnown();
  for (const pid of upsert) {
    const p = db.getProduct(pid);
    if (!p) continue;
    const line = rowOf.get(p.id) || ++end;
    rowOf.set(p.id, line);
    data.push({ range: a1(tab.title, `A${line}`), values: [rowFor(p, header, idIdx)] });
    known.add(p.id);
  }
  if (data.length) await api(id, 'POST', '/values:batchUpdate', { valueInputOption: 'RAW', data });
  const lines = remove.map((pid) => { known.delete(Number(pid)); return rowOf.get(Number(pid)); }).filter(Boolean).sort((a, b) => b - a);
  if (lines.length) {
    await api(id, 'POST', ':batchUpdate', {
      requests: lines.map((line) => ({ deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: line - 1, endIndex: line } } })),
    });
  }
  setKnown(known);
}

/**
 * Đọc tab "Sản phẩm" trên Sheet và cập nhật vào app. Sau đó chỉ điền ID vào các dòng vừa thêm,
 * không ghi đè cả Sheet: dòng bị lỗi (thiếu tên, giá không phải số) vẫn còn để người dùng sửa lại.
 */
async function pull() {
  const id = currentId();
  needSetup(id);
  await queue; // chờ các thay đổi từ app ghi xong lên Sheet
  const { tab, values } = await readTab(id);
  const { newIds, idColumn, seen, dupLines, moved, ...stats } = db.syncProductsFromSheet(values);
  // Sản phẩm từng có trên Sheet mà nay không còn dòng = người dùng đã xóa dòng: hỏi trước khi xóa trong app.
  // Sản phẩm chưa từng lên Sheet (thêm trong app lúc Sheet lỗi) thì thêm vào cuối Sheet.
  // ID trong app vừa đổi theo số trên Sheet: đổi luôn danh sách sản phẩm đã có trên Sheet.
  const map = new Map(moved);
  const known = new Set([...getKnown()].map((pid) => map.get(pid) || pid));
  const onSheet = new Set(seen);
  const removed = [];
  const appOnly = [];
  for (const p of db.listProducts()) {
    if (onSheet.has(p.id)) continue;
    if (known.has(p.id)) removed.push(p.id); else appOnly.push(p.id);
  }
  setKnown([...onSheet, ...removed]);
  let pushError = null;
  if (newIds.length && idColumn >= 0) {
    const col = colName(idColumn);
    try {
      await api(id, 'POST', '/values:batchUpdate', {
        valueInputOption: 'RAW',
        data: newIds.map((n) => ({ range: a1(tab.title, `${col}${n.line}`), values: [[n.id]] })),
      });
    } catch (e) { pushError = e.message; }
  }
  // Dòng trùng hệt một dòng phía trên (cùng Tên + ĐVT, cùng thông tin): xóa bớt, từ dưới lên để số dòng không lệch.
  let dupRemoved = 0;
  if (dupLines.length) {
    try {
      await api(id, 'POST', ':batchUpdate', {
        requests: [...dupLines].sort((a, b) => b - a).map((line) => ({ deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: line - 1, endIndex: line } } })),
      });
      dupRemoved = dupLines.length;
    } catch (e) { pushError = pushError || e.message; }
  }
  if (appOnly.length) await mirror({ upsert: appOnly });
  if (state.lastError) pushError = pushError || state.lastError;
  const nameOf = (p) => { const c = db.roleColumn('name'); return c ? p[c.col] : `#${p.id}`; };
  return { ...stats, pushError, dupRemoved, appended: appOnly.length, removed: removed.map((pid) => ({ id: pid, name: nameOf(db.getProduct(pid)) })) };
}

/** Sau khi người dùng xác nhận: xóa trong app các sản phẩm đã bị xóa dòng trên Sheet, hoặc giữ lại (ghi lại lên Sheet). */
async function resolveRemoved({ remove = [], keep = [] } = {}) {
  const ids = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0 && db.getProduct(n));
  const del = ids(remove);
  const back = ids(keep);
  if (del.length) {
    db.deleteProducts(del);
    const known = getKnown();
    for (const pid of del) known.delete(pid);
    setKnown(known);
  }
  if (back.length) await mirror({ upsert: back });
  return { deleted: del.length, kept: back.length, error: state.lastError };
}

/**
 * Gắn link Sheet: kiểm tra quyền rồi ghi danh sách sản phẩm hiện có lên làm mẫu.
 * Sheet đã có dữ liệu ở tab "Sản phẩm" (gắn lại link cũ) thì giữ nguyên, không ghi đè phần người dùng đang điền.
 */
async function connect(url) {
  const raw = String(url || '').trim();
  if (!raw) { db.saveSettings({ product_sheet_url: '' }); return info(); }
  const id = sheetIdFrom(raw);
  if (!id) throw db.httpError(400, 'Link không phải Google Sheet (dạng https://docs.google.com/spreadsheets/d/…)');
  needSetup(id);
  const { tabs } = await tabsOf(id); // báo lỗi quyền truy cập trước khi lưu link
  db.saveSettings({ product_sheet_url: `https://docs.google.com/spreadsheets/d/${id}/edit` });
  if (tabs.some((t) => t.title === TAB)) {
    const t = await readTab(id);
    if (t.values.length > 1) { setKnown(t.rowOf.keys()); return { ...info(), count: null, kept: true }; }
  }
  return push(id);
}

module.exports = { info, connect, push, pull, resolveRemoved, mirror, sheetIdFrom };
