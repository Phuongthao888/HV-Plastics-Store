// Dựng hóa đơn HTML — dùng chung cho xem trước khi tạo đơn, xem lại đơn và bản in.
import { esc, fmtDate, fmtNum, numberToWords, METHODS } from './utils.js';
import { store } from './store.js';
import { paperClass, paperStyle, shows, oldPrice, phoneLines, billTotals } from './paper.js';

const money = (n) => new Intl.NumberFormat('vi-VN').format(Math.round(Number(n) || 0));

/**
 * order: { code, created_at, customer_*, note, method, status, items:[{name, unit, qty, price, amount, stock?, list_price?}], total, qr }
 * editable: hiển thị ô nhập cho tên/SL/đơn giá (màn hình tạo đơn).
 * priceEditable(it): khi editable, cho phép sửa đơn giá của dòng này không (mặc định: có).
 */
export function renderInvoice(order, { editable = false, priceEditable = () => true, billEdit = false, settings = store.settings } = {}) {
  const items = order.items || [];
  const total = order.total ?? items.reduce((s, it) => s + Math.round((Number(it.qty) || 0) * (Number(it.price) || 0)), 0);
  const totalQty = items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
  const bt = billTotals(order);
  const show = (key) => shows(settings, key);
  const lines = settings.inv_layout === 'lines';
  // Cột ĐVT: luôn có khi soạn đơn; hóa đơn in thì theo cài đặt "Đơn vị tính".
  const unitCol = editable || show('inv_show_unit');
  // Bố cục bảng: mỗi sản phẩm là dòng tên (chạy hết bề ngang) + dòng số ĐVT | SL | Đơn giá | T.Tiền
  // có độ rộng cột cố định, nên tên dài không làm lệch cột.
  const ncol = lines && !editable ? 4 : unitCol ? 4 : 3;
  const widths = editable ? [16, 31, 27, 26] : unitCol ? [19, 14, 33, 34] : [20, 40, 40];
  const colgroup = lines && !editable ? '' : `<colgroup>${widths.map((w) => `<col style="width:${w}%">`).join('')}</colgroup>`;
  // Đơn giá: được giảm thì giá niêm yết gạch ngang ở trên, giá đã giảm ở dưới (cùng hàng SL, thành tiền).
  const priceHtml = (it) => {
    const old = oldPrice(it);
    return old !== null ? `<span class="inv-was"><s>${money(old)}</s></span>${money(it.price)}` : money(it.price);
  };

  const rows = items.length
    ? items.map((it, i) => {
      const amount = Math.round((Number(it.qty) || 0) * (Number(it.price) || 0));
      if (!editable && lines) {
        const old = oldPrice(it);
        return `<tr class="inv-name-row"><td colspan="4"><b>${esc(it.name)}</b></td></tr>
        <tr><td class="inv-indent" colspan="3">${fmtNum(it.qty)}${unitCol && it.unit ? ` ${esc(it.unit)}` : ''} × ${old !== null ? `<s>${money(old)}</s> ` : ''}${money(it.price)}</td><td class="r">${money(amount)}</td></tr>`;
      }
      if (!editable) {
        return `<tr class="inv-name-row"><td colspan="${ncol}">${esc(it.name)}</td></tr>
        <tr class="inv-num-row">
          ${unitCol ? `<td class="inv-unit">${esc(it.unit || '')}</td>` : ''}
          <td class="c">${fmtNum(it.qty)}</td>
          <td class="r">${priceHtml(it)}</td>
          <td class="r">${money(amount)}</td>
        </tr>`;
      }
      const warn = it.stock !== null && it.stock !== undefined && Number(it.qty) > it.stock
        ? `<div class="inv-warn">${it.stock > 0 ? `Tồn kho chỉ còn ${fmtNum(it.stock)}` : `Hết hàng (tồn ${fmtNum(it.stock)})`}</div>` : '';
      const custom = `<div data-disc>${discountNote(it)}</div>`;
      // Được giảm giá: ô đơn giá hiện giá niêm yết gạch ngang (thành tiền đã theo giá giảm); bấm vào để sửa lại giá.
      const old = oldPrice(it);
      const priceCell = priceEditable(it)
        ? `<input class="inv-input" data-f="price" value="${esc(money(it.price))}" inputmode="numeric" aria-label="Đơn giá">`
        : `<span class="inv-locked" title="Bật “Chỉnh sửa giá thủ công” để đổi giá">${money(it.price)}</span>`;
      const was = `<span class="inv-was" data-was>${old === null ? '' : `<s>${money(old)}</s>`}</span>`;
      // Tên: ô nhiều dòng tự giãn theo nội dung, tên dài xuống dòng thay vì bị cắt.
      return `<tr data-i="${i}" class="inv-name-row">
        <td colspan="4"><div class="inv-name-line"><textarea class="inv-input name" data-f="name" rows="1" aria-label="Tên sản phẩm">${esc(it.name)}</textarea>
          <button type="button" class="inv-del" data-del title="Bỏ sản phẩm này">×</button></div>${warn}${custom}</td>
      </tr>
      <tr data-i="${i}" class="inv-num-row">
        <td class="inv-unit">${esc(it.unit || '')}</td>
        <td class="c"><div class="stepper"><button type="button" data-qstep="-1" aria-label="Giảm số lượng" tabindex="-1">−</button><input class="inv-input" data-f="qty" value="${esc(fmtNum(it.qty))}" inputmode="decimal" aria-label="Số lượng"><button type="button" data-qstep="1" aria-label="Tăng số lượng" tabindex="-1">+</button></div></td>
        <td class="r">${was}${priceCell}</td>
        <td class="r" data-amount>${money(amount)}</td>
      </tr>`;
    }).join('')
    : `<tr><td colspan="${ncol}" class="inv-empty">Chưa có sản phẩm. Tìm và chọn sản phẩm ở bên trái.</td></tr>`;

  const phones = show('inv_show_phone') ? phoneLines(settings.store_phone) : [];
  const nameLen = [...String(settings.store_name || '')].length || 1;
  const qr = order.method === 'transfer' ? order.qr : null;
  const paid = Number(order.paid_amount) || 0;
  const partial = order.status === 'unpaid' && paid > 0;
  const due = Math.max(0, total - paid);
  const statusText = order.status === 'paid' ? 'ĐÃ THANH TOÁN' : partial ? 'ĐÃ TRẢ MỘT PHẦN' : 'CHƯA THANH TOÁN';
  const statusLine = order.method !== 'debt' && order.status && show('inv_show_status')
    ? `<div class="inv-row"><span>Trạng thái:</span><span class="inv-status">${statusText}</span></div>` : '';
  const paidLines = partial
    ? `<div class="inv-row"><span>Đã trả:</span><span>${money(paid)} đ</span></div>
      <div class="inv-row inv-due"><span>Còn lại:</span><span>${money(due)} đ</span></div>` : '';

  return `<div class="invoice ${paperClass(settings)}" style="${paperStyle(settings)}">
    <div class="inv-store-fit"><div class="inv-store" style="--n:${nameLen}">${esc(settings.store_name || '')}</div></div>
    ${settings.store_address && show('inv_show_address') ? `<div class="inv-contact">${esc(settings.store_address)}</div>` : ''}
    ${phones.length ? `<div class="inv-contact">${phones.map((p, i) => `<div>${i ? '' : 'ĐT: '}${esc(p)}</div>`).join('')}</div>` : ''}
    <div class="inv-store-fit"><div class="inv-title" style="--n:${nameLen}">${esc(settings.invoice_title || 'HÓA ĐƠN BÁN HÀNG')}</div></div>
    <div class="inv-meta" style="margin-top:6px"><span>Số: <b>${esc(order.code || '(chưa lưu)')}</b></span><span>${esc(fmtDate(order.created_at) || fmtDate(nowStr()))}</span></div>
    ${(editable || show('inv_show_customer')) && order.customer_name ? `<div>Khách hàng: <b>${esc(order.customer_name)}</b></div>` : ''}
    ${(editable || show('inv_show_customer')) && order.customer_phone ? `<div>SĐT: ${esc(order.customer_phone)}</div>` : ''}
    ${(editable || show('inv_show_customer')) && order.customer_address ? `<div>Địa chỉ: ${esc(order.customer_address)}</div>` : ''}
    <div class="inv-sep"></div>
    <table class="inv-table${lines && !editable ? '' : ' inv-grid'}">${colgroup}
      ${!editable && lines ? '' : `<thead><tr class="inv-head-name"><th colspan="${ncol}">Sản phẩm</th></tr>
        <tr>${unitCol ? '<th>ĐVT</th>' : ''}<th class="c">SL</th><th class="r">Đơn giá</th><th class="r">T.Tiền</th></tr></thead>`}
      <tbody>${rows}</tbody>
    </table>
    <div class="inv-sep"></div>
    <div class="inv-row"${editable || show('inv_show_qty') ? '' : ' hidden'}><span>Tổng số lượng:</span><span data-qty>${fmtNum(totalQty)}</span></div>
    <div class="inv-row" data-list-row${bt.itemDisc > 0 || bt.billDisc > 0 || billEdit ? '' : ' hidden'}><span data-list-label>${bt.startLabel}:</span><span data-list-total>${money(bt.start)} đ</span></div>
    <div class="inv-row inv-disc-total" data-disc-row${bt.itemDisc > 0 ? '' : ' hidden'}><span>Giảm giá món:</span><span data-disc-total>-${money(bt.itemDisc)} đ</span></div>
    ${billEdit
      ? `<div class="inv-row inv-disc-total inv-bill-edit" data-bill-row><span>Chiết khấu <input class="inv-input bill-rate" data-bill-rate inputmode="numeric" placeholder="0" value="${bt.rate ? money(bt.rate) : ''}" aria-label="Chiết khấu cho mỗi sản phẩm (đ)"> × <span data-bill-qty>${fmtNum(bt.qty)}</span> SP</span><span data-bill-total>-${money(bt.billDisc)} đ</span></div>`
      : `<div class="inv-row inv-disc-total" data-bill-row${bt.billDisc > 0 ? '' : ' hidden'}><span>Chiết khấu (${money(bt.rate)} × ${fmtNum(bt.qty)} SP):</span><span data-bill-total>-${money(bt.billDisc)} đ</span></div>`}
    <div class="inv-total"><span>TỔNG CỘNG</span><span data-total>${money(total)} đ</span></div>
    <div class="inv-words" data-words${editable || show('inv_show_words') ? '' : ' hidden'}>${esc(numberToWords(total))}</div>
    ${paidLines}
    <div class="inv-sep"></div>
    <div class="inv-row"><span>Thanh toán:</span><b>${esc(METHODS[order.method] || '')}</b></div>
    ${statusLine}
    ${qr && show('inv_show_qr') ? `<div class="inv-qr">
      <div><b>QUÉT MÃ ĐỂ CHUYỂN KHOẢN</b></div>
      ${qr.image ? `<img src="${esc(qr.image)}" alt="QR ${esc(qr.label)}">` : ''}
      ${qr.bank ? `<div>Ngân hàng: <b>${esc(qr.bank)}</b></div>` : ''}
      ${qr.account_no ? `<div>STK: <b>${esc(qr.account_no)}</b></div>` : ''}
      ${qr.account_name ? `<div>Chủ TK: ${esc(qr.account_name)}</div>` : ''}
      ${order.code ? `<div>Nội dung: <b>${esc(order.code)}</b></div>` : ''}
    </div>` : ''}
    ${order.note ? `<div style="margin-top:6px">Ghi chú: ${esc(order.note)}</div>` : ''}
    ${settings.invoice_footer ? `<div class="inv-footer">${esc(settings.invoice_footer)}</div>` : ''}
    ${order.method === 'debt' ? `<div class="inv-debt">CÔNG NỢ<small>Khách hàng thanh toán sau · ${order.status === 'paid' ? 'Đã tất toán' : partial ? `Còn nợ ${money(due)} đ` : 'Chưa thanh toán'}</small></div>` : ''}
  </div>`;
}

/** Dòng ghi chú dưới tên khi soạn đơn: giảm bao nhiêu so với giá niêm yết. */
export function wasHtml(it) {
  const old = oldPrice(it);
  return old === null ? '' : `<s>${money(old)}</s>`;
}

/** Cập nhật các dòng tổng tiền của hóa đơn đang soạn (không dựng lại, giữ con trỏ trong ô đang gõ). */
export function updateTotals(box, order, { billEdit = false } = {}) {
  const bt = billTotals(order);
  const fmt = (n) => money(n) + ' đ';
  const set = (sel, text) => { const el = box.querySelector(sel); if (el) el.textContent = text; };
  const show = (sel, on) => { const el = box.querySelector(sel); if (el) el.hidden = !on; };
  set('[data-qty]', fmtNum(bt.qty));
  set('[data-list-label]', bt.startLabel + ':');
  set('[data-list-total]', fmt(bt.start));
  show('[data-list-row]', bt.itemDisc > 0 || bt.billDisc > 0 || billEdit);
  set('[data-disc-total]', '-' + fmt(bt.itemDisc));
  show('[data-disc-row]', bt.itemDisc > 0);
  set('[data-bill-qty]', fmtNum(bt.qty));
  set('[data-bill-total]', '-' + fmt(bt.billDisc));
  set('[data-total]', fmt(bt.total));
  set('[data-words]', numberToWords(bt.total));
}

export function discountNote(it) {
  const old = oldPrice(it);
  return old !== null ? `<div class="inv-custom">Giảm giá ${money((old - (Number(it.price) || 0)) * (Number(it.qty) || 0))}</div>` : '';
}

function nowStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
