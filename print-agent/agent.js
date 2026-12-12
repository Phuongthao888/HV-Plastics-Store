#!/usr/bin/env node
'use strict';
// Cầu nối in HV Plastics: chạy trên một máy tính ở cửa hàng, nhận lệnh in từ máy chủ (vd: Render)
// rồi gửi tới máy in WiFi / LAN trong mạng nội bộ. Không cần mở cổng router: chỉ kết nối đi ra.
// Cấu hình ở config.json cạnh file này: { "server": "https://...onrender.com", "token": "...", "name": "May quay" }
// Cần Node.js 18 trở lên.
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const VERSION = '1.1.0';
const CONFIG = path.join(__dirname, 'config.json');
// Chạy ngầm (khi bật máy): không có cửa sổ, ghi nhật ký ra agent.log cạnh file này.
const LOG = process.argv.includes('--log') ? path.join(__dirname, 'agent.log') : null;
const LOCK_PORT = 47913; // mỗi máy chỉ chạy một cầu nối: chiếm cổng này trên 127.0.0.1

if (LOG) {
  try { if (fs.statSync(LOG).size > 1024 * 1024) fs.renameSync(LOG, path.join(__dirname, 'agent.old.log')); } catch { /* chưa có */ }
  const write = (...a) => { try { fs.appendFileSync(LOG, a.join(' ') + '\n'); } catch { /* bỏ qua */ } };
  console.log = write;
  console.error = write;
}

function loadConfig() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { /* chưa có */ }
  c.server = String(process.env.HV_SERVER || c.server || '').replace(/\/+$/, '');
  c.token = process.env.HV_AGENT_TOKEN || c.token || '';
  c.name = process.env.HV_AGENT_NAME || c.name || os.hostname();
  if (!c.server || !c.token) {
    console.error('Thiếu cấu hình. Tải lại "Cầu nối in" ở Cài đặt › Cầu nối in trong ứng dụng (file config.json phải nằm cạnh file này).');
    process.exit(1);
  }
  return c;
}

const cfg = loadConfig();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const time = () => new Date().toLocaleTimeString('vi-VN');
const PRIVATE = [/^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^127\./];

/** Gửi dữ liệu tới máy in mạng. data null = chỉ thử kết nối. */
function sendToPrinter(host, port, data) {
  return new Promise((resolve, reject) => {
    if (!net.isIPv4(host) || !PRIVATE.some((re) => re.test(host))) return reject(new Error(`địa chỉ ${host} không phải IP trong mạng nội bộ`));
    const sock = net.createConnection({ host, port: Number(port) || 9100 });
    let finished = false;
    const finish = (err) => {
      if (finished) return;
      finished = true;
      sock.destroy();
      err ? reject(err) : resolve();
    };
    sock.setTimeout(8000, () => finish(new Error(`hết thời gian chờ máy in ${host}:${port}`)));
    sock.on('error', (e) => finish(new Error(e.code === 'ECONNREFUSED' ? `máy in ${host}:${port} từ chối kết nối (sai IP/cổng?)`
      : e.code === 'EHOSTUNREACH' || e.code === 'ETIMEDOUT' ? `không thấy máy in ${host} trong mạng (máy in đã bật? cùng WiFi?)` : e.message)));
    sock.on('connect', () => {
      if (!data || !data.length) return finish();
      sock.end(data, () => setTimeout(() => finish(), 300));
    });
  });
}

async function api(method, url, body, timeoutMs) {
  const res = await fetch(cfg.server + url, {
    method,
    headers: { Authorization: `Bearer ${cfg.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || `máy chủ trả lỗi ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return data;
}

/** Đã có cầu nối khác chạy trên máy này (vd: đang chạy ngầm) thì thoát với mã 3. */
function lockInstance() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.on('error', (e) => {
      if (e.code !== 'EADDRINUSE') return resolve();
      console.log('Cầu nối in đã đang chạy trên máy này (có thể đang chạy ngầm). Không mở thêm.');
      process.exit(3);
    });
    srv.listen(LOCK_PORT, '127.0.0.1', () => { srv.unref(); resolve(); });
  });
}

async function main() {
  await lockInstance();
  console.log(`${LOG ? `\n[${new Date().toLocaleString('vi-VN')}] ` : ''}Cầu nối in HV Plastics ${VERSION}`);
  console.log(`  Máy chủ: ${cfg.server}`);
  console.log(`  Tên máy: ${cfg.name}`);
  console.log(LOG ? '  Đang chạy ngầm (tự chạy khi bật máy).' : '  Giữ cửa sổ này mở để in. Đóng cửa sổ là ngừng in qua WiFi/LAN.\n');
  let failures = 0;
  let connected = false;
  for (;;) {
    try {
      // Máy chủ Render gói Free có thể đang ngủ: lần đầu chờ tới ~90 giây.
      const { job } = await api('GET', `/api/agent/next?name=${encodeURIComponent(cfg.name)}&v=${VERSION}`, null, 90000);
      if (!connected) { console.log(`[${time()}] Đã kết nối máy chủ, đang chờ lệnh in…`); connected = true; }
      failures = 0;
      if (!job) continue;
      const data = job.data ? Buffer.from(job.data, 'base64') : null;
      try {
        await sendToPrinter(job.host, job.port, data);
        console.log(`[${time()}] ${data ? `Đã in ${data.length} byte` : 'Thử kết nối OK'} → ${job.host}:${job.port}`);
        await api('POST', `/api/agent/done/${job.id}`, { ok: true }, 15000);
      } catch (e) {
        console.log(`[${time()}] Lỗi máy in: ${e.message}`);
        await api('POST', `/api/agent/done/${job.id}`, { ok: false, error: e.message }, 15000).catch(() => {});
      }
    } catch (e) {
      if (e.status === 401) { console.error(`[${time()}] ${e.message}`); await sleep(60000); continue; }
      failures++;
      if (connected || failures === 1) console.log(`[${time()}] Mất kết nối máy chủ (${e.message}), thử lại…`);
      connected = false;
      await sleep(Math.min(30000, 2000 * failures));
    }
  }
}

main();
