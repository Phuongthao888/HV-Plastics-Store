// Chốt ngày: tổng kết tiền mặt, chuyển khoản theo từng QR, thu nợ đơn cũ, đơn còn nợ; in phiếu tổng kết.
import { $, esc, fmtMoney, fmtDate, today, toast, modal, parseNum, moneyInput, METHODS } from './utils.js';
import { api } from './api.js';
import { store } from './store.js';
import { printSlip } from './printer.js';
import { paperClass, paperStyle } from './paper.js';

const money = (n) => new Intl.NumberFormat('vi-VN').format(Math.round(Number(n) || 0));

/** Phiếu tổng kết (dùng invoice.css) để xem và in. counted: tiền mặt đếm được (null nếu chưa nhập). */
function slipHtml(d, counted) {
  const s = store.settings;
  const c = d.collected;
  const row = (k, v, cls = '') => `<div class="inv-row ${cls}"><span>${k}</span><span>${v}</span></div>`;
  const diff = counted === null ? null : counted - c.cash;
  const now = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `<div class="invoice ${paperClass(s)} closing-slip" style="${paperStyle(s)}">
    <div class="inv-center">
      <div class="inv-store">${esc(s.store_name || '')}</div>
      <div class="inv-title">PHIẾU CHỐT NGÀY</div>
      <div>Ngày ${esc(fmtDate(d.date, false))} · in lúc ${p(now.getHours())}:${p(now.getMinutes())}</div>
    </div>
    <div class="inv-sep"></div>
    <div class="cl-head">BÁN HÀNG</div>
    ${row('Số đơn', d.sales.orders)}
    ${row('Doanh thu', money(d.sales.revenue) + ' đ', 'bold')}
    ${Object.entries(METHODS).map(([k, label]) => { const m = d.byMethod.find((x) => x.method === k); return m ? row(`· ${label} (${m.n})`, money(m.total)) : ''; }).join('')}
    <div class="inv-sep"></div>
    <div class="cl-head">TIỀN THU TRONG NGÀY</div>
    ${row(`Tiền mặt (${c.cash_n} lần)`, money(c.cash) + ' đ', 'bold')}
    ${row(`Chuyển khoản (${c.transfer_n} lần)`, money(c.transfer) + ' đ', 'bold')}
    ${c.byQr.map((q) => row(`· ${esc(q.label)} (${q.n})`, money(q.amount))).join('')}
    ${row('Tổng tiền thu', money(c.total) + ' đ', 'inv-due')}
    ${d.old_debt.n ? row(`Trong đó thu nợ đơn cũ (${d.old_debt.n})`, money(d.old_debt.amount)) : ''}
    ${counted !== null ? `<div class="inv-sep"></div>
      <div class="cl-head">ĐỐI CHIẾU TIỀN MẶT</div>
      ${row('Tiền mặt theo sổ', money(c.cash))}
      ${row('Tiền mặt đếm được', money(counted))}
      ${row(diff === 0 ? 'Khớp' : diff > 0 ? 'Thừa' : 'Thiếu', money(Math.abs(diff)) + ' đ', 'bold')}` : ''}
    <div class="inv-sep"></div>
    <div class="cl-head">ĐƠN TRONG NGÀY CÒN NỢ (${d.unpaid.length})</div>
    ${d.unpaid.length ? d.unpaid.map((o) => row(`${esc(o.code.slice(-3))} · ${esc(o.customer_name || 'Khách lẻ')}`, money(o.total - o.paid_amount))).join('')
      + row('Tổng còn nợ', money(d.sales.due) + ' đ', 'bold') : '<div>Không có</div>'}
    ${d.receipts.n ? `<div class="inv-sep"></div><div class="cl-head">NHẬP HÀNG</div>${row(`${d.receipts.n} phiếu nhập`, money(d.receipts.total) + ' đ')}` : ''}
    <div class="inv-sep"></div>
    <div class="closing-sign"><div>Người giao ca</div><div>Người nhận ca</div></div>
  </div>`;
}

/** Cùng nội dung với slipHtml, dạng dòng để in thẳng ra máy in nhiệt. */
function slipRows(d, counted) {
  const s = store.settings;
  const c = d.collected;
  const diff = counted === null ? null : counted - c.cash;
  const now = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const rows = [
    { t: 'title', a: String(s.store_name || '').toUpperCase(), big: true },
    { t: 'title', a: 'PHIẾU CHỐT NGÀY' },
    { t: 'center', a: `Ngày ${fmtDate(d.date, false)} · in lúc ${p(now.getHours())}:${p(now.getMinutes())}` },
    { t: 'sep' }, { t: 'head', a: 'BÁN HÀNG' },
    { t: 'lr', a: 'Số đơn', b: String(d.sales.orders) },
    { t: 'lr', a: 'Doanh thu', b: money(d.sales.revenue) + ' đ', bold: true },
  ];
  for (const [k, label] of Object.entries(METHODS)) {
    const m = d.byMethod.find((x) => x.method === k);
    if (m) rows.push({ t: 'lr', a: `· ${label} (${m.n})`, b: money(m.total) });
  }
  rows.push({ t: 'sep' }, { t: 'head', a: 'TIỀN THU TRONG NGÀY' },
    { t: 'lr', a: `Tiền mặt (${c.cash_n} lần)`, b: money(c.cash) + ' đ', bold: true },
    { t: 'lr', a: `Chuyển khoản (${c.transfer_n} lần)`, b: money(c.transfer) + ' đ', bold: true },
    ...c.byQr.map((q) => ({ t: 'lr', a: `· ${q.label} (${q.n})`, b: money(q.amount) })),
    { t: 'lr', a: 'Tổng tiền thu', b: money(c.total) + ' đ', bold: true, big: true });
  if (d.old_debt.n) rows.push({ t: 'lr', a: `Trong đó thu nợ đơn cũ (${d.old_debt.n})`, b: money(d.old_debt.amount) });
  if (counted !== null) {
    rows.push({ t: 'sep' }, { t: 'head', a: 'ĐỐI CHIẾU TIỀN MẶT' },
      { t: 'lr', a: 'Tiền mặt theo sổ', b: money(c.cash) },
      { t: 'lr', a: 'Tiền mặt đếm được', b: money(counted) },
      { t: 'lr', a: diff === 0 ? 'Khớp' : diff > 0 ? 'Thừa' : 'Thiếu', b: money(Math.abs(diff)) + ' đ', bold: true });
  }
  rows.push({ t: 'sep' }, { t: 'head', a: `ĐƠN TRONG NGÀY CÒN NỢ (${d.unpaid.length})` });
  if (d.unpaid.length) {
    for (const o of d.unpaid) rows.push({ t: 'lr', a: `${o.code.slice(-3)} · ${o.customer_name || 'Khách lẻ'}`, b: money(o.total - o.paid_amount) });
    rows.push({ t: 'lr', a: 'Tổng còn nợ', b: money(d.sales.due) + ' đ', bold: true });
  } else rows.push({ t: 'text', a: 'Không có' });
  if (d.receipts.n) rows.push({ t: 'sep' }, { t: 'head', a: 'NHẬP HÀNG' }, { t: 'lr', a: `${d.receipts.n} phiếu nhập`, b: money(d.receipts.total) + ' đ' });
  rows.push({ t: 'sep' }, { t: 'sign', a: ['Người giao ca', 'Người nhận ca'] });
  return rows;
}

export async function openClosing(date = today()) {
  let d;
  let counted = null;
  const body = document.createElement('div');
  const load = async () => {
    try { d = await api.get('/api/closing?date=' + date); } catch (e) { toast(e.message, 'error'); return; }
    draw();
  };
  const draw = () => {
    const c = d.collected;
    const diff = counted === null ? null : counted - c.cash;
    body.innerHTML = `<div class="grid closing">
      <div class="stack">
        <div class="row"><label class="row small muted" style="gap:6px">Ngày <input type="date" class="input input-sm" data-date value="${d.date}" max="${today()}" style="width:150px"></label></div>
        <div class="pay-sum">
          <div ><span class="small muted">Doanh thu · ${d.sales.orders} đơn</span><b>${fmtMoney(d.sales.revenue)}</b></div>
          <div ><span class="small muted">Tổng tiền thu</span><b>${fmtMoney(c.total)}</b></div>
          <div ><span class="small muted">Tiền mặt · ${c.cash_n} lần</span><b>${fmtMoney(c.cash)}</b></div>
          <div ><span class="small muted">Chuyển khoản · ${c.transfer_n} lần</span><b>${fmtMoney(c.transfer)}</b></div>
        </div>
        ${c.byQr.length ? `<div><div class="small bold" style="margin-bottom:4px">Chuyển khoản theo tài khoản nhận</div>
          <table class="cf-items"><tbody>${c.byQr.map((q) => `<tr><td>${esc(q.label)}</td><td class="num muted">${q.n} lần</td><td class="num bold">${fmtMoney(q.amount)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ${d.old_debt.n ? `<div class="small"><span class="muted">Trong tiền thu có</span> <b>${fmtMoney(d.old_debt.amount)}</b> <span class="muted">thu nợ của ${d.old_debt.n} đơn ngày trước.</span></div>` : ''}
        <div class="closing-count">
          <label class="field"><span>Tiền mặt đếm được trong két</span><input class="input" data-counted value="${counted === null ? '' : esc(new Intl.NumberFormat('vi-VN').format(counted))}" placeholder="Nhập để đối chiếu"></label>
          <div class="closing-diff">${diff === null ? '<span class="muted small">Theo sổ: ' + fmtMoney(c.cash) + '</span>'
            : diff === 0 ? '<span class="badge badge-ok">Khớp</span>' : `<span class="badge ${diff > 0 ? 'badge-info' : 'badge-bad'}">${diff > 0 ? 'Thừa' : 'Thiếu'} ${fmtMoney(Math.abs(diff))}</span>`}</div>
        </div>
        <div><div class="small bold" style="margin-bottom:4px">Đơn trong ngày còn nợ (${d.unpaid.length})</div>
          ${d.unpaid.length ? `<table class="cf-items"><tbody>${d.unpaid.map((o) => `<tr><td class="mono">${esc(o.code)}</td><td>${esc(o.customer_name || 'Khách lẻ')}</td>
            <td class="num text-warn">${fmtMoney(o.total - o.paid_amount)}</td></tr>`).join('')}</tbody></table>` : '<div class="small muted">Không có đơn nào còn nợ.</div>'}</div>
        ${d.receipts.n ? `<div class="small"><span class="muted">Nhập hàng:</span> ${d.receipts.n} phiếu · ${fmtMoney(d.receipts.total)}</div>` : ''}
      </div>
      <div class="paper-preview">${slipHtml(d, counted)}</div>
    </div>`;
    const inp = $('[data-counted]', body);
    moneyInput(inp);
    inp.addEventListener('change', () => {
      const n = parseNum(inp.value);
      counted = inp.value.trim() === '' || Number.isNaN(n) ? null : n;
      draw();
    });
  };
  body.addEventListener('change', (e) => {
    if (e.target.matches('[data-date]') && e.target.value) { date = e.target.value; counted = null; load(); }
  });
  modal({
    title: 'Chốt ngày',
    body,
    wide: true,
    actions: [
      { label: 'Đóng' },
      {
        label: 'In phiếu chốt ngày', cls: 'btn-primary', onClick: async () => {
          await printSlip({ label: 'phiếu chốt ngày ' + fmtDate(d.date, false), rows: slipRows(d, counted), html: slipHtml(d, counted), title: 'Chốt ngày ' + fmtDate(d.date, false) });
          return false;
        },
      },
    ],
  });
  body.innerHTML = '<div class="muted">Đang tải…</div>';
  await load();
}
