// Bảng kê công nợ của một khách: xem trước, in ra máy in bill (giấy cuộn), tải ảnh PNG hoặc sao chép ảnh để gửi Zalo.
import { esc, fmtDate, toast, modal, download, numberToWords, dueOf } from './utils.js';
import { store } from './store.js';
import { printSlip, rowsHtml } from './printer.js';

const money = (n) => new Intl.NumberFormat('vi-VN').format(Math.round(Number(n) || 0));

function todayText() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const itemsText = (o) => (o.items || []).map((it) => `${it.name} × ${new Intl.NumberFormat('vi-VN').format(it.qty)}`).join(', ');

function defaultQr() {
  return store.qr.find((q) => q.is_default) || store.qr[0] || null;
}

/** HTML bảng kê (dùng invoice.css) cho xem trước, giống ảnh gửi Zalo. */
function renderHtml(c, orders, { items, qr }) {
  const s = store.settings;
  const totalDue = orders.reduce((t, o) => t + dueOf(o), 0);
  const totalAll = orders.reduce((t, o) => t + (Number(o.total) || 0), 0);
  const paid = orders.reduce((t, o) => t + (Number(o.paid_amount) || 0), 0);
  return `<div class="invoice statement">
    <div class="inv-center">
      <div class="inv-store">${esc(s.store_name || '')}</div>
      ${s.store_address ? `<div>${esc(s.store_address)}</div>` : ''}
      ${s.store_phone ? `<div>ĐT: ${esc(s.store_phone)}</div>` : ''}
      <div class="inv-title">BẢNG KÊ CÔNG NỢ</div>
      <div>Ngày lập: ${esc(todayText())}</div>
    </div>
    <div class="st-cust">
      <div>Khách hàng: <b>${esc(c.name)}</b></div>
      ${c.phone ? `<div>SĐT: ${esc(c.phone)}</div>` : ''}
      ${c.address ? `<div>Địa chỉ: ${esc(c.address)}</div>` : ''}
    </div>
    <table class="inv-table st-table">
      <thead><tr><th class="c">STT</th><th>Mã đơn</th><th>Ngày</th><th class="r">Tổng tiền</th><th class="r">Đã trả</th><th class="r">Còn nợ</th></tr></thead>
      <tbody>${orders.map((o, i) => `<tr>
        <td class="c">${i + 1}</td><td>${esc(o.code)}</td><td>${esc(fmtDate(o.created_at, false))}</td>
        <td class="r">${money(o.total)}</td><td class="r">${money(o.paid_amount)}</td><td class="r"><b>${money(dueOf(o))}</b></td></tr>
        ${items && (o.items || []).length ? `<tr class="st-items"><td></td><td colspan="5">${esc(itemsText(o))}</td></tr>` : ''}`).join('')}</tbody>
      <tfoot><tr><td colspan="3">Cộng ${orders.length} đơn</td><td class="r">${money(totalAll)}</td><td class="r">${money(paid)}</td><td class="r">${money(totalDue)}</td></tr></tfoot>
    </table>
    <div class="inv-total" style="margin-top:10px"><span>TỔNG CÒN NỢ</span><span>${money(totalDue)} đ</span></div>
    <div class="inv-words">${esc(numberToWords(totalDue))}</div>
    ${qr ? `<div class="st-qr">
      ${qr.image ? `<img src="${esc(qr.image)}" alt="QR">` : ''}
      <div><div><b>Chuyển khoản thanh toán</b></div>
        ${qr.bank ? `<div>Ngân hàng: <b>${esc(qr.bank)}</b></div>` : ''}
        ${qr.account_no ? `<div>STK: <b>${esc(qr.account_no)}</b></div>` : ''}
        ${qr.account_name ? `<div>Chủ TK: ${esc(qr.account_name)}</div>` : ''}
        <div>Nội dung: <b>${esc(transferNote(c))}</b></div></div>
    </div>` : ''}
    <div class="inv-footer">Quý khách vui lòng đối chiếu và báo lại nếu có sai sót. ${esc(s.invoice_footer || '')}</div>
  </div>`;
}

function transferNote(c) {
  const ascii = String(c.name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
  return `TT CONG NO ${ascii}`.toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

// ---------- ảnh PNG (vẽ trên canvas) ----------
const W = 820; // chiều rộng ảnh (px CSS), nhân 2 cho nét trên điện thoại
const PAD = 36;
const FONT = '"Segoe UI", Arial, sans-serif';

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Vẽ toàn bộ bảng kê. ctx null = chỉ đo chiều cao. */
function paint(ctx, c, orders, { items, qr, qrImg }) {
  const s = store.settings;
  let y = PAD;
  const m = ctx || document.createElement('canvas').getContext('2d');
  const font = (size, weight = 400, style = '') => { m.font = `${style} ${weight} ${size}px ${FONT}`; };
  const text = (t, x, size, { weight = 400, align = 'left', color = '#000', style = '' } = {}) => {
    font(size, weight, style);
    if (ctx) { ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(t, x, y); }
  };
  const wrap = (t, maxW, size, weight = 400) => {
    font(size, weight);
    const words = String(t).split(' ');
    const lines = [];
    let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (m.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
    }
    if (line) lines.push(line);
    return lines;
  };
  const line = (x1, x2, color = '#000', dash = false, width = 1) => {
    if (!ctx) return;
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; if (dash) ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke(); ctx.restore();
  };
  const C = W / 2;
  const R = W - PAD;

  y += 26; text(String(s.store_name || '').toUpperCase(), C, 26, { weight: 800, align: 'center' });
  for (const t of [s.store_address, s.store_phone ? 'ĐT: ' + s.store_phone : ''].filter(Boolean)) { y += 24; text(t, C, 16, { align: 'center' }); }
  y += 40; text('BẢNG KÊ CÔNG NỢ', C, 24, { weight: 800, align: 'center' });
  y += 24; text('Ngày lập: ' + todayText(), C, 15, { align: 'center', color: '#333' });
  y += 34; text('Khách hàng: ', PAD, 17); font(17); const kw = m.measureText('Khách hàng: ').width;
  if (ctx) { font(17, 700); ctx.fillText(c.name, PAD + kw, y); }
  if (c.phone) { y += 24; text('SĐT: ' + c.phone, PAD, 16); }
  if (c.address) for (const l of wrap('Địa chỉ: ' + c.address, W - PAD * 2, 16)) { y += 24; text(l, PAD, 16); }

  // bảng
  const col = { stt: PAD + 18, code: PAD + 46, date: PAD + 230, total: R - 250, paid: R - 125, due: R };
  y += 22; line(PAD, R, '#000', false, 1.5);
  y += 24;
  const th = (t, x, align) => text(t, x, 14, { weight: 700, align });
  th('STT', col.stt, 'center'); th('Mã đơn', col.code, 'left'); th('Ngày', col.date, 'left');
  th('Tổng tiền', col.total, 'right'); th('Đã trả', col.paid, 'right'); th('Còn nợ', col.due, 'right');
  y += 10; line(PAD, R);
  orders.forEach((o, i) => {
    y += 26;
    text(String(i + 1), col.stt, 15, { align: 'center' });
    text(o.code, col.code, 15);
    text(fmtDate(o.created_at, false), col.date, 15);
    text(money(o.total), col.total, 15, { align: 'right' });
    text(money(o.paid_amount), col.paid, 15, { align: 'right', color: '#444' });
    text(money(dueOf(o)), col.due, 15, { weight: 700, align: 'right' });
    if (items && (o.items || []).length) {
      for (const l of wrap(itemsText(o), R - col.code, 13)) { y += 19; text(l, col.code, 13, { color: '#555' }); }
    }
    y += 10; line(PAD, R, '#bbb', true);
  });
  const totalDue = orders.reduce((t, o) => t + dueOf(o), 0);
  y += 26;
  text(`Cộng ${orders.length} đơn`, PAD, 15, { weight: 700 });
  text(money(orders.reduce((t, o) => t + (Number(o.total) || 0), 0)), col.total, 15, { weight: 700, align: 'right' });
  text(money(orders.reduce((t, o) => t + (Number(o.paid_amount) || 0), 0)), col.paid, 15, { weight: 700, align: 'right' });
  text(money(totalDue), col.due, 15, { weight: 700, align: 'right' });
  y += 12; line(PAD, R, '#000', false, 1.5);
  y += 36; text('TỔNG CÒN NỢ', PAD, 22, { weight: 800 }); text(money(totalDue) + ' đ', R, 22, { weight: 800, align: 'right' });
  for (const l of wrap(numberToWords(totalDue), W - PAD * 2, 15)) { y += 22; text(l, PAD, 15, { style: 'italic', color: '#333' }); }

  if (qr) {
    y += 24; line(PAD, R, '#000', true);
    const top = y + 16;
    const size = qrImg ? 190 : 0;
    if (ctx && qrImg) { ctx.fillStyle = '#fff'; ctx.fillRect(PAD, top, size, size); ctx.drawImage(qrImg, PAD, top, size, size); }
    const x = PAD + (size ? size + 24 : 0);
    y = top + 22; text('Chuyển khoản thanh toán', x, 17, { weight: 700 });
    for (const [k, v, b] of [['Ngân hàng: ', qr.bank, true], ['STK: ', qr.account_no, true], ['Chủ TK: ', qr.account_name, false], ['Nội dung: ', transferNote(c), true]]) {
      if (!v) continue;
      y += 28; text(k, x, 16); font(16); const w = m.measureText(k).width;
      if (ctx) { font(16, b ? 700 : 400); ctx.fillText(v, x + w, y); }
    }
    y = Math.max(y, top + size);
  }
  y += 34;
  for (const l of wrap(`Quý khách vui lòng đối chiếu và báo lại nếu có sai sót. ${s.invoice_footer || ''}`.trim(), W - PAD * 2, 14)) {
    text(l, C, 14, { align: 'center', style: 'italic', color: '#444' }); y += 20;
  }
  return y + PAD - 10;
}

async function toCanvas(c, orders, opts) {
  const qrImg = opts.qr ? await loadImage(opts.qr.image) : null;
  const h = paint(null, c, orders, { ...opts, qrImg });
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = Math.ceil(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, h);
  ctx.textBaseline = 'alphabetic';
  paint(ctx, c, orders, { ...opts, qrImg });
  return canvas;
}

const toBlob = (canvas) => new Promise((r) => canvas.toBlob(r, 'image/png'));

/** Bảng kê dạng dòng để in ra máy in bill (giấy cuộn 80mm / 58mm). */
async function slipRows(c, orders, { items, qr }) {
  const s = store.settings;
  const totalDue = orders.reduce((t, o) => t + dueOf(o), 0);
  const totalAll = orders.reduce((t, o) => t + (Number(o.total) || 0), 0);
  const paid = orders.reduce((t, o) => t + (Number(o.paid_amount) || 0), 0);
  const rows = [{ t: 'title', a: String(s.store_name || '').toUpperCase(), big: true }];
  if (s.store_address) rows.push({ t: 'center', a: s.store_address });
  if (s.store_phone) rows.push({ t: 'center', a: 'ĐT: ' + s.store_phone });
  rows.push({ t: 'title', a: 'BẢNG KÊ CÔNG NỢ' }, { t: 'center', a: 'Ngày lập: ' + todayText() }, { t: 'sep' },
    { t: 'text', a: 'Khách hàng: ' + c.name, bold: true });
  if (c.phone) rows.push({ t: 'text', a: 'SĐT: ' + c.phone });
  if (c.address) rows.push({ t: 'text', a: 'Địa chỉ: ' + c.address });
  rows.push({ t: 'sep' });
  orders.forEach((o, i) => {
    rows.push({ t: 'lr', a: `${i + 1}. ${o.code} · ${fmtDate(o.created_at, false)}`, b: money(dueOf(o)), bold: true });
    if (Number(o.paid_amount) > 0) rows.push({ t: 'text', a: `Tổng ${money(o.total)} · đã trả ${money(o.paid_amount)}`, small: true });
    if (items && (o.items || []).length) rows.push({ t: 'text', a: itemsText(o), small: true, italic: true });
  });
  rows.push({ t: 'sep' },
    { t: 'lr', a: `Cộng ${orders.length} đơn`, b: money(totalAll) },
    { t: 'lr', a: 'Đã trả', b: money(paid) },
    { t: 'lr', a: 'TỔNG CÒN NỢ', b: money(totalDue) + ' đ', bold: true, big: true },
    { t: 'text', a: numberToWords(totalDue), italic: true, small: true });
  if (qr) {
    rows.push({ t: 'sep' }, { t: 'center', a: 'QUÉT MÃ ĐỂ CHUYỂN KHOẢN', bold: true });
    const img = await loadImage(qr.image);
    if (img) rows.push({ t: 'img', img, src: qr.image, frac: 0.62 });
    if (qr.bank) rows.push({ t: 'center', a: 'Ngân hàng: ' + qr.bank });
    if (qr.account_no) rows.push({ t: 'center', a: 'STK: ' + qr.account_no, bold: true });
    if (qr.account_name) rows.push({ t: 'center', a: 'Chủ TK: ' + qr.account_name });
    rows.push({ t: 'center', a: 'Nội dung: ' + transferNote(c), bold: true });
  }
  rows.push({ t: 'sep' }, { t: 'center', a: `Quý khách vui lòng đối chiếu và báo lại nếu có sai sót. ${s.invoice_footer || ''}`.trim(), italic: true, small: true });
  return rows;
}

function fileName(c) {
  const slug = String(c.name || 'khach').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `bang-ke-cong-no-${slug}-${new Date().toISOString().slice(0, 10)}`;
}

/**
 * Mở hộp xem trước bảng kê công nợ. c: { name, phone, address }, orders: các đơn chưa thanh toán (có items, paid_amount).
 */
export function openStatement(c, orders) {
  if (!orders.length) return toast('Không có đơn nào để lập bảng kê');
  const opts = { items: true, qr: defaultQr() };
  const body = document.createElement('div');
  const draw = () => {
    body.innerHTML = `
      <div class="row" style="margin-bottom:10px;flex-wrap:wrap">
        <label class="check"><input type="checkbox" data-opt="items" ${opts.items ? 'checked' : ''}> Kèm tên sản phẩm từng đơn</label>
        ${store.qr.length ? `<label class="check"><input type="checkbox" data-opt="qr" ${opts.qr ? 'checked' : ''}> Kèm mã QR chuyển khoản</label>
          ${store.qr.length > 1 && opts.qr ? `<select class="select input-sm" data-qr style="width:auto">${store.qr.map((q) => `<option value="${q.id}"${q.id === opts.qr.id ? ' selected' : ''}>${esc(q.label)}</option>`).join('')}</select>` : ''}` : ''}
      </div>
      <div class="paper-preview st-preview">${renderHtml(c, orders, opts)}</div>`;
  };
  draw();
  body.addEventListener('change', (e) => {
    const o = e.target.dataset.opt;
    if (o === 'items') opts.items = e.target.checked;
    if (o === 'qr') opts.qr = e.target.checked ? defaultQr() : null;
    if (e.target.matches('[data-qr]')) opts.qr = store.qr.find((q) => q.id === Number(e.target.value)) || null;
    draw();
  });
  const canCopy = !!(navigator.clipboard && window.ClipboardItem);
  modal({
    title: `Bảng kê công nợ · ${c.name}`,
    body,
    wide: true,
    actions: [
      ...(canCopy ? [{
        label: 'Sao chép ảnh', onClick: async () => {
          const canvas = await toCanvas(c, orders, opts);
          try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(canvas) })]);
            toast('Đã sao chép ảnh bảng kê: mở Zalo và dán (Ctrl+V) để gửi');
          } catch { toast('Trình duyệt không cho sao chép ảnh, hãy dùng “Tải ảnh”', 'error'); }
          return false;
        },
      }] : []),
      {
        label: 'Tải ảnh (PNG)', onClick: async () => {
          const canvas = await toCanvas(c, orders, opts);
          download(fileName(c) + '.png', await toBlob(canvas));
          return false;
        },
      },
      {
        label: 'In bill', cls: 'btn-primary', onClick: async () => {
          const rows = await slipRows(c, orders, opts);
          await printSlip({ label: 'bảng kê công nợ', rows, html: rowsHtml(rows), title: 'Bảng kê công nợ - ' + c.name });
          return false;
        },
      },
    ],
  });
}

export { toCanvas as statementCanvas };
