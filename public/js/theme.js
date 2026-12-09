// Giao diện: bộ màu (accent) × chế độ sáng/tối. Lưu trên từng trình duyệt (mỗi máy chọn riêng).
// Màu cụ thể nằm trong app.css theo thuộc tính data-accent / data-theme trên <html>.

export const ACCENTS = {
  graphite: { label: 'Than chì', desc: 'Đen trắng tối giản (mặc định)', swatch: ['#18181b', '#f5f5f4', '#ffffff'] },
  ocean: { label: 'Biển xanh', desc: 'Xanh dương dịu mắt', swatch: ['#1d4ed8', '#f1f5fb', '#ffffff'] },
  forest: { label: 'Lá non', desc: 'Xanh lá tươi mát', swatch: ['#15803d', '#f2f7f3', '#ffffff'] },
  amber: { label: 'Hổ phách', desc: 'Cam ấm áp', swatch: ['#c2410c', '#faf6f0', '#ffffff'] },
  rose: { label: 'Hồng đào', desc: 'Hồng nhẹ nhàng', swatch: ['#be185d', '#fbf4f7', '#ffffff'] },
};

export const MODES = { light: 'Sáng', dark: 'Tối', system: 'Theo máy' };

const get = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* bỏ qua */ } };
const media = matchMedia('(prefers-color-scheme: dark)');

export const getAccent = () => (get('accent', 'graphite') in ACCENTS ? get('accent', 'graphite') : 'graphite');
export const getMode = () => (get('theme', 'system') in MODES ? get('theme', 'system') : 'system');

export function apply() {
  const root = document.documentElement;
  const mode = getMode();
  root.dataset.theme = mode === 'system' ? (media.matches ? 'dark' : 'light') : mode;
  root.dataset.accent = getAccent();
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue('--surface').trim() || '#111214';
}

export function setAccent(a) { set('accent', a); apply(); }
export function setMode(m) { set('theme', m); apply(); }

/** Nút Sáng/Tối ở thanh bên: đảo chế độ đang hiển thị. */
export function toggleMode() {
  setMode(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
}

media.addEventListener?.('change', () => { if (getMode() === 'system') apply(); });
