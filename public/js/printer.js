// Dịch vụ in hóa đơn. Mọi nơi trong ứng dụng in qua `printOrder()`.
// Cấu hình máy in lưu riêng trên từng thiết bị (localStorage), vì mỗi máy tính / điện thoại có thể nối máy in khác nhau:
//   browser   — hộp thoại in của trình duyệt (máy in đã cài driver trên máy).
//   network   — máy in WiFi / LAN: máy chủ gửi lệnh ESC/POS tới IP:cổng (thường 9100).
//   bluetooth — máy in Bluetooth BLE, qua Web Bluetooth (Chrome / Edge trên Android, Windows, macOS).
//   usb       — máy in cắm cáp USB, qua WebUSB (Chrome / Edge).
//   serial    — cổng COM: cáp USB-Serial / RS232, hoặc máy in Bluetooth thường đã ghép đôi (hiện thành cổng COM), qua Web Serial.
import { api } from './api.js';
import { store } from './store.js';
import { renderInvoice } from './invoice.js';
import { toast, confirmBox, $, download, androidApp } from './utils.js';
import { orderBytes, wrapJob, rasterBytes, testCanvas, testTextBytes, dotsFor, slipCanvas, slipTextBytes, receiptCanvas } from './escpos.js';
import { paperSpec, paperClass, paperStyle } from './paper.js';

const KEY = 'hv-printer';

export const PRINTER_TYPES = {
  browser: { label: 'Qua trình duyệt (hộp thoại in)', short: 'Trình duyệt' },
  network: { label: 'WiFi / mạng LAN (địa chỉ IP)', short: 'WiFi / LAN' },
  bluetooth: { label: 'Bluetooth (BLE)', short: 'Bluetooth' },
  usb: { label: 'Cáp USB', short: 'Cáp USB' },
  serial: { label: 'Cổng COM (cáp Serial / Bluetooth đã ghép đôi)', short: 'Cổng COM' },
};

const DEFAULTS = { type: 'browser', host: '', port: 9100, baud: 9600, mode: 'image', cut: true, copies: 1, width: 'auto', device: '', fallback: true };

/** Cấu hình máy in của thiết bị này. Lần đầu lấy theo cài đặt cũ trên máy chủ (nếu có). */
export function getConfig() {
  let c = null;
  try { c = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* bỏ qua */ }
  if (!c) {
    const s = store.settings || {};
    const [host, port] = String(s.printer_address || '').split(':');
    c = s.print_driver === 'server' && host ? { type: 'network', host, port: Number(port) || 9100 } : {};
    // App iPhone: hộp thoại in của trình duyệt không có, mặc định in qua IP.
    if (!c.type && window.HVNativePrinter) c = { type: 'network' };
  }
  return { ...DEFAULTS, ...c };
}

export function saveConfig(patch) {
  const c = { ...getConfig(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(c));
  return c;
}

export function support() {
  return {
    bluetooth: Boolean(navigator.bluetooth),
    usb: Boolean(navigator.usb),
    serial: Boolean(navigator.serial),
    secure: window.isSecureContext,
  };
}

const widthOf = (c) => (c.width === '58' ? 384 : c.width === '80' ? 576 : dotsFor(store.settings));
const feedOf = () => Math.max(0, Math.min(12, Number(store.settings.inv_feed ?? 4) || 0));

// ---------- các kiểu kết nối ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Đang chạy trong app HV Plastics (iPhone / Android): app gửi thẳng tới máy in IP trong WiFi, không qua máy chủ / Cầu nối in.
 * Trả về đối tượng có postMessage({ host, port, data }) → Promise.
 */
export function nativePrinter() {
  const app = window.HVNativePrinter;
  if (!app) return null;
  const ios = window.webkit?.messageHandlers?.hvprint;
  if (ios) return ios;
  return typeof app.postMessage === 'function' ? app : null;
}

/** Tên thiết bị cho câu hướng dẫn: "iPhone" trong app iPhone, "điện thoại" trong app Android. */
export const deviceName = () => (window.HVNativePrinter?.platform === 'android' ? 'điện thoại' : 'iPhone');

function toBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

async function sendNative(h, c, bytes) {
  try {
    await h.postMessage({ host: String(c.host || '').trim(), port: Number(c.port) || 9100, data: bytes ? toBase64(bytes) : '' });
  } catch (e) {
    throw new Error(String(e?.message || e).replace(/^Error:\s*/, ''));
  }
}

/** Thử kết nối tới máy in IP (không in gì). */
export async function pingNetwork(c) {
  if (!c.host) throw new Error('Chưa nhập địa chỉ IP máy in.');
  const h = nativePrinter();
  if (h) return sendNative(h, c, null);
  return api.post('/api/printer/ping', { host: c.host, port: c.port });
}

const network = {
  async send(bytes, c) {
    if (!c.host) throw new Error('Chưa nhập địa chỉ IP máy in. Vào Cài đặt › Máy in.');
    const h = nativePrinter();
    if (h) return sendNative(h, c, bytes);
    const res = await fetch(`/api/printer/raw?host=${encodeURIComponent(c.host)}&port=${encodeURIComponent(c.port || 9100)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Lỗi máy chủ (${res.status})`);
  },
};

// Các dịch vụ BLE hay gặp trên máy in nhiệt giá rẻ (Xprinter, Goojprt, MTP, PeriPage, Phomemo…).
const BLE_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000af30-0000-1000-8000-00805f9b34fb',
  '0000ff12-0000-1000-8000-00805f9b34fb',
];

const bluetooth = {
  device: null,
  char: null,
  async pick() {
    if (!navigator.bluetooth) throw new Error('Trình duyệt này không hỗ trợ Bluetooth. Dùng Chrome hoặc Edge (Android, Windows, macOS); iPhone/iPad không hỗ trợ.');
    const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
    this.device = device;
    this.char = null;
    return { device: device.id, deviceName: device.name || 'Máy in Bluetooth' };
  },
  async find(c) {
    if (this.device) return this.device;
    // Trình duyệt mới cho lấy lại thiết bị đã cấp quyền mà không cần hỏi lại.
    if (navigator.bluetooth?.getDevices) {
      const list = await navigator.bluetooth.getDevices();
      const d = list.find((x) => x.id === c.device);
      if (d) { this.device = d; return d; }
    }
    await this.pick();
    return this.device;
  },
  async characteristic(c) {
    const device = await this.find(c);
    if (this.char && device.gatt.connected) return this.char;
    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();
    for (const svc of services) {
      for (const ch of await svc.getCharacteristics()) {
        if (ch.properties.writeWithoutResponse || ch.properties.write) { this.char = ch; return ch; }
      }
    }
    throw new Error('Không tìm thấy kênh in trên thiết bị Bluetooth này. Có thể đây không phải máy in BLE: thử kiểu “Cổng COM”.');
  },
  async send(bytes, c) {
    const ch = await this.characteristic(c);
    const fast = ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse;
    const size = fast ? 180 : 100;
    for (let i = 0; i < bytes.length; i += size) {
      const part = bytes.slice(i, i + size);
      if (fast) { await ch.writeValueWithoutResponse(part); if ((i / size) % 20 === 19) await sleep(20); }
      else await ch.writeValue(part);
    }
  },
  forget() { try { this.device?.gatt?.disconnect(); } catch { /* bỏ qua */ } this.device = null; this.char = null; },
};

// Hãng máy in hay gặp, dùng thêm khi máy in không khai báo lớp "printer" trong USB.
const USB_FILTERS = [{ classCode: 7 }, ...[0x0416, 0x04b8, 0x0483, 0x0fe6, 0x1fc9, 0x28e9, 0x6868, 0x154f, 0x0dd4, 0x1504, 0x20d1, 0x1a86].map((vendorId) => ({ vendorId }))];
const usbKey = (d) => `${d.vendorId}:${d.productId}:${d.serialNumber || ''}`;

const usb = {
  device: null,
  out: null,
  async pick() {
    if (!navigator.usb) throw new Error('Trình duyệt này không hỗ trợ USB. Dùng Chrome hoặc Edge trên máy tính / Android.');
    const d = await navigator.usb.requestDevice({ filters: USB_FILTERS });
    this.device = d;
    this.out = null;
    return { device: usbKey(d), deviceName: [d.manufacturerName, d.productName].filter(Boolean).join(' ') || 'Máy in USB' };
  },
  async find(c) {
    if (this.device) return this.device;
    const list = await navigator.usb.getDevices();
    this.device = list.find((d) => usbKey(d) === c.device) || list[0] || null;
    if (!this.device) await this.pick();
    return this.device;
  },
  async endpoint(c) {
    const d = await this.find(c);
    if (this.out && d.opened) return this.out;
    try {
      if (!d.opened) await d.open();
      if (!d.configuration) await d.selectConfiguration(1);
      const ifaces = [...d.configuration.interfaces].sort((a, b) => (b.alternate.interfaceClass === 7) - (a.alternate.interfaceClass === 7));
      for (const itf of ifaces) {
        const ep = itf.alternate.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk');
        if (!ep) continue;
        await d.claimInterface(itf.interfaceNumber);
        this.out = ep.endpointNumber;
        return this.out;
      }
    } catch (e) {
      throw new Error(`Không mở được máy in USB (${e.message}). Trên Windows, nếu đã cài driver máy in thì dùng kiểu “Cổng COM” hoặc “Qua trình duyệt”.`);
    }
    throw new Error('Thiết bị USB này không có cổng gửi dữ liệu in.');
  },
  async send(bytes, c) {
    const ep = await this.endpoint(c);
    for (let i = 0; i < bytes.length; i += 16384) await this.device.transferOut(ep, bytes.slice(i, i + 16384));
  },
  forget() { this.device = null; this.out = null; },
};

const serialKey = (p) => { const i = p.getInfo(); return i.bluetoothServiceClassId ? `bt:${i.bluetoothServiceClassId}` : `${i.usbVendorId || 0}:${i.usbProductId || 0}`; };

const serial = {
  port: null,
  async pick() {
    if (!navigator.serial) throw new Error('Trình duyệt này không hỗ trợ cổng COM. Dùng Chrome hoặc Edge trên máy tính.');
    const p = await navigator.serial.requestPort();
    this.port = p;
    const i = p.getInfo();
    return { device: serialKey(p), deviceName: i.bluetoothServiceClassId ? 'Máy in Bluetooth (cổng COM)' : i.usbVendorId ? `Cổng COM USB ${i.usbVendorId.toString(16)}:${(i.usbProductId || 0).toString(16)}` : 'Cổng COM' };
  },
  async find(c) {
    if (this.port) return this.port;
    const list = await navigator.serial.getPorts();
    this.port = list.find((p) => serialKey(p) === c.device) || list[0] || null;
    if (!this.port) await this.pick();
    return this.port;
  },
  async send(bytes, c) {
    const p = await this.find(c);
    if (!p.writable) {
      try { await p.open({ baudRate: Number(c.baud) || 9600 }); } catch (e) { throw new Error(`Không mở được cổng COM (${e.message}). Cổng có thể đang bị phần mềm khác dùng.`); }
    }
    const w = p.writable.getWriter();
    try { await w.write(bytes); } finally { w.releaseLock(); }
  },
  forget() { this.port = null; },
};

const TRANSPORTS = { network, bluetooth, usb, serial };

/** Chọn thiết bị (mở hộp chọn của trình duyệt). Trả về { device, deviceName } để lưu. */
export async function pickDevice(type) {
  const t = TRANSPORTS[type];
  if (!t?.pick) return {};
  return t.pick();
}

export function forgetDevice(type) { TRANSPORTS[type]?.forget?.(); }

export async function sendRaw(bytes, c = getConfig()) {
  const t = TRANSPORTS[c.type];
  if (!t) throw new Error('Kiểu kết nối này không gửi lệnh trực tiếp');
  await t.send(bytes, c);
}

/** In trang thử với cấu hình đang chọn (chưa cần lưu). */
export async function printTest(c = getConfig()) {
  const label = PRINTER_TYPES[c.type]?.short || c.type;
  if (c.type === 'browser') {
    const canvas = testCanvas(store.settings, label, widthOf(c));
    return printDocument(`<img src="${canvas.toDataURL()}" style="width:100%;display:block">`, { title: 'In thử' });
  }
  const body = c.mode === 'text' ? testTextBytes(store.settings, label) : rasterBytes(testCanvas(store.settings, label, widthOf(c)));
  await sendRaw(wrapJob(body, { cut: c.cut, copies: 1 }), c);
}

// ---------- chạy một lệnh in ----------
/**
 * job: { label, makeBytes(c) → Uint8Array, viaBrowser() → kết quả, onDone() → kết quả sau khi gửi thẳng thành công }
 * Lo các trường hợp: in qua trình duyệt, cần kết nối lại thiết bị, lỗi máy in → hỏi in qua trình duyệt.
 */
async function runJob(job) {
  const c = getConfig();
  let bytes = null;
  try {
    if (c.type === 'browser' || !TRANSPORTS[c.type]) return await job.viaBrowser();
    bytes = await job.makeBytes(c);
    await sendRaw(bytes, c);
    toast(`Đã gửi ${job.label} tới máy in`);
    return await job.onDone();
  } catch (e) {
    // Người dùng đóng hộp chọn thiết bị: không báo lỗi.
    if (e?.name === 'NotFoundError' && /cancel|chọn|selected/i.test(e.message)) return null;
    // Trình duyệt chỉ cho mở hộp chọn thiết bị ngay sau một cú bấm: hỏi lại để có cú bấm mới.
    if (e?.name === 'SecurityError' && bytes && c.type !== 'network') {
      const again = await confirmBox(`Cần kết nối lại máy in ${PRINTER_TYPES[c.type].short} để in ${job.label}.`, {
        title: 'Kết nối máy in', okLabel: 'Kết nối & in', cancelLabel: 'Bỏ qua',
      });
      if (!again) return null;
      try {
        const next = saveConfig(await pickDevice(c.type));
        await sendRaw(bytes, next);
        toast(`Đã gửi ${job.label} tới máy in`);
        return await job.onDone();
      } catch (err) {
        if (err?.name !== 'NotFoundError') toast(err.message, 'error');
        return null;
      }
    }
    // Máy in IP: khổ giấy và cách in đã cài cho máy in, không mở hộp thoại in của trình duyệt (in ra sai khổ).
    if (c.type === 'network') {
      await confirmBox(`Không in được ${job.label} qua máy in ${c.host || 'WiFi / LAN'}: ${e.message}`, {
        title: 'Lỗi máy in', okLabel: 'Đã hiểu', cancelLabel: 'Đóng',
        note: nativePrinter()
          ? (deviceName() === 'iPhone'
            ? 'Kiểm tra: máy in đã bật, còn giấy; iPhone đang bắt WiFi của cửa hàng (cùng mạng với máy in); app được phép dùng Mạng cục bộ (Cài đặt iPhone › HV Plastics). Đơn đã lưu vẫn in lại được ở màn Thanh toán.'
            : 'Kiểm tra: máy in đã bật, còn giấy; điện thoại đang bắt WiFi của cửa hàng (cùng mạng với máy in), không dùng 4G. Đơn đã lưu vẫn in lại được ở màn Thanh toán.')
          : 'Kiểm tra: máy in đã bật, còn giấy, cùng mạng WiFi; máy tính chạy Cầu nối in ở cửa hàng đang bật (Cài đặt › Cầu nối in hiện “Đang chạy”). Đơn đã lưu vẫn in lại được ở màn Thanh toán.',
      });
      return null;
    }
    if (c.type !== 'browser' && c.fallback) {
      const ok = await confirmBox(`Không in được qua ${PRINTER_TYPES[c.type].short}: ${e.message}`, {
        title: 'Lỗi máy in', okLabel: 'In qua trình duyệt', cancelLabel: 'Bỏ qua',
        note: 'Kiểm tra máy in đã bật, còn giấy và đang kết nối. Có thể đổi cách in ở Cài đặt › Máy in hoặc nút máy in trên màn Bán hàng.',
      });
      if (ok) { try { return await job.viaBrowser(); } catch (err) { toast(err.message, 'error'); } }
      return null;
    }
    toast(e.message, 'error');
    return null;
  }
}

// ---------- in hóa đơn ----------
const MAX_COPIES = 5;

const clampCopies = (n) => Math.max(1, Math.min(MAX_COPIES, Math.round(Number(n) || 1)));

/** Ô chọn số bản in [− 1 +], đặt cạnh nút In hóa đơn. Đọc giá trị bằng readCopies(vùng chứa). */
export const copiesHtml = () => `<span class="copies"><span class="copies-label">Số bản</span><span class="stepper"><button type="button" data-copies-step="-1" aria-label="Bớt 1 bản">−</button><input data-copies value="1" inputmode="numeric" aria-label="Số bản in" autocomplete="off"><button type="button" data-copies-step="1" aria-label="Thêm 1 bản">+</button></span></span>`;
export const readCopies = (scope) => clampCopies($('[data-copies]', scope)?.value);

// Nút − / + của mọi ô số bản (gắn một lần cho cả trang).
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-copies-step]');
  if (!b) return;
  const inp = b.parentElement.querySelector('[data-copies]');
  inp.value = clampCopies(clampCopies(inp.value) + Number(b.dataset.copiesStep));
});
document.addEventListener('focusout', (e) => { if (e.target.matches?.('[data-copies]')) e.target.value = clampCopies(e.target.value); });

/** opts.copies: số bản in (mặc định 1). */
export async function printOrder(order, { copies = 1 } = {}) {
  const mark = () => (order.id ? api.post(`/api/orders/${order.id}/printed`) : true); // bill mẫu: không có id
  copies = clampCopies(copies);
  return runJob({
    label: copies > 1 ? `${copies} bản hóa đơn ${order.code}` : `hóa đơn ${order.code}`,
    makeBytes: (c) => orderBytes(order, store.settings, { mode: c.mode, cut: c.cut, copies, width: widthOf(c), feed: feedOf() }),
    viaBrowser: async () => {
      const one = renderInvoice(order);
      await printDocument(Array.from({ length: copies }, () => one).join('<div style="border-top:1px dashed #000;margin:12px 0"></div>'));
      return mark();
    },
    onDone: mark,
  });
}

// ---------- ảnh PNG của hóa đơn (gửi Zalo) ----------
export const COPY_ICON = '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

const localNow = () => { const d = new Date(); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`; };

/** Ảnh PNG của hóa đơn: vẽ giống bản in ảnh, nền trắng có lề để xem trên điện thoại cho dễ. */
async function billPng(order) {
  // Hóa đơn chưa lưu: chưa có ngày lập, lấy giờ hiện tại.
  if (!order.created_at) order = { ...order, created_at: localNow() };
  const bill = await receiptCanvas(order, store.settings, 720);
  const m = 28;
  const out = document.createElement('canvas');
  out.width = bill.width + m * 2;
  out.height = bill.height + m * 2;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(bill, m, m);
  return new Promise((r) => out.toBlob(r, 'image/png'));
}

const billFile = (order) => `hoa-don-${String(order.code || 'mau').replace(/[^\w-]+/g, '-')}.png`;

/**
 * Sao chép ảnh hóa đơn vào bộ nhớ tạm để dán vào Zalo (Ctrl+V).
 * Trình duyệt không cho sao chép ảnh thì chia sẻ ảnh (điện thoại) hoặc tải ảnh về.
 */
export async function copyOrderImage(order) {
  const blob = billPng(order);
  if (androidApp()) {
    // App Android: mở bảng chia sẻ để chọn Zalo gửi ảnh ngay (ảnh cũng được lưu vào Tải về).
    download(billFile(order), await blob);
    toast('Chọn Zalo trong bảng chia sẻ để gửi ảnh hóa đơn');
    return true;
  }
  if (navigator.clipboard?.write && window.ClipboardItem) {
    try {
      // Truyền Promise vào ClipboardItem để Safari / iPhone vẫn tính là thao tác của người dùng.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast(`Đã sao chép ảnh hóa đơn${order.code ? ' ' + order.code : ''}: mở Zalo và dán (Ctrl+V) để gửi`);
      return true;
    } catch { /* thử cách khác */ }
  }
  const file = new File([await blob], billFile(order), { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: `Hóa đơn ${order.code || ''}` }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  download(file.name, file);
  toast('Trình duyệt không cho sao chép ảnh, đã tải ảnh hóa đơn về máy');
  return true;
}

/** In phiếu dạng dòng (vd: phiếu chốt ngày). html: bản dùng cho hộp thoại in của trình duyệt. */
export async function printSlip({ label, rows, html, title }) {
  return runJob({
    label,
    makeBytes: (c) => wrapJob(c.mode === 'text' ? slipTextBytes(rows, store.settings) : rasterBytes(slipCanvas(rows, widthOf(c), paperSpec(store.settings).scale)), { cut: c.cut, copies: 1, feed: feedOf() }),
    viaBrowser: async () => { await printDocument(html, { title }); return true; },
    onDone: () => true,
  });
}

/** Bản HTML (invoice.css) của phiếu dạng dòng, dùng để xem trước và in qua trình duyệt. */
export function rowsHtml(rows, settings = store.settings) {
  const e = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const st = (r) => [r.bold && 'font-weight:700', r.italic && 'font-style:italic', r.small && 'font-size:.92em'].filter(Boolean).join(';');
  const body = rows.map((r) => {
    if (r.t === 'title') return `<div class="${r.big ? 'inv-store' : 'inv-title'} inv-center">${e(r.a)}</div>`;
    if (r.t === 'center') return `<div class="inv-center" style="${st(r)}">${e(r.a)}</div>`;
    if (r.t === 'head') return `<div class="cl-head">${e(r.a)}</div>`;
    if (r.t === 'lr') return `<div class="inv-row" style="${st(r)}${r.big ? ';font-size:1.2em' : ''}"><span>${e(r.a)}</span><span class="nowrap">${e(r.b)}</span></div>`;
    if (r.t === 'text') return `<div style="${st(r)}">${e(r.a)}</div>`;
    if (r.t === 'sep') return '<div class="inv-sep"></div>';
    if (r.t === 'img') return r.src ? `<div class="inv-qr"><img src="${e(r.src)}" alt=""></div>` : '';
    if (r.t === 'sign') return `<div class="closing-sign">${r.a.map((x) => `<div>${e(x)}</div>`).join('')}</div>`;
    return '';
  }).join('');
  return `<div class="invoice slip ${paperClass(settings)}" style="${paperStyle(settings)}">${body}</div>`;
}


/**
 * In một đoạn HTML (dùng invoice.css) ra máy in cuộn qua hộp thoại in của trình duyệt, trong iframe ẩn.
 * Trang in rộng đúng khổ cuộn và dài đúng bằng nội dung, để máy in nhiệt không đẩy giấy trắng hay ngắt trang.
 */
export function printDocument(html, { title = 'Hóa đơn', settings = store.settings } = {}) {
  const roll = paperSpec(settings);
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = `position:fixed;left:-200mm;top:0;width:${roll.paper}mm;height:10px;border:0;visibility:hidden`;
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    doc.open();
    doc.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title>
      <link rel="stylesheet" href="/css/invoice.css">
      <style>html, body { margin: 0; padding: 0; background: #fff; }
      body > * { width: ${roll.print}mm !important; max-width: none !important; margin: 0 auto !important; box-sizing: border-box; }
      .invoice { box-shadow: none; padding: 2mm 0 4mm !important; }</style>
      <style data-page>@page { size: ${roll.paper}mm 297mm; margin: 0; }</style>
      </head><body>${html}</body></html>`);
    doc.close();

    const go = () => {
      const win = frame.contentWindow;
      const h = Math.ceil((doc.documentElement.scrollHeight * 25.4) / 96) + 2;
      // Trang luôn dọc (dài ≥ rộng): bill ngắn trên khổ rộng sẽ khiến trình duyệt tự xoay ngang,
      // in nội dung nhỏ giữa trang ngang kèm đầu/chân trang (ngày giờ, địa chỉ web).
      const pageH = Math.max(h, roll.paper + 1, 30);
      doc.querySelector('style[data-page]').textContent = `@page { size: ${roll.paper}mm ${pageH}mm; margin: 0; }`;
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
