// Dịch vụ in hóa đơn. Mọi nơi trong ứng dụng in qua `printOrder()`, nên khi kết nối máy in thật
// chỉ cần chọn driver "server" trong Cài đặt và hiện thực `src/printer.js` phía máy chủ.
import { api } from './api.js';
import { store } from './store.js';
import { renderInvoice } from './invoice.js';
import { toast } from './utils.js';

const PAGE_SIZE = { '80mm': '80mm auto', '58mm': '58mm auto', A5: 'A5' };

const drivers = {
  // In qua hộp thoại in của trình duyệt (chọn máy in nhiệt / máy in thường tại đó).
  async browser(order) {
    await printHtml(renderInvoice(order), store.settings.paper);
    return api.post(`/api/orders/${order.id}/printed`);
  },
  // Gửi lệnh in cho máy chủ — máy chủ nói chuyện trực tiếp với máy in (sẽ phát triển sau).
  async server(order) {
    return api.post(`/api/orders/${order.id}/print`);
  },
};

export async function printOrder(order) {
  const driver = drivers[store.settings.print_driver] || drivers.browser;
  try {
    const updated = await driver(order);
    return updated;
  } catch (e) {
    toast(e.message, 'error');
    return null;
  }
}

function printHtml(html, paper = '80mm') {
  return printDocument(html, { size: PAGE_SIZE[paper] || PAGE_SIZE['80mm'], margin: paper === 'A5' ? '10mm' : '2mm' });
}

/** In một đoạn HTML (dùng invoice.css) qua hộp thoại in, trong iframe ẩn. size/margin: giá trị @page. */
export function printDocument(html, { size = 'A4', margin = '12mm', title = 'Hóa đơn' } = {}) {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    doc.open();
    doc.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title>
      <link rel="stylesheet" href="/css/invoice.css">
      <style>@page { size: ${size}; margin: ${margin}; }
      html, body { margin: 0; background: #fff; } .invoice { box-shadow: none; }</style>
      </head><body>${html}</body></html>`);
    doc.close();

    const go = () => {
      const win = frame.contentWindow;
      // Giữ iframe tới khi in xong (trình duyệt di động in bất đồng bộ); không chờ afterprint để khỏi treo giao diện.
      const cleanup = () => setTimeout(() => frame.remove(), 500);
      win.addEventListener('afterprint', cleanup, { once: true });
      setTimeout(cleanup, 60000);
      win.focus();
      win.print();
      resolve();
    };
    let started = false;
    const waitAssets = () => {
      if (started) return;
      started = true;
      const imgs = [...doc.images].filter((img) => !img.complete);
      const css = doc.querySelector('link[rel=stylesheet]');
      const cssReady = new Promise((r) => (css.sheet ? r() : (css.onload = css.onerror = r)));
      Promise.all([cssReady, ...imgs.map((img) => new Promise((r) => { img.onload = img.onerror = r; }))]).then(go);
    };
    if (doc.readyState === 'complete') waitAssets();
    else { frame.onload = waitAssets; setTimeout(waitAssets, 1500); }
  });
}
