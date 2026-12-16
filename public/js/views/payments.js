// Quản lý thanh toán: 3 danh sách theo phương thức (Tiền mặt / Chuyển khoản / Công nợ),
// trong mỗi danh sách tích chọn xem Chưa thanh toán / Đã thanh toán, đổi trạng thái là danh sách cập nhật ngay.
import { $, $$, esc, fmtMoney, fmtDate, toast, undoToast, modal, confirmBox, debounce, download, parseNum, moneyInput, METHODS, STATUSES, PAY_METHODS, statusBadge, methodBadge, dueOf, isPartial } from '../utils.js';

const orderLine = (o) => `${o.code} · ${o.customer_name || 'Khách lẻ'} · ${fmtMoney(o.total)}`;
const PAID_NOTE = {
  paid: 'Ngày thanh toán sẽ được ghi là thời điểm hiện tại.',
  unpaid: 'Ngày thanh toán đã ghi trước đó sẽ bị xóa.',
};

/** Chi tiết một đơn trong hộp xác nhận. status: trạng thái mới (bỏ trống nếu không đổi trạng thái). */
function orderDetailHtml(o, status) {
  const qty = (n) => new Intl.NumberFormat('vi-VN').format(Number(n) || 0);
  const cust = [o.customer_name || 'Khách lẻ', o.customer_phone, o.customer_address].filter(Boolean).map(esc).join(' · ');
  return `<div class="cf-order">
    <div class="cf-head">
      <span class="mono bold">${esc(o.code)}</span>
      <span class="small muted">${esc(fmtDate(o.created_at))}</span>
      ${methodBadge(o.method)}
      <span class="cf-change">${statusBadge(o.status, o)}${status ? `<span class="muted">→</span>${statusBadge(status)}` : ''}</span>
    </div>
    <div class="small" style="margin:4px 0 6px"><span class="muted">Khách:</span> ${cust}</div>
    <table class="cf-items">
      <thead><tr><th>Sản phẩm</th><th class="num">SL</th><th class="num">Đơn giá</th><th class="num">Thành tiền</th></tr></thead>
      <tbody>${(o.items || []).map((it) => `<tr>
        <td>${esc(it.name)}${it.unit ? ` <span class="muted">(${esc(it.unit)})</span>` : ''}</td>
        <td class="num">${qty(it.qty)}</td><td class="num">${fmtMoney(it.price)}</td><td class="num">${fmtMoney(it.amount)}</td>
      </tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="3">Tổng cộng</td><td class="num">${fmtMoney(o.total)}</td></tr>
        ${isPartial(o) ? `<tr class="cf-paid"><td colspan="3">Đã trả (${(o.payments || []).length} lần)</td><td class="num">${fmtMoney(o.paid_amount)}</td></tr>
        <tr><td colspan="3">Còn nợ</td><td class="num">${fmtMoney(dueOf(o))}</td></tr>` : ''}</tfoot>
    </table>
    ${o.note ? `<div class="small" style="margin-top:6px"><span class="muted">Ghi chú:</span> ${esc(o.note)}</div>` : ''}
  </div>`;
}

/** Hỏi lại trước khi đổi trạng thái thanh toán của một hoặc nhiều đơn, kèm chi tiết từng đơn. */
export async function confirmStatus(list, status) {
  let changing = list.filter((o) => o.status !== status);
  if (!changing.length) return false;
  // Danh sách chỉ có tóm tắt: tải đủ sản phẩm của từng đơn để hiển thị.
  if (changing.some((o) => !o.items || !o.payments)) {
    try { changing = await Promise.all(changing.map((o) => (o.items && o.payments ? o : api.get(`/api/orders/${o.id}`)))); } catch (e) { toast(e.message, 'error'); return false; }
  }
  const notes = [PAID_NOTE[status]];
  const partial = changing.filter(isPartial);
  if (status === 'paid' && partial.length) {
    notes.push(`${partial.length} đơn khách đã trả một phần: ghi nhận thu nốt ${fmtMoney(partial.reduce((s, o) => s + dueOf(o), 0))} còn lại.`);
  }
  const withPay = changing.filter((o) => (o.payments || []).length);
  if (status === 'unpaid' && withPay.length) {
    const n = withPay.reduce((s, o) => s + o.payments.length, 0);
    notes.push(`${n} lần thu tiền đã ghi (tổng ${fmtMoney(withPay.reduce((s, o) => s + (Number(o.paid_amount) || 0), 0))}) sẽ bị xóa: đơn trở về chưa trả đồng nào.`);
  }
  const total = changing.reduce((s, o) => s + (Number(o.total) || 0), 0);
  const msg = changing.length === 1
    ? `Chuyển đơn này từ “${STATUSES[changing[0].status]}” sang “${STATUSES[status]}”?`
    : `Chuyển ${changing.length} đơn (tổng ${fmtMoney(total)}) sang “${STATUSES[status]}”?`;
  return confirmBox(msg, {
    title: status === 'paid' ? 'Xác nhận đã thanh toán' : 'Xác nhận chuyển về chưa thanh toán',
    okLabel: status === 'paid' ? 'Đánh dấu đã thanh toán' : 'Chuyển về chưa thanh toán',
    danger: status === 'unpaid',
    html: `<div class="cf-orders">${changing.map((o) => orderDetailHtml(o, status)).join('')}</div>`,
    note: notes.join(' '),
    wide: changing.length > 1,
  });
}

/**
 * Hộp thu tiền cho một đơn: nhập số tiền (mặc định = số còn nợ), hình thức, ghi chú.
 * Thu đủ thì đơn tự chuyển sang "Đã thanh toán". onDone(order) chạy sau khi lưu (và sau khi hoàn tác).
 */
export async function collectPayment(orderOrId, onDone) {
  let o;
  try { o = await api.get(`/api/orders/${orderOrId.id ?? orderOrId}`); } catch (e) { return toast(e.message, 'error'); }
  const due = dueOf(o);
  if (!due) return toast(`Đơn ${o.code} đã thanh toán đủ`);
  const body = document.createElement('form');
  body.innerHTML = `
    <div class="pay-sum">
      <div><span class="muted small">Tổng đơn</span><b>${fmtMoney(o.total)}</b></div>
      <div><span class="muted small">Đã trả</span><b>${fmtMoney(o.paid_amount)}</b></div>
      <div><span class="muted small">Còn nợ</span><b class="text-warn">${fmtMoney(due)}</b></div>
    </div>
    <div class="small" style="margin:8px 0 12px"><span class="mono bold">${esc(o.code)}</span> · ${esc(o.customer_name || 'Khách lẻ')} · ${esc(fmtDate(o.created_at))}</div>
    ${paymentsTable(o)}
    <div class="form-grid" style="margin-top:12px">
      <label class="field"><span>Số tiền thu lần này *</span><input class="input" name="amount" value="${esc(new Intl.NumberFormat('vi-VN').format(due))}" autocomplete="off">
        <span class="field-hint" data-hint></span></label>
      <label class="field"><span>Hình thức</span><select class="select" name="method">
        ${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}"${(o.method === 'transfer' ? 'transfer' : 'cash') === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field full"><span>Ghi chú</span><input class="input" name="note" placeholder="vd: khách chuyển khoản lần 2"></label>
    </div>`;
  const hint = () => {
    const n = parseNum(body.amount.value);
    $('[data-hint]', body).textContent = Number.isNaN(n) || n <= 0 ? 'Nhập số tiền khách trả'
      : n > due ? `Lớn hơn số còn nợ (${fmtMoney(due)})`
        : n === due ? 'Thu đủ: đơn sẽ chuyển sang Đã thanh toán' : `Sau lần này còn nợ ${fmtMoney(due - n)}`;
  };
  moneyInput(body.amount);
  body.amount.addEventListener('input', hint);
  hint();
  body.addEventListener('submit', (e) => e.preventDefault());
  modal({
    title: `Thu tiền đơn ${o.code}`,
    body,
    actions: [
      { label: 'Hủy' },
      {
        label: 'Ghi nhận thu tiền', cls: 'btn-primary', onClick: async () => {
          const amount = parseNum(body.amount.value);
          if (Number.isNaN(amount) || amount <= 0) { toast('Số tiền thu không hợp lệ', 'error'); body.amount.focus(); return false; }
          if (amount > due) { toast(`Số tiền lớn hơn số còn nợ (${fmtMoney(due)})`, 'error'); body.amount.focus(); return false; }
          const r = await api.post(`/api/orders/${o.id}/payments`, { amount, method: body.method.value, note: body.note.value });
          const { undo, ...next } = r;
          onDone?.(next);
          undoToast(next.status === 'paid' ? `Đã thu đủ đơn ${o.code}` : `Đã thu ${fmtMoney(amount)} · ${o.code} còn nợ ${fmtMoney(dueOf(next))}`, undo,
            async () => onDone?.(await api.get(`/api/orders/${o.id}`)));
        },
      },
    ],
  });
}

/** Các lần thu tiền của đơn. deletable: dạng danh sách gọn (cột hẹp) kèm nút xóa từng lần. */
function paymentsTable(o, deletable = false) {
  const list = o.payments || [];
  if (!list.length) return '<div class="small muted">Chưa có lần thu tiền nào.</div>';
  if (deletable) {
    return `<div class="pay-list">${list.map((p) => `<div class="pay-item" data-pid="${p.id}">
        <div class="grow"><div><b>${fmtMoney(p.amount)}</b> <span class="muted">· ${esc(PAY_METHODS[p.method] || p.method)}</span></div>
          <div class="small muted">${esc(fmtDate(p.created_at))}${p.note ? ' · ' + esc(p.note) : ''}</div></div>
        <button type="button" class="btn btn-sm btn-ghost btn-danger owner-only" data-del-pay title="Xóa lần thu ghi nhầm">Xóa</button>
      </div>`).join('')}
      <div class="pay-item pay-total"><span class="grow">Đã trả</span><b>${fmtMoney(o.paid_amount)}</b></div></div>`;
  }
  return `<table class="cf-items pay-hist">
    <thead><tr><th>Thời gian</th><th>Hình thức</th><th>Ghi chú</th><th class="num">Số tiền</th>${deletable ? '<th></th>' : ''}</tr></thead>
    <tbody>${list.map((p) => `<tr data-pid="${p.id}"><td class="nowrap">${esc(fmtDate(p.created_at))}</td><td>${esc(PAY_METHODS[p.method] || p.method)}</td>
      <td class="small">${esc(p.note || '')}</td><td class="num">${fmtMoney(p.amount)}</td>
      ${deletable ? '<td class="num"><button type="button" class="btn btn-sm btn-ghost btn-danger owner-only" data-del-pay title="Xóa lần thu ghi nhầm">Xóa</button></td>' : ''}</tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="3">Đã trả</td><td class="num">${fmtMoney(o.paid_amount)}</td>${deletable ? '<td></td>' : ''}</tr></tfoot>
  </table>`;
}
import { api } from '../api.js';
import { store } from '../store.js';
import { renderInvoice } from '../invoice.js';
import { printOrder, copiesHtml, readCopies, copyOrderImage, COPY_ICON } from '../printer.js';

let root = null;
const state = { method: 'cash', show: { unpaid: true, paid: false }, q: '', from: '', to: '', selected: new Set() };
let orders = [];
let counts = [];

export function render(el) {
  root = el;
  el.innerHTML = `
    <div class="page-head">
      <div><h1 class="page-title">Quản lý thanh toán</h1><div class="page-sub">Mỗi phương thức là một danh sách riêng. Đổi trạng thái để chuyển đơn giữa “Chưa thanh toán” và “Đã thanh toán”.</div></div>
      <button class="btn" id="pay-export"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>Xuất Excel</button>
    </div>
    <div class="grid grid-3" style="margin-bottom:12px" id="pay-methods"></div>
    <div class="card" style="margin-bottom:12px">
      <div class="row">
        <label class="check"><input type="checkbox" data-show="unpaid" ${state.show.unpaid ? 'checked' : ''}> Chưa thanh toán</label>
        <label class="check"><input type="checkbox" data-show="paid" ${state.show.paid ? 'checked' : ''}> Đã thanh toán</label>
        <span class="spacer"></span>
        <input class="input" id="pay-q" placeholder="Tìm mã đơn, khách hàng, SĐT, sản phẩm…" value="${esc(state.q)}" style="width:260px">
        <label class="row small muted" style="gap:4px">Từ <input class="input input-sm" type="date" id="pay-from" value="${state.from}" style="width:140px"></label>
        <label class="row small muted" style="gap:4px">đến <input class="input input-sm" type="date" id="pay-to" value="${state.to}" style="width:140px"></label>
      </div>
      <div class="row hidden" id="pay-bulk" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border)">
        <span class="bold" id="pay-bulk-n"></span>
        <button class="btn btn-sm" data-bulk="paid">Đánh dấu Đã thanh toán</button>
        <button class="btn btn-sm owner-only" data-bulk="unpaid">Đánh dấu Chưa thanh toán</button>
        <button class="btn btn-sm btn-ghost" data-bulk="clear">Bỏ chọn</button>
      </div>
    </div>
    <div class="row" style="margin-bottom:8px" id="pay-summary"></div>
    <div class="table-wrap"><table class="table" id="pay-table"></table></div>`;

  $('#pay-methods', el).onclick = (e) => {
    const c = e.target.closest('[data-m]');
    if (!c) return;
    state.method = c.dataset.m;
    state.selected.clear();
    load();
  };
  $$('[data-show]', el).forEach((cb) => cb.onchange = () => { state.show[cb.dataset.show] = cb.checked; state.selected.clear(); load(); });
  $('#pay-q', el).oninput = debounce((e) => { state.q = e.target.value; load(); }, 250);
  $('#pay-from', el).onchange = (e) => { state.from = e.target.value; load(); };
  $('#pay-to', el).onchange = (e) => { state.to = e.target.value; load(); };
  $('#pay-bulk', el).onclick = async (e) => {
    const b = e.target.closest('[data-bulk]');
    if (!b) return;
    if (b.dataset.bulk === 'clear') { state.selected.clear(); return renderTable(); }
    const picked = orders.filter((o) => state.selected.has(o.id));
    const ids = picked.filter((o) => o.status !== b.dataset.bulk).map((o) => o.id);
    if (!ids.length) return toast(`Các đơn đã chọn đều đang “${STATUSES[b.dataset.bulk]}”`);
    if (!(await confirmStatus(picked, b.dataset.bulk))) return;
    try {
      const r = await api.post('/api/orders/status', { ids, status: b.dataset.bulk });
      undoToast(`Đã chuyển ${ids.length} đơn sang “${STATUSES[b.dataset.bulk]}”`, r.undo, load);
      state.selected.clear();
      load();
    } catch (err) { toast(err.message, 'error'); }
  };
  $('#pay-export', el).onclick = exportExcel;
  load();
}

async function load() {
  const statuses = Object.keys(state.show).filter((k) => state.show[k]);
  if (!statuses.length) { orders = []; renderMethods(); renderTable(); return; }
  const params = new URLSearchParams({ method: state.method, status: statuses.join(',') });
  if (state.q) params.set('q', state.q);
  if (state.from) params.set('from', state.from);
  if (state.to) params.set('to', state.to);
  try {
    const d = await api.get('/api/orders?' + params);
    orders = d.orders;
    counts = d.counts;
  } catch (e) { toast(e.message, 'error'); }
  if (!root?.isConnected) return;
  renderMethods();
  renderTable();
}

function renderMethods() {
  const get = (m, s) => counts.find((c) => c.method === m && c.status === s) || { n: 0, total: 0 };
  $('#pay-methods', root).innerHTML = Object.entries(METHODS).map(([m, label]) => {
    const u = get(m, 'unpaid'), p = get(m, 'paid');
    const active = m === state.method;
    return `<button type="button" class="card" data-m="${m}" style="text-align:left;cursor:pointer;${active ? 'border-color:var(--text);box-shadow:0 0 0 1px var(--text)' : ''}">
      <div class="row"><span class="bold" style="font-size:15px">${label}</span><span class="spacer"></span>${active ? '<span class="badge">Đang xem</span>' : ''}</div>
      <div class="row small" style="margin-top:8px;justify-content:space-between">
        <span><span class="muted">Chưa TT:</span> <b>${u.n}</b> · ${fmtMoney(u.due ?? u.total)}${u.partial ? ` <span class="muted">(${u.partial} trả một phần)</span>` : ''}</span>
        <span><span class="muted">Đã TT:</span> <b>${p.n}</b></span>
      </div></button>`;
  }).join('');
}

function renderTable() {
  const table = $('#pay-table', root);
  const sum = (s) => orders.filter((o) => o.status === s).reduce((t, o) => t + (s === 'unpaid' ? dueOf(o) : o.total), 0);
  const statuses = Object.keys(state.show).filter((k) => state.show[k]);
  $('#pay-summary', root).innerHTML = `<span class="bold">${METHODS[state.method]}</span><span class="muted">·</span>
    <span>${orders.length} đơn</span>
    ${state.show.unpaid ? `<span class="badge badge-warn">Chưa thu ${fmtMoney(sum('unpaid'))}</span>` : ''}
    ${state.show.paid ? `<span class="badge badge-ok">Đã thu ${fmtMoney(sum('paid'))}</span>` : ''}`;

  if (!statuses.length) {
    table.innerHTML = '<tbody><tr><td class="empty">Tích chọn “Chưa thanh toán” và/hoặc “Đã thanh toán” để xem danh sách</td></tr></tbody>';
    updateBulk();
    return;
  }
  const allChecked = orders.length && orders.every((o) => state.selected.has(o.id));
  table.innerHTML = `<thead><tr>
      <th style="width:32px"><input type="checkbox" data-all ${allChecked ? 'checked' : ''} aria-label="Chọn tất cả"></th>
      <th>Mã đơn</th><th>Ngày</th><th>Khách hàng</th><th>Sản phẩm</th><th class="num">Tổng tiền</th><th>Trạng thái</th><th></th>
    </tr></thead>
    <tbody>${orders.map((o) => `<tr data-id="${o.id}">
      <td><input type="checkbox" data-sel ${state.selected.has(o.id) ? 'checked' : ''}></td>
      <td class="nowrap"><a href="#" data-view class="mono bold">${esc(o.code)}</a></td>
      <td class="nowrap">${fmtDate(o.created_at)}</td>
      <td>${esc(o.customer_name || '')}${o.customer_phone ? `<div class="small muted">${esc(o.customer_phone)}</div>` : ''}${!o.customer_name && !o.customer_phone ? '<span class="muted">Khách lẻ</span>' : ''}</td>
      <td class="small" style="max-width:280px">${esc(o.item_names || '')}${o.item_count > 4 ? ` <span class="muted">+${o.item_count - 4}</span>` : ''}</td>
      <td class="num bold">${fmtMoney(o.total)}${isPartial(o) ? `<div class="small muted" style="font-weight:400">đã trả ${fmtMoney(o.paid_amount)}</div><div class="small text-warn">còn ${fmtMoney(dueOf(o))}</div>` : ''}</td>
      <td><div class="status-pick" style="width:230px">
        <button type="button" class="paid${o.status === 'paid' ? ' active' : ''}" data-status="paid">Đã TT</button>
        <button type="button" class="unpaid${o.status === 'unpaid' ? ' active' : ' owner-only'}" data-status="unpaid">Chưa TT</button></div>
        ${o.paid_at && o.status === 'paid' ? `<div class="small muted">lúc ${fmtDate(o.paid_at)}</div>` : ''}${isPartial(o) ? '<span class="badge badge-info" style="margin-top:4px">Trả một phần</span>' : ''}</td>
      <td class="actions">
        <button class="btn btn-sm btn-ghost btn-icon" data-print title="In hóa đơn${o.print_count ? ` (đã in ${o.print_count} lần)` : ''}"><svg viewBox="0 0 24 24"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z"/></svg></button>
        ${o.status === 'unpaid' ? '<button class="btn btn-sm" data-collect title="Ghi nhận khách trả một phần hoặc trả đủ">Thu tiền</button>' : ''}
        <button class="btn btn-sm" data-view>Chi tiết</button>
      </td></tr>`).join('')}
      ${orders.length ? '' : `<tr><td colspan="8" class="empty">Không có đơn ${METHODS[state.method].toLowerCase()} nào ${statuses.length === 1 ? STATUSES[statuses[0]].toLowerCase() : ''}</td></tr>`}
    </tbody>`;
  updateBulk();

  table.onclick = async (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const o = orders.find((x) => x.id === Number(tr.dataset.id));
    const sBtn = e.target.closest('[data-status]');
    if (sBtn) {
      if (sBtn.dataset.status === o.status) return;
      if (!(await confirmStatus([o], sBtn.dataset.status))) return;
      try {
        const r = await api.put(`/api/orders/${o.id}`, { status: sBtn.dataset.status });
        undoToast(`${o.code} → ${STATUSES[sBtn.dataset.status]}`, r.undo, load);
        load();
      } catch (err) { toast(err.message, 'error'); }
      return;
    }
    if (e.target.closest('[data-collect]')) { collectPayment(o, () => load()); return; }
    if (e.target.closest('[data-print]')) {
      const full = await api.get(`/api/orders/${o.id}`);
      if (await printOrder(full)) load();
      return;
    }
    if (e.target.closest('[data-view]')) { e.preventDefault(); openOrder(o.id, load); }
  };
  table.onchange = (e) => {
    if (e.target.matches('[data-all]')) {
      orders.forEach((o) => (e.target.checked ? state.selected.add(o.id) : state.selected.delete(o.id)));
      $$('[data-sel]', table).forEach((c) => (c.checked = e.target.checked));
    } else if (e.target.matches('[data-sel]')) {
      const id = Number(e.target.closest('tr').dataset.id);
      e.target.checked ? state.selected.add(id) : state.selected.delete(id);
    }
    updateBulk();
  };
}

function updateBulk() {
  $('#pay-bulk', root).classList.toggle('hidden', !state.selected.size);
  $('#pay-bulk-n', root).textContent = `Đã chọn ${state.selected.size} đơn`;
}

/** Xem chi tiết đơn: hóa đơn, đổi phương thức / mã QR / trạng thái, in lại, hủy đơn. Dùng chung cho Tổng quan. */
export async function openOrder(id, onChange) {
  let o;
  try { o = await api.get(`/api/orders/${id}`); } catch (e) { return toast(e.message, 'error'); }
  const body = document.createElement('div');
  const draw = () => {
    body.innerHTML = `<div class="grid order-detail">
      <div class="paper-preview">${renderInvoice(o)}</div>
      <div class="stack">
        <div class="row">${methodBadge(o.method)} ${statusBadge(o.status, o)}</div>
        <div class="small muted">Tạo lúc ${fmtDate(o.created_at)}${o.paid_at ? ` · Thanh toán lúc ${fmtDate(o.paid_at)}` : ''} · In ${o.print_count} lần</div>
        <div><div class="small bold" style="margin-bottom:6px">Trạng thái</div>
          <div class="status-pick"><button type="button" class="paid${o.status === 'paid' ? ' active' : ''}" data-s="paid">Đã thanh toán</button>
          <button type="button" class="unpaid${o.status === 'unpaid' ? ' active' : ' owner-only'}" data-s="unpaid">Chưa thanh toán</button></div></div>
        <div><div class="small bold" style="margin-bottom:6px">Phương thức</div>
          <div class="method-pick">${Object.entries(METHODS).map(([k, v]) => `<button type="button" data-m="${k}" class="${o.method === k ? 'active' : ''}">${v}</button>`).join('')}</div></div>
        <div><div class="small bold row" style="margin-bottom:6px">Các lần thu tiền<span class="spacer"></span>
            ${o.status === 'unpaid' ? '<button type="button" class="btn btn-sm btn-primary" data-collect>Thu tiền</button>' : ''}</div>
          ${isPartial(o) ? `<div class="small" style="margin-bottom:6px">Còn nợ <b class="text-warn">${fmtMoney(dueOf(o))}</b> / tổng ${fmtMoney(o.total)}</div>` : ''}
          ${paymentsTable(o, true)}</div>
        ${o.method === 'transfer' ? `<div><div class="small bold" style="margin-bottom:6px">Mã QR</div>
          <select class="select" data-qr><option value="">— Không in QR —</option>${store.qr.map((q) => `<option value="${q.id}"${q.id === o.qr_id ? ' selected' : ''}>${esc(q.label)}</option>`).join('')}</select></div>` : ''}
        <div class="row print-row">${copiesHtml()}<button class="btn btn-primary grow" data-print><svg viewBox="0 0 24 24"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z"/></svg>In hóa đơn</button></div>
        <button class="btn" data-copy-png title="Sao chép ảnh PNG của hóa đơn để dán vào Zalo">${COPY_ICON}Sao chép ảnh gửi Zalo</button>
        <button class="btn btn-danger owner-only" data-delete>${store.trackStock ? 'Hủy đơn (hoàn lại tồn kho)' : 'Hủy đơn'}</button>
      </div></div>`;
  };
  draw();
  const update = async (patch) => {
    try {
      const r = await api.put(`/api/orders/${o.id}`, patch);
      const { undo, ...next } = r;
      o = next;
      draw();
      onChange?.();
      if (undo) {
        undoToast(`${o.code} → ${STATUSES[o.status]}`, undo, async () => {
          onChange?.();
          // Hộp chi tiết còn mở thì cập nhật lại trạng thái hiển thị.
          if (body.isConnected) { o = await api.get(`/api/orders/${o.id}`); draw(); }
        });
      }
    } catch (e) { toast(e.message, 'error'); }
  };
  body.addEventListener('click', async (e) => {
    if (e.target.closest('[data-collect]')) {
      return collectPayment(o, (next) => { if (body.isConnected) { o = next; draw(); } onChange?.(); });
    }
    const delPay = e.target.closest('[data-del-pay]');
    if (delPay) {
      const p = o.payments.find((x) => x.id === Number(delPay.closest('[data-pid]').dataset.pid));
      if (!p) return;
      const ok = await confirmBox(`Xóa lần thu ${fmtMoney(p.amount)} lúc ${fmtDate(p.created_at)} của đơn ${o.code}?`, {
        title: 'Xác nhận xóa lần thu tiền', okLabel: 'Xóa lần thu', cancelLabel: 'Giữ lại', danger: true,
        details: [`${PAY_METHODS[p.method] || p.method}${p.note ? ' · ' + p.note : ''}`, `Đã trả sau khi xóa: ${fmtMoney((Number(o.paid_amount) || 0) - p.amount)} / ${fmtMoney(o.total)}`],
        note: o.status === 'paid' ? 'Đơn sẽ chuyển về “Chưa thanh toán” vì không còn trả đủ.' : 'Dùng khi ghi nhầm số tiền.',
      });
      if (!ok) return;
      try {
        const r = await api.del(`/api/orders/${o.id}/payments/${p.id}`);
        const { undo, ...next } = r;
        o = next; draw(); onChange?.();
        undoToast(`Đã xóa lần thu ${fmtMoney(p.amount)}`, undo, async () => { onChange?.(); if (body.isConnected) { o = await api.get(`/api/orders/${o.id}`); draw(); } });
      } catch (err) { toast(err.message, 'error'); }
      return;
    }
    const s = e.target.closest('[data-s]');
    if (s && s.dataset.s !== o.status) {
      if (!(await confirmStatus([o], s.dataset.s))) return;
      return update({ status: s.dataset.s });
    }
    const m = e.target.closest('[data-m]');
    if (m && m.dataset.m !== o.method) {
      if (!(await confirmBox(`Đổi phương thức thanh toán của đơn ${o.code} từ “${METHODS[o.method]}” sang “${METHODS[m.dataset.m]}”?`, {
        title: 'Xác nhận đổi phương thức', okLabel: 'Đổi phương thức', details: [orderLine(o)],
      }))) return;
      const patch = { method: m.dataset.m };
      if (m.dataset.m === 'transfer' && !o.qr_id) patch.qr_id = (store.qr.find((q) => q.is_default) || store.qr[0])?.id ?? null;
      return update(patch);
    }
    if (e.target.closest('[data-copy-png]')) return copyOrderImage(o);
    if (e.target.closest('[data-print]')) {
      const updated = await printOrder(o, { copies: readCopies(body) });
      if (updated) { o = updated; draw(); onChange?.(); }
    }
    if (e.target.closest('[data-delete]')) {
      // Chỉ sản phẩm còn trong danh sách mới được cộng lại tồn kho.
      const restock = store.trackStock ? (o.items || []).filter((it) => it.product_id && store.products.some((p) => p.id === it.product_id)) : [];
      if (!(await confirmBox(`Hủy đơn ${o.code}? Đơn sẽ bị xóa vĩnh viễn, không khôi phục được.`, {
        title: 'Xác nhận hủy đơn',
        okLabel: 'Hủy đơn',
        cancelLabel: 'Giữ lại đơn',
        danger: true,
        html: `<div class="cf-orders">${orderDetailHtml(o)}</div>`,
        note: restock.length
          ? `Tồn kho được cộng lại: ${restock.map((it) => `${it.name} +${new Intl.NumberFormat('vi-VN').format(it.qty)}`).join(', ')}.`
          : store.trackStock ? 'Đơn không có sản phẩm nào trong danh sách nên tồn kho không đổi.' : undefined,
      }))) return;
      try {
        const r = await api.del(`/api/orders/${o.id}`);
        await store.reloadProducts();
        undoToast(`Đã hủy đơn ${o.code}`, r.undo, async () => { await store.reloadProducts(); onChange?.(); });
        dlg.close();
        onChange?.();
      } catch (err) { toast(err.message, 'error'); }
    }
  });
  body.addEventListener('change', (e) => {
    if (e.target.matches('[data-qr]')) update({ qr_id: e.target.value ? Number(e.target.value) : null });
  });
  const dlg = modal({ title: `Đơn hàng ${o.code}`, wide: true, body });
}

function exportExcel() {
  if (!window.XLSX) return toast('Thư viện Excel chưa tải xong', 'error');
  const aoa = [['Mã đơn', 'Ngày', 'Khách hàng', 'SĐT', 'Sản phẩm', 'Tổng tiền', 'Đã trả', 'Còn nợ', 'Phương thức', 'Trạng thái', 'Ngày thanh toán']];
  for (const o of orders) {
    aoa.push([o.code, o.created_at, o.customer_name || '', o.customer_phone || '', o.item_names || '', o.total, Number(o.paid_amount) || 0, dueOf(o),
      METHODS[o.method], isPartial(o) ? 'Trả một phần' : STATUSES[o.status], o.paid_at || '']);
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Thanh toan');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  download(`thanh-toan-${state.method}-${new Date().toISOString().slice(0, 10)}.xlsx`, new Blob([out]));
}
