// Danh sách khách hàng: tìm gần đúng, xem lịch sử mua & công nợ, thêm / sửa / xóa.
import { $, esc, fmtMoney, fmtDate, toast, undoToast, modal, confirmBox, debounce, statusBadge, methodBadge } from '../utils.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { openStatement } from '../statement.js';

let root = null;
let q = '';
let sort = 'name';

const SORTS = {
  name: { label: 'Tên A–Z', fn: (a, b) => a.name.localeCompare(b.name, 'vi') },
  recent: { label: 'Mua gần đây', fn: (a, b) => String(b.last_order || '').localeCompare(String(a.last_order || '')) },
  spent: { label: 'Mua nhiều nhất', fn: (a, b) => b.total_spent - a.total_spent },
  debt: { label: 'Nợ nhiều nhất', fn: (a, b) => b.debt - a.debt },
};

export function render(el) {
  root = el;
  el.innerHTML = `
    <div class="page-head">
      <div><h1 class="page-title">Khách hàng</h1><div class="page-sub">Khách mới được tự thêm khi bán hàng. Tìm gần đúng theo tên, số điện thoại hoặc địa chỉ.</div></div>
      <button class="btn btn-primary" id="cus-add"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Thêm khách hàng</button>
    </div>
    <div class="grid grid-3" style="margin-bottom:12px" id="cus-stats"></div>
    <div class="card" style="margin-bottom:12px">
      <div class="row">
        <input class="input grow" id="cus-q" placeholder="Tìm khách: tên (không dấu, viết tắt), SĐT, địa chỉ…" value="${esc(q)}" style="max-width:420px" autocomplete="off">
        <span class="spacer"></span>
        <label class="row small muted" style="gap:6px">Sắp xếp <select class="select input-sm" id="cus-sort" style="width:160px">
          ${Object.entries(SORTS).map(([k, v]) => `<option value="${k}"${k === sort ? ' selected' : ''}>${v.label}</option>`).join('')}
        </select></label>
      </div>
    </div>
    <div class="table-wrap" style="max-height:calc(100vh - 300px)"><table class="table" id="cus-table"></table></div>`;

  $('#cus-q', el).oninput = debounce((e) => { q = e.target.value; renderTable(); }, 150);
  $('#cus-sort', el).onchange = (e) => { sort = e.target.value; renderTable(); };
  $('#cus-add', el).onclick = () => openEdit(null);
  $('#cus-table', el).onclick = (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const c = store.customers.find((x) => x.id === Number(tr.dataset.id));
    if (!c) return;
    if (e.target.closest('[data-edit]')) openEdit(c);
    else if (e.target.closest('[data-del]')) remove(c);
    else openDetail(c);
  };
  renderTable();
  store.reloadCustomers().then(() => { if (root?.isConnected) renderTable(); }).catch(() => {});
}

function renderTable() {
  const list = q.trim() ? store.searchCustomers(q, 500) : [...store.customers].sort(SORTS[sort].fn);
  const all = store.customers;
  $('#cus-stats', root).innerHTML = `
    <div class="card"><div class="small muted">Số khách hàng</div><div class="stat-value">${all.length}</div></div>
    <div class="card"><div class="small muted">Khách đang nợ</div><div class="stat-value">${all.filter((c) => c.debt > 0).length}</div></div>
    <div class="card"><div class="small muted">Tổng công nợ</div><div class="stat-value">${fmtMoney(all.reduce((s, c) => s + (c.debt || 0), 0))}</div></div>`;
  const table = $('#cus-table', root);
  if (!all.length) {
    table.innerHTML = '<tbody><tr><td class="empty">Chưa có khách hàng. Khách sẽ được thêm tự động khi bạn lưu đơn có tên khách, hoặc bấm “Thêm khách hàng”.</td></tr></tbody>';
    return;
  }
  table.innerHTML = `<thead><tr><th>Tên khách hàng</th><th>Số điện thoại</th><th>Địa chỉ</th><th class="num">Số đơn</th>
      <th class="num">Tổng mua</th><th class="num">Còn nợ</th><th>Mua gần nhất</th><th></th></tr></thead>
    <tbody>${list.map((c) => `<tr data-id="${c.id}" class="clickable">
      <td class="bold">${esc(c.name)}${c.note ? `<div class="small muted">${esc(c.note)}</div>` : ''}</td>
      <td class="nowrap">${esc(c.phone || '')}</td>
      <td>${esc(c.address || '')}</td>
      <td class="num">${c.order_count || 0}</td>
      <td class="num">${fmtMoney(c.total_spent || 0)}</td>
      <td class="num">${c.debt > 0 ? `<span class="badge badge-warn">${fmtMoney(c.debt)}</span>` : '<span class="muted">—</span>'}</td>
      <td class="nowrap small">${c.last_order ? esc(fmtDate(c.last_order, false)) : '<span class="muted">—</span>'}</td>
      <td class="nowrap" style="text-align:right">
        <button class="btn btn-sm btn-ghost btn-icon" data-edit title="Sửa"><svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z"/></svg></button>
        <button class="btn btn-sm btn-ghost btn-icon btn-danger owner-only" data-del title="Xóa"><svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>
      </td></tr>`).join('')}
      ${list.length ? '' : '<tr><td colspan="8" class="empty">Không tìm thấy khách phù hợp</td></tr>'}</tbody>`;
}

function openEdit(c) {
  const body = document.createElement('form');
  body.className = 'form-grid';
  body.innerHTML = `
    <label class="field full"><span>Tên khách hàng *</span><input class="input" name="name" value="${esc(c?.name || '')}" required></label>
    <label class="field"><span>Số điện thoại</span><input class="input" name="phone" value="${esc(c?.phone || '')}" inputmode="tel"></label>
    <label class="field"><span>Địa chỉ</span><input class="input" name="address" value="${esc(c?.address || '')}"></label>
    <label class="field full"><span>Ghi chú</span><input class="input" name="note" value="${esc(c?.note || '')}" placeholder="vd: lấy hàng sỉ, giao buổi sáng…"></label>`;
  const save = async () => {
    const data = Object.fromEntries(new FormData(body));
    if (!data.name.trim()) { toast('Vui lòng nhập tên khách hàng', 'error'); body.name.focus(); return false; }
    try {
      const saved = c ? await api.put(`/api/customers/${c.id}`, data) : await api.post('/api/customers', data);
      if (saved.existing) { toast(`Khách “${saved.name}” đã có (trùng SĐT hoặc tên)`, 'error'); return false; }
      await store.reloadCustomers();
      renderTable();
      toast(c ? 'Đã lưu thông tin khách hàng' : `Đã thêm khách hàng “${saved.name}”`);
    } catch (e) { toast(e.message, 'error'); return false; }
  };
  const m = modal({
    title: c ? 'Sửa khách hàng' : 'Thêm khách hàng',
    body,
    actions: [{ label: 'Hủy' }, { label: 'Lưu', cls: 'btn-primary', onClick: save }],
  });
  body.addEventListener('submit', (e) => { e.preventDefault(); save().then((r) => { if (r !== false) m.close(); }); });
  setTimeout(() => body.name.focus(), 0);
}

async function remove(c) {
  let d;
  try { d = await api.get(`/api/customers/${c.id}`); } catch (e) { return toast(e.message, 'error'); }
  const info = [
    d.phone && `<div><span class="muted">SĐT:</span> <b>${esc(d.phone)}</b></div>`,
    d.address && `<div><span class="muted">Địa chỉ:</span> ${esc(d.address)}</div>`,
    d.note && `<div><span class="muted">Ghi chú:</span> ${esc(d.note)}</div>`,
    `<div><span class="muted">Thêm lúc:</span> ${esc(fmtDate(d.created_at) || '—')}</div>`,
  ].filter(Boolean).join('');
  const html = `<div class="cf-orders"><div class="cf-order">
      <div class="cf-head"><b>${esc(d.name)}</b>${d.debt > 0 ? `<span class="cf-change"><span class="badge badge-warn">Còn nợ ${fmtMoney(d.debt)}</span></span>` : ''}</div>
      <div class="small" style="margin:6px 0 8px">${info}</div>
      <div class="row small" style="gap:16px;margin-bottom:8px">
        <span><span class="muted">Số đơn:</span> <b>${d.order_count}</b></span>
        <span><span class="muted">Tổng mua:</span> <b>${fmtMoney(d.total_spent)}</b></span>
        <span><span class="muted">Mua gần nhất:</span> <b>${d.last_order ? esc(fmtDate(d.last_order, false)) : '—'}</b></span>
      </div>
      ${d.orders.length ? `<table class="cf-items">
        <thead><tr><th>Mã đơn</th><th>Ngày</th><th>Thanh toán</th><th>Trạng thái</th><th class="num">Tổng tiền</th></tr></thead>
        <tbody>${d.orders.map((o) => `<tr><td class="mono">${esc(o.code)}</td><td class="nowrap">${esc(fmtDate(o.created_at))}</td>
          <td>${methodBadge(o.method)}</td><td>${statusBadge(o.status, o)}</td><td class="num">${fmtMoney(o.total)}</td></tr>`).join('')}</tbody>
      </table>` : '<div class="small muted">Chưa có đơn hàng nào.</div>'}
    </div></div>`;
  const notes = ['Chỉ xóa khỏi danh sách khách hàng.'];
  if (d.order_count) notes.push(`${d.order_count} đơn hàng vẫn được giữ nguyên, hóa đơn vẫn in tên khách, nhưng không còn gắn với khách này.`);
  if (d.debt > 0) notes.push(`Khoản nợ ${fmtMoney(d.debt)} vẫn nằm trong danh sách Công nợ ở màn Thanh toán.`);
  const ok = await confirmBox(`Xóa khách hàng “${d.name}”?`, {
    title: 'Xác nhận xóa khách hàng',
    okLabel: 'Xóa khách hàng',
    cancelLabel: 'Giữ lại khách',
    danger: true,
    html,
    note: notes.join(' '),
    wide: d.orders.length > 0,
  });
  if (!ok) return;
  try {
    const r = await api.del(`/api/customers/${c.id}`);
    await store.reloadCustomers();
    renderTable();
    undoToast(`Đã xóa khách hàng “${d.name}”`, r.undo, async () => { await store.reloadCustomers(); if (root?.isConnected) renderTable(); });
  } catch (e) { toast(e.message, 'error'); }
}

async function openDetail(c) {
  const body = document.createElement('div');
  body.innerHTML = '<div class="muted">Đang tải…</div>';
  const actions = [{ label: 'Sửa thông tin', onClick: () => { setTimeout(() => openEdit(c), 0); } }];
  if (c.debt > 0) {
    actions.push({
      label: 'Bảng kê công nợ', onClick: async () => {
        openStatement(c, await api.get(`/api/debts/orders?customer_id=${c.id}`));
        return false;
      },
    });
  }
  actions.push({ label: 'Đóng', cls: 'btn-primary' });
  modal({ title: c.name, body, wide: true, actions });
  try {
    const d = await api.get(`/api/customers/${c.id}`);
    body.innerHTML = `
      <div class="grid grid-3" style="margin-bottom:12px">
        <div class="card"><div class="small muted">Số đơn</div><div class="stat-value">${d.order_count}</div></div>
        <div class="card"><div class="small muted">Tổng mua</div><div class="stat-value">${fmtMoney(d.total_spent)}</div></div>
        <div class="card"><div class="small muted">Còn nợ</div><div class="stat-value">${fmtMoney(d.debt)}</div></div>
      </div>
      <div class="small" style="margin-bottom:12px">
        ${d.phone ? `<div>SĐT: <b>${esc(d.phone)}</b></div>` : ''}${d.address ? `<div>Địa chỉ: ${esc(d.address)}</div>` : ''}${d.note ? `<div>Ghi chú: ${esc(d.note)}</div>` : ''}
      </div>
      <div class="table-wrap" style="max-height:50vh"><table class="table">
        <thead><tr><th>Mã đơn</th><th>Ngày</th><th>Thanh toán</th><th>Trạng thái</th><th class="num">Tổng tiền</th></tr></thead>
        <tbody>${d.orders.map((o) => `<tr><td class="mono">${esc(o.code)}</td><td class="nowrap">${esc(fmtDate(o.created_at))}</td>
          <td>${methodBadge(o.method)}</td><td>${statusBadge(o.status, o)}</td><td class="num">${fmtMoney(o.total)}</td></tr>`).join('')
          || '<tr><td colspan="5" class="empty">Chưa có đơn hàng</td></tr>'}</tbody></table></div>`;
  } catch (e) { body.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
