// Báo cáo theo khoảng ngày: doanh thu, tiền thu, sản phẩm bán chạy, khách mua nhiều, xuất Excel.
import { $, $$, esc, fmtMoney, fmtMoneyShort, fmtNum, fmtDate, today, toast, download, METHODS } from '../utils.js';
import { api } from '../api.js';
import { openClosing } from '../closing.js';

let root = null;
let data = null;
const state = { preset: 'month', from: '', to: '', showTable: false, allProducts: false, allCustomers: false };

const p2 = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const PRESETS = {
  today: { label: 'Hôm nay', range: (t) => [t, t] },
  d7: { label: '7 ngày', range: (t, d) => [ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 6)), t] },
  d30: { label: '30 ngày', range: (t, d) => [ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 29)), t] },
  month: { label: 'Tháng này', range: (t, d) => [ymd(new Date(d.getFullYear(), d.getMonth(), 1)), t] },
  last: { label: 'Tháng trước', range: (t, d) => [ymd(new Date(d.getFullYear(), d.getMonth() - 1, 1)), ymd(new Date(d.getFullYear(), d.getMonth(), 0))] },
  year: { label: 'Năm nay', range: (t, d) => [`${d.getFullYear()}-01-01`, t] },
};

function applyPreset(k) {
  const t = today();
  [state.from, state.to] = PRESETS[k].range(t, new Date(t + 'T00:00:00'));
  state.preset = k;
}

export function render(el) {
  root = el;
  if (!state.from) applyPreset(state.preset);
  el.innerHTML = `
    <div class="page-head">
      <div><h1 class="page-title">Báo cáo</h1><div class="page-sub" id="rp-sub"></div></div>
      <div class="row"><button class="btn" id="rp-closing"><svg viewBox="0 0 24 24"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z"/></svg>Chốt ngày</button>
      <button class="btn" id="rp-export"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>Xuất Excel</button></div>
    </div>
    <div class="card" style="margin-bottom:12px"><div class="row" style="flex-wrap:wrap">
      <div class="seg" id="rp-presets">${Object.entries(PRESETS).map(([k, v]) => `<button data-p="${k}">${v.label}</button>`).join('')}</div>
      <span class="spacer"></span>
      <label class="row small muted" style="gap:4px">Từ <input class="input input-sm" type="date" id="rp-from" style="width:140px"></label>
      <label class="row small muted" style="gap:4px">đến <input class="input input-sm" type="date" id="rp-to" style="width:140px"></label>
    </div></div>
    <div class="grid grid-4" style="margin-bottom:12px" id="rp-kpi"></div>
    <div class="card" style="margin-bottom:12px">
      <div class="card-title"><span id="rp-chart-title">Doanh thu theo ngày</span>
        <button class="btn btn-sm btn-ghost" id="rp-toggle" type="button"></button></div>
      <div class="rp-chart" id="rp-chart"></div>
      <div id="rp-table" class="hidden"></div>
    </div>
    <div class="grid grid-2" style="margin-bottom:12px">
      <div class="card"><div class="card-title">Sản phẩm bán chạy <span class="small muted" id="rp-p-n"></span></div><div id="rp-products"></div></div>
      <div class="card"><div class="card-title">Khách mua nhiều <span class="small muted" id="rp-c-n"></span></div><div id="rp-customers"></div></div>
    </div>
    <div class="card"><div class="card-title">Theo phương thức thanh toán</div><div id="rp-methods" data-cardify></div></div>`;
  $('#rp-presets', el).onclick = (e) => { const b = e.target.closest('[data-p]'); if (b) { applyPreset(b.dataset.p); load(); } };
  $('#rp-from', el).onchange = (e) => { if (e.target.value) { state.from = e.target.value; state.preset = ''; load(); } };
  $('#rp-to', el).onchange = (e) => { if (e.target.value) { state.to = e.target.value; state.preset = ''; load(); } };
  $('#rp-toggle', el).onclick = () => { state.showTable = !state.showTable; renderChart(); };
  $('#rp-export', el).onclick = exportExcel;
  $('#rp-closing', el).onclick = () => openClosing(state.to && state.to < today() ? state.to : today());
  el.addEventListener('click', (e) => {
    const m = e.target.closest('[data-more]');
    if (!m) return;
    state[m.dataset.more] = !state[m.dataset.more];
    renderLists();
  });
  load();
}

async function load() {
  $$('#rp-presets [data-p]', root).forEach((b) => b.classList.toggle('active', b.dataset.p === state.preset));
  $('#rp-from', root).value = state.from;
  $('#rp-to', root).value = state.to;
  try { data = await api.get(`/api/reports?from=${state.from}&to=${state.to}`); } catch (e) { return toast(e.message, 'error'); }
  if (!root?.isConnected) return;
  state.from = data.from; state.to = data.to;
  $('#rp-sub', root).textContent = data.from === data.to ? `Ngày ${fmtDate(data.from, false)}` : `Từ ${fmtDate(data.from, false)} đến ${fmtDate(data.to, false)} · ${data.daily.length} ngày`;
  const s = data.summary;
  $('#rp-kpi', root).innerHTML = `
    <div class="card"><div class="small muted">Doanh thu</div><div class="stat-value">${fmtMoney(s.revenue)}</div><div class="small muted">${s.orders} đơn · ${fmtNum(s.items)} sản phẩm</div></div>
    <div class="card"><div class="small muted">Đã thu của các đơn trong kỳ</div><div class="stat-value">${fmtMoney(s.paid)}</div><div class="small ${s.due ? 'text-warn' : 'muted'}">Còn nợ ${fmtMoney(s.due)}</div></div>
    <div class="card"><div class="small muted">Tiền thực thu trong kỳ</div><div class="stat-value">${fmtMoney(s.collected)}</div><div class="small muted">kể cả thu nợ đơn cũ</div></div>
    <div class="card"><div class="small muted">Giá trị trung bình / đơn</div><div class="stat-value">${fmtMoney(s.orders ? s.revenue / s.orders : 0)}</div><div class="small muted">${s.customers} khách có tên</div></div>`;
  renderChart();
  renderLists();
}

/** Gộp theo tháng khi khoảng ngày dài, để cột không quá mảnh. */
function series() {
  if (data.daily.length <= 62) return { unit: 'ngày', points: data.daily.map((r) => ({ key: r.date, label: fmtDate(r.date, false).slice(0, 5), full: fmtDate(r.date, false), ...r })) };
  const m = new Map();
  for (const r of data.daily) {
    const k = r.date.slice(0, 7);
    const cur = m.get(k) || { key: k, label: `${k.slice(5)}/${k.slice(2, 4)}`, full: `Tháng ${k.slice(5)}/${k.slice(0, 4)}`, orders: 0, revenue: 0, paid: 0 };
    cur.orders += r.orders; cur.revenue += r.revenue; cur.paid += r.paid;
    m.set(k, cur);
  }
  return { unit: 'tháng', points: [...m.values()] };
}

function renderChart() {
  const { unit, points } = series();
  $('#rp-chart-title', root).textContent = `Doanh thu theo ${unit}`;
  $('#rp-toggle', root).textContent = state.showTable ? 'Xem biểu đồ' : 'Xem bảng số liệu';
  const box = $('#rp-chart', root);
  const table = $('#rp-table', root);
  box.classList.toggle('hidden', state.showTable);
  table.classList.toggle('hidden', !state.showTable);
  if (state.showTable) {
    table.innerHTML = `<div class="table-wrap" style="max-height:360px"><table class="table">
      <thead><tr><th>${unit === 'ngày' ? 'Ngày' : 'Tháng'}</th><th class="num">Số đơn</th><th class="num">Doanh thu</th><th class="num">Đã thu</th></tr></thead>
      <tbody>${points.map((p) => `<tr><td>${esc(p.full)}</td><td class="num">${p.orders}</td><td class="num">${fmtMoney(p.revenue)}</td><td class="num">${fmtMoney(p.paid)}</td></tr>`).join('')}</tbody></table></div>`;
    return;
  }
  if (!points.some((p) => p.revenue > 0)) { box.innerHTML = '<div class="empty">Không có doanh thu trong khoảng này.</div>'; return; }
  // Một chuỗi số liệu: cột mảnh, đầu bo 4px, trục nhạt; rê chuột xem số liệu từng cột.
  const W = 1000, H = 240, L = 56, B = 26, T = 10;
  const max = Math.max(...points.map((p) => p.revenue));
  const nice = niceMax(max);
  const step = (W - L) / points.length;
  const bw = Math.max(2, Math.min(28, step - 2));
  const y = (v) => T + (H - T - B) * (1 - v / nice);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => nice * f);
  const every = Math.ceil(points.length / 15);
  const bar = (x, top, w) => {
    const h = H - B - top;
    const r = Math.min(4, w / 2, h);
    return `M${x},${H - B} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${H - B} Z`;
  };
  box.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Biểu đồ doanh thu theo ${unit}">
    ${ticks.map((v) => `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="${v ? 'grid' : 'axis'}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${fmtMoneyShort(v)}</text>`).join('')}
    ${points.map((p, i) => {
      const x = L + i * step + (step - bw) / 2;
      return `<g data-i="${i}">
        <rect class="hit" x="${L + i * step}" y="${T}" width="${step}" height="${H - T - B}"/>
        ${p.revenue > 0 ? `<path class="bar-main" d="${bar(x, y(p.revenue), bw)}"/>` : ''}
        ${i % every === 0 ? `<text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle">${esc(p.label)}</text>` : ''}
      </g>`;
    }).join('')}
  </svg><div class="chart-tip hidden"></div>`;
  const tip = $('.chart-tip', box);
  const svg = $('svg', box);
  svg.onmousemove = (e) => {
    const g = e.target.closest('g[data-i]');
    $$('g.on', svg).forEach((x) => x.classList.remove('on'));
    if (!g) { tip.classList.add('hidden'); return; }
    g.classList.add('on');
    const p = points[Number(g.dataset.i)];
    tip.innerHTML = `<div class="bold">${esc(p.full)}</div><div>Doanh thu <b>${fmtMoney(p.revenue)}</b></div><div class="muted">Đã thu ${fmtMoney(p.paid)} · ${p.orders} đơn</div>`;
    tip.classList.remove('hidden');
    const rb = box.getBoundingClientRect();
    const x = e.clientX - rb.left;
    tip.style.left = `${Math.min(Math.max(x + 12, 0), rb.width - tip.offsetWidth - 4)}px`;
    tip.style.top = `${Math.max(0, e.clientY - rb.top - tip.offsetHeight - 10)}px`;
  };
  svg.onmouseleave = () => { tip.classList.add('hidden'); $$('g.on', svg).forEach((x) => x.classList.remove('on')); };
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v);
}

function renderLists() {
  if (!data) return;
  const prods = state.allProducts ? data.products : data.products.slice(0, 10);
  const total = data.summary.revenue || 1;
  $('#rp-p-n', root).textContent = data.products.length ? `${data.products.length} sản phẩm` : '';
  $('#rp-products', root).innerHTML = data.products.length ? `<table class="table table-compact">
    <thead><tr><th>#</th><th>Sản phẩm</th><th class="num">SL</th><th class="num">Doanh thu</th><th class="num">Tỷ trọng</th></tr></thead>
    <tbody>${prods.map((p, i) => `<tr><td class="muted">${i + 1}</td><td>${esc(p.name)}${p.unit ? ` <span class="muted small">(${esc(p.unit)})</span>` : ''}</td>
      <td class="num">${fmtNum(p.qty)}</td><td class="num bold">${fmtMoney(p.amount)}</td><td class="num muted">${fmtNum(Math.round((p.amount / total) * 1000) / 10)}%</td></tr>`).join('')}</tbody></table>
    ${data.products.length > 10 ? `<button class="btn btn-sm btn-ghost" data-more="allProducts" style="margin-top:6px">${state.allProducts ? 'Thu gọn' : `Xem tất cả ${data.products.length}`}</button>` : ''}`
    : '<div class="empty">Chưa bán sản phẩm nào.</div>';
  const custs = state.allCustomers ? data.customers : data.customers.slice(0, 10);
  $('#rp-c-n', root).textContent = data.customers.length ? `${data.customers.length} khách` : '';
  $('#rp-customers', root).innerHTML = data.customers.length ? `<table class="table table-compact">
    <thead><tr><th>#</th><th>Khách hàng</th><th class="num">Số đơn</th><th class="num">Doanh thu</th><th class="num">Còn nợ</th></tr></thead>
    <tbody>${custs.map((c, i) => `<tr><td class="muted">${i + 1}</td><td>${esc(c.name)}${c.phone ? `<div class="small muted">${esc(c.phone)}</div>` : ''}</td>
      <td class="num">${c.orders}</td><td class="num bold">${fmtMoney(c.revenue)}</td><td class="num">${c.due > 0 ? `<span class="text-warn">${fmtMoney(c.due)}</span>` : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table>
    ${data.customers.length > 10 ? `<button class="btn btn-sm btn-ghost" data-more="allCustomers" style="margin-top:6px">${state.allCustomers ? 'Thu gọn' : `Xem tất cả ${data.customers.length}`}</button>` : ''}`
    : '<div class="empty">Chưa có đơn hàng.</div>';
  $('#rp-methods', root).innerHTML = `<table class="table table-compact">
    <thead><tr><th>Phương thức</th><th class="num">Số đơn</th><th class="num">Doanh thu</th><th class="num">Đã thu</th><th class="num">Còn nợ</th></tr></thead>
    <tbody>${Object.entries(METHODS).map(([k, label]) => {
      const m = data.methods.find((x) => x.method === k) || { n: 0, total: 0, paid: 0 };
      return `<tr><td>${label}</td><td class="num">${m.n}</td><td class="num">${fmtMoney(m.total)}</td><td class="num">${fmtMoney(m.paid)}</td><td class="num">${fmtMoney(m.total - m.paid)}</td></tr>`;
    }).join('')}</tbody></table>`;
}

function exportExcel() {
  if (!window.XLSX) return toast('Thư viện Excel chưa tải xong', 'error');
  if (!data) return;
  const s = data.summary;
  const wb = XLSX.utils.book_new();
  const add = (name, aoa) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);
  add('Tong quan', [
    ['Báo cáo', `${fmtDate(data.from, false)} - ${fmtDate(data.to, false)}`],
    ['Số đơn', s.orders], ['Số lượng sản phẩm', s.items], ['Doanh thu', s.revenue], ['Đã thu của đơn trong kỳ', s.paid], ['Còn nợ', s.due],
    ['Tiền thực thu trong kỳ (kể cả thu nợ cũ)', s.collected], ['Giá trị TB/đơn', s.orders ? Math.round(s.revenue / s.orders) : 0],
    [], ['Phương thức', 'Số đơn', 'Doanh thu', 'Đã thu'],
    ...Object.entries(METHODS).map(([k, label]) => { const m = data.methods.find((x) => x.method === k) || { n: 0, total: 0, paid: 0 }; return [label, m.n, m.total, m.paid]; }),
  ]);
  add('Theo ngay', [['Ngày', 'Số đơn', 'Doanh thu', 'Đã thu'], ...data.daily.map((r) => [r.date, r.orders, r.revenue, r.paid])]);
  add('San pham', [['Sản phẩm', 'ĐVT', 'Số lượng', 'Doanh thu', 'Số đơn'], ...data.products.map((p) => [p.name, p.unit || '', p.qty, p.amount, p.orders])]);
  add('Khach hang', [['Khách hàng', 'SĐT', 'Số đơn', 'Doanh thu', 'Còn nợ'], ...data.customers.map((c) => [c.name, c.phone || '', c.orders, c.revenue, c.due])]);
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  download(`bao-cao-${data.from}-den-${data.to}.xlsx`, new Blob([out]));
}
