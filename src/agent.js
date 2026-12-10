'use strict';
// "Cầu nối in": khi máy chủ chạy trên Internet (Render), nó không nối được tới máy in WiFi/LAN trong cửa hàng.
// Một chương trình nhỏ chạy trên máy tính ở cửa hàng (print-agent/) hỏi máy chủ liên tục để nhận lệnh in
// (long-poll, kết nối đi ra nên không cần mở cổng router), rồi gửi tới máy in trong mạng nội bộ.
const crypto = require('node:crypto');
const db = require('./db');

const POLL_MS = 25 * 1000;        // agent chờ tối đa bao lâu cho một lần hỏi
const JOB_TIMEOUT = 30 * 1000;    // trình duyệt chờ agent in xong tối đa bao lâu
const ONLINE_MS = POLL_MS + 15 * 1000;
const TOKEN_KEY = 'print_agent_token';

const queue = [];                 // lệnh chờ agent lấy
const pending = new Map();        // id → { resolve, reject, timer } chờ agent báo kết quả
const waiters = [];               // agent đang chờ lệnh
const agent = { lastSeen: 0, name: '', version: '' };

// ---------- mã cầu nối (lưu trong bảng settings, không trả về cho giao diện qua /api/settings) ----------
function getToken() {
  let t = db.conn.prepare('SELECT value FROM settings WHERE key = ?').get(TOKEN_KEY)?.value;
  if (!t) t = newToken();
  return t;
}
function newToken() {
  const t = crypto.randomBytes(24).toString('base64url');
  db.conn.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(TOKEN_KEY, t);
  return t;
}
function checkToken(req) {
  const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const want = db.conn.prepare('SELECT value FROM settings WHERE key = ?').get(TOKEN_KEY)?.value;
  const a = crypto.createHash('sha256').update(got).digest();
  const b = crypto.createHash('sha256').update(String(want || '')).digest();
  if (!want || !got || !crypto.timingSafeEqual(a, b)) {
    const e = new Error('Mã cầu nối in không đúng. Tải lại Cầu nối in ở Cài đặt › Cầu nối in.');
    e.status = 401;
    throw e;
  }
}

function status() {
  return { online: Date.now() - agent.lastSeen < ONLINE_MS, lastSeen: agent.lastSeen ? new Date(agent.lastSeen).toISOString() : null, name: agent.name, queued: queue.length };
}

/** Gửi một lệnh cho agent; trả về khi agent báo in xong. data null = chỉ thử kết nối tới máy in. */
function submit(host, port, data) {
  return new Promise((resolve, reject) => {
    const job = { id: crypto.randomUUID(), host, port, data: data ? Buffer.from(data).toString('base64') : null, at: Date.now() };
    const timer = setTimeout(() => {
      pending.delete(job.id);
      const i = queue.indexOf(job);
      if (i >= 0) queue.splice(i, 1);
      const e = new Error('Cầu nối in không phản hồi. Kiểm tra máy tính chạy Cầu nối in ở cửa hàng còn bật và có mạng.');
      e.status = 504;
      reject(e);
    }, JOB_TIMEOUT);
    pending.set(job.id, { resolve, reject, timer });
    const w = waiters.shift();
    if (w) w(job); else queue.push(job);
  });
}

/** Agent hỏi lệnh mới: trả về ngay nếu có, không thì chờ tối đa POLL_MS. */
function next(req, res, name, version) {
  agent.lastSeen = Date.now();
  if (name) agent.name = String(name).slice(0, 60);
  if (version) agent.version = String(version).slice(0, 20);
  const job = queue.shift();
  if (job) return Promise.resolve({ job });
  return new Promise((resolve) => {
    const w = (j) => { clearTimeout(timer); agent.lastSeen = Date.now(); resolve({ job: j }); };
    const timer = setTimeout(() => {
      const i = waiters.indexOf(w);
      if (i >= 0) waiters.splice(i, 1);
      agent.lastSeen = Date.now();
      resolve({ job: null });
    }, POLL_MS);
    waiters.push(w);
    // Agent ngắt kết nối giữa chừng: bỏ khỏi danh sách chờ để lệnh không bị giao cho kết nối đã chết.
    res.on('close', () => {
      const i = waiters.indexOf(w);
      if (i >= 0) { waiters.splice(i, 1); clearTimeout(timer); }
    });
  });
}

function done(id, { ok, error } = {}) {
  agent.lastSeen = Date.now();
  const p = pending.get(id);
  if (!p) return { ok: true, late: true };
  pending.delete(id);
  clearTimeout(p.timer);
  if (ok) p.resolve({ ok: true, via: 'agent', agent: agent.name });
  else {
    const e = new Error(`Cầu nối in (${agent.name || 'máy ở cửa hàng'}) báo lỗi: ${error || 'không rõ'}`);
    e.status = 502;
    p.reject(e);
  }
  return { ok: true };
}

module.exports = { getToken, newToken, checkToken, status, submit, next, done, POLL_MS };
