'use strict';
// Cài app iPhone HV Plastics không cần máy tính (phân phối Ad-hoc của Apple):
//   /ios                    trang cài đặt (mở bằng Safari trên iPhone)
//   /ios/manifest.plist     mô tả app cho trình cài đặt của iPhone (itms-services)
//   /ios/HVPlastics.ipa     file app đã ký Ad-hoc (đặt ở ios/dist/HVPlastics.ipa trong project)
//   /ios/udid.mobileconfig  hồ sơ "Profile Service": iPhone gửi mã máy (UDID) về /ios/udid
//   /ios/udid/<mã>          trang hiện UDID vừa nhận để chủ cửa hàng thêm vào ios/devices.txt
// Các đường dẫn này không cần đăng nhập: trình cài đặt và hồ sơ của iPhone không gửi cookie.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const IPA = path.join(ROOT, 'ios', 'dist', 'HVPlastics.ipa');
const BUNDLE_ID = 'vn.hvplastics.store';
const APP_TITLE = 'HV Plastics';
const UDID_TTL = 60 * 60 * 1000;
const received = new Map(); // mã ngẫu nhiên → { udid, product, version, name, at }

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function baseUrl(req) {
  const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim() === 'https' ? 'https' : 'http';
  const host = String(req.headers.host || 'localhost').replace(/[^A-Za-z0-9.:\-[\]]/g, '');
  return `${proto}://${host}`;
}

function page(title, body) {
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>
body{font:16px/1.5 -apple-system,"Segoe UI",sans-serif;margin:0;padding:24px 18px 40px;max-width:560px;margin:auto;color:#1a1a1a;background:#f6f6f6}
h1{font-size:22px;margin:0 0 4px}.muted{color:#666;font-size:14px}
.card{background:#fff;border-radius:14px;padding:16px;margin:16px 0;box-shadow:0 1px 4px rgba(0,0,0,.06)}
.btn{display:block;text-align:center;padding:14px;border-radius:12px;background:#111;color:#fff;text-decoration:none;font-weight:600;margin-top:12px;border:0;width:100%;font-size:16px}
.btn.alt{background:#fff;color:#111;border:1px solid #ccc}
ol{padding-left:20px;margin:8px 0}li{margin:4px 0}
code{display:block;word-break:break-all;background:#f0f0f0;padding:10px;border-radius:8px;font:15px ui-monospace,Menlo,monospace;user-select:all}
.warn{background:#fff7e0;border:1px solid #f2d27a}
</style></head><body>${body}</body></html>`;
}

function send(res, status, type, body, extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
}

function installPage(req, res) {
  const base = baseUrl(req);
  const has = fs.existsSync(IPA);
  const ios = /iPhone|iPad|iPod/.test(req.headers['user-agent'] || '');
  const link = `itms-services://?action=download-manifest&url=${encodeURIComponent(`${base}/ios/manifest.plist`)}`;
  const body = `<h1>App iPhone HV Plastics</h1>
<div class="muted">Bán hàng và in bill thẳng tới máy in WiFi / LAN của cửa hàng.</div>
${ios ? '' : '<div class="card warn">Mở trang này bằng <b>Safari trên iPhone</b> để cài app.</div>'}
<div class="card"><b>1. Cài app</b>
${has ? `<ol><li>Bấm nút dưới, chọn <b>Cài đặt</b>. Ra màn hình chính chờ biểu tượng HV tải xong.</li>
<li>iOS 16 trở lên, lần đầu: Cài đặt › Quyền riêng tư &amp; Bảo mật › <b>Chế độ nhà phát triển</b> › bật, máy khởi động lại rồi bấm Bật.</li>
<li>Mở app, đăng nhập. Lần đầu in, bấm <b>Cho phép</b> khi iPhone hỏi quyền Mạng cục bộ.</li></ol>
<a class="btn" href="${esc(link)}">Cài app HV Plastics</a>
<div class="muted" style="margin-top:8px">Chỉ cài được trên iPhone đã đăng ký mã máy (bước 2). Báo "Không thể cài đặt" nghĩa là máy chưa được đăng ký.</div>`
    : '<div class="muted">Chưa có bản app. Chủ cửa hàng build app trên GitHub rồi đưa file vào project (xem ios/README.md).</div>'}
</div>
<div class="card"><b>2. iPhone mới? Lấy mã máy (UDID)</b>
<ol><li>Bấm nút dưới, chọn <b>Cho phép</b> để tải hồ sơ.</li>
<li>Vào <b>Cài đặt</b> › bấm dòng <b>Đã tải về hồ sơ</b> ở trên cùng › <b>Cài đặt</b>, nhập mật mã. (Hồ sơ chỉ đọc mã máy, không cài gì lên iPhone.)</li>
<li>Safari tự mở trang hiện mã máy: gửi mã đó cho chủ cửa hàng.</li></ol>
<a class="btn alt" href="/ios/udid.mobileconfig">Lấy mã máy (UDID)</a></div>`;
  send(res, 200, 'text/html; charset=utf-8', page('Cài app HV Plastics', body));
}

function manifest(req, res) {
  if (!fs.existsSync(IPA)) return send(res, 404, 'text/plain; charset=utf-8', 'Chưa có file app');
  const base = baseUrl(req);
  const version = String(fs.statSync(IPA).mtimeMs | 0);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>items</key><array><dict>
<key>assets</key><array><dict><key>kind</key><string>software-package</string><key>url</key><string>${esc(`${base}/ios/HVPlastics.ipa?v=${version}`)}</string></dict></array>
<key>metadata</key><dict><key>bundle-identifier</key><string>${BUNDLE_ID}</string><key>bundle-version</key><string>1.0.0</string>
<key>kind</key><string>software</string><key>title</key><string>${APP_TITLE}</string></dict>
</dict></array></dict></plist>`;
  send(res, 200, 'text/xml; charset=utf-8', xml);
}

function ipa(req, res) {
  fs.stat(IPA, (err, st) => {
    if (err) return send(res, 404, 'text/plain; charset=utf-8', 'Chưa có file app');
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
    fs.createReadStream(IPA).pipe(res);
  });
}

function udidProfile(req, res) {
  const base = baseUrl(req);
  const uuid = crypto.randomUUID().toUpperCase();
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><dict>
<key>URL</key><string>${esc(`${base}/ios/udid`)}</string>
<key>DeviceAttributes</key><array><string>UDID</string><string>PRODUCT</string><string>VERSION</string><string>DEVICE_NAME</string></array>
</dict>
<key>PayloadOrganization</key><string>HV Plastics</string>
<key>PayloadDisplayName</key><string>HV Plastics - Lấy mã máy</string>
<key>PayloadDescription</key><string>Chỉ đọc mã máy (UDID) để đăng ký cài app HV Plastics. Không cài đặt gì lên iPhone.</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadUUID</key><string>${uuid}</string>
<key>PayloadIdentifier</key><string>vn.hvplastics.udid</string>
<key>PayloadType</key><string>Profile Service</string>
</dict></plist>`;
  send(res, 200, 'application/x-apple-aspen-config', xml, { 'Content-Disposition': 'attachment; filename="HVPlastics-UDID.mobileconfig"' });
}

function readRaw(req, max = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { reject(Object.assign(new Error('Dữ liệu quá lớn'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function udidReceive(req, res) {
  // iPhone gửi plist có chữ ký (CMS); nội dung plist nằm nguyên văn bên trong nên đọc thẳng bằng biểu thức.
  const text = (await readRaw(req)).toString('latin1');
  const get = (key) => (text.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]{1,100})</string>`)) || [])[1] || '';
  const udid = get('UDID').trim();
  if (!/^[0-9A-Fa-f-]{24,40}$/.test(udid)) return send(res, 400, 'text/plain; charset=utf-8', 'Không đọc được mã máy');
  const now = Date.now();
  for (const [k, v] of received) if (now - v.at > UDID_TTL) received.delete(k);
  const token = crypto.randomBytes(9).toString('base64url');
  const name = Buffer.from(get('DEVICE_NAME'), 'latin1').toString('utf8');
  received.set(token, { udid, product: get('PRODUCT'), version: get('VERSION'), name, at: now });
  // Apple yêu cầu trả 301 để Safari mở trang kết quả.
  res.writeHead(301, { Location: `/ios/udid/${token}`, 'Cache-Control': 'no-store' });
  res.end();
}

function udidResult(res, token) {
  const r = received.get(token);
  if (!r) return send(res, 404, 'text/html; charset=utf-8', page('Mã máy', '<h1>Hết hạn</h1><p>Trang này chỉ xem được trong 1 giờ. Lấy lại mã máy ở <a href="/ios">/ios</a>.</p>'));
  const label = (r.name || r.product || 'iPhone').replace(/[\t\r\n]/g, ' ').slice(0, 50);
  const body = `<h1>Mã máy của iPhone này</h1>
<div class="muted">${esc(r.product)} · iOS ${esc(r.version)}</div>
<div class="card"><b>UDID</b><code>${esc(r.udid)}</code>
<div style="margin-top:12px"><b>Dòng thêm vào ios/devices.txt</b></div><code>${esc(r.udid)}  ${esc(label)}</code>
<button class="btn" type="button" onclick="navigator.clipboard.writeText(${esc(JSON.stringify(`${r.udid}  ${label}`))}).then(()=>this.textContent='Đã sao chép')">Sao chép</button></div>
<div class="card"><ol><li>Gửi dòng trên cho chủ cửa hàng (Zalo…).</li>
<li>Chủ cửa hàng thêm vào <b>ios/devices.txt</b>, build lại app trên GitHub và cập nhật file app.</li>
<li>Sau đó mở lại <a href="/ios">trang cài app</a> trên iPhone này để cài.</li></ol>
<div class="muted">Có thể xóa hồ sơ: Cài đặt › Cài đặt chung › Quản lý VPN &amp; Thiết bị (thường iPhone tự bỏ hồ sơ này).</div></div>`;
  send(res, 200, 'text/html; charset=utf-8', page('Mã máy iPhone', body));
}

/** Xử lý các đường dẫn /ios…; trả về true nếu đã xử lý. */
async function handle(req, res, pathname) {
  if (pathname !== '/ios' && !pathname.startsWith('/ios/')) return false;
  const m = req.method;
  if (m === 'GET' && (pathname === '/ios' || pathname === '/ios/')) installPage(req, res);
  else if (m === 'GET' && pathname === '/ios/manifest.plist') manifest(req, res);
  else if (m === 'GET' && pathname === '/ios/HVPlastics.ipa') ipa(req, res);
  else if (m === 'GET' && pathname === '/ios/udid.mobileconfig') udidProfile(req, res);
  else if (m === 'POST' && pathname === '/ios/udid') await udidReceive(req, res);
  else if (m === 'GET' && pathname.startsWith('/ios/udid/')) udidResult(res, pathname.slice('/ios/udid/'.length));
  else send(res, 404, 'text/plain; charset=utf-8', 'Không tìm thấy');
  return true;
}

module.exports = { handle };
