// Cài đặt: thông tin cửa hàng in trên hóa đơn, cấu hình in, quản lý mã QR ngân hàng, sao lưu dữ liệu.
import { $, $$, esc, toast, modal, confirmBox, download, fmtDate } from '../utils.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { renderInvoice } from '../invoice.js';
import { qrCardBody, qrTitle } from '../qr.js';
import { openPrinterSetup } from '../printer-setup.js';
import { getConfig, PRINTER_TYPES, printOrder } from '../printer.js';
import { PAPERS, FONT_SIZES, SHOW_FLAGS, shows, paperSpec } from '../paper.js';
import { ACCENTS, MODES, getAccent, getMode, setAccent, setMode } from '../theme.js';

let root = null;

/** Đơn mẫu để xem trước và in thử mẫu bill (có QR nếu cửa hàng đã thêm mã QR). */
function sampleOrder() {
  const qr = store.qr.find((q) => q.is_default) || store.qr[0] || null;
  return {
    code: 'HD000000-001', created_at: nowText(), customer_name: 'Nguyễn Văn A', customer_phone: '0901 234 567',
    method: qr ? 'transfer' : 'cash', status: 'paid', qr,
    items: [
      { name: 'Thau nhựa tròn 40cm', unit: 'cái', qty: 2, price: 35000 },
      { name: 'Xô nhựa có nắp 10L', unit: 'cái', qty: 1, price: 45000 },
      { name: 'Rổ nhựa chữ nhật loại lớn có quai xách', unit: 'cái', qty: 3, price: 28000 },
    ],
  };
}

function nowText() {
  const t = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())} ${p2(t.getHours())}:${p2(t.getMinutes())}:00`;
}

/** Đọc form cài đặt, ô đánh dấu ẩn/hiện thành '1' / '0'. */
function formSettings(form) {
  const out = Object.fromEntries(new FormData(form));
  for (const [k] of SHOW_FLAGS) out[k] = form.elements[k]?.checked ? '1' : '0';
  out.track_stock = form.elements.track_stock?.checked ? '1' : '0';
  return out;
}

function templateFields(s) {
  const spec = paperSpec(s);
  const opt = (v, l, cur) => `<option value="${v}"${String(cur) === String(v) ? ' selected' : ''}>${l}</option>`;
  return `
    <div class="card-title" style="margin-top:18px">Mẫu bill &amp; khổ giấy</div>
    <div class="small muted" style="margin-bottom:10px">Áp dụng cho mọi bản in (hóa đơn, phiếu chốt ngày, bảng kê công nợ) trên mọi thiết bị. Xem trước ở khung bên phải.</div>
    <div class="form-grid">
      <label class="field"><span>Khổ giấy cuộn</span><select class="select" name="paper">
        ${Object.entries(PAPERS).map(([v, p]) => opt(v, v === 'custom' ? 'Tùy chỉnh (nhập số mm)' : `${p.label} (vùng in ${p.print}mm)`, spec.key)).join('')}
      </select></label>
      <label class="field"><span>Cỡ chữ</span><select class="select" name="inv_font">
        ${Object.entries(FONT_SIZES).map(([v, f]) => opt(v, f.label, s.inv_font || 'M')).join('')}
      </select></label>
      <label class="field" data-custom><span>Bề rộng cuộn giấy (mm)</span><input class="input" name="paper_width" type="number" min="40" max="120" value="${esc(s.paper_width || 80)}"></label>
      <label class="field" data-custom><span>Bề rộng vùng in (mm)</span><input class="input" name="print_width" type="number" min="30" max="120" value="${esc(s.print_width || 72)}">
        <span class="field-hint">Thường nhỏ hơn cuộn giấy 6–10mm (80 → 72, 58 → 48).</span></label>
      <label class="field"><span>Kiểu danh sách sản phẩm</span><select class="select" name="inv_layout">
        ${opt('table', 'Bảng: Sản phẩm | SL | Đơn giá | T.Tiền', s.inv_layout || 'table')}
        ${opt('lines', 'Hai dòng: tên, rồi SL × giá = tiền', s.inv_layout)}
      </select></label>
      <label class="field"><span>Đẩy giấy trước khi cắt</span><select class="select" name="inv_feed">
        ${[0, 1, 2, 3, 4, 5, 6, 8].map((n) => opt(n, n ? `${n} dòng` : 'Không đẩy', s.inv_feed ?? 4)).join('')}
      </select></label>
    </div>
    <div class="field" style="margin-top:10px"><span>Hiện trên bill</span>
      <div class="inv-flags">${SHOW_FLAGS.map(([k, l]) => `<label class="check"><input type="checkbox" name="${k}" value="1"${shows(s, k) ? ' checked' : ''}> ${l}</label>`).join('')}</div>
    </div>`;
}

export function render(el) {
  root = el;
  const s = store.settings;
  el.innerHTML = `
    <div class="page-head"><div><h1 class="page-title">Cài đặt</h1><div class="page-sub">Thông tin cửa hàng, hóa đơn, mã QR chuyển khoản và dữ liệu</div></div></div>
    <div class="grid grid-main" style="align-items:start">
      <div class="stack">
        <div class="card">
          <div class="card-title">Giao diện <div class="seg" id="mode-pick"></div></div>
          <div class="small muted" style="margin-bottom:12px">Chọn bộ màu bạn thích. Áp dụng ngay và lưu riêng trên máy này.</div>
          <div class="theme-grid" id="theme-pick"></div>
        </div>

        <form class="card" id="set-store">
          <div class="card-title">Thông tin cửa hàng &amp; hóa đơn</div>
          <div class="form-grid">
            <label class="field full"><span>Tên cửa hàng</span><input class="input" name="store_name" value="${esc(s.store_name)}"></label>
            <label class="field full"><span>Địa chỉ</span><input class="input" name="store_address" value="${esc(s.store_address)}"></label>
            <label class="field"><span>Số điện thoại</span><input class="input" name="store_phone" value="${esc(s.store_phone)}">
              <span class="field-hint">Nhiều số: cách nhau bằng “ - ” hoặc dấu phẩy, mỗi số in một dòng. Vd: 0780.40.40.47 (Hoàng Vũ) - 0933.303.125 (Gia Linh)</span></label>
            <label class="field"><span>Tiêu đề hóa đơn</span><input class="input" name="invoice_title" value="${esc(s.invoice_title)}"></label>
            <label class="field full"><span>Lời chào cuối hóa đơn</span><input class="input" name="invoice_footer" value="${esc(s.invoice_footer)}"></label>
            <label class="check field full"><input type="checkbox" name="track_stock"${s.track_stock === '1' ? ' checked' : ''}> Theo dõi tồn kho (bán hàng trừ kho, cảnh báo hết hàng, phiếu nhập hàng)</label>
            <label class="field" data-stock-only><span>Ngưỡng cảnh báo sắp hết hàng</span><input class="input" name="low_stock" type="number" min="0" value="${esc(s.low_stock)}"></label>
          </div>
          ${templateFields(s)}
          <div class="form-grid" style="margin-top:12px">
            <div class="field full"><span>Máy in trên thiết bị này</span>
              <div class="row"><span id="printer-now" class="grow small"></span><button class="btn btn-sm" type="button" id="printer-setup">Cài đặt máy in</button></div>
              <span class="field-hint">Kết nối qua WiFi/LAN, Bluetooth, cáp USB hoặc cổng COM. Mỗi máy tính / điện thoại cài riêng.</span></div>
          </div>
          <div class="row" style="margin-top:14px"><span class="spacer"></span>
            <button class="btn" type="button" id="tpl-test">Lưu &amp; in thử bill mẫu</button>
            <button class="btn btn-primary">Lưu cài đặt</button></div>
        </form>

        <div class="card">
          <div class="card-title">Mã QR chuyển khoản <button class="btn btn-sm btn-primary" id="qr-add" type="button">+ Thêm mã QR</button></div>
          <div class="small muted" style="margin-bottom:12px">Lưu nhiều ảnh QR ngân hàng. Khi khách chọn chuyển khoản, chọn mã QR để in trực tiếp lên hóa đơn.</div>
          <div class="qr-list" id="qr-list"></div>
        </div>

        <div class="card">
          <div class="card-title">Tài khoản <button class="btn btn-sm btn-primary" id="user-add" type="button">+ Thêm tài khoản</button></div>
          <div class="small muted" style="margin-bottom:10px">Chủ cửa hàng có toàn quyền. Nhân viên bán hàng chỉ bán hàng, in hóa đơn, thu tiền, thêm/sửa khách hàng:
            không xóa dữ liệu, không sửa giá, không xem báo cáo, nhập hàng và cài đặt.</div>
          <div id="user-list" class="user-list"></div>
        </div>

        <div class="card">
          <div class="card-title">Cầu nối in (máy in WiFi / LAN khi chạy trên Render)</div>
          <div id="agent-box"><div class="small muted">Đang tải…</div></div>
        </div>

        <!-- Ẩn theo yêu cầu: đồng bộ Google Sheet, sao lưu và khôi phục vẫn chạy ngầm; bỏ "hidden" để hiện lại. -->
        <div class="card" id="data-card" hidden>
          <div class="card-title">Dữ liệu</div>
          <div id="sync-box"></div>
          <div class="small bold" style="margin:4px 0 6px">Sao lưu và khôi phục</div>
          <div class="row" style="flex-wrap:wrap">
            <a class="btn" href="/api/backup" download><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>Tải bản sao lưu (.db)</a>
            <button class="btn" type="button" id="bk-excel"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13l4 5M12 13l-4 5"/></svg>Xuất Excel toàn bộ</button>
            <button class="btn" type="button" id="bk-restore"><svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/></svg>Khôi phục từ bản sao lưu…</button>
            <input type="file" id="bk-file" accept=".db,.sqlite,.sqlite3" hidden>
          </div>
          <div class="small muted" style="margin-top:6px">File .db dùng để khôi phục; file Excel để xem hoặc lưu trữ, không dùng để khôi phục.</div>
        </div>
      </div>
      <div class="card" style="position:sticky;top:16px">
        <div class="card-title">Xem trước bill <span class="small muted" id="set-paper"></span></div>
        <div class="paper-preview" id="set-preview"></div>
      </div>
    </div>`;

  const form = $('#set-store', el);
  const preview = () => {
    const tmp = { ...store.settings, ...formSettings(form) };
    const spec = paperSpec(tmp);
    for (const f of $$('[data-custom]', form)) f.hidden = spec.key !== 'custom';
    $('#set-paper', el).textContent = `· cuộn ${spec.paper}mm, vùng in ${spec.print}mm (${spec.dots} điểm)`;
    $('#set-preview', el).innerHTML = renderInvoice(sampleOrder(), { settings: tmp });
  };
  form.addEventListener('input', preview);
  form.addEventListener('change', preview);
  const save = async () => {
    store.settings = await api.put('/api/settings', formSettings(form));
    $('#brand-name').textContent = store.settings.store_name || 'HV PLASTICS';
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await save(); toast('Đã lưu cài đặt'); } catch (err) { toast(err.message, 'error'); }
  });
  $('#tpl-test', el).onclick = async () => {
    try { await save(); } catch (err) { return toast(err.message, 'error'); }
    await printOrder(sampleOrder(), { ask: false });
  };
  preview();
  $('#qr-add', el).onclick = () => openQr(null);
  const showPrinter = () => {
    const c = getConfig();
    const detail = c.type === 'network' ? (c.host ? ` · ${c.host}:${c.port || 9100}` : ' · chưa nhập IP') : ['bluetooth', 'usb', 'serial'].includes(c.type) ? ` · ${c.deviceName || 'chưa chọn thiết bị'}` : '';
    $('#printer-now', el).innerHTML = `<b>${esc(PRINTER_TYPES[c.type].short)}</b><span class="muted">${esc(detail)}</span>`;
  };
  showPrinter();
  $('#printer-setup', el).onclick = () => openPrinterSetup(showPrinter);
  renderAgent();
  $('#bk-excel', el).onclick = exportAll;
  $('#user-add', el).onclick = () => openUser(null);
  renderUsers();
  $('#bk-restore', el).onclick = () => $('#bk-file', el).click();
  $('#bk-file', el).onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) restoreBackup(f); };
  renderQr();
  renderTheme();
  renderSync(store.sync);
  const restored = sessionStorage.getItem('hv-restored');
  if (restored) {
    sessionStorage.removeItem('hv-restored');
    toast(`Đã khôi phục dữ liệu. Bản dữ liệu cũ được lưu ở ${restored}`, 'success');
  }
  if (store.sync?.enabled) api.get('/api/sync').then(renderSync).catch(() => {});
}

function renderTheme() {
  const accent = getAccent();
  const mode = getMode();
  $('#mode-pick', root).innerHTML = Object.entries(MODES)
    .map(([k, v]) => `<button type="button" data-mode="${k}" class="${k === mode ? 'active' : ''}">${v}</button>`).join('');
  $('#theme-pick', root).innerHTML = Object.entries(ACCENTS).map(([k, t]) => {
    const [primary, bg, surface] = t.swatch;
    return `<button type="button" class="theme-opt${k === accent ? ' active' : ''}" data-accent="${k}" aria-pressed="${k === accent}">
      <div class="theme-prev" style="background:${bg}">
        <i class="tp-side" style="background:${surface}"></i>
        <span class="tp-main" style="background:${surface};border-radius:4px"><i class="tp-line" style="width:70%"></i><i class="tp-line" style="width:45%"></i><i class="tp-btn" style="background:${primary}"></i></span>
      </div>
      <div class="t-name">${esc(t.label)}</div><div class="t-desc">${esc(t.desc)}</div>
    </button>`;
  }).join('');
  $('#theme-pick', root).onclick = (e) => {
    const b = e.target.closest('[data-accent]');
    if (!b) return;
    setAccent(b.dataset.accent);
    renderTheme();
  };
  $('#mode-pick', root).onclick = (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    setMode(b.dataset.mode);
    renderTheme();
  };
}

// ---------- tài khoản ----------
const ROLE_INFO = {
  owner: { label: 'Chủ cửa hàng', badge: 'badge-info' },
  staff: { label: 'Nhân viên bán hàng', badge: '' },
};
let users = { users: [], main: '', authEnabled: true };

async function renderUsers() {
  const box = root && $('#user-list', root);
  if (!box) return;
  try { users = await api.get('/api/users'); } catch (e) { box.innerHTML = `<div class="small text-bad">${esc(e.message)}</div>`; return; }
  const me = store.user || {};
  box.innerHTML = (users.authEnabled ? '' : `<div class="small text-warn" style="margin-bottom:8px">Đăng nhập đang tắt (chưa đặt <span class="mono">APP_PASSWORD</span>):
      ai mở ứng dụng cũng có toàn quyền. Đặt <span class="mono">APP_PASSWORD</span> để bật đăng nhập và dùng các tài khoản dưới đây.</div>`)
    + `<div class="row"><div class="grow"><div class="bold">${esc(users.main)}</div><div class="small muted">Tài khoản chính, đặt trong biến môi trường APP_USER / APP_PASSWORD</div></div>
      <span class="badge badge-info">Chủ cửa hàng</span></div>`
    + users.users.map((u) => `<div class="row" data-id="${u.id}">
      <div class="grow"><div class="bold">${esc(u.name || u.username)}${u.id === me.id ? ' <span class="small muted">(bạn)</span>' : ''}</div>
        <div class="small muted mono">${esc(u.username)}</div></div>
      ${u.active ? '' : '<span class="badge badge-bad">Đã khóa</span>'}
      <span class="badge ${ROLE_INFO[u.role].badge}">${ROLE_INFO[u.role].label}</span>
      <button class="btn btn-sm" data-edit type="button">Sửa</button>
      ${u.id === me.id ? '' : '<button class="btn btn-sm btn-ghost btn-danger" data-del type="button">Xóa</button>'}</div>`).join('')
    + (users.users.length ? '' : '<div class="small muted" style="padding-top:8px">Chưa có tài khoản nào khác.</div>');
  box.onclick = async (e) => {
    const row = e.target.closest('[data-id]');
    const u = row && users.users.find((x) => x.id === Number(row.dataset.id));
    if (!u) return;
    if (e.target.closest('[data-edit]')) openUser(u);
    if (e.target.closest('[data-del]')) {
      const ok = await confirmBox(`Xóa tài khoản “${u.name || u.username}” (${u.username})?`, {
        title: 'Xác nhận xóa tài khoản', okLabel: 'Xóa tài khoản', danger: true,
        details: [`Quyền: ${ROLE_INFO[u.role].label}`, 'Người dùng này bị đăng xuất ngay và không đăng nhập lại được.', 'Đơn hàng và dữ liệu họ đã tạo vẫn giữ nguyên.'],
        note: 'Muốn tạm ngừng mà vẫn giữ tài khoản, hãy bấm Sửa và chọn “Khóa tài khoản”.',
      });
      if (!ok) return;
      try { await api.del('/api/users/' + u.id); toast('Đã xóa tài khoản ' + u.username); renderUsers(); } catch (err) { toast(err.message, 'error'); }
    }
  };
}

function openUser(u) {
  const isMe = u && u.id === store.user?.id;
  const body = document.createElement('form');
  body.className = 'stack';
  body.autocomplete = 'off';
  body.innerHTML = `
    <label class="field"><span>Họ tên</span><input class="input" name="name" value="${esc(u?.name || '')}" placeholder="vd: Lan"></label>
    <label class="field"><span>Tên đăng nhập</span><input class="input mono" name="username" value="${esc(u?.username || '')}" ${u ? 'readonly' : 'required'}
      autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="vd: lan"></label>
    <div class="field"><span>Quyền</span>
      <div class="seg" data-role>${Object.entries(ROLE_INFO).map(([k, v]) => `<button type="button" data-r="${k}" class="${(u?.role || 'staff') === k ? 'active' : ''}"${isMe ? ' disabled' : ''}>${v.label}</button>`).join('')}</div></div>
    <label class="field"><span>${u ? 'Mật khẩu mới (để trống nếu không đổi)' : 'Mật khẩu'}</span>
      <input class="input" name="password" type="password" autocomplete="new-password" minlength="6" ${u ? '' : 'required'} placeholder="Ít nhất 6 ký tự"></label>
    ${u && !isMe ? `<label class="check"><input type="checkbox" name="locked" ${u.active ? '' : 'checked'}> Khóa tài khoản (không cho đăng nhập)</label>` : ''}
    ${u ? '<div class="small muted">Đổi mật khẩu, đổi quyền hoặc khóa tài khoản sẽ đăng xuất người này trên mọi máy.</div>' : ''}`;
  let role = u?.role || 'staff';
  $('[data-role]', body).onclick = (e) => {
    const b = e.target.closest('[data-r]');
    if (!b || b.disabled) return;
    role = b.dataset.r;
    $$('[data-r]', body).forEach((x) => x.classList.toggle('active', x === b));
  };
  modal({
    title: u ? 'Sửa tài khoản' : 'Thêm tài khoản',
    body,
    actions: [
      { label: 'Hủy' },
      {
        label: u ? 'Lưu thay đổi' : 'Tạo tài khoản', cls: 'btn-primary', onClick: async () => {
          if (!body.reportValidity()) return false;
          const data = { name: body.name.value, role, password: body.password.value };
          if (u) {
            if (body.locked) data.active = !body.locked.checked;
            await api.put('/api/users/' + u.id, data);
            toast('Đã lưu tài khoản ' + u.username);
          } else {
            const created = await api.post('/api/users', { ...data, username: body.username.value });
            toast('Đã tạo tài khoản ' + created.username);
          }
          renderUsers();
        },
      },
    ],
  });
  body.addEventListener('submit', (e) => e.preventDefault());
}

// ---------- cầu nối in ----------
async function renderAgent() {
  const box = root && $('#agent-box', root);
  if (!box) return;
  let a;
  try { a = await api.get('/api/printer/agent'); } catch (e) { box.innerHTML = `<div class="small text-bad">${esc(e.message)}</div>`; return; }
  const seen = a.lastSeen ? new Date(a.lastSeen).toLocaleString('vi-VN') : 'chưa từng';
  box.innerHTML = `
    <div class="small muted" style="margin-bottom:8px">${a.hosted
      ? 'Ứng dụng đang chạy trên Internet nên không tự nối được máy in WiFi/LAN trong cửa hàng. Chạy chương trình nhỏ “Cầu nối in” trên một máy tính Windows ở cửa hàng (cùng mạng với máy in): nó nhận lệnh in từ đây và chuyển tới máy in. In Bluetooth / cáp USB không cần cầu nối.'
      : 'Ứng dụng đang chạy trên máy trong cửa hàng nên in WiFi/LAN trực tiếp, không cần cầu nối. Chỉ cần khi deploy lên Render.'}</div>
    <div class="row" style="margin-bottom:10px">${a.online
      ? `<span class="badge badge-ok">Đang chạy</span><span class="small">trên máy <b>${esc(a.name || '?')}</b></span>`
      : `<span class="badge${a.hosted ? ' badge-warn' : ''}">Chưa chạy</span><span class="small muted">Lần kết nối gần nhất: ${esc(seen)}</span>`}
      <span class="spacer"></span><button class="btn btn-sm btn-ghost" type="button" data-agent-refresh>Làm mới</button></div>
    <div class="row" style="flex-wrap:wrap">
      <a class="btn" href="/api/printer/agent/download" download><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>Tải Cầu nối in (.zip)</a>
      <button class="btn btn-ghost btn-danger" type="button" data-agent-token>Tạo mã mới</button>
    </div>
    <ol class="small muted agent-steps">
      <li>Cài <b>Node.js</b> bản LTS (nodejs.org) trên máy tính ở cửa hàng.</li>
      <li>Giải nén file vừa tải vào chỗ cố định (vd: C:\CauNoiIn), bấm đúp <b>Cai tu chay khi bat may.bat</b>. Cầu nối chạy ngầm ngay và tự chạy mỗi khi bật máy; ô trên hiện “Đang chạy” là xong.</li>
      <li>Trên máy bán hàng: Cài đặt máy in › <b>WiFi / LAN</b> › nhập IP máy in › In thử.</li>
    </ol>`;
  box.onclick = async (e) => {
    if (e.target.closest('[data-agent-refresh]')) renderAgent();
    if (e.target.closest('[data-agent-token]')) {
      const ok = await confirmBox('Tạo mã cầu nối mới?', {
        title: 'Tạo mã cầu nối mới', okLabel: 'Tạo mã mới', danger: true,
        details: ['Cầu nối in đang chạy (nếu có) sẽ ngừng nhận lệnh in ngay.', 'Cần tải lại gói Cầu nối in và chạy lại trên máy ở cửa hàng.'],
        note: 'Dùng khi file config.json bị lộ hoặc máy tính chạy cầu nối bị mất.',
      });
      if (!ok) return;
      try { await api.post('/api/printer/agent/token'); toast('Đã tạo mã mới. Hãy tải lại Cầu nối in.'); renderAgent(); } catch (err) { toast(err.message, 'error'); }
    }
  };
}

// ---------- sao lưu / khôi phục ----------
const TABLE_NAMES = {
  products: 'Sản phẩm', product_columns: 'Cột sản phẩm', stock_moves: 'Xuất nhập kho', orders: 'Đơn hàng', order_items: 'Chi tiết đơn',
  order_payments: 'Lần thu tiền', customers: 'Khách hàng', bank_qr: 'Mã QR', settings: 'Cài đặt',
  stock_receipts: 'Phiếu nhập', stock_receipt_items: 'Chi tiết phiếu nhập',
};

async function exportAll() {
  if (!window.XLSX) return toast('Thư viện Excel chưa tải xong', 'error');
  try {
    const tables = await api.get('/api/backup/tables');
    const wb = XLSX.utils.book_new();
    const used = new Set();
    for (const t of tables) {
      let name = (TABLE_NAMES[t.name] || t.name).slice(0, 31);
      while (used.has(name)) name = name.slice(0, 28) + '_' + used.size;
      used.add(name);
      const rows = t.rows.map((r) => r.map((v) => (typeof v === 'string' && v.length > 32000 ? '(dữ liệu ảnh, bỏ qua)' : v)));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([t.columns, ...rows]), name);
    }
    const stamp = new Date().toISOString().slice(0, 10);
    download(`hv-store-du-lieu-${stamp}.xlsx`, new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })]));
  } catch (e) { toast(e.message, 'error'); }
}

async function restoreBackup(file) {
  let info;
  toast('Đang kiểm tra file sao lưu…');
  try {
    const res = await fetch('/api/restore/upload?name=' + encodeURIComponent(file.name), {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
    });
    info = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(info.error || `Lỗi máy chủ (${res.status})`);
  } catch (e) { return toast(e.message, 'error'); }
  const { backup: b, current: c } = info;
  const n = (v) => new Intl.NumberFormat('vi-VN').format(v || 0);
  const line = (label, cur, bak) => `<tr><td>${label}</td><td class="num">${cur}</td><td class="num${cur !== bak ? ' bold' : ''}">${bak}</td></tr>`;
  const html = `<table class="cf-items" style="margin-top:10px">
      <thead><tr><th></th><th class="num">Hiện tại</th><th class="num">Bản sao lưu</th></tr></thead>
      <tbody>
        ${line('Sản phẩm', n(c.counts.products), n(b.counts.products))}
        ${line('Đơn hàng', n(c.counts.orders), n(b.counts.orders))}
        ${line('Khách hàng', n(c.counts.customers), n(b.counts.customers))}
        ${line('Lần thu tiền', n(c.counts.payments), n(b.counts.payments))}
        ${line('Phiếu nhập', n(c.counts.receipts), n(b.counts.receipts))}
        ${line('Mã QR', n(c.counts.qr), n(b.counts.qr))}
        ${line('Đơn gần nhất', c.last_order_at ? esc(fmtDate(c.last_order_at)) : '—', b.last_order_at ? esc(fmtDate(b.last_order_at)) : '—')}
      </tbody></table>`;
  const ok = await confirmBox(`Thay toàn bộ dữ liệu hiện tại bằng bản sao lưu "${info.name || file.name}" (${(info.size / 1024).toFixed(0)} KB)?`, {
    title: 'Khôi phục dữ liệu',
    okLabel: 'Khôi phục',
    danger: true,
    html,
    details: [
      'Mọi đơn hàng, sản phẩm, khách hàng, cài đặt hiện tại sẽ bị thay bằng nội dung của bản sao lưu.',
      'Dữ liệu hiện tại được tự động lưu thành một file an toàn trong thư mục dữ liệu trên máy chủ.',
      ...(store.sync?.enabled ? ['Google Sheet sẽ được ghi đè theo dữ liệu vừa khôi phục.'] : []),
    ],
    note: 'Các máy khác đang mở ứng dụng cần tải lại trang sau khi khôi phục.',
  });
  if (!ok) { api.del('/api/restore/' + info.token).catch(() => {}); return; }
  try {
    const r = await api.post('/api/restore/' + info.token);
    sessionStorage.setItem('hv-restored', r.safety);
    location.reload();
  } catch (e) { toast(e.message, 'error'); }
}

function renderSync(sync) {
  const box = root && $('#sync-box', root);
  if (!box) return;
  store.sync = sync;
  if (!sync?.enabled) {
    box.innerHTML = `<div class="small muted" style="margin-bottom:10px">Toàn bộ dữ liệu lưu trong file SQLite trên máy chủ (thư mục <span class="mono">data/store.db</span>). Nên tải bản sao lưu định kỳ.</div>`;
    return;
  }
  const when = sync.lastSyncAt ? new Date(sync.lastSyncAt).toLocaleString('vi-VN') : 'chưa có';
  const state = sync.error
    ? `<span class="badge badge-bad">Lỗi đồng bộ</span> <span class="small">${esc(sync.error)}</span>`
    : sync.pending ? '<span class="badge badge-warn">Đang chờ lưu…</span>' : '<span class="badge badge-ok">Đã lưu</span>';
  box.innerHTML = `
    <div class="small muted" style="margin-bottom:8px">Dữ liệu được lưu bền vững vào Google Sheet, tự đồng bộ vài giây sau mỗi thay đổi.
      Chỉ xem trên Sheet, không sửa trực tiếp: thay đổi trên Sheet sẽ bị ứng dụng ghi đè.</div>
    <div class="row" style="margin-bottom:10px">${state}<span class="small muted">Lần lưu gần nhất: ${esc(when)}</span></div>
    <div class="row" style="margin-bottom:10px">
      <a class="btn" href="${esc(sync.sheetUrl)}" target="_blank" rel="noopener">Mở Google Sheet</a>
      <button class="btn" type="button" id="sync-now">Lưu ngay</button>
    </div>`;
  $('#sync-now', box).onclick = async (e) => {
    e.target.disabled = true;
    try {
      const s = await api.post('/api/sync');
      renderSync(s);
      toast(s.error ? 'Đồng bộ lỗi: ' + s.error : 'Đã lưu lên Google Sheet', s.error ? 'error' : undefined);
    } catch (err) { toast(err.message, 'error'); e.target.disabled = false; }
  };
}

function renderQr() {
  const box = $('#qr-list', root);
  box.innerHTML = store.qr.length
    ? store.qr.map((q) => `<div class="qr-card${q.is_default ? ' is-default' : ''}" data-id="${q.id}">
        <div class="qr-opt qr-static" title="${esc(qrTitle(q))}" data-zoom>${qrCardBody(q)}</div>
        <div class="row"><button class="btn btn-sm" data-edit>Sửa</button>${q.is_default ? '' : '<button class="btn btn-sm" data-default>Đặt mặc định</button>'}<span class="spacer"></span><button class="btn btn-sm btn-ghost btn-danger" data-del>Xóa</button></div>
      </div>`).join('')
    : '<div class="muted small">Chưa có mã QR nào.</div>';
  box.onclick = async (e) => {
    const card = e.target.closest('[data-id]');
    if (!card) return;
    const q = store.qr.find((x) => x.id === Number(card.dataset.id));
    try {
      if (e.target.closest('[data-edit]')) return openQr(q);
      if (e.target.closest('.qr-thumb') && q.image) return zoomQr(q);
      if (e.target.closest('[data-default]')) { await api.put(`/api/qr/${q.id}`, { ...q, image: null, is_default: true }); await store.reloadQr(); renderQr(); }
      if (e.target.closest('[data-del]')) {
        if (!(await confirmDeleteQr(q))) return;
        await api.del(`/api/qr/${q.id}`); await store.reloadQr(); renderQr(); toast('Đã xóa mã QR');
      }
    } catch (err) { toast(err.message, 'error'); }
  };
}

/** Hỏi lại trước khi xóa mã QR: hiện thẻ QR, số đơn đang dùng, mã sẽ thành mặc định thay thế. */
function confirmDeleteQr(q) {
  const others = store.qr.filter((x) => x.id !== q.id);
  const next = q.is_default ? others[0] : null;
  const used = Number(q.order_count) || 0;
  const unpaid = Number(q.unpaid_count) || 0;
  const warn = [];
  if (unpaid) warn.push(`Có <b>${unpaid}</b> đơn chưa thanh toán dùng mã này: in lại các hóa đơn đó sẽ không còn ảnh QR để khách quét.`);
  if (q.is_default) warn.push(next ? `Đây là mã mặc định. Sau khi xóa, “<b>${esc(next.label)}</b>” sẽ thành mã mặc định.` : 'Đây là mã QR duy nhất: đơn chuyển khoản mới sẽ không có QR để in.');
  const notes = [
    used ? `${used} hóa đơn đã lưu dùng mã này sẽ không còn hiển thị ảnh QR khi xem hoặc in lại (số tiền, trạng thái không đổi).` : 'Chưa có hóa đơn nào dùng mã này.',
    'Thao tác không hoàn tác được: muốn dùng lại phải tải ảnh QR lên lần nữa.',
  ];
  return confirmBox(`Xóa mã QR “${q.label}”?`, {
    title: 'Xác nhận xóa mã QR',
    okLabel: 'Xóa mã QR',
    cancelLabel: 'Giữ lại mã',
    danger: true,
    html: `<div class="qr-opt qr-static cf-qr">${qrCardBody(q)}</div>
      ${warn.length ? `<div class="cf-warn">${warn.join('<br>')}</div>` : ''}
      <ul class="confirm-list">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`,
  });
}

function zoomQr(q) {
  modal({
    title: q.label,
    body: `<div style="text-align:center"><img src="${esc(q.image)}" alt="" style="width:280px;max-width:100%;background:#fff;border-radius:8px;padding:8px">
      <div class="small" style="margin-top:8px">${esc([q.bank, q.account_no, q.account_name].filter(Boolean).join(' · '))}</div></div>`,
    actions: [{ label: 'Đóng', cls: 'btn-primary' }],
  });
}

function openQr(q) {
  let image = null;
  const body = document.createElement('form');
  body.className = 'form-grid';
  body.innerHTML = `
    <label class="field full"><span>Tên gợi nhớ *</span><input class="input" name="label" value="${esc(q?.label || '')}" placeholder="vd: MB Bank - Chị Hà" required></label>
    <label class="field"><span>Ngân hàng</span><input class="input" name="bank" value="${esc(q?.bank || '')}"></label>
    <label class="field"><span>Số tài khoản</span><input class="input" name="account_no" value="${esc(q?.account_no || '')}"></label>
    <label class="field full"><span>Chủ tài khoản</span><input class="input" name="account_name" value="${esc(q?.account_name || '')}"></label>
    <label class="field full"><span>Ảnh mã QR ${q ? '(bỏ trống nếu giữ ảnh cũ)' : '*'}</span><input class="input" type="file" name="file" accept="image/*" style="padding-top:5px"></label>
    <div class="full" style="text-align:center"><img id="qr-prev" src="${esc(q?.image || '')}" style="max-width:200px;${q?.image ? '' : 'display:none'};background:#fff;border-radius:8px" alt=""></div>
    <label class="check full"><input type="checkbox" name="is_default" ${q?.is_default ? 'checked' : ''}> Dùng làm mã mặc định</label>`;
  body.file.onchange = async () => {
    const f = body.file.files[0];
    if (!f) return;
    try {
      image = await shrinkImage(f, 800);
      $('#qr-prev', body).src = image;
      $('#qr-prev', body).style.display = '';
    } catch { toast('Không đọc được ảnh', 'error'); }
  };
  body.addEventListener('submit', (e) => e.preventDefault());
  modal({
    title: q ? 'Sửa mã QR' : 'Thêm mã QR',
    body,
    actions: [
      { label: 'Hủy' },
      {
        label: 'Lưu', cls: 'btn-primary', onClick: async () => {
          const data = { label: body.label.value, bank: body.bank.value, account_no: body.account_no.value, account_name: body.account_name.value, is_default: body.is_default.checked, image };
          if (q) await api.put(`/api/qr/${q.id}`, data); else await api.post('/api/qr', data);
          await store.reloadQr();
          renderQr();
          toast('Đã lưu mã QR');
        },
      },
    ],
  });
}

// Thu nhỏ ảnh để lưu gọn trong SQLite, giữ nét cho mã QR.
function shrinkImage(file, max) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.imageSmoothingEnabled = scale < 1;
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}
