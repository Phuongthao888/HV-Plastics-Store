// Tiện ích cho điện thoại / máy tính bảng:
// - Menu trượt mở từ nút ☰ góc trên bên trái (điện thoại không có thanh dưới: vùng đáy màn hình iPhone dùng để vuốt chuyển ứng dụng).
// - Chạm vào chỗ trống thì ẩn bàn phím.
// - Bảng dữ liệu hiện thành thẻ trên màn hẹp: gắn nhãn cột cho từng ô.
import { $, $$ } from './utils.js';

// ---------- menu trượt ----------
function setDrawer(open) {
  document.body.classList.toggle('drawer-open', open);
  $('#menu-btn')?.setAttribute('aria-expanded', String(open));
}

// ---------- nút quay lại ----------
// App iPhone không có nút Back của trình duyệt: đếm số màn đã mở trong lịch sử (lưu ở history.state)
// để hiện nút ‹ khi còn màn trước đó.
let depth = -1;
function trackDepth() {
  const st = history.state;
  if (st && Number.isInteger(st.hvDepth)) depth = st.hvDepth;
  else {
    depth += 1;
    history.replaceState({ ...(st || {}), hvDepth: depth }, '');
  }
  for (const b of $$('#back-btn, #back-btn-side')) b.hidden = depth <= 0;
}

function initBack() {
  const goBack = () => {
    // Đang mở hộp thoại hoặc menu: đóng trước, chưa rời màn hình.
    const open = $$('.modal-backdrop');
    if (open.length) { open[open.length - 1].querySelector('[data-x]')?.click(); return; }
    if (document.body.classList.contains('drawer-open')) { setDrawer(false); return; }
    if (depth > 0) history.back();
  };
  for (const b of $$('#back-btn, #back-btn-side')) b.addEventListener('click', goBack);
}

/** Cập nhật tiêu đề thanh trên cùng theo màn hình đang mở, nút quay lại, và đóng menu. */
export function onRoute(name) {
  const a = $(`.nav a[data-route="${name}"]`);
  const title = $('#topbar-title');
  if (title) title.textContent = a?.textContent.trim() || '';
  trackDepth();
  setDrawer(false);
}

// ---------- chặn thu phóng bằng hai ngón ----------
// Safari trên iPhone bỏ qua user-scalable=no trong thẻ viewport nên chặn thêm cử chỉ phóng to.
function initNoZoom() {
  for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
}

function initDrawer() {
  $('#menu-btn')?.addEventListener('click', () => setDrawer(!document.body.classList.contains('drawer-open')));
  $('#drawer-backdrop')?.addEventListener('click', () => setDrawer(false));
  // Bấm một mục (kể cả mục đang mở), Sáng/Tối hay Đăng xuất thì đóng menu.
  $('#sidebar')?.addEventListener('click', (e) => { if (e.target.closest('.nav a, .theme-btn')) setDrawer(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('drawer-open')) setDrawer(false); });
  // Xoay ngang thành màn rộng: bỏ trạng thái mở.
  matchMedia('(min-width: 761px)').addEventListener('change', (m) => { if (m.matches) setDrawer(false); });
}

// ---------- chạm chỗ trống để ẩn bàn phím ----------
const TYPING = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]):not([type=range]):not([type=color]), textarea, [contenteditable=""], [contenteditable="true"]';
// Chạm vào những chỗ này thì giữ nguyên: ô nhập khác, nút, danh sách gợi ý đang mở…
const KEEP = 'a, button, input, textarea, select, label, summary, [contenteditable], [role=button], [role=option], [role=listbox], .results, .result, .ac, [data-keep-keyboard]';

function initKeyboardDismiss() {
  let start = null;
  document.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    start = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, target: e.target } : null;
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    const s = start;
    start = null;
    if (!s) return;
    const t = e.changedTouches[0];
    if (Math.hypot(t.clientX - s.x, t.clientY - s.y) > 10) return; // đang cuộn, không phải chạm
    const active = document.activeElement;
    if (!active || !active.matches?.(TYPING)) return;
    if (!(s.target instanceof Element) || s.target.closest(KEEP)) return;
    active.blur();
  }, { passive: true });
}

// ---------- bảng thành thẻ trên màn hẹp ----------
function headLabel(th) {
  // Chỉ lấy chữ trực tiếp của tiêu đề cột (bỏ nhãn phụ, mũi tên sắp xếp).
  const own = [...th.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/[▲▼]/g, '').trim();
  return own || (th.querySelector('input') ? '' : th.textContent.trim());
}

function labelTable(table) {
  const ths = $$('thead th', table);
  if (ths.length < 3) return;
  table.classList.add('cardify');
  const labels = ths.map(headLabel);
  for (const tr of $$('tbody tr', table)) {
    let i = 0;
    let first = true;
    for (const td of tr.children) {
      const label = td.hasAttribute('colspan') ? '' : labels[i] ?? '';
      td.dataset.label = label;
      td.classList.toggle('card-title', first && !!label);
      if (label) first = false;
      i += Number(td.getAttribute('colspan')) || 1;
    }
  }
}

function initTables(root) {
  const scan = () => $$('.table-wrap > table.table, [data-cardify] > table.table', root).forEach(labelTable);
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; scan(); });
  }).observe(root, { childList: true, subtree: true });
  scan();
}

export function initMobile() {
  initDrawer();
  initBack();
  initNoZoom();
  initKeyboardDismiss();
  // Cả màn hình chính lẫn hộp thoại (hộp thoại gắn thẳng vào body).
  initTables(document.body);
}
