// Hóa đơn: xem lại các đơn đã lưu dưới dạng hóa đơn và in lại.
// Máy tính / iPad: danh sách bên trái, hóa đơn bên phải. Điện thoại: bấm một đơn để mở hóa đơn toàn màn hình.
import { $, $$, esc, fmtMoney, fmtDate, toast, modal, debounce, confirmBox, undoToast, METHODS, statusBadge, methodBadge } from '../utils.js';
import { store } from '../store.js';
import { api } from '../api.js';
import { renderInvoice } from '../invoice.js';
import { printOrder, copiesHtml, readCopies, copyOrderImage, COPY_ICON } from '../printer.js';
import { openOrder } from './payments.js';
import { startEdit } from './order.js';

const LIMIT = 300;
const PRINT_ICON = '<svg viewBox="0 0 24 24"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z"/></svg>';
const state = { method: '', status: '', q: '', from: '', to: '', selected: null };
const cache = new Map(); // id → đơn đầy đủ (có sản phẩm)
const picked = new Set(); // id các hóa đơn đang tick chọn để xóa
let root = null;
let orders = [];

const phone = () => window.matchMedia('(max-width: 760px)').matches;

export function render(el) {
  root = el;
  cache.clear();
  el.innerHTML = `
    <div class="page-head">
      <div><h1 class="page-title">Hóa đơn</h1><div class="page-sub">Xem lại hóa đơn đã lưu và in lại.</div></div>
    </div>
    <div class="card" style="margin-bottom:12px">
      <div class="row ib-filters">
        <input class="input" id="ib-q" type="search" placeholder="Tìm mã đơn, khách hàng, SĐT, sản phẩm…" value="${esc(state.q)}">
        <div class="seg" id="ib-method">
          <button type="button" data-m="">Tất cả</button>
          ${Object.entries(METHODS).map(([k, v]) => `<button type="button" data-m="${k}">${v}</button>`).join('')}
        </div>
        <select class="select input-sm" id="ib-status" aria-label="Trạng thái">
          <option value="">Mọi trạng thái</option><option value="paid">Đã thanh toán</option><option value="unpaid">Chưa thanh toán</option>
        </select>
        <div class="row ib-dates"><label class="row small muted" style="gap:4px">Từ <input class="input input-sm" type="date" id="ib-from" value="${state.from}"></label>
        <label class="row small muted" style="gap:4px">đến <input class="input input-sm" type="date" id="ib-to" value="${state.to}"></label></div>
      </div>
    </div>
    <div class="ib-wrap">
      <div class="ib-list-col">
        <div class="row ib-bulk owner-only" id="ib-bulk"></div>
        <div class="small muted" id="ib-count" style="margin-bottom:6px"></div>
        <div class="ib-list" id="ib-list" role="listbox" aria-label="Danh sách hóa đơn"></div>
      </div>
      <div class="ib-view" id="ib-view"></div>
    </div>`;

  $('#ib-status', el).value = state.status;
  $('#ib-q', el).oninput = debounce((e) => { state.q = e.target.value; load(); }, 250);
  $('#ib-status', el).onchange = (e) => { state.status = e.target.value; load(); };
  $('#ib-from', el).onchange = (e) => { state.from = e.target.value; load(); };
  $('#ib-to', el).onchange = (e) => { state.to = e.target.value; load(); };
  $('#ib-method', el).onclick = (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    state.method = b.dataset.m;
    load();
  };
  $('#ib-list', el).onchange = (e) => {
    const cb = e.target.closest('[data-pick]');
    if (!cb) return;
    const id = Number(cb.value);
    if (cb.checked) picked.add(id); else picked.delete(id);
    cb.closest('.ib-row').classList.toggle('picked', cb.checked);
    renderBulk();
  };
  $('#ib-bulk', el).onchange = (e) => {
    if (!e.target.matches('#ib-all')) return;
    if (e.target.checked) orders.forEach((o) => picked.add(o.id)); else picked.clear();
    renderList();
  };
  $('#ib-bulk', el).onclick = (e) => {
    if (e.target.closest('[data-bulk-del]')) deletePicked();
    if (e.target.closest('[data-bulk-clear]')) { picked.clear(); renderList(); }
  };
  $('#ib-list', el).onclick = (e) => {
    if (e.target.closest('.ib-pick')) return;
    const item = e.target.closest('button[data-id]');
    if (item) select(Number(item.dataset.id), { open: phone() });
  };
  load();
}

/** Mũi tên lên / xuống: chuyển sang hóa đơn trước / sau (khi không gõ trong ô nhập). */
export function onKey(e) {
  if (!root?.isConnected || phone() || $('.modal-backdrop')) return;
  if (e.target.closest('input, select, textarea')) return;
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const i = orders.findIndex((o) => o.id === state.selected);
  const next = orders[Math.max(0, Math.min(orders.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
  if (!next) return;
  e.preventDefault();
  select(next.id);
  $(`#ib-list [data-id="${next.id}"]`, root)?.scrollIntoView({ block: 'nearest' });
}

async function load() {
  $$('#ib-method [data-m]', root).forEach((b) => b.classList.toggle('active', b.dataset.m === state.method));
  const params = new URLSearchParams({ limit: LIMIT });
  for (const k of ['method', 'status', 'q', 'from', 'to']) if (state[k]) params.set(k, state[k]);
  try {
    orders = (await api.get('/api/orders?' + params)).orders;
  } catch (e) { toast(e.message, 'error'); return; }
  if (!root?.isConnected) return;
  renderList();
  // Giữ đơn đang xem nếu vẫn còn trong danh sách, không thì chọn đơn mới nhất.
  if (!phone()) {
    const keep = orders.some((o) => o.id === state.selected) ? state.selected : orders[0]?.id;
    if (keep) select(keep); else showEmpty();
  }
}

/** Thanh chọn nhiều: Chọn tất cả · Đã chọn N · Xóa (chỉ chủ cửa hàng). */
function renderBulk() {
  const bar = $('#ib-bulk', root);
  if (!bar) return;
  if (!store.isOwner || !orders.length) { bar.innerHTML = ''; return; }
  const n = picked.size;
  const all = n > 0 && orders.every((o) => picked.has(o.id));
  bar.innerHTML = `<label class="check small"><input type="checkbox" id="ib-all"${all ? ' checked' : ''}> Chọn tất cả</label>
    <span class="spacer"></span>
    ${n ? `<span class="small bold">Đã chọn ${n}</span>
      <button type="button" class="btn btn-sm btn-ghost" data-bulk-clear>Bỏ chọn</button>
      <button type="button" class="btn btn-sm btn-danger" data-bulk-del>Xóa ${n} hóa đơn</button>` : '<span class="small muted">Tick ô bên trái để chọn hóa đơn cần xóa</span>'}`;
  const allBox = $('#ib-all', bar);
  allBox.indeterminate = n > 0 && !all;
}

async function deletePicked() {
  const list = orders.filter((o) => picked.has(o.id));
  if (!list.length) return;
  const sum = list.reduce((s, o) => s + (Number(o.total) || 0), 0);
  const shown = list.slice(0, 8);
  const ok = await confirmBox(`Xóa ${list.length} hóa đơn (tổng ${fmtMoney(sum)})?`, {
    title: 'Xác nhận xóa hóa đơn',
    okLabel: `Xóa ${list.length} hóa đơn`,
    cancelLabel: 'Giữ lại',
    danger: true,
    html: `<table class="cf-items" style="margin-top:10px"><thead><tr><th>Mã đơn</th><th>Khách hàng</th><th>Ngày</th><th class="num">Tổng</th></tr></thead>
      <tbody>${shown.map((o) => `<tr><td class="mono">${esc(o.code)}</td><td>${esc(o.customer_name || 'Khách lẻ')}</td><td class="nowrap">${esc(fmtDate(o.created_at))}</td><td class="num">${fmtMoney(o.total)}</td></tr>`).join('')}
      ${list.length > shown.length ? `<tr><td colspan="4" class="muted">… và ${list.length - shown.length} hóa đơn khác</td></tr>` : ''}</tbody></table>`,
    note: `Hóa đơn và các lần thu tiền của chúng sẽ bị xóa${store.trackStock ? ', tồn kho được cộng lại' : ''}. Lỡ xóa nhầm thì bấm “Hoàn tác” ngay sau đó.`,
  });
  if (!ok) return;
  try {
    const r = await api.post('/api/orders/delete', { ids: list.map((o) => o.id) });
    list.forEach((o) => { picked.delete(o.id); cache.delete(o.id); });
    if (store.trackStock) store.reloadProducts().catch(() => {});
    undoToast(`Đã xóa ${r.deleted} hóa đơn`, r.undo, async () => {
      if (store.trackStock) await store.reloadProducts().catch(() => {});
      if (root?.isConnected) load();
    });
    load();
  } catch (e) { toast(e.message, 'error'); }
}

function renderList() {
  // Bỏ các id đã chọn nhưng không còn trong danh sách (đổi bộ lọc).
  for (const id of [...picked]) if (!orders.some((o) => o.id === id)) picked.delete(id);
  renderBulk();
  const owner = store.isOwner;
  const total = orders.reduce((s, o) => s + (Number(o.total) || 0), 0);
  $('#ib-count', root).textContent = orders.length
    ? `${orders.length} hóa đơn · ${fmtMoney(total)}${orders.length >= LIMIT ? ` · chỉ hiện ${LIMIT} đơn gần nhất, lọc theo ngày để xem đơn cũ hơn` : ''}`
    : '';
  $('#ib-list', root).innerHTML = orders.length ? orders.map((o) => `<div class="ib-row${picked.has(o.id) ? ' picked' : ''}">
    ${owner ? `<label class="ib-pick" title="Chọn để xóa"><input type="checkbox" data-pick value="${o.id}"${picked.has(o.id) ? ' checked' : ''} aria-label="Chọn hóa đơn ${esc(o.code)}"></label>` : ''}
    <button type="button" class="ib-item${o.id === state.selected ? ' active' : ''}" data-id="${o.id}" role="option" aria-selected="${o.id === state.selected}">
      <div class="row ib-item-top"><span class="mono bold">${esc(o.code)}</span><span class="spacer"></span><b>${fmtMoney(o.total)}</b></div>
      <div class="row small"><span class="ib-cust">${esc(o.customer_name || 'Khách lẻ')}</span><span class="spacer"></span><span class="muted nowrap">${esc(fmtDate(o.created_at))}</span></div>
      <div class="small muted ib-names">${esc(o.item_names || '')}${o.item_count > 4 ? ` +${o.item_count - 4}` : ''}</div>
      <div class="row ib-badges">${methodBadge(o.method)} ${statusBadge(o.status, o)}<span class="spacer"></span>
        <span class="small ${o.print_count ? 'muted' : 'text-warn'}">${o.print_count ? `Đã in ${o.print_count} lần` : 'Chưa in'}</span></div>
    </button></div>`).join('')
    : '<div class="empty">Không có hóa đơn nào khớp bộ lọc.</div>';
}

function showEmpty() {
  state.selected = null;
  $('#ib-view', root).innerHTML = '<div class="empty">Chọn một hóa đơn ở danh sách để xem.</div>';
}

async function fetchOrder(id, fresh = false) {
  if (!fresh && cache.has(id)) return cache.get(id);
  const o = await api.get(`/api/orders/${id}`);
  cache.set(id, o);
  return o;
}

async function select(id, { open = false } = {}) {
  state.selected = id;
  $$('#ib-list [data-id]', root).forEach((b) => {
    const on = Number(b.dataset.id) === id;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on);
  });
  let o;
  try { o = await fetchOrder(id); } catch (e) { toast(e.message, 'error'); return; }
  if (state.selected !== id || !root?.isConnected) return;
  if (open) openModal(o);
  else drawView($('#ib-view', root), o);
}

function viewHtml(o) {
  return `<div class="ib-actions row">
      ${copiesHtml()}
      <button type="button" class="btn btn-primary" data-print>${PRINT_ICON}In hóa đơn</button>
      <button type="button" class="btn" data-copy-png title="Sao chép ảnh PNG của hóa đơn để dán vào Zalo">${COPY_ICON}Sao chép ảnh</button>
      <button type="button" class="btn" data-edit title="Mở hóa đơn ở màn Bán hàng để sửa sản phẩm, giá, khách hàng, thanh toán rồi in lại">
        <svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>Sửa hóa đơn</button>
      <button type="button" class="btn" data-detail>Chi tiết / thanh toán</button>
      <span class="spacer"></span>
      <span class="small muted">${o.print_count ? `Đã in ${o.print_count} lần` : 'Chưa in lần nào'}</span>
    </div>
    <div class="paper-preview">${renderInvoice(o)}</div>`;
}

/** Vẽ hóa đơn + nút In / Chi tiết vào box; dùng cho khung bên phải và hộp thoại trên điện thoại. */
function drawView(box, o, onClose) {
  box.innerHTML = viewHtml(o);
  $('[data-print]', box).onclick = async () => {
    const updated = await printOrder(o, { copies: readCopies(box) });
    if (!updated) return;
    const next = updated.id ? updated : await fetchOrder(o.id, true);
    cache.set(o.id, next);
    const row = orders.find((x) => x.id === o.id);
    if (row) row.print_count = next.print_count;
    renderList();
    if (box.isConnected) drawView(box, next, onClose);
  };
  $('[data-copy-png]', box).onclick = () => copyOrderImage(o);
  $('[data-edit]', box).onclick = () => {
    onClose?.();
    cache.delete(o.id);
    startEdit(o);
  };
  $('[data-detail]', box).onclick = () => {
    onClose?.();
    openOrder(o.id, () => { cache.delete(o.id); load(); });
  };
}

function openModal(o) {
  const body = document.createElement('div');
  body.className = 'ib-modal';
  const dlg = modal({ title: `Hóa đơn ${o.code}`, wide: true, body });
  drawView(body, o, () => dlg.close());
}
