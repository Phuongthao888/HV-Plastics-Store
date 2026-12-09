'use strict';
// Đăng nhập một tài khoản, cấu hình qua biến môi trường APP_USER / APP_PASSWORD.
// Phiên đăng nhập là cookie ký HMAC (không lưu trên máy chủ) nên vẫn còn hiệu lực sau khi máy chủ khởi động lại.
const crypto = require('node:crypto');

const USER = (process.env.APP_USER || 'admin').trim();
const PASSWORD = process.env.APP_PASSWORD || '';
const ENABLED = PASSWORD !== '';
const SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update('hv-store-session:' + USER + ':' + PASSWORD).digest('hex');
const COOKIE = 'hv_session';
const MAX_AGE = 30 * 24 * 3600; // 30 ngày

// Chống dò mật khẩu: tối đa 10 lần sai mỗi 15 phút cho một địa chỉ IP.
const FAIL_LIMIT = 10;
const FAIL_WINDOW = 15 * 60 * 1000;
const fails = new Map();

const PUBLIC_PATHS = new Set(['/login', '/login.html', '/css/app.css', '/api/login', '/api/logout', '/api/me', '/healthz']);

function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

function sign(data) {
  return crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
}

function makeToken(user) {
  const payload = Buffer.from(JSON.stringify({ u: user, exp: Math.floor(Date.now() / 1000) + MAX_AGE })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/** Trả về tên người dùng nếu cookie hợp lệ, ngược lại null. Khi tắt đăng nhập luôn trả về 'local'. */
function currentUser(req) {
  if (!ENABLED) return 'local';
  const tok = readCookie(req, COOKIE);
  if (!tok) return null;
  const [payload, sig] = tok.split('.');
  if (!payload || !sig || !safeEqual(sign(payload), sig)) return null;
  try {
    const { u, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return u === USER && exp > Date.now() / 1000 ? u : null;
  } catch {
    return null;
  }
}

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
}

function isHttps(req) {
  return req.socket.encrypted || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}

function setCookie(req, res, value, maxAge) {
  const parts = [`${COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
  if (isHttps(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function login(req, res, { username, password } = {}) {
  const ip = clientIp(req);
  const now = Date.now();
  const f = fails.get(ip);
  if (f && now - f.first < FAIL_WINDOW && f.count >= FAIL_LIMIT) {
    const mins = Math.ceil((f.first + FAIL_WINDOW - now) / 60000);
    const e = new Error(`Nhập sai quá nhiều lần. Thử lại sau ${mins} phút.`);
    e.status = 429;
    throw e;
  }
  // So sánh cả hai trước khi kết luận để thời gian phản hồi không tiết lộ tên đăng nhập đúng hay sai.
  const userOk = safeEqual(String(username ?? '').trim(), USER);
  const passOk = safeEqual(String(password ?? ''), PASSWORD);
  const ok = ENABLED && userOk && passOk;
  if (!ok) {
    if (!f || now - f.first >= FAIL_WINDOW) fails.set(ip, { first: now, count: 1 });
    else f.count++;
    const e = new Error('Sai tên đăng nhập hoặc mật khẩu');
    e.status = 401;
    throw e;
  }
  fails.delete(ip);
  setCookie(req, res, makeToken(USER), MAX_AGE);
  return { user: USER };
}

function logout(req, res) {
  setCookie(req, res, '', 0);
  return { ok: true };
}

function isPublic(pathname) {
  return PUBLIC_PATHS.has(pathname);
}

module.exports = { ENABLED, USER, currentUser, login, logout, isPublic };
