// Nhập hàng: lập phiếu nhập (nhà cung cấp, sản phẩm, số lượng, giá nhập) để cộng tồn kho có lịch sử.
import { $, $$, esc, fmtMoney, fmtNum, fmtDate, toast, undoToast, modal, confirmBox, debounce, parseNum, moneyInput, norm } from '../utils.js';
import { api } from '../api.js';
import { store } from '../store.js';

let root = null;
const state = { q: '', from: '', to: '' };
let receipts = [];

export function render(el) {
  root = el;
  el.innerHTML = `
    <div class="page-head">
      <div><h1 class="page-title">Nhập hàng</h1><div class="page-sub">Mỗi phiếu nhập cộng tồn kho và lưu lại nhà cung cấp, số lượng, giá nhập.</div></div>
      <button class="btn btn-primary" id="rc-new"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Tạo phiếu nhập</button>
    </div>
    <div class="grid grid-3" style="margin-bottom:12px" id="rc-stats"></div>
    <div class="card" style="margin-bottom:12px"><div class="row">
      <input class="input grow" id="rc-q" placeholder="Tìm mã phiếu, nhà cung cấp, sản phẩm…" value="${esc(state.q)}" style="max-width:420px">
      <span class="spacer"></span>
      <label class="row small muted" style="gap:4px">Từ <input class="input input-sm" type="date" id="rc-from" value="${state.from}" style="width:140px"></label>
      <label class="row small muted" style="gap:4px">đến <input class="input input-sm" type="date" id="rc-to" value="${state.to}" style="width:140px"></label>
    </div></div>
    <div class="table-wrap"><table class="table" id="rc-table"></table></div>`;
  $('#rc-new', el).onclick = () => openForm();
  $('#rc-q', el).oninput = debounce((e) => { state.q = e.target.value; load(); }, 250);
  $('#rc-from', el).onchange = (e) => { state.from = e.target.value; load(); };
  $('#rc-to', el).onchange = (e) => { state.to = e.target.value; load(); };
  $('#rc-table', el).onclick = (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    if (e.target.closest('[data-del]')) return removeReceipt(Number(tr.dataset.id));
    openDetail(Number(tr.dataset.id));
  };
  load();
}

async function load() {
  const params = new URLSearchParams();
  for (const k of ['q', 'from', 'to']) if (state[k]) params.set(k, state[k]);
  try { receipts = await api.get('/api/receipts?' + params); } catch (e) { return toast(e.message, 'error'); }
  if (!root?.isConnected) return;
  renderTable();
}

function renderTable() {
  const month = new Date().toISOString().slice(0, 7);
  const inMonth = receipts.filter((r) => r.created_at.startsWith(month));
  $('#rc-stats', root).innerHTML = `
    <div class="card"><div class="small muted">Số phiếu ${state.q || state.from || state.to ? '(đang lọc)' : ''}</div><div class="stat-value">${receipts.length}</div></div>
    <div class="card"><div class="small muted">Phiếu nhập tháng này</div><div class="stat-value">${inMonth.length}</div></div>
    <div class="card"><div class="small muted">Tiền hàng nhập tháng này</div><div class="stat-value">${fmtMoney(inMonth.reduce((s, r) => s + r.total, 0))}</div></div>`;
  const table = $('#rc-table', root);
  table.innerHTML = `<thead><tr><th>Mã phiếu</th><th>Ngày nhập</th><th>Nhà cung cấp</th><th>Sản phẩm</th><th class="num">Tổng SL</th><th class="num">Tiền hàng</th><th></th></tr></thead>
    <tbody>${receipts.map((r) => `<tr data-id="${r.id}" class="clickable">
      <td class="mono bold nowrap">${esc(r.code)}</td>
      <td class="nowrap">${esc(fmtDate(r.created_at))}</td>
      <td>${esc(r.supplier || '')}${r.supplier ? '' : '<span class="muted">—</span>'}</td>
      <td class="small" style="max-width:320px">${esc(r.item_names || '')}${r.item_count > 4 ? ` <span class="muted">+${r.item_count - 4}</span>` : ''}</td>
      <td class="num">${fmtNum(r.total_qty)}</td>
      <td class="num bold">${r.total ? fmtMoney(r.total) : '<span class="muted" style="font-weight:400">chưa nhập giá</span>'}</td>
      <td class="nowrap" style="text-align:right"><button class="btn btn-sm" data-view>Chi tiết</button>
        <button class="btn btn-sm btn-ghost btn-danger" data-del>Hủy phiếu</button></td>
    </tr>`).join('')}
    ${receipts.length ? '' : `<tr><td colspan="7" class="empty">${state.q || state.from || state.to ? 'Không có phiếu nhập phù hợp' : 'Chưa có phiếu nhập nào. Bấm “Tạo phiếu nhập” khi nhận hàng từ nhà cung cấp.'}</td></tr>`}</tbody>`;
}

// ---------- tạo phiếu ----------
async function openForm() {
  if (!store.col('stock')) return toast('Chưa có cột “Tồn kho”. Vào Sản phẩm › Quản lý cột để gán vai trò Tồn kho.', 'error');
  const lines = [];
  let suppliers = [];
  api.get('/api/receipts/suppliers').then((s) => { suppliers = s; renderSuppliers(); }).catch(() => {});
  const body = document.createElement('form');
  body.className = 'rc-form';
  body.innerHTML = `
    <div class="form-grid">
      <label class="field"><span>Nhà cung cấp</span><input class="input" name="supplier" list="rc-suppliers" placeholder="vd: Công ty Nhựa Duy Tân" autocomplete="off">
        <datalist id="rc-suppliers"></datalist></label>
      <label class="field"><span>Ghi chú</span><input class="input" name="note" placeholder="vd: số hóa đơn NCC, người giao…"></label>
    </div>
    <div class="search-box" style="margin-top:12px">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
      <input class="input" data-search placeholder="Tìm sản phẩm để thêm vào phiếu (gõ không dấu được)…" autocomplete="off" spellcheck="false">
      <div class="results hidden" data-results></div>
    </div>
    <div class="table-wrap" style="margin-top:10px"><table class="table rc-lines"></table></div>
    <div class="row" style="margin-top:10px"><span class="small muted">Giá nhập không bắt buộc: bỏ trống nếu chỉ cần cộng tồn kho.</span><span class="spacer"></span>
      <span class="muted">Tiền hàng</span><b data-total style="font-size:18px">0 ₫</b></div>`;
  const renderSuppliers = () => { $('#rc-suppliers', body).innerHTML = suppliers.map((s) => `<option value="${esc(s.name)}">`).join(''); };

  const renderLines = () => {
    const t = $('.rc-lines', body);
    t.innerHTML = `<thead><tr><th>Sản phẩm</th><th class="num">Tồn hiện tại</th><th class="num" style="width:110px">SL nhập</th><th class="num" style="width:140px">Giá nhập</th><th class="num">Thành tiền</th><th class="num">Tồn sau nhập</th><th></th></tr></thead>
      <tbody>${lines.map((l, i) => {
        const p = store.products.find((x) => x.id === l.product_id);
        const stock = p ? store.stock(p) ?? 0 : 0;
        const qty = Number(l.qty) || 0;
        return `<tr data-i="${i}"><td><div class="bold">${esc(l.name)}</div>${l.unit ? `<div class="small muted">${esc(l.unit)}</div>` : ''}</td>
          <td class="num">${fmtNum(stock)}</td>
          <td class="num"><input class="input input-sm num" data-f="qty" value="${esc(fmtNum(l.qty))}" inputmode="decimal"></td>
          <td class="num"><input class="input input-sm num" data-f="cost" value="${l.cost === null ? '' : esc(new Intl.NumberFormat('vi-VN').format(l.cost))}" placeholder="—"></td>
          <td class="num" data-amount>${l.cost === null ? '<span class="muted">—</span>' : fmtMoney(qty * l.cost)}</td>
          <td class="num bold" data-after>${fmtNum(stock + qty)}</td>
          <td><button type="button" class="btn btn-sm btn-ghost btn-icon btn-danger" data-rm title="Bỏ dòng này"><svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg></button></td></tr>`;
      }).join('')}${lines.length ? '' : '<tr><td colspan="7" class="empty">Chưa có sản phẩm. Tìm ở ô phía trên để thêm.</td></tr>'}</tbody>`;
    $$('input[data-f="cost"]', t).forEach(moneyInput);
    renderTotal();
  };
  const renderTotal = () => { $('[data-total]', body).textContent = fmtMoney(lines.reduce((s, l) => s + (l.cost === null ? 0 : Math.round((Number(l.qty) || 0) * l.cost)), 0)); };

  const addLine = (p) => {
    const ex = lines.find((l) => l.product_id === p.id);
    if (ex) ex.qty = (Number(ex.qty) || 0) + 1; else lines.push({ product_id: p.id, name: store.name(p), unit: store.unit(p), qty: 1, cost: null });
    renderLines();
    const i = lines.findIndex((l) => l.product_id === p.id);
    setTimeout(() => { const inp = $(`.rc-lines tr[data-i="${i}"] input[data-f="qty"]`, body); inp?.focus(); inp?.select(); }, 0);
  };

  // ô tìm sản phẩm
  const input = $('[data-search]', body);
  const box = $('[data-results]', body);
  let results = [];
  let active = 0;
  const show = () => {
    const q = input.value.trim();
    if (!q) { box.classList.add('hidden'); return; }
    results = store.search(q, 12);
    active = 0;
    box.innerHTML = results.map((p, i) => `<div class="result${i === 0 ? ' active' : ''}" data-i="${i}"><div class="grow"><div class="bold">${esc(store.name(p))}</div>
        <div class="result-meta">${esc([store.sku(p), store.unit(p)].filter(Boolean).join(' · '))}</div></div><span class="small muted nowrap">Tồn ${fmtNum(store.stock(p) ?? 0)}</span></div>`).join('')
      + `<div class="result${results.length ? '' : ' active'}" data-i="${results.length}"><div class="grow">+ Thêm sản phẩm mới “<b>${esc(q)}</b>” vào danh sách</div></div>`;
    box.classList.remove('hidden');
  };
  const pick = async (i) => {
    const q = input.value.trim();
    box.classList.add('hidden');
    input.value = '';
    if (i < results.length) return addLine(results[i]);
    if (!q) return;
    const found = store.products.find((p) => norm(store.name(p)) === norm(q));
    if (found) return addLine(found);
    const nameCol = store.col('name');
    if (!nameCol) return toast('Chưa có cột “Tên sản phẩm”', 'error');
    try {
      const created = await api.post('/api/products', { [nameCol]: q, ...(store.col('stock') ? { [store.col('stock')]: 0 } : {}) });
      store.upsertProduct(created);
      toast(`Đã thêm “${q}” vào danh sách sản phẩm (chưa có giá bán)`);
      addLine(created);
    } catch (e) { toast(e.message, 'error'); }
  };
  input.addEventListener('input', show);
  input.addEventListener('keydown', (e) => {
    const n = $$('.result', box).length;
    if (e.key === 'Enter') { e.preventDefault(); if (!box.classList.contains('hidden')) pick(active); return; }
    if (!n || box.classList.contains('hidden')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      $$('.result', box).forEach((r, k) => r.classList.toggle('active', k === active));
    } else if (e.key === 'Escape') { e.stopPropagation(); box.classList.add('hidden'); }
  });
  box.addEventListener('mousedown', (e) => { e.preventDefault(); const r = e.target.closest('.result'); if (r) pick(Number(r.dataset.i)); });
  input.addEventListener('blur', () => setTimeout(() => box.classList.add('hidden'), 120));

  body.addEventListener('input', (e) => {
    const f = e.target.dataset.f;
    if (!f) return;
    const tr = e.target.closest('tr[data-i]');
    const l = lines[Number(tr.dataset.i)];
    const n = parseNum(e.target.value);
    if (f === 'qty') l.qty = Number.isNaN(n) ? 0 : n;
    else l.cost = e.target.value.trim() === '' || Number.isNaN(n) ? null : n;
    const p = store.products.find((x) => x.id === l.product_id);
    $('[data-after]', tr).textContent = fmtNum((p ? store.stock(p) ?? 0 : 0) + (Number(l.qty) || 0));
    $('[data-amount]', tr).innerHTML = l.cost === null ? '<span class="muted">—</span>' : fmtMoney((Number(l.qty) || 0) * l.cost);
    renderTotal();
  });
  body.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { lines.splice(Number(rm.closest('tr').dataset.i), 1); renderLines(); }
  });
  body.addEventListener('submit', (e) => e.preventDefault());
  renderLines();

  modal({
    title: 'Tạo phiếu nhập hàng',
    body,
    wide: true,
    actions: [
      { label: 'Hủy' },
      {
        label: 'Lưu phiếu nhập', cls: 'btn-primary', onClick: async () => {
          if (!lines.length) { toast('Phiếu nhập chưa có sản phẩm', 'error'); input.focus(); return false; }
          const bad = lines.findIndex((l) => !(Number(l.qty) > 0));
          if (bad >= 0) { toast(`Số lượng nhập của “${lines[bad].name}” không hợp lệ`, 'error'); return false; }
          const r = await api.post('/api/receipts', {
            supplier: body.supplier.value, note: body.note.value,
            items: lines.map((l) => ({ product_id: l.product_id, qty: l.qty, cost: l.cost })),
          });
          await store.reloadProducts();
          toast(`Đã lưu phiếu ${r.code}: cộng tồn kho ${r.items.length} sản phẩm`);
          if (root?.isConnected) load();
        },
      },
    ],
  });
  setTimeout(() => input.focus(), 50);
}

// ---------- chi tiết / hủy ----------
function receiptItemsTable(r, { after } = {}) {
  return `<table class="cf-items">
    <thead><tr><th>Sản phẩm</th><th class="num">SL nhập</th><th class="num">Giá nhập</th><th class="num">Thành tiền</th>${after ? '<th class="num">Tồn hiện tại</th><th class="num">Tồn sau khi hủy</th>' : ''}</tr></thead>
    <tbody>${r.items.map((it) => {
      const p = it.product_id ? store.products.find((x) => x.id === it.product_id) : null;
      const stock = p ? store.stock(p) ?? 0 : null;
      return `<tr><td>${esc(it.name)}${it.unit ? ` <span class="muted">(${esc(it.unit)})</span>` : ''}</td><td class="num">${fmtNum(it.qty)}</td>
        <td class="num">${it.cost === null ? '<span class="muted">—</span>' : fmtMoney(it.cost)}</td><td class="num">${it.cost === null ? '<span class="muted">—</span>' : fmtMoney(it.amount)}</td>
        ${after ? (stock === null ? '<td class="num muted" colspan="2">sản phẩm đã xóa</td>'
          : `<td class="num">${fmtNum(stock)}</td><td class="num bold${stock - it.qty < 0 ? ' text-bad' : ''}">${fmtNum(stock - it.qty)}</td>`) : ''}</tr>`;
    }).join('')}</tbody>
    <tfoot><tr><td>Tổng</td><td class="num">${fmtNum(r.items.reduce((s, it) => s + it.qty, 0))}</td><td></td><td class="num">${fmtMoney(r.total)}</td>${after ? '<td colspan="2"></td>' : ''}</tr></tfoot>
  </table>`;
}

async function openDetail(id) {
  let r;
  try { r = await api.get(`/api/receipts/${id}`); } catch (e) { return toast(e.message, 'error'); }
  modal({
    title: `Phiếu nhập ${r.code}`,
    wide: true,
    body: `<div class="row small" style="margin-bottom:10px;gap:16px;flex-wrap:wrap">
        <span><span class="muted">Ngày nhập:</span> ${esc(fmtDate(r.created_at))}</span>
        <span><span class="muted">Nhà cung cấp:</span> <b>${esc(r.supplier || '—')}</b></span>
        ${r.note ? `<span><span class="muted">Ghi chú:</span> ${esc(r.note)}</span>` : ''}</div>
      ${receiptItemsTable(r)}`,
    actions: [
      { label: 'Hủy phiếu', cls: 'btn-danger', onClick: () => { setTimeout(() => removeReceipt(r.id), 0); } },
      { label: 'Đóng', cls: 'btn-primary' },
    ],
  });
}

async function removeReceipt(id) {
  let r;
  try { r = await api.get(`/api/receipts/${id}`); } catch (e) { return toast(e.message, 'error'); }
  const negative = r.items.filter((it) => {
    const p = it.product_id ? store.products.find((x) => x.id === it.product_id) : null;
    return p && (store.stock(p) ?? 0) - it.qty < 0;
  });
  const ok = await confirmBox(`Hủy phiếu nhập ${r.code}${r.supplier ? ` của ${r.supplier}` : ''}? Tồn kho các sản phẩm sẽ bị trừ lại.`, {
    title: 'Xác nhận hủy phiếu nhập',
    okLabel: 'Hủy phiếu nhập',
    cancelLabel: 'Giữ lại phiếu',
    danger: true,
    wide: true,
    html: `${negative.length ? `<div class="cf-warn">${negative.length} sản phẩm sẽ bị <b>tồn âm</b> sau khi hủy (đã bán bớt số hàng của phiếu này): ${negative.map((it) => esc(it.name)).join(', ')}.</div>` : ''}
      <div style="margin-top:10px">${receiptItemsTable(r, { after: true })}</div>`,
    note: 'Dùng khi lập phiếu nhầm. Phiếu bị xóa khỏi danh sách; lịch sử kho ghi thêm dòng “Hủy phiếu nhập”.',
  });
  if (!ok) return;
  try {
    const res = await api.del(`/api/receipts/${r.id}`);
    await store.reloadProducts();
    if (root?.isConnected) load();
    undoToast(`Đã hủy phiếu nhập ${r.code}`, res.undo, async () => { await store.reloadProducts(); if (root?.isConnected) load(); });
  } catch (e) { toast(e.message, 'error'); }
}
