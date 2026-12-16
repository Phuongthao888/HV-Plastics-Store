// Màn hình bán hàng: tìm sản phẩm không dấu, nhập tay, sửa giá, chọn phương thức thanh toán, lưu & in hóa đơn.
import { $, $$, esc, fmtMoney, fmtNum, fmtDate, parseNum, norm, toast, undoToast, modal, confirmBox, moneyInput, numberToWords, METHODS } from '../utils.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { renderInvoice, discountNote, wasHtml, updateTotals } from '../invoice.js';
import { printOrder, copiesHtml, readCopies, copyOrderImage, COPY_ICON } from '../printer.js';
import { openPrinterSetup, printerChip } from '../printer-setup.js';
import { qrCardBody, qrTitle } from '../qr.js';

const DRAFT_KEY = 'hv-draft-order';
// Đơn đang soạn dở được cất tạm ở đây khi mở một hóa đơn cũ để sửa; sửa xong / hủy sửa thì lấy lại.
const STASH_KEY = 'hv-draft-stash';
const DEFAULT_STATUS = { cash: 'paid', transfer: 'unpaid', debt: 'unpaid' };

let draft = loadDraft();
let root = null;
let activeIndex = 0;
let results = [];
let currentIdx = -1; // món đang chọn trong hóa đơn (vừa thêm / đang sửa): phím + / − đổi số lượng món này

function emptyDraft() {
  return { items: [], manualPrice: true, billDiscount: false, discountRate: 0, prepaid: 0, method: 'cash', status: 'paid', statusTouched: false, qr_id: null, customer_id: null, customer_name: '', customer_phone: '', customer_address: '', note: '' };
}
function loadDraft() {
  try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY)); if (d && Array.isArray(d.items)) return { ...emptyDraft(), ...d }; } catch { /* bỏ qua */ }
  return emptyDraft();
}
function saveDraft() {
  draft.savedAt = hasDraftContent() ? Date.now() : null;
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* bỏ qua */ }
  renderDraftState();
}

// Trạng thái tự lưu hiển thị dưới tổng tiền: người dùng biết đơn không mất khi tải lại trang.
function renderDraftState() {
  const el = root && $('#draft-state', root);
  if (!el) return;
  if (!draft.savedAt) { el.textContent = ''; return; }
  const t = new Date(draft.savedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  el.innerHTML = `<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>Đã tự lưu nháp lúc ${t}`;
  el.title = 'Đơn đang soạn được lưu trên trình duyệt này: tải lại trang hoặc lỡ đóng tab vẫn còn.';
}

// Mở màn bán hàng lần đầu sau khi tải trang mà còn đơn dở: báo cho người dùng biết đã khôi phục.
let restoreNotified = false;
function notifyRestored() {
  if (restoreNotified) return;
  restoreNotified = true;
  if (!draft.items.length) return;
  if (draft.editing) { toast(`Đang sửa dở hóa đơn ${draft.editing.code}: bấm “Lưu thay đổi” hoặc “Hủy sửa”`); return; }
  const d = draft.savedAt ? new Date(draft.savedAt) : null;
  const p2 = (n) => String(n).padStart(2, '0');
  const when = d ? ` (lưu lúc ${p2(d.getHours())}:${p2(d.getMinutes())} ngày ${p2(d.getDate())}/${p2(d.getMonth() + 1)})` : '';
  toast(`Đã khôi phục đơn đang soạn: ${draft.items.length} sản phẩm${when}`);
}

// Mở nhiều tab: đơn nháp sửa ở tab này thì tab kia cập nhật theo, tránh ghi đè lẫn nhau.
window.addEventListener('storage', (e) => {
  if (e.key !== DRAFT_KEY || !root?.isConnected) return;
  draft = loadDraft();
  render(root);
});

function defaultQrId() {
  return (store.qr.find((q) => q.is_default) || store.qr[0])?.id ?? null;
}

function billDiscountOn() {
  return !!draft.billDiscount && store.isOwner;
}

function draftOrder() {
  const subtotal = draft.items.reduce((s, it) => s + Math.round((Number(it.qty) || 0) * (Number(it.price) || 0)), 0);
  // Chiết khấu tổng bill: mức trừ mỗi sản phẩm × tổng số lượng (chỉ khi bật ô "Chiết khấu tổng bill").
  const discount_rate = billDiscountOn() ? Number(draft.discountRate) || 0 : 0;
  const discount = Math.round(discount_rate * draft.items.reduce((s, it) => s + (Number(it.qty) || 0), 0));
  const total = subtotal - discount;
  const paid_amount = draft.status === 'unpaid' ? Math.min(Number(draft.prepaid) || 0, total) : 0;
  // Sửa đơn: hóa đơn in ngày lập cũ, hoặc ngày sửa (để trống → hóa đơn hiện giờ hiện tại).
  const ed = draft.editing ? { code: draft.editing.code, created_at: draft.editing.dateMode === 'now' ? null : draft.editing.created_at } : {};
  return { ...draft, ...ed, subtotal, discount_rate, discount, total, paid_amount, qr: store.qr.find((q) => q.id === draft.qr_id) || null };
}

/**
 * Mở hóa đơn đã lưu trong màn Bán hàng để sửa (lưu / in nhầm). Đơn đang soạn dở (nếu có) được cất lại,
 * sửa xong hoặc hủy sửa thì hiện lại. Gọi từ màn Hóa đơn.
 */
export function startEdit(order) {
  if (!draft.editing && hasDraftContent()) {
    try { localStorage.setItem(STASH_KEY, JSON.stringify(draft)); } catch { /* bỏ qua */ }
  }
  const unpaid = order.status !== 'paid';
  draft = {
    ...emptyDraft(),
    items: (order.items || []).map((it, i) => ({
      key: `e${order.id}-${i}-${Date.now()}`, product_id: it.product_id || null, name: it.name || '', unit: it.unit || '',
      qty: Number(it.qty) || 0, price: Number(it.price) || 0, list_price: it.list_price ?? null,
    })),
    method: order.method || 'cash',
    status: unpaid ? 'unpaid' : 'paid',
    statusTouched: true,
    billDiscount: Number(order.discount_rate) > 0,
    discountRate: Number(order.discount_rate) || 0,
    prepaid: unpaid ? Number(order.paid_amount) || 0 : 0,
    qr_id: order.qr_id || null,
    customer_id: order.customer_id || null,
    customer_name: order.customer_name || '',
    customer_phone: order.customer_phone || '',
    customer_address: order.customer_address || '',
    note: order.note || '',
    editing: { id: order.id, code: order.code, created_at: order.created_at, dateMode: 'keep' },
  };
  currentIdx = -1;
  saveDraft();
  location.hash = '#/order';
}

/** Thoát chế độ sửa: lấy lại đơn đang soạn dở đã cất (nếu có). */
function leaveEdit() {
  let stash = null;
  try { stash = JSON.parse(localStorage.getItem(STASH_KEY)); localStorage.removeItem(STASH_KEY); } catch { /* bỏ qua */ }
  draft = stash && Array.isArray(stash.items) ? { ...emptyDraft(), ...stash, editing: null } : emptyDraft();
  currentIdx = -1;
  saveDraft();
}

export function render(el) {
  root = el;
  if (draft.qr_id && !store.qr.some((q) => q.id === draft.qr_id)) draft.qr_id = defaultQrId();
  if (draft.customer_id && !store.customers.some((c) => c.id === draft.customer_id)) draft.customer_id = null;
  // Cập nhật tồn kho mới nhất cho các dòng đang có trong đơn nháp.
  for (const it of draft.items) {
    if (!it.product_id) continue;
    const p = store.products.find((x) => x.id === it.product_id);
    if (p) { it.stock = store.stock(p); it.list_price = store.price(p); } else { it.product_id = null; it.list_price = null; }
  }

  el.innerHTML = `
    <div class="pos">
      <div class="stack pos-main">
        <div class="card">
          <div class="search-box">
            <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
            <input class="input" id="pos-search" placeholder="Tìm tên, mã sản phẩm… (gõ không dấu được, vd: “thau nhua 40”)" autocomplete="off" spellcheck="false">
            <div class="results hidden" id="pos-results"></div>
          </div>
          <div class="small muted pos-hint">Bấm vào ô để xem sản phẩm gần đây · ↑ ↓ chọn · Enter thêm
            <span class="kbd-hint" title="Phím tắt: F2 tìm sản phẩm · F4 nhập khách hàng · + / − tăng giảm số lượng món đang chọn (khi ô tìm kiếm trống) · F8 lưu đơn · F9 lưu và in"> · <span class="kbd">F2</span> tìm · <span class="kbd">F4</span> khách · <span class="kbd">+</span><span class="kbd">−</span> số lượng · <span class="kbd">F8</span> lưu · <span class="kbd">F9</span> lưu &amp; in</span></div>
          <form class="manual-form" id="manual-form" autocomplete="off">
            <span class="small bold nowrap">Sản phẩm mới</span>
            <input class="input input-sm grow" name="name" placeholder="Tên sản phẩm chưa có trong danh sách">
            <input class="input input-sm" name="unit" placeholder="ĐVT" style="width:70px">
            <input class="input input-sm" name="qty" placeholder="SL" value="1" inputmode="decimal" style="width:56px">
            <input class="input input-sm" name="price" placeholder="Đơn giá" style="width:110px">
            <button class="btn btn-sm btn-primary" type="submit"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Thêm</button>
          </form>
        </div>

        <div class="card">
          <div class="card-title"><span class="row" style="gap:8px">Khách hàng <span id="cust-badge"></span></span>
            <span class="row" style="gap:8px"><span class="small muted" id="cust-hint"></span>
            <button class="btn btn-sm btn-ghost hidden" type="button" id="cust-clear">Đổi khách</button></span></div>
          <div class="form-grid" id="cust-form">
            <label class="field"><span>Tên khách hàng</span><div class="ac">
              <input class="input" name="customer_name" value="${esc(draft.customer_name)}" placeholder="Gõ tên gần đúng để tìm khách cũ" autocomplete="off" spellcheck="false">
              <div class="results hidden" data-ac="customer_name"></div></div></label>
            <label class="field"><span>Số điện thoại</span><div class="ac">
              <input class="input" name="customer_phone" value="${esc(draft.customer_phone)}" inputmode="tel" placeholder="Gõ vài số để tìm" autocomplete="off">
              <div class="results hidden" data-ac="customer_phone"></div></div></label>
            <label class="field"><span>Địa chỉ</span><input class="input" name="customer_address" value="${esc(draft.customer_address)}"></label>
            <label class="field"><span>Ghi chú trên hóa đơn</span><input class="input" name="note" value="${esc(draft.note)}"></label>
          </div>
        </div>

        <div class="card">
          <div class="small bold" style="margin-bottom:6px">Phương thức thanh toán</div>
          <div class="method-pick" id="method-pick">
            ${Object.entries(METHODS).map(([k, v]) => `<button type="button" data-m="${k}">${v}</button>`).join('')}
          </div>
          <div id="qr-section" class="hidden" style="margin-top:12px">
            <div class="small bold" style="margin-bottom:6px">Chọn mã QR / tài khoản nhận tiền <span class="muted" style="font-weight:400">· in lên hóa đơn</span></div>
            <div class="qr-pick" id="qr-pick" role="radiogroup" aria-label="Mã QR chuyển khoản"></div>
          </div>
          <div class="small bold" style="margin:12px 0 6px">Trạng thái thanh toán</div>
          <div class="status-row">
            <div class="status-pick" id="status-pick">
              <button type="button" class="paid" data-s="paid">Đã thanh toán</button>
              <button type="button" class="unpaid" data-s="unpaid">Chưa thanh toán</button>
            </div>
            <label class="prepaid hidden" id="prepaid-box" title="Khách trả trước một phần, phần còn lại ghi nợ">
              <input class="input" id="prepaid" placeholder="Khách trả trước (đ)" inputmode="numeric" value="${draft.prepaid ? esc(new Intl.NumberFormat('vi-VN').format(draft.prepaid)) : ''}" autocomplete="off">
              <span class="small muted" id="prepaid-due"></span>
            </label>
          </div>
        </div>
      </div>

      <div class="pos-side">
        ${draft.editing ? `<div class="edit-banner" role="status">
          <svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>
          <span class="grow">Đang sửa hóa đơn <b class="mono">${esc(draft.editing.code)}</b> · mã đơn giữ nguyên</span>
          <div class="edit-date" role="group" aria-label="Ngày trên hóa đơn">
            <span class="bold">Ngày trên hóa đơn:</span>
            <label class="check"><input type="checkbox" data-date="keep"${draft.editing.dateMode !== 'now' ? ' checked' : ''}> Giữ ngày lập cũ (${esc(fmtDate(draft.editing.created_at))})</label>
            <label class="check"><input type="checkbox" data-date="now"${draft.editing.dateMode === 'now' ? ' checked' : ''}> Lấy ngày sửa (bây giờ)</label>
          </div>
        </div>` : ''}
        <div class="price-bar">
          <div class="disc-picks" role="group" aria-label="Kiểu giảm giá">
            <label class="check" title="Sửa đơn giá từng món trên hóa đơn (giảm giá theo món). Bỏ chọn: đơn giá theo giá niêm yết và bị khóa.">
              <input type="checkbox" id="manual-price" ${draft.manualPrice && store.isOwner ? 'checked' : ''}${store.isOwner ? '' : ' disabled'}> Giảm giá từng món</label>
            <label class="check" title="Nhập số tiền chiết khấu cho mỗi sản phẩm; tổng chiết khấu = số đó × tổng số lượng, trừ vào tổng bill.">
              <input type="checkbox" id="bill-disc" ${billDiscountOn() ? 'checked' : ''}${store.isOwner ? '' : ' disabled'}> Chiết khấu tổng bill</label>
          </div>
          <span class="small muted" id="price-hint"></span>
        </div>
        <div class="paper-preview" id="invoice-box"></div>
        <div class="card pos-actions">
          <div class="row">
            <span id="printer-chip"></span><span class="spacer"></span>
            <span class="muted">Tổng cộng</span>
            <span class="pos-total" id="pos-total"></span>
          </div>
          <div class="draft-state" id="draft-state" aria-live="polite"></div>
          <div class="row">
            <button class="btn" id="btn-reset" type="button">${draft.editing ? 'Hủy sửa' : 'Làm mới'}</button>
            <span class="spacer"></span>
            <button class="btn" id="btn-copy" type="button" title="Sao chép ảnh hóa đơn đang soạn để dán vào Zalo (không cần lưu đơn)" aria-label="Sao chép ảnh hóa đơn">${COPY_ICON}<span class="btn-copy-label">Sao chép</span></button>
            <button class="btn" id="btn-save" type="button">${draft.editing ? 'Lưu thay đổi' : 'Lưu đơn'}</button>
            <button class="btn btn-primary btn-lg" id="btn-save-print" type="button">
              <svg viewBox="0 0 24 24"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z"/></svg>Lưu &amp; In
            </button>
          </div>
        </div>
      </div>
    </div>`;

  const chip = $('#printer-chip', root);
  const showChip = () => { chip.innerHTML = printerChip(); };
  showChip();
  chip.onclick = (e) => { if (e.target.closest('[data-printer]')) openPrinterSetup(showChip); };
  bindSearch();
  bindManual();
  bindCustomer();
  bindPayment();
  bindManualPrice();
  renderInvoiceBox();
  renderPayment();
  $('#btn-reset', el).onclick = async () => {
    if (draft.editing) {
      if (!(await confirmBox(`Bỏ các thay đổi trên hóa đơn ${draft.editing.code}? Hóa đơn đã lưu giữ nguyên như cũ.`, { title: 'Hủy sửa hóa đơn', okLabel: 'Hủy sửa', cancelLabel: 'Tiếp tục sửa' }))) return;
      leaveEdit();
      render(root);
      return;
    }
    if (hasDraftContent() && !(await confirmReset())) return;
    resetDraft();
  };
  // Ngày trên hóa đơn khi sửa: hai ô chọn, luôn đúng một ô được chọn.
  $$('[data-date]', el).forEach((cb) => {
    cb.onchange = () => {
      draft.editing.dateMode = cb.dataset.date;
      $$('[data-date]', el).forEach((x) => { x.checked = x.dataset.date === draft.editing.dateMode; });
      saveDraft();
      renderInvoiceBox();
    };
  });
  renderDraftState();
  notifyRestored();
  $('#btn-save', el).onclick = () => submit(false);
  $('#btn-copy', el).onclick = () => {
    if (!draft.items.length) { toast('Hóa đơn chưa có sản phẩm', 'error'); $('#pos-search', root)?.focus(); return; }
    copyOrderImage(draftOrder());
  };
  $('#btn-save-print', el).onclick = () => submit(true);
  setTimeout(() => $('#pos-search', el)?.focus(), 0);
}

export function onKey(e) {
  if (!root?.isConnected) return;
  // Đang có hộp thoại thì để hộp thoại xử lý phím.
  if (document.querySelector('.modal-backdrop')) return;
  if (e.key === 'F2') { e.preventDefault(); $('#pos-search', root).focus(); return; }
  if (e.key === 'F4') { e.preventDefault(); const f = $('#cust-form [name=customer_name]', root); f.focus(); f.select(); return; }
  if (e.key === 'F8') { e.preventDefault(); submit(false); return; }
  if (e.key === 'F9') { e.preventDefault(); submit(true); return; }
  const step = { '+': 1, '=': 1, '-': -1, '_': -1 }[e.key];
  if (step && !e.ctrlKey && !e.metaKey && !e.altKey) {
    // Chỉ đổi số lượng khi không gõ chữ: ô tìm kiếm đang trống, hoặc không ở trong ô nhập nào.
    const t = e.target;
    const typing = t.matches?.('input, textarea, select, [contenteditable]') && !(t.id === 'pos-search' && !t.value);
    if (typing) return;
    e.preventDefault();
    bumpQty(step);
  }
}

function bumpQty(step) {
  const it = draft.items[currentIdx] || draft.items[draft.items.length - 1];
  if (!it) { toast('Hóa đơn chưa có sản phẩm'); return; }
  currentIdx = draft.items.indexOf(it);
  const next = Math.max(1, (Number(it.qty) || 0) + step);
  if (next === it.qty) return;
  it.qty = next;
  saveDraft();
  renderInvoiceBox();
}

function hasDraftContent() {
  return draft.items.length > 0 || ['customer_name', 'customer_phone', 'customer_address', 'note'].some((f) => String(draft[f] || '').trim());
}

/** Hỏi lại trước khi bỏ đơn đang soạn: liệt kê sản phẩm, khách hàng, thanh toán sẽ bị xóa. */
function confirmReset() {
  const o = draftOrder();
  const qty = (n) => fmtNum(Number(n) || 0);
  const cust = [draft.customer_name, draft.customer_phone, draft.customer_address].map((v) => String(v || '').trim()).filter(Boolean);
  const pay = METHODS[draft.method] + (draft.method === 'transfer' && o.qr ? ` (${o.qr.label})` : '') + ' · ' + (draft.status === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán');
  const items = o.items.length ? `<table class="cf-items">
      <thead><tr><th>Sản phẩm</th><th class="num">SL</th><th class="num">Đơn giá</th><th class="num">Thành tiền</th></tr></thead>
      <tbody>${o.items.map((it) => `<tr><td>${esc(it.name || '(chưa có tên)')}${it.unit ? ` <span class="muted">(${esc(it.unit)})</span>` : ''}</td>
        <td class="num">${qty(it.qty)}</td><td class="num">${fmtMoney(it.price)}</td><td class="num">${fmtMoney(Math.round((Number(it.qty) || 0) * (Number(it.price) || 0)))}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="3">Tổng cộng</td><td class="num">${fmtMoney(o.total)}</td></tr></tfoot>
    </table>` : '<div class="small muted">Chưa có sản phẩm nào.</div>';
  return confirmBox(o.items.length ? `Bỏ đơn đang soạn gồm ${o.items.length} sản phẩm, tổng ${fmtMoney(o.total)}?` : 'Xóa thông tin khách hàng đang nhập?', {
    title: 'Xác nhận làm mới đơn',
    okLabel: 'Bỏ đơn này',
    cancelLabel: 'Tiếp tục soạn',
    danger: true,
    html: `<div class="cf-orders"><div class="cf-order">
      <div class="small" style="margin-bottom:6px"><span class="muted">Khách:</span> ${cust.length ? cust.map(esc).join(' · ') : 'Khách lẻ'}</div>
      ${items}
      <div class="small" style="margin-top:6px"><span class="muted">Thanh toán:</span> ${esc(pay)}</div>
      ${String(draft.note || '').trim() ? `<div class="small"><span class="muted">Ghi chú:</span> ${esc(draft.note)}</div>` : ''}
    </div></div>`,
    note: 'Đơn chưa được lưu nên sẽ mất hẳn, không ảnh hưởng tồn kho. Sản phẩm/khách mới đã thêm vào danh sách vẫn được giữ.',
  });
}

function resetDraft() {
  currentIdx = -1;
  draft = emptyDraft();
  saveDraft();
  render(root);
}

// ---------- tìm kiếm ----------
function bindSearch() {
  const input = $('#pos-search', root);
  const box = $('#pos-results', root);
  const show = () => {
    const q = input.value.trim();
    results = q ? store.search(q, 30) : suggestions(8);
    activeIndex = 0;
    if (!q && !results.length) { box.classList.add('hidden'); return; }
    const lowStock = store.lowStock();
    const extraCols = store.columns.filter((c) => c.visible && !['name', 'price'].includes(c.role)).slice(0, 4);
    const head = q ? '' : `<div class="results-head">${recentIds().length ? 'Sản phẩm dùng gần đây' : 'Một số sản phẩm'} · gõ để tìm trong ${fmtNum(store.products.length)} sản phẩm</div>`;
    box.innerHTML = head + results.map((p, i) => {
      const price = store.price(p);
      const stock = store.stock(p);
      const meta = extraCols.map((c) => {
        const v = p[c.col];
        if (v === null || v === undefined || v === '') return '';
        return `${esc(c.label)}: ${esc(c.type === 'REAL' ? fmtNum(v) : v)}`;
      }).filter(Boolean).join(' · ');
      const stockBadge = stock === null ? '' : stock <= 0 ? '<span class="badge badge-bad">Hết hàng</span>' : stock <= lowStock ? `<span class="badge badge-warn">Còn ${fmtNum(stock)}</span>` : '';
      return `<div class="result${i === 0 ? ' active' : ''}" data-i="${i}">
        <div class="grow"><div class="bold">${esc(store.name(p))}</div><div class="result-meta">${meta}</div></div>
        ${stockBadge}
        <div class="num bold">${price === null ? '<span class="muted small">Chưa có giá</span>' : fmtMoney(price)}</div>
      </div>`;
    }).join('') + (q ? `<div class="result${results.length === 0 ? ' active' : ''}" data-i="${results.length}">
        <div class="grow"><div>+ ${store.isOwner ? 'Thêm sản phẩm mới' : 'Thêm hàng ngoài danh mục'} “<b>${esc(q)}</b>”</div>
        <div class="result-meta">${!store.isOwner ? 'Ghi vào đơn này, nhập giá ở dòng “Sản phẩm mới”' : results.length ? 'Tạo sản phẩm mới với tên này' : 'Không tìm thấy — tạo sản phẩm mới, nhập giá ở dòng “Sản phẩm mới”'}</div></div></div>` : '');
    box.classList.remove('hidden');
  };
  const highlight = () => $$('.result', box).forEach((r, i) => r.classList.toggle('active', i === activeIndex));
  const pick = (i) => {
    const q = input.value.trim();
    box.classList.add('hidden');
    input.value = '';
    if (i < results.length) { addProduct(results[i]); input.focus(); return; }
    if (!q) return;
    // Sản phẩm chưa có: chuyển tên xuống dòng "Sản phẩm mới" để nhập giá rồi lưu vào danh sách.
    const form = $('#manual-form', root);
    form.name.value = q;
    form.price.focus();
  };
  input.addEventListener('input', show);
  // Không tự mở khi trang vừa tải (ô tìm kiếm được focus sẵn): chỉ mở khi bấm chuột, gõ, hoặc nhấn ↓.
  input.addEventListener('click', () => { if (box.classList.contains('hidden')) show(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && box.classList.contains('hidden')) { e.preventDefault(); show(); return; }
    const n = results.length + (input.value.trim() ? 1 : 0);
    if (!n) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); activeIndex = (activeIndex + 1) % n; highlight(); $('.result.active', box)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); activeIndex = (activeIndex - 1 + n) % n; highlight(); $('.result.active', box)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); if (!box.classList.contains('hidden')) pick(activeIndex); }
    else if (e.key === 'Escape') { input.value = ''; box.classList.add('hidden'); }
  });
  box.addEventListener('mousedown', (e) => {
    e.preventDefault(); // giữ con trỏ trong ô tìm kiếm
    const r = e.target.closest('.result');
    if (r) pick(Number(r.dataset.i));
  });
  input.addEventListener('blur', () => setTimeout(() => box.classList.add('hidden'), 120));
}

// Sản phẩm vừa bán gần đây (lưu trên trình duyệt), hiện ra khi bấm vào ô tìm kiếm.
const RECENT_KEY = 'hv-recent-products';
function recentIds() {
  try { const a = JSON.parse(localStorage.getItem(RECENT_KEY)); return Array.isArray(a) ? a : []; } catch { return []; }
}
function rememberProduct(id) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentIds().filter((x) => x !== id)].slice(0, 30))); } catch { /* bỏ qua */ }
}
function suggestions(limit) {
  const byId = new Map(store.products.map((p) => [p.id, p]));
  const out = recentIds().map((id) => byId.get(id)).filter(Boolean).slice(0, limit);
  for (const p of store.products) {
    if (out.length >= limit) break;
    if (!out.includes(p) && store.name(p)) out.push(p);
  }
  return out;
}

// Dòng báo nhỏ "Đã thêm … vào bill": không chặn thao tác (không bấm được, tự ẩn sau 1,8 giây).
let flashTimer = 0;
function flashAdded(name, qty, isNew) {
  let el = document.getElementById('pos-flash');
  if (!el) {
    el = document.createElement('div');
    el.id = 'pos-flash';
    el.className = 'pos-flash';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  const n = new Intl.NumberFormat('vi-VN').format(Number(qty) || 0);
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg><span class="pos-flash-text">Đã thêm <b>${esc(name)}</b></span><span class="pos-flash-qty">SL ${n}</span>`;
  // Đặt ở phía trên vùng đang nhìn thấy, ngay dưới thanh tiêu đề: bàn phím điện thoại / iPad che mất phần đáy.
  // Khi bàn phím mở, iPhone cuộn khung nhìn: visualViewport.offsetTop cho biết khung nhìn đang lệch bao nhiêu.
  const bar = document.getElementById('topbar');
  const barH = bar && getComputedStyle(bar).display !== 'none' ? bar.offsetHeight : 0;
  el.style.top = `${Math.round((window.visualViewport?.offsetTop || 0) + barH + 10)}px`;
  el.classList.remove('show');
  void el.offsetWidth; // chạy lại hiệu ứng khi thêm liên tiếp
  el.classList.add('show');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

function addProduct(p, { qty = 1, price } = {}) {
  rememberProduct(p.id);
  const existing = draft.items.find((it) => it.product_id === p.id);
  if (existing) {
    existing.qty = (Number(existing.qty) || 0) + qty;
    if (price !== undefined) existing.price = price;
    currentIdx = draft.items.indexOf(existing);
  } else {
    currentIdx = draft.items.length;
    draft.items.push({
      key: crypto.randomUUID?.() || String(Date.now() + Math.random()),
      product_id: p.id, name: store.name(p), unit: store.unit(p), qty, price: price ?? store.price(p) ?? 0, stock: store.stock(p), list_price: store.price(p),
    });
  }
  saveDraft();
  renderInvoiceBox();
  flashAdded(store.name(p), existing ? existing.qty : qty, !existing);
  if (price === undefined && store.price(p) === null) focusField(draft.items.findIndex((it) => it.product_id === p.id), 'price');
}

function addManual({ name, unit = '', qty = 1, price = 0 }) {
  currentIdx = draft.items.length;
  draft.items.push({ key: crypto.randomUUID?.() || String(Date.now() + Math.random()), product_id: null, name, unit, qty, price, stock: null, list_price: null });
  saveDraft();
  renderInvoiceBox();
  flashAdded(name, qty, true);
}

// Sản phẩm tự nhập: trùng tên (không dấu, không phân biệt hoa thường) thì dùng sản phẩm có sẵn, chưa có thì tạo mới trong danh sách.
async function addNewProduct({ name, unit, qty, price }) {
  const key = norm(name);
  const found = store.products.find((p) => norm(store.name(p)) === key);
  if (found) {
    addProduct(found, { qty, price: store.isOwner ? price : undefined });
    toast(`“${store.name(found)}” đã có trong danh sách, dùng sản phẩm có sẵn`);
    return;
  }
  const nameCol = store.col('name');
  // Nhân viên không được thêm sản phẩm vào danh sách: ghi thành dòng hàng ngoài danh mục.
  if (!nameCol || !store.isOwner) { addManual({ name, unit, qty, price }); return; }
  const values = { [nameCol]: name };
  if (store.col('unit') && unit) values[store.col('unit')] = unit;
  if (store.col('price')) values[store.col('price')] = price;
  const created = await api.post('/api/products', values);
  store.upsertProduct(created);
  addProduct(created, { qty, price });
  toast(`Đã thêm “${name}” vào danh sách sản phẩm`);
}

function focusField(i, f) {
  setTimeout(() => { const inp = $(`#invoice-box tr[data-i="${i}"] [data-f="${f}"]`, root); inp?.focus(); inp?.select(); }, 0);
}

function bindManual() {
  const form = $('#manual-form', root);
  moneyInput(form.price);
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const name = form.name.value.trim();
    const qty = parseNum(form.qty.value);
    const price = parseNum(form.price.value);
    if (!name) { toast('Vui lòng nhập tên sản phẩm', 'error'); form.name.focus(); return; }
    if (Number.isNaN(qty) || qty <= 0) { toast('Số lượng không hợp lệ', 'error'); form.qty.focus(); return; }
    if (Number.isNaN(price) || price < 0) { toast('Vui lòng nhập đơn giá', 'error'); form.price.focus(); return; }
    busy = true;
    try {
      await addNewProduct({ name, unit: form.unit.value.trim(), qty, price });
      form.reset();
      form.qty.value = '1';
      $('#pos-search', root).focus();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  });
}

// ---------- khách hàng ----------
const CUST_FIELDS = { customer_name: 'name', customer_phone: 'phone', customer_address: 'address' };

function linkedCustomer() {
  return draft.customer_id ? store.customers.find((c) => c.id === draft.customer_id) || null : null;
}

function renderCustomerState() {
  const c = linkedCustomer();
  const badge = $('#cust-badge', root);
  if (c) {
    const extra = [c.order_count ? `${c.order_count} đơn` : 'chưa có đơn', c.debt > 0 ? `nợ ${fmtMoney(c.debt)}` : ''].filter(Boolean).join(' · ');
    badge.innerHTML = `<span class="badge badge-ok">${c.order_count ? 'Khách quen' : 'Đã lưu khách'}</span> <span class="small muted">${esc(extra)}</span>`;
  } else if (draft.customer_name.trim()) {
    badge.innerHTML = '<span class="badge badge-info">Khách mới</span> <span class="small muted">tự lưu vào danh sách khi lưu đơn</span>';
  } else badge.innerHTML = '';
  $('#cust-clear', root).classList.toggle('hidden', !(c || draft.customer_name || draft.customer_phone || draft.customer_address));
}

function fillCustomer(c) {
  draft.customer_id = c.id;
  for (const [f, k] of Object.entries(CUST_FIELDS)) {
    draft[f] = c[k] || '';
    $(`#cust-form [name=${f}]`, root).value = draft[f];
  }
  saveDraft();
  renderCustomerState();
  refreshInvoiceHeader();
}

async function addCustomer() {
  try {
    const c = await api.post('/api/customers', { name: draft.customer_name, phone: draft.customer_phone, address: draft.customer_address });
    store.upsertCustomer(c);
    fillCustomer(store.customers.find((x) => x.id === c.id) || c);
    toast(c.existing ? `“${c.name}” đã có trong danh sách, dùng khách có sẵn` : `Đã thêm khách hàng “${c.name}”`);
  } catch (e) { toast(e.message, 'error'); }
}

function bindCustomer() {
  const form = $('#cust-form', root);
  let acResults = [];
  let acIndex = 0;
  let acBox = null;

  const close = () => { acBox?.classList.add('hidden'); acBox = null; };
  const show = (input) => {
    const box = $(`[data-ac="${input.name}"]`, form);
    const q = input.value.trim();
    acResults = q ? store.searchCustomers(q, 8) : [];
    const canAdd = input.name === 'customer_name' && q && !linkedCustomer()
      && !store.customers.some((c) => c._name === norm(q));
    if (!acResults.length && !canAdd) { box.classList.add('hidden'); return; }
    acIndex = 0;
    box.innerHTML = acResults.map((c, i) => `<div class="result${i === 0 ? ' active' : ''}" data-i="${i}">
        <div class="grow"><div class="bold">${esc(c.name)}</div>
        <div class="result-meta">${esc([c.phone, c.address].filter(Boolean).join(' · ') || 'Chưa có SĐT, địa chỉ')}</div></div>
        ${c.debt > 0 ? `<span class="badge badge-warn">Nợ ${fmtMoney(c.debt)}</span>` : ''}
        <span class="small muted nowrap">${c.order_count || 0} đơn</span>
      </div>`).join('') + (canAdd ? `<div class="result${acResults.length ? '' : ' active'}" data-i="${acResults.length}">
        <div class="grow"><div>+ Thêm khách hàng mới “<b>${esc(q)}</b>”</div>
        <div class="result-meta">Lưu vào danh sách khách hàng cùng SĐT, địa chỉ đang nhập</div></div></div>` : '');
    box.classList.remove('hidden');
    acBox = box;
  };
  const pick = (i) => {
    close();
    if (i < acResults.length) { fillCustomer(acResults[i]); $('#cust-form [name=note]', root).focus(); }
    else addCustomer();
  };

  form.addEventListener('input', (e) => {
    const f = e.target.name;
    if (!f) return;
    draft[f] = e.target.value;
    // Sửa tên/SĐT khác với khách đã chọn thì coi như khách khác.
    const c = linkedCustomer();
    if (c && f in CUST_FIELDS && f !== 'customer_address' && norm(e.target.value) !== norm(c[CUST_FIELDS[f]] || '')) draft.customer_id = null;
    saveDraft();
    renderCustomerState();
    refreshInvoiceHeader();
    if (f === 'customer_name' || f === 'customer_phone') show(e.target);
  });
  form.addEventListener('keydown', (e) => {
    if (!acBox || !e.target.closest('.ac')) return;
    const n = $$('.result', acBox).length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      acIndex = (acIndex + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      $$('.result', acBox).forEach((r, i) => r.classList.toggle('active', i === acIndex));
      $('.result.active', acBox)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') { e.preventDefault(); pick(acIndex); }
    else if (e.key === 'Escape') close();
  });
  form.addEventListener('mousedown', (e) => {
    const r = e.target.closest('.ac .result');
    if (!r) return;
    e.preventDefault();
    pick(Number(r.dataset.i));
  });
  form.addEventListener('focusout', () => setTimeout(() => { if (!form.contains(document.activeElement)) close(); else if (acBox && !acBox.parentElement.contains(document.activeElement)) close(); }, 120));
  $('#cust-clear', root).onclick = () => {
    draft.customer_id = null;
    for (const f of [...Object.keys(CUST_FIELDS), 'note']) { draft[f] = ''; $(`#cust-form [name=${f}]`, root).value = ''; }
    saveDraft();
    renderCustomerState();
    refreshInvoiceHeader();
    $('#cust-form [name=customer_name]', root).focus();
  };
  renderCustomerState();
}

// ---------- sửa giá thủ công ----------
// Mặc định đơn giá theo giá niêm yết và bị khóa, tránh lỡ tay sửa. Bật công tắc để nhập giá riêng cho khách.
// Sản phẩm chưa có giá niêm yết (hoặc nhập tay) luôn được nhập giá.
function priceEditable(it) {
  return (draft.manualPrice && store.isOwner) || it.list_price === null || it.list_price === undefined;
}

const customItems = () => draft.items.filter((it) => it.list_price !== null && it.list_price !== undefined && Number(it.price) !== Number(it.list_price));

function renderPriceHint() {
  const el = $('#price-hint', root);
  if (!el) return;
  const n = customItems().length;
  el.textContent = !store.isOwner ? 'Chỉ chủ cửa hàng được sửa giá'
    : n ? `${n} sản phẩm đã sửa giá` : draft.manualPrice ? 'Bấm vào đơn giá trên hóa đơn để sửa' : 'Đang dùng giá niêm yết';
}

function bindManualPrice() {
  const bill = $('#bill-disc', root);
  bill.onchange = () => {
    draft.billDiscount = bill.checked;
    saveDraft();
    renderInvoiceBox();
    if (bill.checked) setTimeout(() => $('#invoice-box [data-bill-rate]', root)?.focus(), 0);
  };
  const cb = $('#manual-price', root);
  cb.onchange = async () => {
    if (cb.checked) {
      draft.manualPrice = true;
      saveDraft();
      renderInvoiceBox();
      const i = draft.items[currentIdx] ? currentIdx : draft.items.length - 1;
      if (i >= 0) focusField(i, 'price');
      return;
    }
    const custom = customItems();
    if (custom.length) {
      const back = await confirmBox(`Tắt sửa giá thủ công. ${custom.length} sản phẩm đã sửa giá: giữ giá đã sửa hay trả về giá niêm yết?`, {
        title: 'Tắt chỉnh sửa giá thủ công',
        okLabel: 'Trả về giá niêm yết',
        cancelLabel: 'Giữ giá đã sửa',
        html: `<table class="cf-items" style="margin-top:10px">
          <thead><tr><th>Sản phẩm</th><th class="num">Giá niêm yết</th><th class="num">Giá bán</th></tr></thead>
          <tbody>${custom.map((it) => `<tr><td>${esc(it.name)}</td><td class="num">${Number(it.price) < Number(it.list_price) ? `<s>${fmtMoney(it.list_price)}</s>` : fmtMoney(it.list_price)}</td><td class="num">${fmtMoney(it.price)}</td></tr>`).join('')}</tbody>
        </table>`,
        note: 'Dù chọn cách nào, đơn giá sẽ bị khóa lại cho đến khi bật công tắc lần nữa.',
      });
      if (back) for (const it of custom) it.price = it.list_price;
    }
    draft.manualPrice = false;
    saveDraft();
    renderInvoiceBox();
  };
}

// ---------- hóa đơn xem trước (sửa trực tiếp) ----------
function renderInvoiceBox() {
  const box = $('#invoice-box', root);
  const order = draftOrder();
  box.innerHTML = renderInvoice(order, { editable: true, priceEditable, billEdit: billDiscountOn() });
  const rateInp = $('[data-bill-rate]', box);
  if (rateInp) moneyInput(rateInp);
  renderPriceHint();
  $('#pos-total', root).textContent = fmtMoney(order.total);
  $$('input[data-f="price"]', box).forEach(moneyInput);
  // Ô tên nhiều dòng: giãn theo nội dung; Enter không xuống dòng.
  const fit = (ta) => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
  $$('textarea[data-f="name"]', box).forEach((ta) => {
    fit(ta);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ta.blur(); } });
  });
  $$(`tr[data-i="${currentIdx}"]`, box).forEach((tr) => tr.classList.add('is-current'));

  box.oninput = (e) => {
    if (e.target.matches('[data-bill-rate]')) {
      const n = parseNum(e.target.value);
      draft.discountRate = Number.isNaN(n) || n < 0 ? 0 : n;
      saveDraft();
      refreshTotals();
      return;
    }
    const inp = e.target.closest('[data-f]');
    if (!inp) return;
    const tr = inp.closest('tr');
    const it = draft.items[Number(tr.dataset.i)];
    if (!it) return;
    if (inp.dataset.f === 'name') {
      if (/\n/.test(inp.value)) inp.value = inp.value.replace(/\s*\n\s*/g, ' ');
      it.name = inp.value;
      inp.style.height = 'auto';
      inp.style.height = inp.scrollHeight + 'px';
    }
    else {
      const n = parseNum(inp.value);
      it[inp.dataset.f] = Number.isNaN(n) ? 0 : n;
      $('[data-amount]', tr).textContent = new Intl.NumberFormat('vi-VN').format(Math.round((Number(it.qty) || 0) * (Number(it.price) || 0)));
      const disc = $(`tr[data-i="${tr.dataset.i}"] [data-disc]`, box);
      if (disc) disc.innerHTML = discountNote(it);
      const was = $('[data-was]', tr);
      if (was) was.innerHTML = wasHtml(it);
      refreshTotals();
      renderPriceHint();
    }
    saveDraft();
  };
  box.onclick = (e) => {
    // Nút − / + số lượng: đổi giá trị ô rồi cho chạy chung đường cập nhật với khi gõ tay.
    const step = e.target.closest('[data-qstep]');
    if (step) {
      const inp = $('input[data-f="qty"]', step.parentElement);
      const it = draft.items[Number(step.closest('tr').dataset.i)];
      if (!inp || !it) return;
      const next = Math.round(((Number(it.qty) || 0) + Number(step.dataset.qstep)) * 1000) / 1000;
      if (next <= 0) return toast('Số lượng tối thiểu là 1. Bấm × để bỏ sản phẩm.');
      inp.value = fmtNum(next);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const del = e.target.closest('[data-del]');
    if (!del) return;
    const i = Number(del.closest('tr').dataset.i);
    draft.items.splice(i, 1);
    if (currentIdx >= i) currentIdx--;
    saveDraft();
    renderInvoiceBox();
  };
  // focusin/focusout không có thuộc tính on…: gắn bằng addEventListener, mỗi khung hóa đơn một lần.
  if (box.dataset.bound) return;
  box.dataset.bound = '1';
  box.addEventListener('focusin', (e) => {
    const tr = e.target.closest('tr[data-i]');
    if (!tr || Number(tr.dataset.i) === currentIdx) return;
    currentIdx = Number(tr.dataset.i);
    $$('tr.is-current', box).forEach((x) => x.classList.remove('is-current'));
    $$(`tr[data-i="${currentIdx}"]`, box).forEach((x) => x.classList.add('is-current'));
  });
  box.addEventListener('focusout', (e) => {
    // Rời khỏi hóa đơn thì dựng lại để cập nhật định dạng số và cảnh báo tồn kho.
    if (e.target.dataset?.f && !box.contains(e.relatedTarget)) renderInvoiceBox();
  });
}

function refreshTotals() {
  const o = draftOrder();
  const box = $('#invoice-box', root);
  updateTotals(box, o, { billEdit: billDiscountOn() });
  $('[data-bill-total]', box)?.closest('[data-bill-row]')?.classList.toggle('is-bad', o.total < 0);
  $('#pos-total', root).textContent = fmtMoney(o.total);
}

const refreshInvoiceHeader = (() => {
  let t;
  return () => { clearTimeout(t); t = setTimeout(() => { if (!$('#invoice-box', root)?.contains(document.activeElement)) renderInvoiceBox(); }, 250); };
})();

// ---------- thanh toán ----------
function bindPayment() {
  $('#method-pick', root).onclick = (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    draft.method = b.dataset.m;
    if (!draft.statusTouched) draft.status = DEFAULT_STATUS[draft.method];
    if (draft.method === 'transfer' && !draft.qr_id) draft.qr_id = defaultQrId();
    saveDraft();
    renderPayment();
    renderInvoiceBox();
  };
  $('#status-pick', root).onclick = (e) => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    draft.status = b.dataset.s;
    draft.statusTouched = true;
    saveDraft();
    renderPayment();
    renderInvoiceBox();
  };
  const pre = $('#prepaid', root);
  moneyInput(pre);
  pre.addEventListener('input', () => {
    const n = parseNum(pre.value);
    draft.prepaid = Number.isNaN(n) || n < 0 ? 0 : n;
    saveDraft();
    renderPrepaidDue();
    refreshInvoiceHeader();
  });
  $('#qr-pick', root).onclick = (e) => {
    const b = e.target.closest('[data-q]');
    if (!b) return;
    draft.qr_id = Number(b.dataset.q);
    saveDraft();
    renderPayment();
    renderInvoiceBox();
  };
}

function renderPayment() {
  $$('#method-pick [data-m]', root).forEach((b) => b.classList.toggle('active', b.dataset.m === draft.method));
  $$('#status-pick [data-s]', root).forEach((b) => b.classList.toggle('active', b.dataset.s === draft.status));
  $('#prepaid-box', root).classList.toggle('hidden', draft.status !== 'unpaid');
  renderPrepaidDue();
  const qrSec = $('#qr-section', root);
  qrSec.classList.toggle('hidden', draft.method !== 'transfer');
  $('#qr-pick', root).innerHTML = store.qr.length
    ? store.qr.map((q) => {
      const on = q.id === draft.qr_id;
      return `<button type="button" class="qr-opt${on ? ' active' : ''}" data-q="${q.id}" role="radio" aria-checked="${on}"
          title="${esc(qrTitle(q))}">
        ${qrCardBody(q)}
        <span class="qr-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg></span>
      </button>`;
    }).join('')
    : '<div class="small muted">Chưa có mã QR nào. <a href="#/settings">Thêm mã QR trong Cài đặt</a>.</div>';
  $('#cust-hint', root).textContent = draft.method === 'debt' ? 'Bắt buộc nhập tên khách cho đơn công nợ' : '';
}

function renderPrepaidDue() {
  const el = $('#prepaid-due', root);
  if (!el) return;
  const o = draftOrder();
  const pre = Number(draft.prepaid) || 0;
  el.textContent = draft.status === 'unpaid' && pre > 0 ? (pre >= o.total && o.total > 0 ? 'Trả đủ: sẽ lưu là Đã thanh toán' : `Còn nợ ${fmtMoney(o.total - pre)}`) : '';
}

/** Bán vượt tồn kho (tồn sẽ âm): hỏi lại kèm từng sản phẩm, tồn hiện tại và tồn sau khi bán. */
async function confirmOverStock() {
  // Gộp số lượng theo sản phẩm (một sản phẩm có thể nằm ở nhiều dòng).
  const byProduct = new Map();
  for (const it of draft.items) {
    if (!it.product_id) continue;
    const p = store.products.find((x) => x.id === it.product_id);
    const stock = p ? store.stock(p) : null;
    if (stock === null) continue;
    const cur = byProduct.get(it.product_id) || { name: it.name, unit: it.unit, stock, qty: 0 };
    cur.qty += Number(it.qty) || 0;
    byProduct.set(it.product_id, cur);
  }
  const over = [...byProduct.values()].filter((r) => r.qty > r.stock);
  if (!over.length) return true;
  const n = (v) => fmtNum(v);
  return confirmBox(over.length === 1 ? `“${over[0].name}” ${over[0].stock > 0 ? `chỉ còn ${n(over[0].stock)} trong kho` : `đã hết hàng (tồn ${n(over[0].stock)})`}. Vẫn bán ${n(over[0].qty)}?` : `${over.length} sản phẩm bán vượt số tồn kho. Vẫn lưu đơn?`, {
    title: 'Bán vượt tồn kho',
    okLabel: 'Vẫn bán',
    cancelLabel: 'Xem lại đơn',
    html: `<table class="cf-items" style="margin-top:10px">
      <thead><tr><th>Sản phẩm</th><th class="num">Tồn hiện tại</th><th class="num">Bán</th><th class="num">Tồn sau khi bán</th></tr></thead>
      <tbody>${over.map((r) => `<tr><td>${esc(r.name)}${r.unit ? ` <span class="muted">(${esc(r.unit)})</span>` : ''}</td><td class="num">${n(r.stock)}</td>
        <td class="num">${n(r.qty)}</td><td class="num text-bad bold">${n(r.stock - r.qty)}</td></tr>`).join('')}</tbody>
    </table>`,
    note: 'Tồn kho sẽ thành số âm. Sau khi nhập hàng hoặc kiểm kê, vào Sản phẩm › lọc “Tồn âm” để điều chỉnh lại.',
  });
}

// ---------- lưu đơn ----------
let saving = false;
async function submit(print) {
  if (saving) return;
  if (!draft.items.length) { toast('Hóa đơn chưa có sản phẩm', 'error'); $('#pos-search', root)?.focus(); return; }
  const bad = draft.items.findIndex((it) => !String(it.name).trim() || !(Number(it.qty) > 0));
  if (bad >= 0) { toast('Có dòng thiếu tên hoặc số lượng không hợp lệ', 'error'); focusField(bad, String(draft.items[bad].name).trim() ? 'qty' : 'name'); return; }
  if (draft.method === 'debt' && !draft.customer_name.trim()) {
    toast('Đơn công nợ cần có tên khách hàng', 'error');
    $('#cust-form [name=customer_name]', root)?.focus();
    return;
  }
  if (!(await confirmOverStock())) return;
  const zero = draft.items.filter((it) => !(Number(it.price) > 0));
  if (zero.length && !(await confirmBox(`Có ${zero.length} sản phẩm giá 0 ₫ (${zero.map((z) => z.name).join(', ')}). Vẫn lưu?`))) return;
  if (draftOrder().total < 0) { toast('Chiết khấu lớn hơn tiền hàng', 'error'); $('#invoice-box [data-bill-rate]', root)?.focus(); return; }
  if (draft.method === 'transfer' && !draft.qr_id && store.qr.length) draft.qr_id = defaultQrId();
  const prepaid = draft.status === 'unpaid' ? Number(draft.prepaid) || 0 : 0;
  if (prepaid > draftOrder().total) { toast('Số tiền khách trả trước lớn hơn tổng đơn', 'error'); $('#prepaid', root)?.focus(); return; }

  saving = true;
  try {
    const payload = {
      items: draft.items.map(({ product_id, name, unit, qty, price, list_price }) => ({ product_id, name, unit, qty, price, list_price })),
      discount_rate: billDiscountOn() ? Number(draft.discountRate) || 0 : 0,
      method: draft.method, status: draft.status, paid_amount: prepaid, qr_id: draft.method === 'transfer' ? draft.qr_id : null,
      customer_id: draft.customer_id, customer_name: draft.customer_name, customer_phone: draft.customer_phone, customer_address: draft.customer_address, note: draft.note,
    };
    const editing = draft.editing;
    const order = editing ? await api.put(`/api/orders/${editing.id}/edit`, { ...payload, date_mode: editing.dateMode === 'now' ? 'now' : 'keep' }) : await api.post('/api/orders', payload);
    if (editing) leaveEdit();
    else { draft = emptyDraft(); currentIdx = -1; saveDraft(); }
    const reload = () => Promise.all([store.reloadProducts(), store.reloadCustomers()]).catch(() => {});
    await reload();
    render(root);
    if (editing) undoToast(`Đã cập nhật hóa đơn ${order.code}`, order.undo, reload);
    else toast(`Đã lưu đơn ${order.code}`);
    if (print) await printOrder(order);
    showDone(order, !!editing);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    saving = false;
  }
}

function showDone(order, edited = false) {
  const body = document.createElement('div');
  body.innerHTML = `<div class="row" style="margin-bottom:12px"><span class="badge badge-ok">${edited ? 'Đã cập nhật' : 'Đã lưu'}</span>
      <span class="bold mono">${esc(order.code)}</span><span class="spacer"></span><span class="bold">${fmtMoney(order.total)}</span></div>
    <div class="paper-preview">${renderInvoice(order)}</div>`;
  const dlg = modal({
    title: edited ? 'Đã sửa hóa đơn' : 'Hoàn tất đơn hàng',
    body,
    actions: [
      { label: 'Sao chép ảnh', onClick: () => { copyOrderImage(order); return false; } },
      { label: 'In hóa đơn', onClick: async (close, back) => { await printOrder(order, { copies: readCopies(back) }); return false; } },
      { label: 'Đơn mới', cls: 'btn-primary', onClick: () => { setTimeout(() => $('#pos-search', root)?.focus(), 50); } },
    ],
  });
  // Ô số bản in nằm cạnh nút In hóa đơn.
  $('.modal-foot', dlg.el)?.insertAdjacentHTML('afterbegin', copiesHtml());
}
