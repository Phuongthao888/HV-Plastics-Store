// Khổ giấy cuộn và mẫu bill: tính từ cài đặt cửa hàng, dùng chung cho xem trước, in qua trình duyệt và in ESC/POS.

export const PAPERS = {
  '80mm': { label: 'Cuộn 80mm', paper: 80, print: 72 },
  '58mm': { label: 'Cuộn 58mm', paper: 58, print: 48 },
  custom: { label: 'Tùy chỉnh' },
};

export const FONT_SIZES = { S: { label: 'Nhỏ', scale: 0.9 }, M: { label: 'Vừa', scale: 1 }, L: { label: 'Lớn', scale: 1.15 } };

// Các mục có thể ẩn/hiện trên bill (giá trị '1' = hiện, '0' = ẩn).
export const SHOW_FLAGS = [
  ['inv_show_address', 'Địa chỉ cửa hàng'],
  ['inv_show_phone', 'Số điện thoại cửa hàng'],
  ['inv_show_customer', 'Thông tin khách hàng'],
  ['inv_show_unit', 'Đơn vị tính'],
  ['inv_show_qty', 'Tổng số lượng'],
  ['inv_show_words', 'Số tiền bằng chữ'],
  ['inv_show_status', 'Trạng thái thanh toán'],
  ['inv_show_qr', 'Mã QR chuyển khoản'],
];

export const shows = (s, key) => String(s?.[key] ?? '1') !== '0';

const clamp = (v, lo, hi, def) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(hi, Math.max(lo, n)) : def;
};

/**
 * Thông số khổ giấy theo cài đặt:
 * paper: bề rộng cuộn (mm), print: bề rộng vùng in (mm), dots: số điểm đầu in (203 dpi, chia hết cho 8),
 * cols: số ký tự mỗi dòng ở chế độ chữ, small: khổ hẹp (chữ nhỏ hơn), scale: cỡ chữ.
 */
export function paperSpec(s = {}) {
  const key = PAPERS[s.paper] ? s.paper : '80mm';
  let paper; let print;
  if (key === 'custom') {
    paper = clamp(s.paper_width, 40, 120, 80);
    print = clamp(s.print_width, 30, paper, Math.min(paper, 72));
  } else ({ paper, print } = PAPERS[key]);
  const dots = Math.max(240, Math.floor((print * 8) / 8) * 8);
  const cols = key === '80mm' ? 48 : key === '58mm' ? 32 : Math.floor(dots / 12);
  const scale = (FONT_SIZES[s.inv_font] || FONT_SIZES.M).scale;
  return { key, paper, print, dots, cols, small: print < 60, scale, label: `${paper}mm` };
}

/** Lớp CSS của bill theo khổ (khổ hẹp dùng chữ nhỏ hơn). */
export const paperClass = (s) => (paperSpec(s).small ? 'paper-58mm' : 'paper-80mm');

/** Bề rộng và cỡ chữ của bill trên màn hình (bản in qua trình duyệt đặt lại bề rộng bằng vùng in). */
export function paperStyle(s) {
  const p = paperSpec(s);
  return `width:${p.print + 4}mm;font-size:${((p.small ? 11 : 12) * p.scale).toFixed(1)}px`;
}

/** Giá niêm yết cao hơn giá bán (được giảm giá) → trả về giá niêm yết để gạch ngang; không thì null. */
export function oldPrice(it) {
  if (it.list_price === null || it.list_price === undefined || it.list_price === '') return null;
  const lp = Number(it.list_price);
  return Number.isFinite(lp) && lp > (Number(it.price) || 0) ? lp : null;
}

/** Tổng tiền được giảm của cả đơn: cộng (giá niêm yết − giá bán) × số lượng các món bán thấp hơn niêm yết. */
export function totalDiscount(items = []) {
  return items.reduce((s, it) => {
    const old = oldPrice(it);
    return old === null ? s : s + Math.round((old - (Number(it.price) || 0)) * (Number(it.qty) || 0));
  }, 0);
}

/**
 * Các con số cuối hóa đơn. subtotal: tiền hàng (theo giá bán), itemDisc: giảm giá từng món,
 * billDisc: chiết khấu tổng bill = rate × tổng số lượng. Tổng cộng = subtotal − billDisc.
 * Giảm giá từng món chỉ hiện trên dòng của món (giá gạch ngang), không có dòng tổng riêng:
 * "Tổng tiền hàng" (đã trừ giảm giá món) − chiết khấu tổng bill = Tổng cộng.
 */
export function billTotals(order) {
  const items = order.items || [];
  const subtotal = items.reduce((s, it) => s + Math.round((Number(it.qty) || 0) * (Number(it.price) || 0)), 0);
  const qty = items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
  const itemDisc = totalDiscount(items);
  const rate = Number(order.discount_rate) || 0;
  const billDisc = order.discount !== undefined && order.discount !== null ? Number(order.discount) || 0 : Math.round(rate * qty);
  const total = order.total ?? subtotal - billDisc;
  return { subtotal, qty, itemDisc, rate, billDisc, total, startLabel: 'Tổng tiền hàng', start: subtotal };
}

/** Số điện thoại cửa hàng tách thành từng dòng: "SĐT (tên) - SĐT (tên)", hoặc cách nhau bằng dấu phẩy, chấm phẩy, xuống dòng. */
export function phoneLines(str) {
  return String(str ?? '').split(/\s+[-–|]\s+|[,;\n]+/).map((x) => x.trim()).filter(Boolean);
}
