import { $, $$, esc, toast } from './utils.js';
import { store } from './store.js';
import { api } from './api.js';
import * as dashboard from './views/dashboard.js';
import * as order from './views/order.js';
import * as payments from './views/payments.js';
import * as products from './views/products.js';
import * as customers from './views/customers.js';
import * as settings from './views/settings.js';

const VIEWS = { dashboard, order, payments, customers, products, settings };
const view = $('#view');
let current = null;

function route() {
  const name = location.hash.replace(/^#\/?/, '').split('?')[0] || 'order';
  const mod = VIEWS[name] || VIEWS.order;
  current = mod;
  $$('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === name));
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
  $('#theme-btn').onclick = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('theme', root.dataset.theme); } catch { /* bỏ qua */ }
  };
}

function initLogout() {
  if (!store.authEnabled) return;
  const btn = $('#logout-btn');
  btn.classList.remove('hidden');
  btn.title = `Đăng xuất (${store.user})`;
  btn.onclick = async () => {
    try { await api.post('/api/logout'); } finally { location.href = '/login'; }
  };
}

document.addEventListener('keydown', (e) => current?.onKey?.(e));
window.addEventListener('unhandledrejection', (e) => { toast(e.reason?.message || 'Có lỗi xảy ra', 'error'); });

(async function start() {
  initTheme();
  try {
    await store.load();
  } catch (e) {
    view.innerHTML = `<div class="empty"><b>Không kết nối được máy chủ.</b><br>${esc(e.message)}<br><br>
      Hãy chạy <span class="mono">npm start</span> trong thư mục dự án rồi mở <span class="mono">http://localhost:3000</span>.</div>`;
    return;
  }
  $('#brand-name').textContent = store.settings.store_name || 'HV PLASTICS';
  initLogout();
  window.addEventListener('hashchange', route);
  route();
})();
