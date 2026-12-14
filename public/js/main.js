import { $, $$, esc, toast } from './utils.js';
import { store } from './store.js';
import { api } from './api.js';
import { apply as applyTheme, toggleMode } from './theme.js';
import { initMobile, onRoute } from './mobile.js';
import * as dashboard from './views/dashboard.js';
import * as order from './views/order.js';
import * as payments from './views/payments.js';
import * as invoices from './views/invoices.js';
import * as products from './views/products.js';
import * as customers from './views/customers.js';
import * as debts from './views/debts.js';
import * as receipts from './views/receipts.js';
import * as reports from './views/reports.js';
import * as settings from './views/settings.js';

const VIEWS = { dashboard, reports, order, payments, invoices, debts, customers, products, receipts, settings };
// Màn hình tài khoản nhân viên được mở.
const STAFF_VIEWS = new Set(['order', 'payments', 'invoices', 'debts', 'customers', 'products']);
const view = $('#view');
let current = null;

function route() {
  let name = location.hash.replace(/^#\/?/, '').split('?')[0] || 'order';
  if (!VIEWS[name] || (!store.isOwner && !STAFF_VIEWS.has(name))) name = 'order';
  if (name === 'receipts' && !store.trackStock) name = 'order';
  document.body.classList.toggle('no-stock', !store.trackStock);
  const mod = VIEWS[name];
  current = mod;
  $$('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === name));
  onRoute(name);
  // Đóng hộp thoại đang mở khi chuyển màn hình.
  $$('.modal-backdrop').forEach((m) => m.remove());
  try {
    mod.render(view);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="empty">Có lỗi khi hiển thị: ${esc(e.message)}</div>`;
  }
  window.scrollTo(0, 0);
}

function initTheme() {
  applyTheme();
  $('#theme-btn').onclick = toggleMode;
}

function initLogout() {
  if (!store.authEnabled) return;
  const btn = $('#logout-btn');
  btn.classList.remove('hidden');
  const u = store.user || {};
  btn.title = `Đăng xuất (${u.username || ''})`;
  $('#logout-label').textContent = `Đăng xuất · ${u.name || u.username || ''}`;
  if (!store.isOwner) $('#brand-sub').textContent = 'Nhân viên bán hàng';
  btn.onclick = async () => {
    try { await api.post('/api/logout'); } finally { location.href = '/login'; }
  };
}

document.addEventListener('keydown', (e) => current?.onKey?.(e));
window.addEventListener('unhandledrejection', (e) => { toast(e.reason?.message || 'Có lỗi xảy ra', 'error'); });

(async function start() {
  initTheme();
  initMobile();
  try {
    await store.load();
  } catch (e) {
    view.innerHTML = `<div class="empty"><b>Không kết nối được máy chủ.</b><br>${esc(e.message)}<br><br>
      Hãy chạy <span class="mono">npm start</span> trong thư mục dự án rồi mở <span class="mono">http://localhost:3000</span>.</div>`;
    return;
  }
  $('#brand-name').textContent = store.settings.store_name || 'HV PLASTICS';
  document.body.classList.toggle('role-staff', !store.isOwner);
  initLogout();
  window.addEventListener('hashchange', route);
  route();
})();
