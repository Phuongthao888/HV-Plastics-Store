export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const METHODS = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', debt: 'Công nợ' };
export const STATUSES = { paid: 'Đã thanh toán', unpaid: 'Chưa thanh toán' };
export const PAY_METHODS = { cash: 'Tiền mặt', transfer: 'Chuyển khoản' };

/** Số tiền đơn còn nợ (tổng trừ đã trả). */
export function dueOf(o) {
  if (!o || o.status === 'paid') return 0;
  return Math.max(0, Math.round((Number(o.total) || 0) - (Number(o.paid_amount) || 0)));
}
/** Đơn chưa thanh toán đủ nhưng khách đã trả một phần. */
export const isPartial = (o) => !!o && o.status === 'unpaid' && Number(o.paid_amount) > 0;

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Bỏ dấu tiếng Việt + chữ thường để tìm kiếm không dấu, không phân biệt hoa thường.
export function norm(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Hai từ khác nhau tối đa 1 lỗi gõ (thiếu, thừa, sai hoặc đảo 2 ký tự liền nhau).
function oneTypo(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true; // sai 1 ký tự
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); // đảo 2 ký tự
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/**
 * Điểm khớp gần đúng giữa từ khóa và một chuỗi (cả hai đã qua norm()). Trả về null nếu không khớp.
 * Ưu tiên: trùng hẳn > bắt đầu bằng > đủ các từ > đầu chữ theo thứ tự ("ng v an" ~ "nguyen van an")
 * > ký tự theo thứ tự ("glinh" ~ "gia linh") > gõ sai 1 chữ mỗi từ ("lihn" ~ "linh").
 */
export function fuzzyScore(q, text) {
  if (!q || !text) return null;
  if (text === q) return 1000;
  if (text.startsWith(q)) return 800 - text.length;
  const words = q.split(' ');
  const tw = text.split(' ');
  if (words.every((w) => text.includes(w))) {
    return 500 + 20 * words.filter((w) => tw.some((t) => t.startsWith(w))).length - text.length;
  }
  let j = 0;
  if (words.every((w) => { while (j < tw.length && !tw[j].startsWith(w)) j++; return j++ < tw.length; })) return 300 - text.length;
  const qc = q.replace(/ /g, '');
  const tc = text.replace(/ /g, '');
  if (qc.length >= 3) {
    let i = 0, gaps = 0, last = -1;
    for (let k = 0; k < tc.length && i < qc.length; k++) {
      if (tc[k] === qc[i]) { if (last >= 0 && k !== last + 1) gaps++; last = k; i++; }
    }
    if (i === qc.length && gaps <= Math.max(2, qc.length / 2)) return 200 - gaps * 10 - text.length / 10;
  }
  if (words.every((w) => tw.some((t) => (w.length >= 3 ? oneTypo(w, t) || t.startsWith(w) : t.startsWith(w))))) return 100 - text.length / 10;
  return null;
}

export function parseNum(v) {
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

const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 });
export const fmtNum = (n) => (n === null || n === undefined || n === '' || Number.isNaN(Number(n)) ? '' : nf.format(Number(n)));
export const fmtMoney = (n) => new Intl.NumberFormat('vi-VN').format(Math.round(Number(n) || 0)) + ' ₫';
export const fmtMoneyShort = (n) => {
  n = Number(n) || 0;
  if (Math.abs(n) >= 1e9) return nf.format(+(n / 1e9).toFixed(2)) + ' tỷ';
  if (Math.abs(n) >= 1e6) return nf.format(+(n / 1e6).toFixed(1)) + ' tr';
  if (Math.abs(n) >= 1e3) return nf.format(Math.round(n / 1e3)) + 'k';
  return nf.format(n);
};

export function fmtDate(s, withTime = true) {
  if (!s) return '';
  const [d, t] = String(s).split(' ');
  const [y, m, day] = d.split('-');
  return `${day}/${m}/${y}` + (withTime && t ? ' ' + t.slice(0, 5) : '');
}

export function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function toast(msg, type = 'info') {
  const el = document.createElement('div');
  el.className = 'toast' + (type === 'error' ? ' error' : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), type === 'error' ? 5000 : 2800);
}

/**
 * Toast kèm nút "Hoàn tác" và thanh đếm ngược. undo: { token, ttl } do máy chủ trả về.
 * onUndone(result) chạy sau khi máy chủ đã khôi phục (vd: tải lại danh sách).
 */
export function undoToast(msg, undo, onUndone) {
  if (!undo?.token) return toast(msg);
  // Chừa 1 giây để yêu cầu kịp tới máy chủ trước khi bản chụp hết hạn.
  const ms = Math.max(3000, Math.min(10000, (undo.ttl || 10000) - 1000));
  const el = document.createElement('div');
  el.className = 'toast toast-undo';
  el.innerHTML = `<span class="grow">${esc(msg)}</span><button type="button" class="toast-btn">Hoàn tác</button>
    <i class="toast-bar" style="animation-duration:${ms}ms"></i>`;
  $('#toasts').appendChild(el);
  const timer = setTimeout(() => el.remove(), ms);
  const btn = $('.toast-btn', el);
  btn.onclick = async () => {
    btn.disabled = true;
    btn.textContent = 'Đang hoàn tác…';
    clearTimeout(timer);
    try {
      const r = await fetch(`/api/undo/${encodeURIComponent(undo.token)}`, { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Không hoàn tác được');
      el.remove();
      await onUndone?.(d.result);
      toast(`Đã hoàn tác: ${d.label || 'thao tác vừa rồi'}`);
    } catch (e) {
      el.remove();
      toast(e.message, 'error');
    }
  };
}

export function debounce(fn, ms = 200) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Hộp thoại. body: chuỗi HTML hoặc Node. actions: [{label, cls, onClick(close) -> false để giữ mở}] */
export function modal({ title, body, actions = [], wide = false, onClose }) {
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">
    <div class="modal-head"><h3>${esc(title)}</h3><button class="btn btn-ghost btn-icon" data-x aria-label="Đóng">
      <svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>
    <div class="modal-body"></div>
    ${actions.length ? '<div class="modal-foot"></div>' : ''}
  </div>`;
  const bodyEl = $('.modal-body', back);
  if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    back.remove();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape' && document.body.lastElementChild === back) close(); };
  document.addEventListener('keydown', onKey);
  $('[data-x]', back).onclick = close;
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  const foot = $('.modal-foot', back);
  for (const a of actions) {
    const b = document.createElement('button');
    b.className = 'btn ' + (a.cls || '');
    b.type = 'button';
    b.textContent = a.label;
    b.onclick = async () => {
      if (!a.onClick) return close();
      b.disabled = true;
      try { if ((await a.onClick(close, back)) !== false) close(); } catch (e) { toast(e.message, 'error'); } finally { b.disabled = false; }
    };
    foot.appendChild(b);
  }
  document.body.appendChild(back);
  setTimeout(() => {
    if (!back.contains(document.activeElement)) $('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea', bodyEl)?.focus();
  }, 30);
  return { el: back, body: bodyEl, close };
}

/**
 * Hộp xác nhận. details: các dòng thông tin phụ (vd: danh sách đơn bị ảnh hưởng), note: ghi chú nhỏ bên dưới.
 * Trả về true khi người dùng bấm nút đồng ý.
 */
export function confirmBox(message, { okLabel = 'Đồng ý', cancelLabel = 'Hủy', danger = false, title = 'Xác nhận', details = [], note = '', html = '', wide = false } = {}) {
  return new Promise((resolve) => {
    let ok = false;
    modal({
      title,
      body: `<p style="margin:0">${esc(message)}</p>
        ${details.length ? `<ul class="confirm-list">${details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
        ${html /* HTML đã được escape sẵn bởi nơi gọi */}
        ${note ? `<p class="small muted" style="margin:10px 0 0">${esc(note)}</p>` : ''}`,
      actions: [
        { label: cancelLabel },
        { label: okLabel, cls: danger ? 'btn-primary btn-danger' : 'btn-primary', onClick: () => { ok = true; } },
      ],
      wide,
      onClose: () => resolve(ok),
    });
  });
}

/** Nhãn trạng thái. Truyền thêm đơn (o) để hiện "Trả một phần" khi khách đã trả một ít. */
export function statusBadge(status, o) {
  if (status === 'paid') return `<span class="badge badge-ok">${STATUSES.paid}</span>`;
  if (isPartial(o)) return `<span class="badge badge-info" title="Đã trả ${fmtMoney(o.paid_amount)}, còn ${fmtMoney(dueOf(o))}">Trả một phần</span>`;
  return `<span class="badge badge-warn">${STATUSES.unpaid}</span>`;
}

export function methodBadge(method) {
  const cls = { cash: '', transfer: 'badge-info', debt: 'badge-bad' }[method] ?? '';
  return `<span class="badge ${cls}">${esc(METHODS[method] || method)}</span>`;
}

// Gắn định dạng tiền cho ô nhập: gõ số tự do, rời ô thì thêm dấu chấm phân cách nghìn.
export function moneyInput(el) {
  el.setAttribute('inputmode', 'numeric');
  el.addEventListener('blur', () => {
    const n = parseNum(el.value);
    if (!Number.isNaN(n)) el.value = new Intl.NumberFormat('vi-VN').format(n);
  });
  el.addEventListener('focus', () => el.select());
}

/** Đang chạy trong app Android HV Plastics (app lưu file vào Tải về và mở bảng chia sẻ). */
export const androidApp = () => typeof window.HVAndroid?.saveFile === 'function';

export function download(filename, blob) {
  if (androidApp()) {
    // WebView Android không tải được link blob: gửi nội dung file sang app.
    const fr = new FileReader();
    fr.onload = () => window.HVAndroid.saveFile(filename, blob.type || '', String(fr.result).split(',')[1] || '');
    fr.readAsDataURL(blob);
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000); // app iPhone tải file chậm hơn trình duyệt
}

// Đọc số thành chữ tiếng Việt (dùng cho dòng "Bằng chữ" trên hóa đơn).
const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
function readTriple(n, full) {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10;
  const out = [];
  if (full || h > 0) out.push(DIGITS[h], 'trăm');
  if (t > 1) {
    out.push(DIGITS[t], 'mươi');
    if (u === 1) out.push('mốt'); else if (u === 5) out.push('lăm'); else if (u === 4) out.push('tư'); else if (u > 0) out.push(DIGITS[u]);
  } else if (t === 1) {
    out.push('mười');
    if (u === 5) out.push('lăm'); else if (u > 0) out.push(DIGITS[u]);
  } else if (u > 0) {
    if (full || h > 0) out.push('lẻ');
    out.push(DIGITS[u]);
  }
  return out.join(' ');
}
export function numberToWords(num) {
  num = Math.round(Math.abs(Number(num) || 0));
  if (num === 0) return 'Không đồng';
  const units = ['', 'nghìn', 'triệu', 'tỷ'];
  const groups = [];
  while (num > 0) { groups.push(num % 1000); num = Math.floor(num / 1000); }
  const parts = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    const unit = units[i] || '';
    parts.push(readTriple(g, i < groups.length - 1) + (unit ? ' ' + unit : ''));
  }
  const s = parts.join(' ').replace(/\s+/g, ' ').trim() + ' đồng';
  return s.charAt(0).toUpperCase() + s.slice(1);
}
