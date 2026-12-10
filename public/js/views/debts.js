// Công nợ: khách đang nợ, tuổi nợ, thu nợ nhiều đơn một lần (trừ vào đơn cũ nhất trước).
import { $, $$, esc, fmtMoney, fmtDate, toast, undoToast, modal, debounce, download, parseNum, moneyInput, norm, fuzzyScore, METHODS, PAY_METHODS, dueOf } from '../utils.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { openOrder } from './payments.js';
import { openStatement } from '../statement.js';

let root = null;
let data = { customers: [], orphan: null, today: '' };
let q = '';
let sort = 'debt';
let selectedKey = null; // id khách hoặc 'none' (đơn không gắn khách)
let orders = [];
let picked = new Set();

const SORTS = {
  debt: { label: 'Nợ nhiều nhất', fn: (a, b) => b.debt - a.debt },
  age: { label: 'Nợ lâu nhất', fn: (a, b) => String(a.oldest).localeCompare(String(b.oldest)) },
  name: { label: 'Tên A–Z', fn: (a, b) => a.name.localeCompare(b.name, 'vi') },
};

/** Số ngày từ ngày tạo đơn đến hôm nay. */
function ageDays(createdAt) {
  if (!createdAt) return 0;
  const a = new Date(String(createdAt).slice(0, 10) + 'T00:00:00');
  const b = new Date((data.today || new Date().toISOString().slice(0, 10)) + 'T00:00:00');
  return Math.max(0, Math.round((b - a) / 86400000));
}

function ageBadge(days) {
  const cls = days > 30 ? 'badge-bad' : days > 7 ? 'badge-warn' : '';
  return `<span class="badge ${cls}">${days ? `${days} ngày` : 'Hôm nay'}</span>`;
}

const debtors = () => [
  ...data.customers.map((c) => ({ ...c, key: String(c.id) })),
  ...(data.orphan ? [{ ...data.orphan, key: 'none', name: 'Khách lẻ (đơn không gắn khách)', phone: '', address: '' }] : []),
];

export function render(el) {
  root = el;
  el.innerHTML = `
    <div class="page-head">
      <div><h1 class="page-title">Công nợ</h1><div class="page-sub">Khách đang nợ và tuổi nợ. Chọn khách để xem các đơn chưa thanh toán và thu nợ nhiều đơn một lần.</div></div>
      <button class="btn" id="debt-export"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>Xuất Excel</button>
    </div>
    <div class="grid grid-4" style="margin-bottom:12px" id="debt-stats"></div>
    <div class="grid debt-layout">
      <div class="stack">
        <div class="card"><div class="row">
          <input class="input grow" id="debt-q" placeholder="Tìm khách nợ: tên, SĐT…" value="${esc(q)}" autocomplete="off">
          <select class="select input-sm" id="debt-sort" style="width:150px">
            ${Object.entries(SORTS).map(([k, v]) => `<option value="${k}"${k === sort ? ' selected' : ''}>${v.label}</option>`).join('')}
          </select></div></div>
        <div class="table-wrap debt-list"><table class="table" id="debt-table"><tbody><tr><td class="empty">Đang tải…</td></tr></tbody></table></div>
      </div>
      <div class="card debt-panel" id="debt-panel"></div>
    </div>`;
  $('#debt-q', el).oninput = debounce((e) => { q = e.target.value; renderList(); }, 150);
  $('#debt-sort', el).onchange = (e) => { sort = e.target.value; renderList(); };
  $('#debt-export', el).onclick = exportExcel;
  $('#debt-table', el).onclick = (e) => {
    const tr = e.target.closest('tr[data-key]');
    if (tr) select(tr.dataset.key);
  };
  load();
}

async function load() {
  try { data = await api.get('/api/debts'); } catch (e) { return toast(e.message, 'error'); }
  if (!root?.isConnected) return;
  const list = debtors();
  if (selectedKey && !list.some((d) => d.key === selectedKey)) selectedKey = null;
  if (!selectedKey && list.length) selectedKey = [...list].sort(SORTS[sort].fn)[0].key;
  renderStats();
  renderList();
  await loadOrders();
}

function renderStats() {
  const list = debtors();
  const total = list.reduce((s, d) => s + d.debt, 0);
  const count = list.reduce((s, d) => s + d.unpaid_count, 0);
  const old = list.filter((d) => ageDays(d.oldest) > 30);
  $('#debt-stats', root).innerHTML = `
    <div class="card"><div class="small muted">Tổng công nợ</div><div class="stat-value">${fmtMoney(total)}</div></div>
    <div class="card"><div class="small muted">Khách đang nợ</div><div class="stat-value">${data.customers.length}</div>${data.orphan ? '<div class="small muted">+ đơn khách lẻ</div>' : ''}</div>
    <div class="card"><div class="small muted">Đơn chưa thanh toán</div><div class="stat-value">${count}</div></div>
    <div class="card"><div class="small muted">Nợ quá 30 ngày</div><div class="stat-value${old.length ? ' text-bad' : ''}">${old.length} khách</div>
      <div class="small muted">${fmtMoney(old.reduce((s, d) => s + d.debt, 0))}</div></div>`;
}

function renderList() {
  let list = debtors();
  const nq = norm(q);
  if (nq) {
    const ph = nq.replace(/\D/g, '');
    list = list.map((d) => ({ d, s: fuzzyScore(nq, norm(d.name)) ?? (ph.length >= 3 && String(d.phone || '').replace(/\D/g, '').includes(ph) ? 500 : null) }))
      .filter((x) => x.s !== null).sort((a, b) => b.s - a.s).map((x) => x.d);
  } else list.sort(SORTS[sort].fn);
  const table = $('#debt-table', root);
  if (!debtors().length) {
    table.innerHTML = '<tbody><tr><td class="empty">Không có khách nào đang nợ.</td></tr></tbody>';
    return;
  }
  table.innerHTML = `<thead><tr><th>Khách hàng</th><th class="num">Số đơn</th><th>Nợ lâu nhất</th><th class="num">Còn nợ</th></tr></thead>
    <tbody>${list.map((d) => `<tr data-key="${d.key}" class="clickable${d.key === selectedKey ? ' selected' : ''}">
      <td><div class="bold">${esc(d.name)}</div>${d.phone ? `<div class="small muted">${esc(d.phone)}</div>` : ''}</td>
      <td class="num">${d.unpaid_count}</td>
      <td>${ageBadge(ageDays(d.oldest))}<div class="small muted">từ ${esc(fmtDate(d.oldest, false))}</div></td>
      <td class="num bold">${fmtMoney(d.debt)}${d.paid > 0 ? `<div class="small muted" style="font-weight:400">đã trả ${fmtMoney(d.paid)}</div>` : ''}</td>
    </tr>`).join('')}
    ${list.length ? '' : '<tr><td colspan="4" class="empty">Không tìm thấy khách phù hợp</td></tr>'}</tbody>`;
}

async function select(key) {
  if (key === selectedKey) return;
  selectedKey = key;
  $$('#debt-table tr[data-key]', root).forEach((tr) => tr.classList.toggle('selected', tr.dataset.key === key));
  await loadOrders();
}

async function loadOrders() {
  const panel = $('#debt-panel', root);
  if (!selectedKey) { panel.innerHTML = '<div class="empty">Chọn một khách ở danh sách bên trái.</div>'; return; }
  panel.innerHTML = '<div class="muted">Đang tải…</div>';
  const key = selectedKey;
  try { orders = await api.get('/api/debts/orders?customer_id=' + encodeURIComponent(key)); } catch (e) { panel.innerHTML = ''; return toast(e.message, 'error'); }
  if (key !== selectedKey || !root?.isConnected) return;
  picked = new Set(orders.map((o) => o.id));
  renderPanel();
}

function currentDebtor() { return debtors().find((d) => d.key === selectedKey); }

function renderPanel() {
  const panel = $('#debt-panel', root);
  const d = currentDebtor();
  if (!d) { panel.innerHTML = '<div class="empty">Khách này đã hết nợ.</div>'; return; }
  const sel = orders.filter((o) => picked.has(o.id));
  const selDue = sel.reduce((s, o) => s + dueOf(o), 0);
  panel.innerHTML = `
    <div class="row" style="align-items:flex-start">
      <div class="grow"><div class="bold" style="font-size:16px">${esc(d.name)}</div>
        <div class="small muted">${esc([d.phone, d.address].filter(Boolean).join(' · ') || (d.key === 'none' ? 'Các đơn chưa thanh toán không có tên khách' : 'Chưa có SĐT, địa chỉ'))}</div></div>
      <div style="text-align:right"><div class="small muted">Còn nợ</div><div class="stat-value text-warn" style="margin:0">${fmtMoney(d.debt)}</div></div>
    </div>
    <label class="check" style="margin:12px 0 6px"><input type="checkbox" data-all ${sel.length === orders.length ? 'checked' : ''}> Chọn tất cả ${orders.length} đơn chưa thanh toán</label>
    <div class="debt-orders">${orders.map((o) => {
      const days = ageDays(o.created_at);
      return `<label class="debt-order${picked.has(o.id) ? ' on' : ''}" data-id="${o.id}">
        <input type="checkbox" data-pick ${picked.has(o.id) ? 'checked' : ''}>
        <div class="grow" style="min-width:0">
          <div class="row" style="gap:6px"><a href="#" class="mono bold" data-view>${esc(o.code)}</a><span class="small muted">${esc(fmtDate(o.created_at))}</span>${ageBadge(days)}<span class="badge">${esc(METHODS[o.method])}</span></div>
          <div class="small muted ellipsis">${esc(o.item_names || '')}${o.item_count > 4 ? ` +${o.item_count - 4}` : ''}</div>
        </div>
        <div class="num" style="text-align:right"><div class="bold">${fmtMoney(dueOf(o))}</div>
          ${o.paid_amount > 0 ? `<div class="small muted">trên ${fmtMoney(o.total)}</div>` : ''}</div>
      </label>`;
    }).join('')}</div>
    <div class="debt-foot">
      <div class="grow"><div class="small muted">Đã chọn ${sel.length}/${orders.length} đơn</div><div class="bold">${fmtMoney(selDue)}</div></div>
      <button class="btn" type="button" data-statement ${sel.length ? '' : 'disabled'} title="In ra máy in bill, tải ảnh hoặc sao chép ảnh bảng kê các đơn đã chọn để gửi khách">Bảng kê</button>
      <button class="btn btn-primary" type="button" data-collect ${sel.length ? '' : 'disabled'}>Thu nợ</button>
    </div>`;
  panel.onchange = (e) => {
    if (e.target.matches('[data-all]')) { picked = e.target.checked ? new Set(orders.map((o) => o.id)) : new Set(); renderPanel(); }
    else if (e.target.matches('[data-pick]')) {
      const id = Number(e.target.closest('[data-id]').dataset.id);
      e.target.checked ? picked.add(id) : picked.delete(id);
      renderPanel();
    }
  };
  panel.onclick = (e) => {
    const v = e.target.closest('[data-view]');
    if (v) { e.preventDefault(); openOrder(Number(v.closest('[data-id]').dataset.id), load); return; }
    if (e.target.closest('[data-collect]')) collectDialog();
    if (e.target.closest('[data-statement]')) openStatement(d.key === 'none' ? { name: 'Khách lẻ' } : d, orders.filter((o) => picked.has(o.id)));
  };
}

/** Chia số tiền cho các đơn đã chọn, đơn cũ nhất trước (giống cách máy chủ ghi nhận). */
function allocate(list, amount) {
  let left = amount;
  return list.map((o) => {
    const due = dueOf(o);
    const pay = Math.max(0, Math.min(due, left));
    left -= pay;
    return { o, due, pay, after: due - pay };
  });
}

function collectDialog() {
  const d = currentDebtor();
  const sel = orders.filter((o) => picked.has(o.id)); // đã sắp cũ nhất trước
  const total = sel.reduce((s, o) => s + dueOf(o), 0);
  const body = document.createElement('form');
  body.innerHTML = `
    <div class="small" style="margin-bottom:10px">Khách: <b>${esc(d.name)}</b> · ${sel.length} đơn đã chọn · tổng nợ <b>${fmtMoney(total)}</b></div>
    <div class="form-grid">
      <label class="field"><span>Số tiền khách trả *</span><input class="input" name="amount" value="${esc(new Intl.NumberFormat('vi-VN').format(total))}" autocomplete="off"></label>
      <label class="field"><span>Hình thức</span><select class="select" name="method">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="field full"><span>Ghi chú</span><input class="input" name="note" placeholder="vd: thu nợ cuối tháng"></label>
    </div>
    <div class="small bold" style="margin:12px 0 4px">Phân bổ (trừ vào đơn cũ nhất trước)</div>
    <div data-alloc></div>`;
  const preview = () => {
    const n = parseNum(body.amount.value);
    const amount = Number.isNaN(n) ? 0 : n;
    const rows = allocate(sel, Math.min(amount, total));
    const paidOff = rows.filter((r) => r.pay > 0 && r.after === 0).length;
    $('[data-alloc]', body).innerHTML = `<table class="cf-items">
      <thead><tr><th>Đơn</th><th class="cf-date">Ngày</th><th class="num">Còn nợ</th><th class="num">Thu lần này</th><th class="num">Sau khi thu</th></tr></thead>
      <tbody>${rows.map((r) => `<tr${r.pay ? '' : ' class="muted"'}><td class="mono">${esc(r.o.code)}</td><td class="nowrap cf-date">${esc(fmtDate(r.o.created_at, false))}</td>
        <td class="num">${fmtMoney(r.due)}</td><td class="num bold">${r.pay ? fmtMoney(r.pay) : '—'}</td>
        <td class="num">${r.after ? fmtMoney(r.after) : '<span class="badge badge-ok">Đã TT</span>'}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Tổng</td><td class="cf-date"></td><td></td><td class="num">${fmtMoney(Math.min(amount, total))}</td><td class="num">${fmtMoney(total - Math.min(amount, total))}</td></tr></tfoot>
    </table>
    <div class="small ${amount > total ? 'text-bad' : 'muted'}" style="margin-top:6px">${amount > total ? `Số tiền lớn hơn tổng nợ ${fmtMoney(total)} của các đơn đã chọn.`
      : amount <= 0 ? 'Nhập số tiền khách trả.'
        : `${paidOff} đơn sẽ chuyển sang “Đã thanh toán”${total - amount > 0 ? `, khách còn nợ ${fmtMoney(total - amount)}` : ', khách hết nợ các đơn này'}.`}</div>`;
    return { amount, ok: amount > 0 && amount <= total };
  };
  moneyInput(body.amount);
  body.amount.addEventListener('input', preview);
  body.addEventListener('submit', (e) => e.preventDefault());
  preview();
  modal({
    title: 'Thu nợ',
    body,
    wide: true,
    actions: [
      { label: 'Hủy' },
      {
        label: 'Xác nhận thu nợ', cls: 'btn-primary', onClick: async () => {
          const { amount, ok } = preview();
          if (!ok) { toast(amount > total ? 'Số tiền lớn hơn tổng nợ' : 'Số tiền thu không hợp lệ', 'error'); body.amount.focus(); return false; }
          const r = await api.post('/api/debts/collect', { order_ids: sel.map((o) => o.id), amount, method: body.method.value, note: body.note.value });
          const done = r.allocations.filter((a) => a.pay > 0 && a.after === 0).length;
          await load();
          store.reloadCustomers().catch(() => {});
          undoToast(`Đã thu ${fmtMoney(amount)} của ${d.name}${done ? ` · ${done} đơn đã thanh toán đủ` : ''}`, r.undo, async () => { await load(); store.reloadCustomers().catch(() => {}); });
        },
      },
    ],
  });
}

function exportExcel() {
  if (!window.XLSX) return toast('Thư viện Excel chưa tải xong', 'error');
  const aoa = [['Khách hàng', 'SĐT', 'Địa chỉ', 'Số đơn chưa TT', 'Đã trả', 'Còn nợ', 'Đơn nợ cũ nhất', 'Số ngày nợ']];
  for (const d of debtors().sort(SORTS[sort].fn)) aoa.push([d.name, d.phone || '', d.address || '', d.unpaid_count, d.paid, d.debt, d.oldest || '', ageDays(d.oldest)]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Cong no');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  download(`cong-no-${data.today || new Date().toISOString().slice(0, 10)}.xlsx`, new Blob([out]));
}
