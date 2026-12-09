// Dashboard doanh số theo ngày / tháng / năm.
import { $, $$, esc, fmtMoney, fmtMoneyShort, fmtNum, fmtDate, today, toast, METHODS, statusBadge, methodBadge } from '../utils.js';
import { api } from '../api.js';
import { openOrder } from './payments.js';

let root = null;
const state = { period: 'day', date: today() };

export function render(el) {
  root = el;
  el.innerHTML = `
    <div class="page-head">
      <div><h1 class="page-title">Tổng quan doanh số</h1><div class="page-sub" id="dash-range"></div></div>
      <div class="row">
        <div class="seg" id="dash-period"><button data-p="day">Ngày</button><button data-p="month">Tháng</button><button data-p="year">Năm</button></div>
        <button class="btn btn-icon" id="dash-prev" title="Kỳ trước">‹</button>
        <span id="dash-picker"></span>
        <button class="btn btn-icon" id="dash-next" title="Kỳ sau">›</button>
        <button class="btn btn-sm" id="dash-today">Hôm nay</button>
      </div>
    </div>
    <div class="grid grid-4" style="margin-bottom:16px" id="dash-kpi"></div>
    <div class="grid grid-main" style="margin-bottom:16px">
      <div class="card"><div class="card-title"><span id="chart-title">Doanh số</span>
        <span class="legend"><span><i style="background:var(--text)"></i>Doanh số</span><span><i style="background:var(--ok)"></i>Đã thu</span></span></div>
        <div id="dash-chart"></div></div>
      <div class="card"><div class="card-title">Theo phương thức thanh toán</div><div id="dash-methods"></div></div>
    </div>
    <div class="grid grid-2">
      <div class="card"><div class="card-title">Sản phẩm bán chạy</div><div id="dash-top"></div></div>
      <div class="card"><div class="card-title">Đơn hàng gần đây <a href="#/payments" class="small muted">Quản lý thanh toán →</a></div><div id="dash-recent"></div></div>
    </div>`;

  $('#dash-period', el).onclick = (e) => {
    const b = e.target.closest('[data-p]');
    if (b) { state.period = b.dataset.p; load(); }
  };
  $('#dash-prev', el).onclick = () => shift(-1);
  $('#dash-next', el).onclick = () => shift(1);
  $('#dash-today', el).onclick = () => { state.date = today(); load(); };
  load();
}

function shift(n) {
  const [y, m, d] = state.date.split('-').map(Number);
  const x = state.period === 'year' ? new Date(y + n, m - 1, 1) : state.period === 'month' ? new Date(y, m - 1 + n, 1) : new Date(y, m - 1, d + n);
  const p = (v) => String(v).padStart(2, '0');
  state.date = `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
  load();
}

function renderPicker() {
  const box = $('#dash-picker', root);
  const [y, m] = state.date.split('-');
  if (state.period === 'day') box.innerHTML = `<input type="date" class="input" value="${state.date}" style="width:150px">`;
  else if (state.period === 'month') box.innerHTML = `<input type="month" class="input" value="${y}-${m}" style="width:150px">`;
  else box.innerHTML = `<input type="number" class="input" value="${y}" min="2000" max="2100" style="width:100px">`;
  $('input', box).onchange = (e) => {
    const v = e.target.value;
    if (!v) return;
    state.date = state.period === 'day' ? v : state.period === 'month' ? `${v}-01` : `${v}-01-01`;
    load();
  };
}

async function load() {
  $$('#dash-period [data-p]', root).forEach((b) => b.classList.toggle('active', b.dataset.p === state.period));
  renderPicker();
  let d;
  try { d = await api.get(`/api/stats?period=${state.period}&date=${state.date}`); } catch (e) { return toast(e.message, 'error'); }
  if (!root?.isConnected) return;
  const label = state.period === 'day' ? `Ngày ${fmtDate(d.from, false)}` : state.period === 'month' ? `Tháng ${d.from.slice(5, 7)}/${d.from.slice(0, 4)}` : `Năm ${d.from.slice(0, 4)}`;
  $('#dash-range', root).textContent = label;
  const s = d.summary;
  $('#dash-kpi', root).innerHTML = [
    ['Doanh số', fmtMoney(s.revenue), `${s.orders} đơn hàng`],
    ['Đã thu', fmtMoney(s.paid), s.revenue ? `${Math.round((s.paid / s.revenue) * 100)}% doanh số` : '—'],
    ['Chưa thu trong kỳ', fmtMoney(s.unpaid), 'Đơn chưa thanh toán'],
    ['Tổng công nợ hiện tại', fmtMoney(d.debt.total), `${d.debt.n} đơn chưa thanh toán (mọi thời điểm)`],
  ].map(([l, v, f]) => `<div class="card"><div class="stat-label">${l}</div><div class="stat-value">${v}</div><div class="stat-foot">${f}</div></div>`).join('');

  $('#chart-title', root).textContent = state.period === 'day' ? 'Doanh số 14 ngày gần nhất' : state.period === 'month' ? 'Doanh số theo ngày trong tháng' : 'Doanh số theo tháng';
  $('#dash-chart', root).innerHTML = barChart(d.series, state.period);

  const get = (m, st) => d.byMethod.find((x) => x.method === m && x.status === st) || { n: 0, total: 0 };
  const maxM = Math.max(1, ...Object.keys(METHODS).map((m) => get(m, 'paid').total + get(m, 'unpaid').total));
  $('#dash-methods', root).innerHTML = Object.entries(METHODS).map(([m, l]) => {
    const p = get(m, 'paid'), u = get(m, 'unpaid');
    const tot = p.total + u.total;
    return `<div style="margin-bottom:14px">
      <div class="row"><b>${l}</b><span class="spacer"></span><b class="num">${fmtMoney(tot)}</b></div>
      <div style="display:flex;height:8px;border-radius:4px;overflow:hidden;background:var(--hover);margin:6px 0">
        <div style="width:${(p.total / maxM) * 100}%;background:var(--ok)"></div><div style="width:${(u.total / maxM) * 100}%;background:var(--warn)"></div></div>
      <div class="row small muted"><span>Đã TT: ${p.n} đơn · ${fmtMoney(p.total)}</span><span class="spacer"></span><span>Chưa TT: ${u.n} đơn · còn ${fmtMoney(u.due ?? u.total)}</span></div>
    </div>`;
  }).join('');

  $('#dash-top', root).innerHTML = d.top.length
    ? `<table class="table small"><thead><tr><th>Sản phẩm</th><th class="num">SL</th><th class="num">Doanh số</th></tr></thead><tbody>
      ${d.top.map((t) => `<tr><td>${esc(t.name)}</td><td class="num">${fmtNum(t.qty)}</td><td class="num">${fmtMoney(t.amount)}</td></tr>`).join('')}</tbody></table>`
    : '<div class="empty">Chưa có dữ liệu trong kỳ</div>';

  $('#dash-recent', root).innerHTML = d.recent.length
    ? `<table class="table small"><tbody>${d.recent.map((o) => `<tr data-id="${o.id}" style="cursor:pointer">
        <td><div class="mono bold">${esc(o.code)}</div><div class="muted">${fmtDate(o.created_at)}${o.customer_name ? ' · ' + esc(o.customer_name) : ''}</div></td>
        <td>${methodBadge(o.method)}<br>${statusBadge(o.status, o)}</td><td class="num bold">${fmtMoney(o.total)}</td></tr>`).join('')}</tbody></table>`
    : '<div class="empty">Chưa có đơn hàng trong kỳ</div>';
  $('#dash-recent', root).onclick = (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) openOrder(Number(tr.dataset.id), load); };
}

function barChart(series, period) {
  const W = 720, H = 260, padL = 48, padB = 26, padT = 10;
  const max = Math.max(1, ...series.map((s) => s.revenue));
  const step = niceStep(max / 4);
  const top = Math.ceil(max / step) * step;
  const n = series.length;
  const bw = (W - padL) / n;
  const y = (v) => padT + (H - padT - padB) * (1 - v / top);
  const label = (k) => period === 'year' ? 'T' + Number(k.slice(5, 7)) : String(Number(k.slice(8, 10)));
  const every = n > 20 ? 3 : n > 14 ? 2 : 1;
  let grid = '';
  for (let v = 0; v <= top; v += step) grid += `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end">${fmtMoneyShort(v)}</text>`;
  const bars = series.map((s, i) => {
    const x = padL + i * bw + bw * 0.15;
    const w = bw * 0.7;
    const tip = `${period === 'year' ? 'Tháng ' + s.key.slice(5, 7) + '/' + s.key.slice(0, 4) : fmtDate(s.key, false)}: ${fmtMoney(s.revenue)} · ${s.orders} đơn · đã thu ${fmtMoney(s.paid)}`;
    return `<g><title>${esc(tip)}</title>
      <rect class="bar" x="${x}" y="${y(s.revenue)}" width="${w}" height="${Math.max(0, H - padB - y(s.revenue))}" rx="2"/>
      <rect class="bar-paid" x="${x + w * 0.3}" y="${y(s.paid)}" width="${w * 0.4}" height="${Math.max(0, H - padB - y(s.paid))}" rx="1"/>
      ${i % every === 0 ? `<text x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${label(s.key)}</text>` : ''}</g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Biểu đồ doanh số">${grid}${bars}</svg>`;
}

function niceStep(raw) {
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  const f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
}
