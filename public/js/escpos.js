// Dựng lệnh ESC/POS cho máy in nhiệt.
// - Chế độ ảnh (mặc định): vẽ hóa đơn lên canvas rồi gửi dạng ảnh raster (GS v 0). In được tiếng Việt có dấu
//   và mã QR trên mọi máy in ESC/POS, không phụ thuộc bảng mã của máy.
// - Chế độ chữ: gửi văn bản bỏ dấu, nhanh hơn, dùng khi máy in không in được ảnh.
import { fmtDate, fmtNum, numberToWords, METHODS } from './utils.js';
import { paperSpec, shows, oldPrice } from './paper.js';

const ESC = 0x1b;
const GS = 0x1d;
const money = (n) => new Intl.NumberFormat('vi-VN').format(Math.round(Number(n) || 0));

/** Số điểm ảnh theo chiều ngang của đầu in (203 dpi) theo khổ giấy trong cài đặt: 80mm → 576, 58mm → 384. */
export const dotsFor = (settings) => paperSpec(settings).dots;

// ---------- nội dung hóa đơn (dùng chung cho ảnh và chữ) ----------
function receiptModel(order, settings) {
  const items = (order.items || []).map((it) => ({ ...it, amount: it.amount ?? Math.round((Number(it.qty) || 0) * (Number(it.price) || 0)) }));
  const total = order.total ?? items.reduce((s, it) => s + it.amount, 0);
  const paid = Number(order.paid_amount) || 0;
  const partial = order.status === 'unpaid' && paid > 0;
  return {
    items, total, paid, partial, due: Math.max(0, total - paid),
    totalQty: items.reduce((s, it) => s + (Number(it.qty) || 0), 0),
    statusText: order.status === 'paid' ? 'ĐÃ THANH TOÁN' : partial ? 'ĐÃ TRẢ MỘT PHẦN' : 'CHƯA THANH TOÁN',
    qr: order.method === 'transfer' ? order.qr : null,
    settings,
  };
}

// ---------- chế độ ảnh ----------
function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Bút vẽ theo dòng trên canvas khổ giấy nhiệt. Trả về chiều cao đã dùng. */
function pen(ctx, width, scale = 1) {
  const k = width / 576;
  const pad = Math.round(8 * k);
  const base = Math.round(23 * k * scale);
  let y = Math.round(6 * k);
  const font = (size = 1, bold = false, italic = false) => `${italic ? 'italic ' : ''}${bold ? '700' : '400'} ${Math.round(base * size)}px Arial, "Helvetica Neue", sans-serif`;
  const lineH = (size) => Math.round(base * size * 1.3);
  // Cắt chữ thành nhiều dòng vừa bề rộng.
  const wrap = (text, max) => {
    const words = String(text).split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
      const next = cur ? cur + ' ' + w : w;
      if (ctx.measureText(next).width <= max || !cur) cur = next;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    return lines;
  };
  // Gạch ngang chữ vừa vẽ (giá niêm yết khi giảm giá).
  const strike = (x, w, size) => {
    const t = Math.max(1, Math.round(2 * k));
    ctx.fillRect(x, y + Math.round(base * size * 0.55), w, t);
  };
  const p = {
    k, width, get y() { return y; },
    gap(h) { y += Math.round(h * k); },
    text(str, { size = 1, bold = false, italic = false, align = 'left', indent = 0 } = {}) {
      if (str === undefined || str === null || str === '') return;
      ctx.font = font(size, bold, italic);
      ctx.textBaseline = 'top';
      const max = width - pad * 2 - indent;
      for (const line of wrap(str, max)) {
        const w = ctx.measureText(line).width;
        const x = align === 'center' ? (width - w) / 2 : align === 'right' ? width - pad - w : pad + indent;
        ctx.fillText(line, x, y);
        y += lineH(size);
      }
    },
    /** Hai cột: trái tự xuống dòng, phải canh lề phải ở dòng cuối. */
    lr(left, right, { size = 1, bold = false, indent = 0 } = {}) {
      ctx.font = font(size, bold);
      ctx.textBaseline = 'top';
      const rw = ctx.measureText(right).width;
      if (Array.isArray(left)) {
        // Các đoạn chữ liền nhau, đoạn { s: true } bị gạch ngang.
        let x = pad + indent;
        for (const seg of left) {
          const w = ctx.measureText(seg.t).width;
          ctx.fillText(seg.t, x, y);
          if (seg.s) strike(x, w, size);
          x += w;
        }
        ctx.fillText(right, width - pad - rw, y);
        y += lineH(size);
        return;
      }
      const lines = wrap(left, width - pad * 2 - indent - rw - 10 * k);
      lines.forEach((line, i) => {
        ctx.fillText(line, pad + indent, y);
        if (i === lines.length - 1) ctx.fillText(right, width - pad - rw, y);
        y += lineH(size);
      });
    },
    /** Dòng bảng: cột đầu (tên) tự xuống dòng, các cột sau canh phải. cols: [{ w: bề rộng theo 576 }] */
    cells(first, rest, widths, { bold = false, size = 1 } = {}) {
      ctx.font = font(size, bold);
      ctx.textBaseline = 'top';
      const ws = widths.map((w) => Math.round(w * k));
      const firstW = width - pad * 2 - ws.reduce((a, b) => a + b, 0);
      const lines = wrap(first, firstW - 6 * k);
      // Ô { v, old }: giá bán ở dòng đầu, giá niêm yết gạch ngang ở dòng dưới.
      const hasOld = rest.some((t) => t && typeof t === 'object' && t.old);
      if (hasOld && lines.length < 2) lines.push('');
      lines.forEach((line, i) => {
        ctx.font = font(size, bold);
        if (line) ctx.fillText(line, pad, y);
        let x = pad + firstW;
        rest.forEach((t, j) => {
          x += ws[j];
          const obj = t && typeof t === 'object';
          const str = i === 0 ? String(obj ? t.v : t) : i === 1 && obj && t.old ? String(t.old) : '';
          if (!str) return;
          const sz = i === 0 ? size : size * 0.85;
          ctx.font = font(sz, i === 0 && bold);
          const tw = ctx.measureText(str).width;
          ctx.fillText(str, x - tw, y);
          if (i === 1) strike(x - tw, tw, sz);
        });
        y += lineH(size);
      });
    },
    /** Hàng cột theo tỉ lệ bề ngang (fracs), canh lề theo aligns. Ô { v, old }: giá niêm yết gạch ngang ở dòng dưới. */
    grid(cells, fracs, aligns, { bold = false, size = 1 } = {}) {
      ctx.textBaseline = 'top';
      const full = width - pad * 2;
      const hasOld = cells.some((t) => t && typeof t === 'object' && t.old);
      for (let line = 0; line < (hasOld ? 2 : 1); line++) {
        let x = pad;
        cells.forEach((t, j) => {
          const w = full * fracs[j];
          const obj = t && typeof t === 'object';
          const str = line === 0 ? String(obj ? t.v : t ?? '') : obj && t.old ? String(t.old) : '';
          if (str) {
            const sz = line === 0 ? size : size * 0.85;
            ctx.font = font(sz, line === 0 && bold);
            const tw = Math.min(ctx.measureText(str).width, w);
            const tx = aligns[j] === 'right' ? x + w - tw : aligns[j] === 'center' ? x + (w - tw) / 2 : x;
            ctx.fillText(str, tx, y, w);
            if (line === 1) strike(tx, tw, sz);
          }
          x += w;
        });
        y += lineH(line === 0 ? size : size * 0.85);
      }
    },
    /** Đường chấm mảnh ngăn cách các sản phẩm. */
    dash() {
      y += Math.round(3 * k);
      const t = Math.max(1, Math.round(1.5 * k));
      for (let x = pad; x < width - pad; x += Math.round(10 * k)) ctx.fillRect(x, y, Math.round(5 * k), t);
      y += Math.round(6 * k);
    },
    rule() {
      y += Math.round(2 * k);
      ctx.fillRect(pad, y, width - pad * 2, Math.max(1, Math.round(2 * k)));
      y += Math.round(6 * k);
    },
    sep() {
      y += Math.round(5 * k);
      ctx.save();
      ctx.lineWidth = Math.max(1, Math.round(2 * k));
      ctx.setLineDash([Math.round(6 * k), Math.round(4 * k)]);
      ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(width - pad, y); ctx.stroke();
      ctx.restore();
      y += Math.round(9 * k);
    },
    box(str, { size = 1, bold = true } = {}) {
      ctx.font = font(size, bold);
      const w = ctx.measureText(str).width + 16 * k;
      const h = lineH(size) + 6 * k;
      const x = (width - w) / 2;
      ctx.lineWidth = Math.max(2, Math.round(3 * k));
      ctx.strokeRect(x, y, w, h);
      ctx.textBaseline = 'top';
      ctx.fillText(str, x + 8 * k, y + 4 * k);
      y += h + 6 * k;
    },
    image(img, frac = 0.6) {
      if (!img) return;
      const w = Math.round(width * frac);
      const h = Math.round(img.height * (w / img.width));
      ctx.drawImage(img, (width - w) / 2, y, w, h);
      y += h + Math.round(6 * k);
    },
  };
  return p;
}

function drawReceipt(ctx, width, order, m, qrImg) {
  const s = m.settings;
  const spec = paperSpec(s);
  const p = pen(ctx, width, spec.scale);
  const show = (key) => shows(s, key);
  const showUnit = show('inv_show_unit');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  p.text(String(s.store_name || '').toUpperCase(), { size: 1.4, bold: true, align: 'center' });
  if (show('inv_show_address')) p.text(s.store_address, { align: 'center' });
  if (s.store_phone && show('inv_show_phone')) p.text('ĐT: ' + s.store_phone, { align: 'center' });
  p.gap(6);
  p.text(s.invoice_title || 'HÓA ĐƠN BÁN HÀNG', { size: 1.25, bold: true, align: 'center' });
  p.gap(4);
  p.lr('Số: ' + (order.code || ''), fmtDate(order.created_at) || '');
  if (show('inv_show_customer')) {
    if (order.customer_name) p.text('Khách hàng: ' + order.customer_name, { bold: true });
    if (order.customer_phone) p.text('SĐT: ' + order.customer_phone);
    if (order.customer_address) p.text('Địa chỉ: ' + order.customer_address);
  }
  p.sep();
  if (s.inv_layout === 'lines') {
    for (const it of m.items) {
      p.text(it.name, { bold: true });
      const old = oldPrice(it);
      const head = `${fmtNum(it.qty)}${showUnit && it.unit ? ' ' + it.unit : ''} x `;
      p.lr(old !== null ? [{ t: head }, { t: money(old), s: true }, { t: ' ' + money(it.price) }] : head + money(it.price), money(it.amount), { indent: 20 * p.k });
    }
  } else {
    // Mỗi sản phẩm: tên một dòng riêng (chạy hết bề ngang), dưới là ĐVT | SL | Đơn giá | T.Tiền cột cố định.
    const fr = showUnit ? [0.19, 0.14, 0.33, 0.34] : [0.2, 0.4, 0.4];
    const al = showUnit ? ['left', 'center', 'right', 'right'] : ['center', 'right', 'right'];
    const price = (it) => { const old = oldPrice(it); return old !== null ? { v: money(it.price), old: money(old) } : money(it.price); };
    p.text('Sản phẩm', { bold: true, size: 0.9 });
    p.grid(showUnit ? ['ĐVT', 'SL', 'Đơn giá', 'T.Tiền'] : ['SL', 'Đơn giá', 'T.Tiền'], fr, al, { bold: true, size: 0.9 });
    p.rule();
    m.items.forEach((it, i) => {
      if (i) p.dash();
      p.text(it.name);
      const rest = [fmtNum(it.qty), price(it), money(it.amount)];
      p.grid(showUnit ? [it.unit || '', ...rest] : rest, fr, al);
    });
  }
  p.sep();
  if (show('inv_show_qty')) p.lr('Tổng số lượng:', fmtNum(m.totalQty));
  p.lr('TỔNG CỘNG', money(m.total) + ' đ', { size: 1.35, bold: true });
  if (show('inv_show_words')) p.text(numberToWords(m.total), { italic: true, size: 0.9 });
  if (m.partial) {
    p.lr('Đã trả:', money(m.paid) + ' đ');
    p.lr('Còn lại:', money(m.due) + ' đ', { bold: true });
  }
  p.sep();
  p.lr('Thanh toán:', METHODS[order.method] || '', { bold: true });
  if (order.method !== 'debt' && order.status && show('inv_show_status')) { p.gap(4); p.box(m.statusText, { size: 1.05 }); }
  if (m.qr && show('inv_show_qr')) {
    p.gap(4);
    p.text('QUÉT MÃ ĐỂ CHUYỂN KHOẢN', { bold: true, align: 'center' });
    p.image(qrImg, 0.62);
    if (m.qr.bank) p.text('Ngân hàng: ' + m.qr.bank, { align: 'center' });
    if (m.qr.account_no) p.text('STK: ' + m.qr.account_no, { align: 'center', bold: true });
    if (m.qr.account_name) p.text('Chủ TK: ' + m.qr.account_name, { align: 'center' });
    if (order.code) p.text('Nội dung: ' + order.code, { align: 'center', bold: true });
  }
  if (order.note) { p.gap(4); p.text('Ghi chú: ' + order.note); }
  if (s.invoice_footer) { p.gap(8); p.text(s.invoice_footer, { italic: true, align: 'center' }); }
  if (order.method === 'debt') {
    p.sep();
    p.text('CÔNG NỢ', { size: 1.5, bold: true, align: 'center' });
    p.text(`Khách hàng thanh toán sau · ${order.status === 'paid' ? 'Đã tất toán' : m.partial ? `Còn nợ ${money(m.due)} đ` : 'Chưa thanh toán'}`, { align: 'center', size: 0.9 });
  }
  p.gap(10);
  return p.y;
}

/** Vẽ nội dung lên canvas khổ `width` điểm, cắt đúng chiều cao. draw(ctx, width) trả về chiều cao đã dùng. */
export function paintCanvas(width, draw) {
  const tmp = document.createElement('canvas');
  tmp.width = width;
  tmp.height = 6000;
  const h = Math.min(tmp.height, Math.ceil(draw(tmp.getContext('2d'), width)));
  const out = document.createElement('canvas');
  out.width = width;
  out.height = h;
  out.getContext('2d').drawImage(tmp, 0, 0);
  return out;
}

export async function receiptCanvas(order, settings, width = dotsFor(settings)) {
  const m = receiptModel(order, settings);
  const qrImg = await loadImage(m.qr?.image);
  return paintCanvas(width, (ctx, w) => drawReceipt(ctx, w, order, m, qrImg));
}

/** Ảnh → lệnh GS v 0 (chia thành từng dải để không tràn bộ đệm máy in). */
export function rasterBytes(canvas, threshold = 160) {
  const { width, height } = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const bytesPerRow = Math.ceil(width / 8);
  const out = [];
  const BAND = 128;
  for (let top = 0; top < height; top += BAND) {
    const rows = Math.min(BAND, height - top);
    out.push(GS, 0x76, 0x30, 0, bytesPerRow & 0xff, bytesPerRow >> 8, rows & 0xff, rows >> 8);
    for (let y = top; y < top + rows; y++) {
      for (let bx = 0; bx < bytesPerRow; bx++) {
        let b = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = bx * 8 + bit;
          if (x >= width) continue;
          const i = (y * width + x) * 4;
          const lum = data[i + 3] < 128 ? 255 : 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          if (lum < threshold) b |= 0x80 >> bit;
        }
        out.push(b);
      }
    }
  }
  return out;
}

// ---------- chế độ chữ (bỏ dấu) ----------
export const stripAccents = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\x20-\x7e\n]/g, '?');

function textBytes(order, settings) {
  const m = receiptModel(order, settings);
  const W = paperSpec(settings).cols;
  const show = (key) => shows(settings, key);
  const unit = (it) => (show('inv_show_unit') && it.unit ? ` (${it.unit})` : '');
  const out = [];
  const enc = (s) => { for (const ch of stripAccents(s)) out.push(ch.charCodeAt(0)); };
  const line = (s = '') => { enc(s); out.push(0x0a); };
  const align = (n) => out.push(ESC, 0x61, n);
  const bold = (on) => out.push(ESC, 0x45, on ? 1 : 0);
  const big = (on) => out.push(GS, 0x21, on ? 0x11 : 0);
  const lr = (l, r, w = W) => {
    l = stripAccents(l); r = stripAccents(r);
    const sp = w - l.length - r.length;
    line(sp >= 1 ? l + ' '.repeat(sp) + r : l + '\n' + ' '.repeat(Math.max(0, w - r.length)) + r);
  };
  const sep = () => line('-'.repeat(W));
  align(1); bold(true); big(true); line(settings.store_name || ''); big(false); bold(false);
  if (settings.store_address && show('inv_show_address')) line(settings.store_address);
  if (settings.store_phone && show('inv_show_phone')) line('DT: ' + settings.store_phone);
  bold(true); line(settings.invoice_title || 'HOA DON BAN HANG'); bold(false);
  align(0);
  lr('So: ' + (order.code || ''), fmtDate(order.created_at) || '');
  if (show('inv_show_customer')) {
    if (order.customer_name) line('Khach: ' + order.customer_name);
    if (order.customer_phone) line('SDT: ' + order.customer_phone);
    if (order.customer_address) line('Dia chi: ' + order.customer_address);
  }
  sep();
  if (settings.inv_layout !== 'lines') {
    // Mỗi sản phẩm: tên (xuống dòng theo từ), dưới là ĐVT | SL | Đơn giá | T.Tiền cột cố định, kẻ ngăn giữa các sản phẩm.
    const uCol = show('inv_show_unit');
    const cu = uCol ? Math.round(W * 0.19) : 0; const cq = Math.round(W * 0.14);
    const cp = Math.floor((W - cu - cq) / 2); const ca = W - cu - cq - cp;
    const center = (t, w) => { t = stripAccents(t).slice(0, w); return t.padStart(Math.ceil((w + t.length) / 2)).padEnd(w); };
    const nums = (u, q, pr, a) => line((cu ? stripAccents(u).slice(0, cu - 1).padEnd(cu) : '') + center(String(q), cq) + String(pr).padStart(cp) + String(a).padStart(ca));
    const wrapName = (n) => {
      const parts = [];
      let cur = '';
      for (const w of stripAccents(n).split(/\s+/)) {
        for (let piece = w; piece;) {
          const next = cur ? cur + ' ' + piece : piece;
          if (next.length <= W) { cur = next; piece = ''; } else if (cur) { parts.push(cur); cur = ''; } else { parts.push(piece.slice(0, W)); piece = piece.slice(W); }
        }
      }
      if (cur) parts.push(cur);
      parts.forEach((t) => line(t));
    };
    bold(true); line('San pham'); nums('DVT', 'SL', 'Don gia', 'T.Tien'); bold(false);
    line('-'.repeat(W));
    m.items.forEach((it, i) => {
      if (i) line('- '.repeat(W).slice(0, W).trimEnd());
      wrapName(it.name);
      nums(it.unit || '', fmtNum(it.qty), money(it.price), money(it.amount));
      // Chữ thường không gạch ngang được: ghi giá niêm yết dưới đơn giá.
      const old = oldPrice(it);
      if (old !== null) lr('', `(giam tu ${money(old)})`, W - ca);
    });
  } else {
    for (const it of m.items) {
      const old = oldPrice(it);
      line(it.name);
      lr(`  ${fmtNum(it.qty)}${show('inv_show_unit') && it.unit ? ' ' + it.unit : ''} x ${money(it.price)}${old !== null ? ` (giam tu ${money(old)})` : ''}`, money(it.amount));
    }
  }
  sep();
  if (show('inv_show_qty')) lr('Tong so luong:', fmtNum(m.totalQty));
  bold(true); lr('TONG CONG:', money(m.total) + ' d'); bold(false);
  if (m.partial) { lr('Da tra:', money(m.paid) + ' d'); lr('Con lai:', money(m.due) + ' d'); }
  lr('Thanh toan:', METHODS[order.method] || '');
  if (order.method !== 'debt' && order.status && show('inv_show_status')) lr('Trang thai:', m.statusText);
  if (m.qr && show('inv_show_qr')) {
    sep();
    if (m.qr.bank) line('Ngan hang: ' + m.qr.bank);
    if (m.qr.account_no) line('STK: ' + m.qr.account_no);
    if (m.qr.account_name) line('Chu TK: ' + m.qr.account_name);
    if (order.code) line('Noi dung CK: ' + order.code);
  }
  if (order.note) line('Ghi chu: ' + order.note);
  if (settings.invoice_footer) { align(1); line(); line(settings.invoice_footer); align(0); }
  if (order.method === 'debt') { sep(); align(1); bold(true); line('*** CONG NO ***'); bold(false); align(0); }
  return out;
}

// ---------- ghép lệnh ----------
/** opts: { mode: 'image'|'text', cut: boolean, copies: number, feed: số dòng đẩy giấy trước khi cắt } */
export async function orderBytes(order, settings, opts = {}) {
  const body = opts.mode === 'text' ? textBytes(order, settings) : rasterBytes(await receiptCanvas(order, settings, opts.width));
  return wrapJob(body, opts);
}

export function wrapJob(body, { cut = true, copies = 1, feed = 4 } = {}) {
  const head = [ESC, 0x40];
  const tail = [ESC, 0x64, feed, ...(cut ? [GS, 0x56, 0x42, 0] : [])];
  const one = head.length + body.length + tail.length;
  const n = Math.max(1, Math.min(5, Number(copies) || 1));
  const out = new Uint8Array(one * n);
  for (let i = 0; i < n; i++) {
    out.set(head, i * one);
    out.set(body, i * one + head.length);
    out.set(tail, i * one + head.length + body.length);
  }
  return out;
}

/** Trang in thử: kiểm tra kết nối, chữ có dấu và khổ giấy. */
export function testCanvas(settings, label, width = dotsFor(settings)) {
  return paintCanvas(width, (ctx, w) => {
    const p = pen(ctx, w, paperSpec(settings).scale);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.fillStyle = '#000'; ctx.strokeStyle = '#000';
    p.text('IN THỬ THÀNH CÔNG', { size: 1.4, bold: true, align: 'center' });
    p.text(String(settings.store_name || '').toUpperCase(), { align: 'center', bold: true });
    p.sep();
    p.lr('Kết nối:', label);
    p.lr('Khổ giấy:', `${paperSpec(settings).label} · ${w} điểm`);
    p.lr('Thời gian:', new Date().toLocaleString('vi-VN'));
    p.sep();
    p.lr('Thau nhựa tròn 40cm', '35.000');
    p.sep();
    // Thước kẻ kiểm tra lề: vạch đen đủ bề rộng.
    ctx.fillRect(0, p.y, w, Math.round(6 * p.k)); p.gap(14);
    p.text('Nếu dòng đen trên chạm hai mép giấy là đúng khổ.', { size: 0.85, align: 'center' });
    p.gap(10);
    return p.y;
  });
}

export function testTextBytes(settings, label) {
  const out = [];
  const line = (s) => { for (const ch of stripAccents(s)) out.push(ch.charCodeAt(0)); out.push(0x0a); };
  out.push(ESC, 0x61, 1, ESC, 0x45, 1);
  line('IN THU THANH CONG');
  out.push(ESC, 0x45, 0);
  line(settings.store_name || '');
  line('Ket noi: ' + label);
  line(new Date().toLocaleString('vi-VN'));
  out.push(ESC, 0x61, 0);
  return out;
}

// ---------- phiếu dạng dòng (phiếu chốt ngày…) ----------
// rows: [{ t: 'title'|'center'|'head'|'lr'|'text'|'sep'|'sign'|'img', a, b, bold, big, italic, small, img }]
// 'img': ảnh đã tải sẵn (HTMLImageElement) ở r.img, vd mã QR; chế độ chữ bỏ qua ảnh.
export function slipCanvas(rows, width, scale = 1) {
  return paintCanvas(width, (ctx, w) => {
    const p = pen(ctx, w, scale);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.fillStyle = '#000'; ctx.strokeStyle = '#000';
    for (const r of rows) {
      if (r.t === 'title') p.text(r.a, { size: r.big ? 1.4 : 1.25, bold: true, align: 'center' });
      else if (r.t === 'center') p.text(r.a, { align: 'center', bold: r.bold, italic: r.italic, size: r.small ? 0.9 : 1 });
      else if (r.t === 'head') { p.gap(2); p.text(r.a, { bold: true }); }
      else if (r.t === 'lr') p.lr(r.a, r.b, { bold: r.bold, size: r.big ? 1.2 : 1 });
      else if (r.t === 'text') p.text(r.a, { bold: r.bold, italic: r.italic, size: r.small ? 0.9 : 1 });
      else if (r.t === 'img') p.image(r.img, r.frac || 0.6);
      else if (r.t === 'sep') p.sep();
      else if (r.t === 'sign') {
        ctx.font = `700 ${Math.round(23 * p.k)}px Arial, sans-serif`;
        ctx.textBaseline = 'top';
        const y = p.y;
        for (const [i, label] of r.a.entries()) {
          const cx = (w / r.a.length) * (i + 0.5);
          ctx.fillText(label, cx - ctx.measureText(label).width / 2, y);
        }
        p.gap(110);
      }
    }
    p.gap(10);
    return p.y;
  });
}

export function slipTextBytes(rows, settings) {
  const W = paperSpec(settings).cols;
  const out = [];
  const enc = (s) => { for (const ch of stripAccents(s)) out.push(ch.charCodeAt(0)); };
  const line = (s = '') => { enc(s); out.push(0x0a); };
  const lr = (l, r) => {
    l = stripAccents(l); r = stripAccents(r);
    const sp = W - l.length - r.length;
    line(sp >= 1 ? l + ' '.repeat(sp) + r : l + '\n' + ' '.repeat(Math.max(0, W - r.length)) + r);
  };
  for (const r of rows) {
    const bold = r.bold || r.t === 'title' || r.t === 'head';
    if (bold) out.push(ESC, 0x45, 1);
    if (r.t === 'title' || r.t === 'center') { out.push(ESC, 0x61, 1); line(r.a); out.push(ESC, 0x61, 0); }
    else if (r.t === 'head' || r.t === 'text') line(r.a);
    else if (r.t === 'lr') lr(r.a, r.b);
    else if (r.t === 'sep') line('-'.repeat(W));
    else if (r.t === 'sign') { const half = Math.floor(W / 2); line(r.a.map((x) => stripAccents(x).padStart(Math.floor((half + x.length) / 2)).padEnd(half)).join('')); line(); line(); line(); }
    if (bold) out.push(ESC, 0x45, 0);
  }
  return out;
}
