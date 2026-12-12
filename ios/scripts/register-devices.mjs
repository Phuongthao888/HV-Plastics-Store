// Đăng ký các iPhone trong ios/devices.txt vào tài khoản Apple Developer (App Store Connect API)
// để bản Ad-hoc cài được lên các máy đó. Chạy trên GitHub Actions; cần biến môi trường
// ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 (nội dung file .p8).
import crypto from 'node:crypto';
import fs from 'node:fs';

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 } = process.env;
if (!ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_P8) {
  console.error('Thiếu ASC_KEY_ID / ASC_ISSUER_ID / ASC_KEY_P8 trong GitHub Secrets.');
  process.exit(1);
}

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const data = `${b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
  const sig = crypto.sign('sha256', Buffer.from(data), { key: ASC_KEY_P8, dsaEncoding: 'ieee-p1363' });
  return `${data}.${sig.toString('base64url')}`;
}

async function api(method, url, body) {
  const res = await fetch(`https://api.appstoreconnect.apple.com${url}`, {
    method,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${JSON.stringify(json.errors || json)}`);
  return json;
}

const wanted = fs.readFileSync(process.argv[2] || 'ios/devices.txt', 'utf8').split(/\r?\n/)
  .map((l) => l.replace(/#.*/, '').trim()).filter(Boolean)
  .map((l) => { const [udid, ...rest] = l.split(/\s+/); return { udid, name: (rest.join(' ') || 'iPhone').slice(0, 50) }; });
if (!wanted.length) {
  console.error('ios/devices.txt chưa có iPhone nào. Lấy mã máy ở trang /ios trên web rồi thêm vào.');
  process.exit(1);
}

const existing = new Map();
for (let url = '/v1/devices?limit=200'; url;) {
  const page = await api('GET', url);
  for (const d of page.data) existing.set(d.attributes.udid.toLowerCase(), d);
  url = page.links?.next ? page.links.next.replace('https://api.appstoreconnect.apple.com', '') : '';
}

for (const w of wanted) {
  const d = existing.get(w.udid.toLowerCase());
  if (!d) {
    await api('POST', '/v1/devices', { data: { type: 'devices', attributes: { name: w.name, platform: 'IOS', udid: w.udid } } });
    console.log(`Đã đăng ký: ${w.name} (${w.udid})`);
  } else if (d.attributes.status !== 'ENABLED') {
    await api('PATCH', `/v1/devices/${d.id}`, { data: { type: 'devices', id: d.id, attributes: { status: 'ENABLED' } } });
    console.log(`Đã bật lại: ${w.name}`);
  } else {
    console.log(`Đã có: ${d.attributes.name} (${w.udid})`);
  }
}
