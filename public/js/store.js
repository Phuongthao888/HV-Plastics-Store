// Bộ nhớ đệm dữ liệu dùng chung giữa các màn hình.
import { api } from './api.js';
import { norm, parseNum, fuzzyScore } from './utils.js';

export const ROLE_LABELS = {
  name: 'Tên sản phẩm', price: 'Giá bán', stock: 'Tồn kho', sku: 'Mã sản phẩm', category: 'Danh mục', unit: 'Đơn vị tính',
};

export const store = {
  columns: [],
  products: [],
  qr: [],
  settings: {},
  customers: [],
  user: null,
  authEnabled: false,
  /** Chủ cửa hàng có toàn quyền; nhân viên chỉ bán hàng (không xóa, không sửa giá, không xem báo cáo). */
  get isOwner() { return !this.user || this.user.role === 'owner'; },
  sync: null,
  searchIndex: new Map(),

  async load() {
    const d = await api.get('/api/bootstrap');
    this.columns = d.columns;
    this.qr = d.qr;
    this.settings = d.settings;
    this.setCustomers(d.customers || []);
    this.user = d.user;
    this.authEnabled = d.authEnabled;
    this.sync = d.sync;
    this.setProducts(d.products);
  },
  async reloadProducts() {
    const d = await api.get('/api/products');
    this.columns = d.columns;
    this.setProducts(d.products);
  },
  setCustomers(list) {
    this.customers = list.map((c) => ({ ...c, _name: norm(c.name), _phone: String(c.phone || '').replace(/\D/g, ''), _addr: norm(c.address) }));
  },
  upsertCustomer(c) {
    const list = this.customers.filter((x) => x.id !== c.id);
    const old = this.customers.find((x) => x.id === c.id);
    this.setCustomers([...list, { ...old, ...c }]);
  },
  async reloadCustomers() { this.setCustomers(await api.get('/api/customers')); },

  /** Tìm khách gần đúng theo tên (không dấu, viết tắt, sai 1 chữ), SĐT (một phần số) hoặc địa chỉ. */
  searchCustomers(query, limit = 8) {
    const q = norm(query);
    if (!q) return [];
    const ph = q.replace(/\D/g, '');
    const isPhone = ph.length >= 3 && /^[\d\s.+-]+$/.test(q);
    const out = [];
    for (const c of this.customers) {
      let score = null;
      if (isPhone) { if (c._phone.includes(ph)) score = c._phone.startsWith(ph) ? 900 : 700; }
      else {
        score = fuzzyScore(q, c._name);
        if (score === null && c._addr && q.split(' ').every((w) => c._addr.includes(w))) score = 50;
      }
      if (score !== null) out.push({ c, score: score + Math.min(c.order_count || 0, 50) });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.c);
  },
  async reloadQr() { this.qr = await api.get('/api/qr'); },
  setProducts(list) {
    this.products = list;
    this.searchIndex = new Map(list.map((p) => [p.id, this.buildIndex(p)]));
  },
  upsertProduct(p) {
    const i = this.products.findIndex((x) => x.id === p.id);
    if (i >= 0) this.products[i] = p; else this.products.push(p);
    this.searchIndex.set(p.id, this.buildIndex(p));
  },
  removeProducts(ids) {
    const set = new Set(ids.map(Number));
    this.products = this.products.filter((p) => !set.has(p.id));
    for (const id of set) this.searchIndex.delete(id);
  },
  buildIndex(p) {
    // Tìm trên mọi cột văn bản, tên sản phẩm được ưu tiên khi xếp hạng.
    return { name: norm(this.name(p)), all: norm(this.columns.map((c) => p[c.col]).filter((v) => v !== null && v !== undefined).join(' | ')) };
  },

  /** Cài đặt › Theo dõi tồn kho. Tắt (mặc định): không trừ kho, không cảnh báo hết hàng, ẩn cột tồn kho và Nhập hàng. */
  get trackStock() { return this.settings?.track_stock === '1'; },
  /** Cột đang hiện ở bảng / form sản phẩm (bỏ cột tồn kho khi không theo dõi tồn). */
  shownColumns(all = false) { return this.columns.filter((c) => (all || c.visible) && (c.role !== 'stock' || this.trackStock)); },
  col(role) {
    if (role === 'stock' && !this.trackStock) return null;
    return this.columns.find((c) => c.role === role)?.col || null;
  },
  value(p, role) { const c = this.col(role); return c ? p[c] : null; },
  name(p) {
    const v = this.value(p, 'name');
    if (v !== null && v !== undefined && v !== '') return String(v);
    const firstText = this.columns.find((c) => c.type === 'TEXT' && p[c.col]);
    return firstText ? String(p[firstText.col]) : `Sản phẩm #${p.id}`;
  },
  price(p) { const n = parseNum(this.value(p, 'price')); return Number.isNaN(n) ? null : n; },
  stock(p) { const n = parseNum(this.value(p, 'stock')); return Number.isNaN(n) ? null : n; },
  unit(p) { const v = this.value(p, 'unit'); return v ? String(v) : ''; },
  sku(p) { const v = this.value(p, 'sku'); return v ? String(v) : ''; },
  lowStock() { const n = Number(this.settings.low_stock); return Number.isFinite(n) ? n : 5; },

  /** Tìm kiếm không dấu: mọi từ khóa phải xuất hiện; khớp ở tên/đầu tên được xếp trước. */
  search(query, limit = 30) {
    const q = norm(query);
    if (!q) return [];
    const words = q.split(' ');
    const out = [];
    for (const p of this.products) {
      const idx = this.searchIndex.get(p.id);
      if (!idx || !words.every((w) => idx.all.includes(w))) continue;
      let score = 0;
      if (idx.name === q) score += 100;
      if (idx.name.startsWith(q)) score += 50;
      if (words.every((w) => idx.name.includes(w))) score += 20;
      if (norm(this.sku(p)) === q) score += 80;
      score -= idx.name.length / 100;
      out.push({ p, score });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.p);
  },
};
