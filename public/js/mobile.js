// Tiện ích cho màn cảm ứng: chạm vào chỗ trống thì ẩn bàn phím.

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

export function initMobile() {
  initKeyboardDismiss();
}
