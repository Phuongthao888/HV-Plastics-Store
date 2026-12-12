// Hộp thoại cài đặt máy in cho thiết bị đang dùng (mở từ Cài đặt hoặc nút máy in ở màn Bán hàng).
import { $, $$, esc, toast, modal } from './utils.js';
import { api } from './api.js';
import { store } from './store.js';
import { paperSpec } from './paper.js';
import { PRINTER_TYPES, getConfig, saveConfig, support, pickDevice, forgetDevice, printTest, nativePrinter, pingNetwork } from './printer.js';

const ICON = '<svg viewBox="0 0 24 24"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z"/></svg>';

const HINTS = {
  browser: 'Dùng hộp thoại in của trình duyệt: chọn máy in đã cài driver trên máy (cáp USB, WiFi hoặc Bluetooth đều được). Bình thường phải bấm “In” thêm một lần; trên máy tính Windows có thể bỏ bước này bằng lối tắt “in thẳng” bên dưới.',
  network: 'Máy in nhiệt có cổng LAN hoặc WiFi. In thử trang cấu hình của máy in (giữ nút FEED khi bật nguồn) để xem địa chỉ IP. Nếu ứng dụng chạy bằng start.bat trên máy ở cửa hàng thì in thẳng; nếu chạy trên Render thì cần bật “Cầu nối in” trên một máy tính ở cửa hàng (hoặc cài driver máy in rồi dùng kiểu “Trình duyệt” với lối tắt in thẳng).',
  bluetooth: 'Máy in Bluetooth BLE (đa số máy in nhiệt cầm tay). Bật Bluetooth trên thiết bị, bật máy in rồi bấm “Chọn máy in”. Dùng Chrome / Edge trên Android, Windows hoặc macOS; iPhone/iPad không hỗ trợ. Máy in Bluetooth đời cũ không hiện trong danh sách: ghép đôi trong Cài đặt Bluetooth của Windows rồi dùng kiểu “Cổng COM”.',
  usb: 'Máy in cắm cáp USB vào chính thiết bị này. Dùng Chrome / Edge. Trên Windows, nếu máy in đã cài driver thì trình duyệt có thể không mở được: khi đó dùng “Cổng COM” (driver dạng cổng ảo) hoặc “Qua trình duyệt”.',
  serial: 'Máy in hiện thành cổng COM: cáp USB có driver cổng COM ảo, cáp RS232, hoặc máy in Bluetooth đã ghép đôi trong Windows. Dùng Chrome / Edge trên máy tính. Tốc độ thường là 9600 (một số máy 115200).',
};

function unsupported(type, sup) {
  if (nativePrinter() && type !== 'network') return 'Trong app iPhone chỉ in qua WiFi / LAN (địa chỉ IP).';
  if (type === 'browser' || type === 'network') return '';
  if (!sup.secure) return 'Trang đang mở qua http với địa chỉ IP nên trình duyệt chặn kết nối thiết bị. Mở bằng http://localhost trên máy tính chạy ứng dụng, hoặc dùng bản HTTPS.';
  if (!sup[type]) return 'Trình duyệt này không hỗ trợ. Dùng Chrome hoặc Edge.';
  return '';
}

/** onSaved(config) chạy sau khi lưu. */
export function openPrinterSetup(onSaved) {
  const sup = support();
  let c = getConfig();
  const body = document.createElement('div');
  body.className = 'stack printer-setup';

  const draw = () => {
    const warn = unsupported(c.type, sup);
    const direct = c.type !== 'browser';
    const hasDevice = ['bluetooth', 'usb', 'serial'].includes(c.type);
    body.innerHTML = `
      <div class="small muted">Cài đặt này lưu riêng trên thiết bị đang dùng (máy tính, điện thoại…). Khổ giấy và mẫu bill lấy theo Cài đặt › Mẫu bill &amp; khổ giấy (${esc(paperSpec(store.settings).label)}).</div>
      <div class="field"><span>Kiểu kết nối</span>
        <div class="pr-types">${Object.entries(PRINTER_TYPES).map(([k, v]) => {
          const off = unsupported(k, sup);
          return `<label class="pr-type${c.type === k ? ' active' : ''}${off ? ' off' : ''}"><input type="radio" name="pr-type" value="${k}"${c.type === k ? ' checked' : ''}>
            <span class="bold">${esc(v.short)}</span><span class="small muted">${esc(v.label)}</span>${off ? '<span class="badge badge-warn">Chưa dùng được</span>' : ''}</label>`;
        }).join('')}</div></div>
      <div class="small pr-hint">${esc(HINTS[c.type])}</div>
      ${warn ? `<div class="small text-bad">${esc(warn)}</div>` : ''}
      ${c.type === 'network' ? `<div class="form-grid">
          <label class="field"><span>Địa chỉ IP máy in</span><input class="input mono" data-k="host" value="${esc(c.host)}" placeholder="192.168.1.100" inputmode="decimal"></label>
          <label class="field"><span>Cổng</span><input class="input mono" data-k="port" value="${esc(c.port)}" inputmode="numeric" placeholder="9100"></label>
        </div>
        <div class="row"><button class="btn btn-sm" type="button" data-ping>Kiểm tra kết nối</button><span class="small" data-ping-out></span></div>
        <div class="small" data-agent></div>` : ''}
      ${c.type === 'browser' ? `<div class="pr-kiosk stack">
          <div class="bold">In thẳng, không hiện hộp thoại (máy tính Windows)</div>
          <ol class="small agent-steps">
            <li>Cài driver máy in (WiFi / LAN / USB) trên máy tính và đặt làm <b>máy in mặc định</b> của Windows.</li>
            <li>Tải file bên dưới, bấm đúp để tạo lối tắt <b>“HV Plastics (in thẳng)”</b> trên Desktop.</li>
            <li>Luôn mở ứng dụng bằng lối tắt đó (lần đầu đăng nhập lại): bấm In là in ngay ra máy in mặc định.</li>
          </ol>
          <div class="row"><a class="btn btn-sm" href="/api/printer/kiosk/download" download>Tải file tạo lối tắt</a>
            <span class="small muted">Dùng Chrome hoặc Edge. Không cần Cầu nối in, chạy được khi ứng dụng ở trên Render.</span></div>
        </div>` : ''}
      ${hasDevice ? `<div class="row pr-device">
          <div class="grow"><div class="small muted">Thiết bị</div><div class="bold">${c.device ? esc(c.deviceName || c.device) : '<span class="muted">Chưa chọn</span>'}</div></div>
          ${c.device ? '<button class="btn btn-sm btn-ghost" type="button" data-forget>Bỏ chọn</button>' : ''}
          <button class="btn btn-sm${c.device ? '' : ' btn-primary'}" type="button" data-pick${warn ? ' disabled' : ''}>${c.device ? 'Chọn lại' : 'Chọn máy in'}</button>
        </div>` : ''}
      ${c.type === 'serial' ? `<label class="field"><span>Tốc độ cổng (baud)</span><select class="select" data-k="baud">
          ${[9600, 19200, 38400, 57600, 115200].map((b) => `<option${Number(c.baud) === b ? ' selected' : ''}>${b}</option>`).join('')}</select></label>` : ''}
      ${direct ? `<div class="form-grid">
          <label class="field"><span>Chế độ in</span><select class="select" data-k="mode">
            <option value="image"${c.mode !== 'text' ? ' selected' : ''}>Ảnh — có dấu tiếng Việt, in được mã QR</option>
            <option value="text"${c.mode === 'text' ? ' selected' : ''}>Chữ không dấu — nhanh, cho máy in đời cũ</option></select></label>
          <label class="field"><span>Bề rộng in</span><select class="select" data-k="width">
            <option value="auto"${c.width === 'auto' ? ' selected' : ''}>Theo khổ giấy trong Cài đặt (${esc(paperSpec(store.settings).label)})</option>
            <option value="80"${c.width === '80' ? ' selected' : ''}>80mm (576 điểm)</option>
            <option value="58"${c.width === '58' ? ' selected' : ''}>58mm (384 điểm)</option></select></label>
          <label class="field"><span>Số liên mỗi lần in</span><select class="select" data-k="copies">
            ${[1, 2, 3].map((n) => `<option${Number(c.copies) === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        </div>
        <label class="check"><input type="checkbox" data-k="cut"${c.cut ? ' checked' : ''}> Tự cắt giấy sau khi in (máy có dao cắt)</label>
        ${c.type !== 'network' ? `<label class="check"><input type="checkbox" data-k="fallback"${c.fallback ? ' checked' : ''}> Khi in lỗi, hỏi để in qua trình duyệt</label>` : ''}` : ''}`;
  };

  const read = () => {
    for (const el of $$('[data-k]', body)) {
      const k = el.dataset.k;
      c[k] = el.type === 'checkbox' ? el.checked : k === 'port' || k === 'baud' || k === 'copies' ? Number(el.value) || '' : el.value.trim();
    }
    return c;
  };

  body.addEventListener('change', (e) => {
    if (e.target.name === 'pr-type') { read(); c.type = e.target.value; draw(); }
  });
  body.addEventListener('click', async (e) => {
    if (e.target.closest('[data-pick]')) {
      read();
      try {
        const picked = await pickDevice(c.type);
        Object.assign(c, picked);
        draw();
        showAgent();
      } catch (err) { if (err?.name !== 'NotFoundError') toast(err.message, 'error'); }
    }
    if (e.target.closest('[data-forget]')) { forgetDevice(c.type); c.device = ''; c.deviceName = ''; draw(); }
    if (e.target.closest('[data-ping]')) {
      read();
      const out = $('[data-ping-out]', body);
      out.className = 'small muted';
      out.textContent = 'Đang kết nối…';
      try {
        await pingNetwork(c);
        out.className = 'small text-ok';
        out.textContent = `Kết nối được ${c.host}:${c.port || 9100}`;
      } catch (err) { out.className = 'small text-bad'; out.textContent = err.message; }
    }
  });

  // Máy chủ trên Render: cho biết Cầu nối in có đang chạy không.
  const showAgent = async () => {
    const el = $('[data-agent]', body);
    if (!el) return;
    if (nativePrinter()) {
      el.innerHTML = '<span class="badge badge-ok">In trực tiếp từ app</span> <span class="muted">App HV Plastics gửi thẳng tới máy in qua WiFi, không cần Cầu nối in. iPhone phải bắt cùng WiFi với máy in.</span>';
      return;
    }
    try {
      const a = await api.get('/api/printer/agent');
      if (!a.hosted && !a.online) { el.innerHTML = ''; return; }
      el.innerHTML = a.online
        ? `<span class="badge badge-ok">Cầu nối in đang chạy</span> <span class="muted">trên máy ${esc(a.name || '?')}: lệnh in sẽ đi qua máy này.</span>`
        : `<span class="badge badge-warn">Chưa có Cầu nối in</span> <span class="muted">Ứng dụng chạy trên Internet nên cần chạy Cầu nối in trên một máy tính ở cửa hàng (chủ cửa hàng tải ở Cài đặt › Cầu nối in).</span>`;
    } catch { el.innerHTML = ''; }
  };
  body.addEventListener('change', (e) => { if (e.target.name === 'pr-type') showAgent(); });
  draw();
  showAgent();
  modal({
    title: 'Máy in trên thiết bị này',
    body,
    wide: true,
    actions: [
      { label: 'Hủy' },
      {
        label: 'In thử', onClick: async () => {
          read();
          try { await printTest(c); if (c.type !== 'browser') toast('Đã gửi trang in thử'); } catch (err) { if (err?.name !== 'NotFoundError') toast(err.message, 'error'); }
          draw();
          showAgent();
          return false;
        },
      },
      {
        label: 'Lưu', cls: 'btn-primary', onClick: () => {
          read();
          if (c.type === 'network' && !c.host) { toast('Nhập địa chỉ IP máy in', 'error'); return false; }
          const saved = saveConfig(c);
          toast(`Đã lưu máy in: ${PRINTER_TYPES[saved.type].short}`);
          onSaved?.(saved);
        },
      },
    ],
  });
}

/** Nút nhỏ hiện kiểu máy in đang dùng, bấm để mở cài đặt. */
export function printerChip() {
  const c = getConfig();
  const name = c.type === 'browser' ? 'Trình duyệt' : c.deviceName || (c.type === 'network' && c.host ? c.host : PRINTER_TYPES[c.type].short);
  return `<button class="btn btn-sm btn-ghost printer-chip" type="button" data-printer title="Máy in: ${esc(PRINTER_TYPES[c.type].label)} — bấm để đổi">${ICON}<span class="ellipsis">${esc(name)}</span></button>`;
}
