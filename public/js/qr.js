// Thẻ mã QR dùng chung cho màn Bán hàng (chọn mã) và Cài đặt (quản lý mã).
import { esc } from './utils.js';

export function qrTitle(q) {
  return [q.label, q.bank, q.account_no, q.account_name].filter(Boolean).join(' · ');
}

/** Phần thân thẻ: ảnh QR nhỏ + tên, ngân hàng, số tài khoản, chủ tài khoản. */
export function qrCardBody(q) {
  return `<span class="qr-thumb">${q.image ? `<img src="${esc(q.image)}" alt="QR ${esc(q.label)}">` : ''}</span>
    <span class="qr-info">
      <span class="qr-label">${esc(q.label)}${q.is_default ? ' <span class="badge">Mặc định</span>' : ''}</span>
      ${q.bank ? `<span>${esc(q.bank)}</span>` : ''}
      ${q.account_no ? `<span class="mono bold">${esc(q.account_no)}</span>` : ''}
      ${q.account_name ? `<span class="qr-owner">${esc(q.account_name)}</span>` : ''}
    </span>`;
}
