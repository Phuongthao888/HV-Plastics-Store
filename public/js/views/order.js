// Màn hình bán hàng: tìm sản phẩm không dấu, nhập tay, sửa giá, chọn phương thức thanh toán, lưu & in hóa đơn.
import { $, $$, esc, fmtMoney, fmtNum, parseNum, toast, modal, confirmBox, moneyInput, numberToWords, METHODS } from '../utils.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { renderInvoice } from '../invoice.js';
import { printOrder } from '../printer.js';

const DRAFT_KEY = 'hv-draft-order';
const DEFAULT_STATUS = { cash: 'paid', transfer: 'unpaid', debt: 'unpaid' };

let draft = loadDraft();
let root = null;
let activeIndex = 0;
let results = [];

function emptyDraft() {
  return { items: [], method: 'cash', status: 'paid', statusTouched: false, qr_id: null, customer_name: '', customer_phone: '', customer_address: '', note: '' };
}
function loadDraft() {
  try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY)); if (d && Array.isArray(d.items)) return { ...emptyDraft(), ...d }; } catch { /* bỏ qua */ }
  return emptyDraft();
}
function saveDraft() {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* bỏ qua */ }
}

function defaultQrId() {
  return (store.qr.find((q) => q.is_default) || store.qr[0])?.id ?? null;
}

function draftOrder() {
  const total = draft.items.reduce((s, it) => s + Math.round((Number(it.qty) || 0) * (Number(it.price) || 0)), 0);
  return { ...draft, total, qr: store.qr.find((q) => q.id === draft.qr_id) || null };
}

export function render(el) {
  root = el;
  if (draft.qr_id && !store.qr.some((q) => q.id === draft.qr_id)) draft.qr_id = defaultQrId();
  // Cập nhật tồn kho mới nhất cho các dòng đang có trong đơn nháp.
  for (const it of draft.items) {
    if (!it.product_id) continue;
    const p = store.products.find((x) => x.id === it.product_id);
    if (p) it.stock = store.stock(p); else it.product_id = null;
  }

  el.innerHTML = `
    <div class="page-head">
      <div><h1 class="page-title">Bán hàng</h1><div class="page-sub">Tìm sản phẩm (gõ không dấu cũng được), chọn hoặc nhập tay, sửa giá trực tiếp trên hóa đơn</div></div>
      <div class="row small muted kbd-hint"><span class="kbd">F2</span> tìm sản phẩm <span class="kbd">F9</span> lưu &amp; in</div>
    </div>
    <div class="pos">
      <div class="stack pos-main">
        <div class="card">
          <div class="search-box">
            <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
            <input class="input" id="pos-search" placeholder="Gõ tên, mã sản phẩm… (vd: “ong nhua 21”)" autocomplete="off" spellcheck="false">
            <div class="results hidden" id="pos-results"></div>
          </div>
          <div class="small muted" style="margin-top:6px">↑ ↓ để chọn, Enter để thêm vào hóa đơn. Không có trong danh sách? Chọn dòng “Thêm … (tự nhập)”.</div>
        </div>

        <div class="card">
          <div class="card-title">Thêm sản phẩm tự nhập</div>
          <form class="row" id="manual-form" autocomplete="off">
            <input class="input grow" name="name" placeholder="Tên sản phẩm" style="min-width:180px">
            <input class="input" name="unit" placeholder="ĐVT" style="width:80px">
            <input class="input" name="qty" placeholder="SL" value="1" inputmode="decimal" style="width:70px">
            <input class="input" name="price" placeholder="Đơn giá" style="width:120px">
            <button class="btn btn-primary" type="submit"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Thêm</button>
          </form>
        </div>
      </div>

      <div class="stack pos-extra">
        <div class="card">
          <div class="card-title">Thông tin khách hàng <span class="small muted" id="cust-hint"></span></div>
          <div class="form-grid" id="cust-form">
            <label class="field"><span>Tên khách hàng</span><input class="input" name="customer_name" value="${esc(draft.customer_name)}"></label>
            <label class="field"><span>Số điện thoại</span><input class="input" name="customer_phone" value="${esc(draft.customer_phone)}" inputmode="tel"></label>
            <label class="field full"><span>Địa chỉ</span><input class="input" name="customer_address" value="${esc(draft.customer_address)}"></label>
            <label class="field full"><span>Ghi chú trên hóa đơn</span><input class="input" name="note" value="${esc(draft.note)}"></label>
          </div>
        </div>

        <div class="card">
          <div class="card-title">Chọn nhanh <span class="small muted">${store.products.length ? '' : 'Chưa có sản phẩm — vào mục Sản phẩm để nhập Excel'}</span></div>
          <div class="quick-grid" id="quick-grid"></div>
        </div>
      </div>

      <div class="pos-side">
        <div class="paper-preview" id="invoice-box"></div>
        <div class="card stack">
          <div>
            <div class="small bold" style="margin-bottom:6px">Phương thức thanh toán</div>
            <div class="method-pick" id="method-pick">
              ${Object.entries(METHODS).map(([k, v]) => `<button type="button" data-m="${k}">${v}</button>`).join('')}
            </div>
          </div>
          <div id="qr-section" class="hidden">
            <div class="small bold" style="margin-bottom:6px">Mã QR in trên hóa đơn</div>
            <div class="qr-pick" id="qr-pick"></div>
          </div>
          <div>
            <div class="small bold" style="margin-bottom:6px">Trạng thái thanh toán</div>
            <div class="status-pick" id="status-pick">
              <button type="button" class="paid" data-s="paid">Đã thanh toán</button>
              <button type="button" class="unpaid" data-s="unpaid">Chưa thanh toán</button>
            </div>
          </div>
          <div class="row">
            <button class="btn" id="btn-reset" type="button">Làm mới</button>
            <span class="spacer"></span>
            <button class="btn" id="btn-save" type="button">Lưu đơn</button>
            <button class="btn btn-primary btn-lg" id="btn-save-print" type="button">
              <svg viewBox="0 0 24 24"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z"/></svg>Lưu &amp; In
            </button>
          </div>
        </div>
      </div>
    </div>`;

  bindSearch();
  bindManual();
  bindCustomer();
  bindPayment();
  renderQuick();
  renderInvoiceBox();
  renderPayment();
  $('#btn-reset', el).onclick = async () => {
    if (draft.items.length && !(await confirmBox('Xóa toàn bộ đơn đang soạn?', { okLabel: 'Làm mới', danger: true }))) return;
    resetDraft();
  };
  $('#btn-save', el).onclick = () => submit(false);
  $('#btn-save-print', el).onclick = () => submit(true);
  setTimeout(() => $('#pos-search', el)?.focus(), 0);
}

export function onKey(e) {
  if (!root?.isConnected) return;
  if (e.key === 'F2') { e.preventDefault(); $('#pos-search', root).focus(); }
  if (e.key === 'F9') { e.preventDefault(); submit(true); }
}

function resetDraft() {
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
    if (!q) { box.classList.add('hidden'); results = []; return; }
    results = store.search(q, 30);
    activeIndex = 0;
    const lowStock = store.lowStock();
    const extraCols = store.columns.filter((c) => c.visible && !['name', 'price'].includes(c.role)).slice(0, 4);
    box.innerHTML = results.map((p, i) => {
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
    }).join('') + `<div class="result${results.length === 0 ? ' active' : ''}" data-i="${results.length}">
        <div class="grow"><div>Thêm “<b>${esc(q)}</b>” <span class="muted">(tự nhập giá)</span></div>
        <div class="result-meta">${results.length ? '' : 'Không tìm thấy trong danh sách sản phẩm'}</div></div></div>`;
    box.classList.remove('hidden');
  };
  const highlight = () => $$('.result', box).forEach((r, i) => r.classList.toggle('active', i === activeIndex));
  const pick = (i) => {
    const q = input.value.trim();
    if (i < results.length) addProduct(results[i]);
    else if (q) addManual({ name: q, qty: 1, price: 0 }, true);
    input.value = '';
    box.classList.add('hidden');
    input.focus();
  };
  input.addEventListener('input', show);
  input.addEventListener('focus', () => { if (input.value.trim()) show(); });
  input.addEventListener('keydown', (e) => {
    const n = results.length + 1;
    if (e.key === 'ArrowDown') { e.preventDefault(); activeIndex = (activeIndex + 1) % n; highlight(); $('.result.active', box)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); activeIndex = (activeIndex - 1 + n) % n; highlight(); $('.result.active', box)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); if (input.value.trim()) pick(activeIndex); }
    else if (e.key === 'Escape') { input.value = ''; box.classList.add('hidden'); }
  });
  box.addEventListener('mousedown', (e) => {
    const r = e.target.closest('.result');
    if (r) { e.preventDefault(); pick(Number(r.dataset.i)); }
  });
  input.addEventListener('blur', () => setTimeout(() => box.classList.add('hidden'), 120));
}

function addProduct(p) {
  const existing = draft.items.find((it) => it.product_id === p.id);
  if (existing) {
    existing.qty = (Number(existing.qty) || 0) + 1;
  } else {
    draft.items.push({
      key: crypto.randomUUID?.() || String(Date.now() + Math.random()),
      product_id: p.id, name: store.name(p), unit: store.unit(p), qty: 1, price: store.price(p) ?? 0, stock: store.stock(p),
    });
  }
  saveDraft();
  renderInvoiceBox();
  if (store.price(p) === null) focusField(draft.items.findIndex((it) => it.product_id === p.id), 'price');
}

function addManual({ name, unit = '', qty = 1, price = 0 }, focusPrice = false) {
  draft.items.push({ key: crypto.randomUUID?.() || String(Date.now() + Math.random()), product_id: null, name, unit, qty, price, stock: null });
  saveDraft();
  renderInvoiceBox();
  if (focusPrice) focusField(draft.items.length - 1, 'price');
}

function focusField(i, f) {
  setTimeout(() => { const inp = $(`#invoice-box tr[data-i="${i}"] input[data-f="${f}"]`, root); inp?.focus(); inp?.select(); }, 0);
}

function bindManual() {
  const form = $('#manual-form', root);
  moneyInput(form.price);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    const qty = parseNum(form.qty.value);
    const price = parseNum(form.price.value);
    if (!name) { toast('Vui lòng nhập tên sản phẩm', 'error'); form.name.focus(); return; }
    if (Number.isNaN(qty) || qty <= 0) { toast('Số lượng không hợp lệ', 'error'); form.qty.focus(); return; }
    if (Number.isNaN(price) || price < 0) { toast('Vui lòng nhập đơn giá', 'error'); form.price.focus(); return; }
    addManual({ name, unit: form.unit.value.trim(), qty, price });
    form.reset();
    form.qty.value = '1';
    form.name.focus();
  });
}

function bindCustomer() {
  $('#cust-form', root).addEventListener('input', (e) => {
    if (!e.target.name) return;
    draft[e.target.name] = e.target.value;
    saveDraft();
    refreshInvoiceHeader();
  });
}

function renderQuick() {
  const grid = $('#quick-grid', root);
  const list = store.products.filter((p) => store.name(p)).slice(0, 24);
  grid.innerHTML = list.map((p) => `<button type="button" class="quick-item" data-id="${p.id}">
      <div class="q-name">${esc(store.name(p))}</div>
      <div class="q-price">${store.price(p) === null ? '—' : fmtMoney(store.price(p))}</div>
    </button>`).join('');
  grid.onclick = (e) => {
    const b = e.target.closest('.quick-item');
    if (!b) return;
    const p = store.products.find((x) => x.id === Number(b.dataset.id));
    if (p) addProduct(p);
  };
}

// ---------- hóa đơn xem trước (sửa trực tiếp) ----------
function renderInvoiceBox() {
  const box = $('#invoice-box', root);
  box.innerHTML = renderInvoice(draftOrder(), { editable: true });
  $$('input[data-f="price"]', box).forEach(moneyInput);
  box.oninput = (e) => {
    const inp = e.target.closest('input[data-f]');
    if (!inp) return;
    const tr = inp.closest('tr');
    const it = draft.items[Number(tr.dataset.i)];
    if (!it) return;
    if (inp.dataset.f === 'name') it.name = inp.value;
    else {
      const n = parseNum(inp.value);
      it[inp.dataset.f] = Number.isNaN(n) ? 0 : n;
      $('[data-amount]', tr).textContent = new Intl.NumberFormat('vi-VN').format(Math.round((Number(it.qty) || 0) * (Number(it.price) || 0)));
      refreshTotals();
    }
    saveDraft();
  };
  box.onclick = (e) => {
    const del = e.target.closest('[data-del]');
    if (!del) return;
    draft.items.splice(Number(del.closest('tr').dataset.i), 1);
    saveDraft();
    renderInvoiceBox();
  };
  box.onfocusout = (e) => {
    // Rời khỏi hóa đơn thì dựng lại để cập nhật định dạng số và cảnh báo tồn kho.
    if (e.target.dataset?.f && !box.contains(e.relatedTarget)) renderInvoiceBox();
  };
}

function refreshTotals() {
  const o = draftOrder();
  const box = $('#invoice-box', root);
  $('[data-total]', box).textContent = new Intl.NumberFormat('vi-VN').format(o.total) + ' đ';
  $('[data-words]', box).textContent = numberToWords(o.total);
  $('[data-qty]', box).textContent = fmtNum(o.items.reduce((s, it) => s + (Number(it.qty) || 0), 0));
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
  const qrSec = $('#qr-section', root);
  qrSec.classList.toggle('hidden', draft.method !== 'transfer');
  $('#qr-pick', root).innerHTML = store.qr.length
    ? store.qr.map((q) => `<button type="button" class="qr-opt${q.id === draft.qr_id ? ' active' : ''}" data-q="${q.id}">
        <img src="${esc(q.image)}" alt=""><div>${esc(q.label)}</div></button>`).join('')
    : '<div class="small muted">Chưa có mã QR nào. <a href="#/settings">Thêm mã QR trong Cài đặt</a>.</div>';
  $('#cust-hint', root).textContent = draft.method === 'debt' ? 'Bắt buộc nhập tên khách cho đơn công nợ' : '';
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
  const zero = draft.items.filter((it) => !(Number(it.price) > 0));
  if (zero.length && !(await confirmBox(`Có ${zero.length} sản phẩm giá 0 ₫ (${zero.map((z) => z.name).join(', ')}). Vẫn lưu?`))) return;
  if (draft.method === 'transfer' && !draft.qr_id && store.qr.length) draft.qr_id = defaultQrId();

  saving = true;
  try {
    const order = await api.post('/api/orders', {
      items: draft.items.map(({ product_id, name, unit, qty, price }) => ({ product_id, name, unit, qty, price })),
      method: draft.method, status: draft.status, qr_id: draft.method === 'transfer' ? draft.qr_id : null,
      customer_name: draft.customer_name, customer_phone: draft.customer_phone, customer_address: draft.customer_address, note: draft.note,
    });
    draft = emptyDraft();
    saveDraft();
    await store.reloadProducts().catch(() => {});
    render(root);
    toast(`Đã lưu đơn ${order.code}`);
    if (print) await printOrder(order);
    showDone(order);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    saving = false;
  }
}

function showDone(order) {
  const body = document.createElement('div');
  body.innerHTML = `<div class="row" style="margin-bottom:12px"><span class="badge badge-ok">Đã lưu</span>
      <span class="bold mono">${esc(order.code)}</span><span class="spacer"></span><span class="bold">${fmtMoney(order.total)}</span></div>
    <div class="paper-preview">${renderInvoice(order)}</div>`;
  modal({
    title: 'Hoàn tất đơn hàng',
    body,
    actions: [
      { label: 'In hóa đơn', onClick: async () => { await printOrder(order); return false; } },
      { label: 'Đơn mới', cls: 'btn-primary', onClick: () => { setTimeout(() => $('#pos-search', root)?.focus(), 50); } },
    ],
  });
}
