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
  return { url: id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : null, email: sheets.serviceEmail() };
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
  ['2. Thêm sản phẩm mới: điền vào dòng trống cuối bảng, ĐỂ TRỐNG cột ID.'],
  ['3. Không sửa / không xóa số ở cột ID: app dùng số này để biết dòng là sản phẩm nào.'],
  ['4. Giá chỉ nhập số, vd 46000 (không cần chữ "đ").'],
  ['5. Điền xong: vào app › Sản phẩm › bấm "Cập nhật từ Sheet" để đưa vào app.'],
  ['6. Xóa dòng trên Sheet KHÔNG xóa sản phẩm trong app: muốn xóa thì xóa trong app.'],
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
      // Tiêu đề in đậm, nền xám; cột ID nền xám nhạt để nhắc không sửa.
      { repeatCell: { range: { sheetId: tab.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: ncol },
        cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.85, green: 0.92, blue: 0.85 } } }, fields: 'userEnteredFormat(textFormat,backgroundColor)' } },
      { repeatCell: { range: { sheetId: tab.sheetId, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 },
        cell: { userEnteredFormat: { backgroundColor: { red: 0.94, green: 0.94, blue: 0.94 }, textFormat: { foregroundColor: { red: 0.4, green: 0.4, blue: 0.4 } } } }, fields: 'userEnteredFormat(backgroundColor,textFormat)' } },
      ...(priceIdx >= 0 ? [{ repeatCell: { range: { sheetId: tab.sheetId, startRowIndex: 1, startColumnIndex: priceIdx + 1, endColumnIndex: priceIdx + 2 },
        cell: { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '#,##0' } } }, fields: 'userEnteredFormat.numberFormat' } }] : []),
      { updateCells: { range: { sheetId: tab.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 },
        rows: [{ values: [{ note: 'Mã nội bộ của app. Không sửa. Dòng thêm mới thì để trống ô này.' }] }], fields: 'note' } },
      { autoResizeDimensions: { dimensions: { sheetId: tab.sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: ncol } } },
      { repeatCell: { range: { sheetId: help.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 },
        cell: { userEnteredFormat: { textFormat: { bold: true, fontSize: 13 } } }, fields: 'userEnteredFormat.textFormat' } },
    ],
  });
  return { ...info(), count: rows.length, pushedAt: db.now() };
}

/**
 * Đọc tab "Sản phẩm" trên Sheet và cập nhật vào app. Sau đó chỉ điền ID vào các dòng vừa thêm,
 * không ghi đè cả Sheet: dòng bị lỗi (thiếu tên, giá không phải số) vẫn còn để người dùng sửa lại.
 */
async function pull() {
  const id = currentId();
  needSetup(id);
  const { tabs } = await tabsOf(id);
  const tab = tabs.find((t) => t.title === TAB) || tabs.slice().sort((a, b) => a.index - b.index)[0];
  const r = await api(id, 'GET', `/values/${encodeURIComponent(a1(tab.title, 'A:ZZ'))}?valueRenderOption=UNFORMATTED_VALUE`);
  const { newIds, idColumn, ...stats } = db.syncProductsFromSheet(r.values || []);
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
  return { ...stats, pushError };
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
    const v = await api(id, 'GET', `/values/${encodeURIComponent(a1(TAB, 'A1:A3'))}`);
    if ((v.values || []).length > 1) return { ...info(), count: null, kept: true };
  }
  return push(id);
}

module.exports = { info, connect, push, pull, sheetIdFrom };
