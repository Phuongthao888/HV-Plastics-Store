'use strict';
// Đăng nhập và phân quyền.
// - Tài khoản chủ cửa hàng chính cấu hình qua biến môi trường APP_USER / APP_PASSWORD (luôn có toàn quyền,
//   không xóa được, dùng để khôi phục khi quên mật khẩu các tài khoản khác).
// - Các tài khoản khác (chủ hoặc nhân viên) lưu trong bảng `users`, mật khẩu băm bằng scrypt.
// Phiên đăng nhập là cookie ký HMAC (không lưu trên máy chủ) nên vẫn còn hiệu lực sau khi máy chủ khởi động lại;
// đổi mật khẩu, đổi quyền hoặc khóa tài khoản sẽ làm các phiên cũ của tài khoản đó hết hiệu lực.
const crypto = require('node:crypto');
const db = require('./db');

const USER = (process.env.APP_USER || 'admin').trim();
const PASSWORD = process.env.APP_PASSWORD || '';
const ENABLED = PASSWORD !== '';
const SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update('hv-store-session:' + USER + ':' + PASSWORD).digest('hex');
const COOKIE = 'hv_session';
const MAX_AGE = 30 * 24 * 3600; // 30 ngày

const ROLES = { owner: 'Chủ cửa hàng', staff: 'Nhân viên bán hàng' };
const MAIN_OWNER = { id: 0, username: USER, name: USER, role: 'owner', main: true };
const LOCAL = { id: 0, username: 'local', name: 'local', role: 'owner', main: true };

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

// ---------- mật khẩu ----------
const SCRYPT = { N: 16384, r: 8, p: 1 };
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 32, SCRYPT);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}
function verifyPassword(password, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64url');
  const got = crypto.scryptSync(String(password), Buffer.from(salt, 'base64url'), want.length, SCRYPT);
  return crypto.timingSafeEqual(want, got);
}
// Dùng khi tên đăng nhập không tồn tại, để thời gian phản hồi không lộ tên nào có thật.
const DUMMY_HASH = hashPassword(crypto.randomBytes(8).toString('hex'));

// ---------- phiên ----------
function sign(data) {
  return crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
}

function makeToken(user) {
  const payload = Buffer.from(JSON.stringify({ u: user.username, i: user.id, v: user.session_v || 0, exp: Math.floor(Date.now() / 1000) + MAX_AGE })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

const publicUser = (u) => ({ id: u.id, username: u.username, name: u.name || u.username, role: u.role, main: Boolean(u.main) });

/** Người dùng đang đăng nhập { id, username, name, role } hoặc null. Khi tắt đăng nhập: chủ cửa hàng 'local'. */
function currentUser(req) {
  if (!ENABLED) return LOCAL;
  const tok = readCookie(req, COOKIE);
  if (!tok) return null;
  const [payload, sig] = tok.split('.');
  if (!payload || !sig || !safeEqual(sign(payload), sig)) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { return null; }
  if (!(data.exp > Date.now() / 1000)) return null;
  if (!data.i) return data.u === USER ? MAIN_OWNER : null;
  const u = db.getUserAuth(data.i);
  if (!u || !u.active || u.username !== data.u || u.session_v !== data.v) return null;
  return publicUser(u);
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
  const name = String(username ?? '').trim();
  const pass = String(password ?? '');
  let user = null;
  // Tài khoản chính: so sánh cả hai trước khi kết luận để thời gian phản hồi không tiết lộ tên đăng nhập đúng hay sai.
  const mainOk = safeEqual(name, USER) & safeEqual(pass, PASSWORD);
  if (ENABLED && mainOk) user = MAIN_OWNER;
  else if (ENABLED) {
    const u = db.getUserByName(name);
    const ok = verifyPassword(pass, u ? u.pass_hash : DUMMY_HASH);
    if (u && ok && !u.active) {
      const e = new Error('Tài khoản đã bị khóa. Liên hệ chủ cửa hàng.');
      e.status = 403;
      throw e;
    }
    if (u && ok) user = u;
  }
  if (!user) {
    if (!f || now - f.first >= FAIL_WINDOW) fails.set(ip, { first: now, count: 1 });
    else f.count++;
    const e = new Error('Sai tên đăng nhập hoặc mật khẩu');
    e.status = 401;
    throw e;
  }
  fails.delete(ip);
  setCookie(req, res, makeToken(user), MAX_AGE);
  return { user: publicUser(user) };
}

function logout(req, res) {
  setCookie(req, res, '', 0);
  return { ok: true };
}

function isPublic(pathname) {
  return PUBLIC_PATHS.has(pathname);
}

// ---------- quản lý tài khoản ----------
function checkPassword(p) {
  if (String(p || '').length < 6) throw db.httpError(400, 'Mật khẩu cần ít nhất 6 ký tự');
}

function createUser(data) {
  const username = String(data.username || '').trim();
  if (!/^[\p{L}\p{N}._-]{3,32}$/u.test(username)) throw db.httpError(400, 'Tên đăng nhập 3–32 ký tự, chỉ gồm chữ, số, dấu chấm, gạch dưới, gạch ngang');
  if (username.toLowerCase() === USER.toLowerCase()) throw db.httpError(400, 'Tên đăng nhập này trùng với tài khoản chính');
  checkPassword(data.password);
  return db.createUser({ username, name: data.name, role: data.role, pass_hash: hashPassword(data.password) });
}

function updateUser(id, data, actor) {
  const patch = { name: data.name, role: data.role, active: data.active };
  if (data.password !== undefined && data.password !== '') { checkPassword(data.password); patch.pass_hash = hashPassword(data.password); }
  if (Number(id) === actor.id && (patch.role === 'staff' || patch.active === false)) {
    throw db.httpError(400, 'Không thể tự hạ quyền hoặc khóa tài khoản đang đăng nhập');
  }
  return db.updateUser(id, patch);
}

function deleteUser(id, actor) {
  if (Number(id) === actor.id) throw db.httpError(400, 'Không thể xóa tài khoản đang đăng nhập');
  return db.deleteUser(id);
}

module.exports = { ENABLED, USER, ROLES, currentUser, login, logout, isPublic, createUser, updateUser, deleteUser };
