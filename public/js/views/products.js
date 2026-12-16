// Quản lý sản phẩm: bảng cột động, sửa giá/thông tin trực tiếp, điều chỉnh tồn kho, nhập/xuất Excel, quản lý cột.
import { $, $$, esc, norm, fmtNum, fmtMoney, fmtDate, parseNum, toast, undoToast, modal, confirmBox, moneyInput, download, debounce } from '../utils.js';
import { api } from '../api.js';
import { store, ROLE_LABELS } from '../store.js';
import { openImport } from './importer.js';

const PAGE = 100;
let root = null;
let state = { q: '', stockFilter: 'all', category: '', sort: null, dir: 1, limit: PAGE, selected: new Set(), dupOnly: false };

// ---------- Google Sheet sản phẩm ----------
const SHEET_ICON = '<svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8M12 11v8"/></svg>';
let sheetInfo = null;

/** Nút cạnh "Thêm sản phẩm": mở Google Sheet sản phẩm, cập nhật từ Sheet, cài đặt kết nối. */
async function renderSheetTools() {
  const box = $('#sheet-tools', root);
  if (!box) return;
  try { sheetInfo = await api.get('/api/product-sheet'); } catch { sheetInfo = { url: null, email: null }; }
  if (!box.isConnected) return;
  box.innerHTML = sheetInfo.url
    ? `<a class="btn" href="${esc(sheetInfo.url)}" target="_blank" rel="noopener" title="Mở Google Sheet sản phẩm (tab mới)">${SHEET_ICON}Google Sheet</a>
       <button class="btn" type="button" data-sheet="pull" title="Đọc Sheet và đưa sản phẩm mới / đã sửa vào app"><svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/></svg>Cập nhật từ Sheet</button>
       <button class="btn btn-icon" type="button" data-sheet="setup" title="Cài đặt Google Sheet sản phẩm" aria-label="Cài đặt Google Sheet sản phẩm"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>`
    : `<button class="btn" type="button" data-sheet="setup" title="Nhập / sửa sản phẩm bằng Google Sheet">${SHEET_ICON}Google Sheet</button>`;
  box.onclick = (e) => {
    const act = e.target.closest('[data-sheet]')?.dataset.sheet;
    if (act === 'pull') pullSheet(e.target.closest('button'));
    if (act === 'setup') openSheetSetup();
  };
}

async function pullSheet(btn) {
  btn.disabled = true;
  const label = btn.innerHTML;
  btn.innerHTML = 'Đang đọc Sheet…';
  try {
    const r = await api.post('/api/product-sheet/pull', {});
    await store.reloadProducts();
    render(root);
    const parts = [r.inserted && `thêm ${r.inserted}`, r.updated && `sửa ${r.updated}`, r.renumbered && `đổi số ID ${r.renumbered}`].filter(Boolean);
    toast(parts.length ? `Đã cập nhật từ Sheet: ${parts.join(', ')} sản phẩm` : 'Sheet không có thay đổi mới');
    const info = [];
    if (r.dupRemoved) info.push(`Đã xóa ${r.dupRemoved} dòng trùng hệt nhau trên Sheet (cùng Tên, ĐVT, giá…)`);
    if (r.relinked) info.push(`Đã nối lại ${r.relinked} dòng hóa đơn / phiếu nhập cũ về đúng sản phẩm theo Tên + ĐVT`);
    const notes = [...info, ...(r.problems || [])];
    if (r.ignored?.length) notes.push(`Cột không có trong app nên bỏ qua: ${r.ignored.join(', ')}`);
    if (r.pushError) notes.push(`Chưa ghi lại được Sheet: ${r.pushError}`);
    if (r.removed?.length) await confirmSheetRemoved(r.removed);
    if (notes.length) modal({ title: 'Một số dòng trên Sheet cần xem lại', body: `<ul class="sheet-notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`, actions: [{ label: 'Đã hiểu', cls: 'btn-primary' }] });
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    if (btn.isConnected) { btn.disabled = false; btn.innerHTML = label; }
  }
}

/** Dòng sản phẩm bị xóa trên Sheet: hỏi xóa luôn trong app, hay giữ lại (ghi lại dòng lên Sheet). */
async function confirmSheetRemoved(list) {
  const ok = await confirmBox(`Trên Google Sheet đã xóa ${list.length} sản phẩm. Xóa ${list.length === 1 ? 'sản phẩm này' : 'các sản phẩm này'} khỏi app?`, {
    title: 'Sản phẩm đã bị xóa trên Sheet',
    okLabel: `Xóa ${list.length} sản phẩm khỏi app`,
    cancelLabel: 'Giữ lại (thêm lại vào Sheet)',
    danger: true,
    details: list.map((p) => p.name || `#${p.id}`),
    note: 'Đơn hàng và hóa đơn cũ có các sản phẩm này vẫn giữ nguyên tên, giá.',
  });
  try {
    const r = await api.post('/api/product-sheet/removed', ok ? { remove: list.map((p) => p.id) } : { keep: list.map((p) => p.id) });
    if (ok) { store.removeProducts(list.map((p) => p.id)); renderTable(); toast(`Đã xóa ${r.deleted} sản phẩm khỏi app`); }
    else toast(`Đã giữ lại ${r.kept} sản phẩm và thêm lại vào Sheet`);
  } catch (e) { toast(e.message, 'error'); }
}

// ---------- sản phẩm trùng tên ----------
// Đồ nhựa dùng một lần thường chỉ khác định lượng (100ml, 1kg…) hoặc ĐVT (cây, bao…): chỉ khi trùng hẳn
// cả tên lẫn ĐVT (không phân biệt dấu, hoa thường, khoảng trắng) mới nghi là nhập trùng.
const squash = (v) => norm(v).replace(/\s+/g, '');
const dupKey = (p) => { const n = squash(store.name(p)); return n ? `${n}|${squash(store.value(p, 'unit'))}` : ''; };
function dupOk() {
  try { return new Set(JSON.parse(store.settings.dup_ok || '[]')); } catch { return new Set(); }
}
const groupSig = (key, list) => `${key}|${list.map((p) => p.id).sort((a, b) => a - b).join(',')}`;

/** Các nhóm sản phẩm trùng tên chưa được xác nhận "khác nhau": Map(key → [sản phẩm]). */
function dupGroups() {
  if (!store.isOwner) return new Map();
  const by = new Map();
  for (const p of store.products) {
    const k = dupKey(p);
    if (!k) continue;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(p);
  }
  const ok = dupOk();
  return new Map([...by].filter(([k, list]) => list.length > 1 && !ok.has(groupSig(k, list))));
}

async function openDupGroup(key) {
  const list = dupGroups().get(key);
  if (!list) return;
  let usage = {};
  try { usage = (await api.post('/api/products/usage', { ids: list.map((p) => p.id) })).products; } catch { /* bỏ qua */ }
  const show = store.columns.filter((c) => ['sku', 'name', 'unit', 'price', 'category'].includes(c.role) || (c.role === 'stock' && store.trackStock));
  const val = (p, c) => {
    const v = p[c.col];
    if (v === null || v === undefined || v === '') return '<span class="muted">—</span>';
    if (c.role === 'price') return esc(fmtMoney(v));
    return esc(c.type === 'REAL' ? fmtNum(v) : v);
  };
  // Thứ tự ưu tiên: bán nhiều nhất trước (cùng số thì sản phẩm tạo trước).
  // Mặc định giữ sản phẩm đầu tiên; sản phẩm bị bỏ gộp vào sản phẩm giữ lại đứng đầu.
  const rank = [...list].sort((a, b) => (usage[b.id]?.orders || 0) - (usage[a.id]?.orders || 0) || a.id - b.id).map((p) => p.id);
  const keep0 = rank[0];
  const body = document.createElement('div');
  body.innerHTML = `<p class="small muted" style="margin-top:0">${list.length} sản phẩm cùng tên và cùng ĐVT. Nếu là <b>một sản phẩm nhập trùng</b>: mỗi dòng chọn <b>Giữ</b> hoặc <b>Bỏ</b> (giữ được nhiều sản phẩm). Sản phẩm “Bỏ” sẽ bị xóa và đơn hàng cũ của chúng chuyển sang sản phẩm giữ lại.
      Nếu là <b>các sản phẩm khác nhau</b> thì bấm “Sản phẩm khác nhau”. Lỡ gộp nhầm thì bấm “Hoàn tác” ngay sau đó.</p>
    <div class="table-wrap"><table class="table dup-table"><thead><tr><th>Giữ</th><th>Bỏ</th>${show.map((c) => `<th class="${c.type === 'REAL' ? 'num' : ''}">${esc(c.label)}</th>`).join('')}<th>Đã bán</th></tr></thead>
    <tbody>${list.map((p) => `<tr data-id="${p.id}">
      <td><input type="checkbox" data-keep value="${p.id}"${p.id === keep0 ? ' checked' : ''} aria-label="Giữ"></td>
      <td><input type="checkbox" data-drop value="${p.id}"${p.id === keep0 ? '' : ' checked'} aria-label="Bỏ"></td>
      ${show.map((c) => `<td class="${c.type === 'REAL' ? 'num' : ''}">${val(p, c)}</td>`).join('')}
      <td class="nowrap small">${usage[p.id] ? `${usage[p.id].orders} đơn · SL ${fmtNum(usage[p.id].qty)}` : '<span class="muted">Chưa bán</span>'}</td></tr>`).join('')}</tbody></table></div>
    <p class="small muted" data-merge-hint style="margin-bottom:0"></p>`;
  const ids = (sel, el = body) => $$(sel, el).map((cb) => Number(cb.value));
  const target = (keepIds) => rank.find((id) => keepIds.includes(id));
  const sync = () => {
    const keep = ids('[data-keep]:checked');
    const drop = ids('[data-drop]:checked');
    $$('tr[data-id]', body).forEach((tr) => {
      const id = Number(tr.dataset.id);
      tr.classList.toggle('is-keep', keep.includes(id));
      tr.classList.toggle('is-drop', drop.includes(id));
    });
    const btn = $('[data-merge]', dlg.el);
    if (btn) {
      btn.textContent = keep.length > 1 ? `Giữ ${keep.length}, bỏ ${drop.length} sản phẩm` : `Trùng: giữ 1, bỏ ${drop.length} sản phẩm`;
      btn.disabled = !keep.length || !drop.length;
    }
    const hint = $('[data-merge-hint]', body);
    const t = list.find((p) => p.id === target(keep));
    hint.innerHTML = !keep.length ? '<b>Phải giữ lại ít nhất 1 sản phẩm.</b>'
      : drop.length && keep.length > 1 ? `Đơn hàng cũ của sản phẩm bị bỏ sẽ chuyển sang “${esc(store.name(t))}” (${esc(store.value(t, 'sku') || 'không mã')}, ${esc(store.value(t, 'unit') || '')}, ${esc(fmtMoney(store.value(t, 'price') || 0))}).` : '';
  };
  // Giữ và Bỏ loại trừ nhau trên cùng một dòng.
  body.onchange = (e) => {
    const cb = e.target;
    if (cb.matches('[data-keep], [data-drop]') && cb.checked) {
      cb.closest('tr').querySelector(cb.matches('[data-keep]') ? '[data-drop]' : '[data-keep]').checked = false;
    }
    sync();
  };
  const dlg = modal({
    title: `Sản phẩm trùng tên và ĐVT: ${store.name(list[0])}`,
    body,
    wide: true,
    actions: [
      { label: 'Sản phẩm khác nhau', onClick: async () => {
        const ok = dupOk();
        ok.add(groupSig(key, list));
        store.settings = await api.put('/api/settings', { dup_ok: JSON.stringify([...ok]) });
        renderTable();
        toast('Đã đánh dấu là các sản phẩm khác nhau');
      } },
      { label: 'Trùng: giữ 1, bỏ còn lại', cls: 'btn-danger', onClick: async (close, back) => {
        const keepIds = ids('[data-keep]:checked', back);
        const remove = ids('[data-drop]:checked', back);
        if (!keepIds.length) { toast('Phải giữ lại ít nhất 1 sản phẩm', 'error'); return false; }
        if (!remove.length) { toast('Chưa chọn sản phẩm nào để bỏ', 'error'); return false; }
        const keep = target(keepIds);
        const r = await api.post('/api/products/merge', { keep, remove });
        // Giữ nhiều sản phẩm: các sản phẩm còn lại xem như khác nhau, không đánh dấu trùng nữa.
        const rest = list.filter((p) => !remove.includes(p.id));
        if (rest.length > 1) {
          const ok = dupOk();
          ok.add(groupSig(key, rest));
          store.settings = await api.put('/api/settings', { dup_ok: JSON.stringify([...ok]) });
        }
        await store.reloadProducts();
        state.selected.clear();
        renderTable();
        undoToast(`Đã gộp: giữ “${store.name(store.products.find((p) => p.id === keep) || list[0])}”, bỏ ${remove.length} sản phẩm trùng`, r.undo, async () => {
          await store.reloadProducts();
          if (root?.isConnected) renderTable();
        });
      } },
    ],
  });
  $$('.modal-foot button', dlg.el).pop().dataset.merge = '1';
  sync();
}

function openSheetSetup() {
  const info = sheetInfo || {};
  const body = document.createElement('div');
  body.className = 'sheet-setup';
  body.innerHTML = info.email ? `
    <p class="small muted" style="margin-top:0">Nhập và sửa sản phẩm trên Google Sheet, rồi bấm <b>Cập nhật từ Sheet</b> để đưa vào app.
      Sản phẩm hiện có được ghi sẵn lên Sheet; thêm sản phẩm mới ở dòng trống cuối bảng.</p>
    <ol class="sheet-steps">
      <li>Tạo một Google Sheet trống: <a href="https://sheets.new" target="_blank" rel="noopener">mở sheets.new</a> (đặt tên tùy ý, vd “Danh mục sản phẩm”).</li>
      <li>Bấm <b>Chia sẻ</b> trên Sheet, thêm email dưới đây với quyền <b>Người chỉnh sửa</b>:
        <div class="row sheet-email"><code class="grow">${esc(info.email)}</code><button class="btn btn-sm" type="button" data-copy>Sao chép</button></div></li>
      <li>Dán link Sheet vào ô dưới rồi bấm <b>Kết nối</b>: app ghi toàn bộ sản phẩm hiện có lên Sheet.</li>
    </ol>
    <label class="field"><span>Link Google Sheet sản phẩm</span>
      <input class="input" name="url" placeholder="https://docs.google.com/spreadsheets/d/…" value="${esc(info.url || '')}" autocomplete="off" spellcheck="false"></label>`
    : '<p>Máy chủ chưa cấu hình Google service account (biến môi trường GOOGLE_SERVICE_ACCOUNT_JSON) nên chưa dùng được Google Sheet.</p>';
  $('[data-copy]', body)?.addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(info.email); e.target.textContent = 'Đã chép'; } catch { toast('Không sao chép được, hãy chọn và chép email thủ công', 'error'); }
  });
  const save = async (url) => {
    const r = await api.put('/api/product-sheet', { url });
    sheetInfo = { ...sheetInfo, url: r.url };
    renderSheetTools();
    return r;
  };
  const actions = !info.email ? [{ label: 'Đóng' }] : [
    ...(info.url ? [
      { label: 'Bỏ kết nối', cls: 'btn-ghost', onClick: async () => { await save(''); toast('Đã bỏ kết nối Google Sheet (Sheet vẫn còn trên Google Drive)'); } },
      { label: 'Ghi lại danh sách lên Sheet', onClick: async () => {
        const ok = await confirmBox('Ghi đè tab “Sản phẩm” trên Sheet bằng danh sách hiện có trong app?', {
          title: 'Ghi lại danh sách lên Sheet', okLabel: 'Ghi đè Sheet', danger: true,
          note: 'Những dòng đã điền trên Sheet mà chưa bấm “Cập nhật từ Sheet” sẽ bị mất. Nên bấm “Cập nhật từ Sheet” trước.',
        });
        if (!ok) return false;
        const r = await api.post('/api/product-sheet/push', {});
        toast(`Đã ghi ${r.count} sản phẩm lên Sheet`);
      } },
    ] : []),
    { label: 'Kết nối', cls: 'btn-primary', onClick: async (close, back) => {
      const url = $('[name=url]', back).value.trim();
      if (!url) { toast('Hãy dán link Google Sheet', 'error'); return false; }
      const r = await save(url);
      toast(r.kept ? 'Đã kết nối. Sheet đã có dữ liệu nên giữ nguyên, không ghi đè' : `Đã kết nối và ghi ${r.count} sản phẩm lên Sheet`);
      window.open(r.url, '_blank', 'noopener');
    } },
  ];
  modal({ title: 'Google Sheet sản phẩm', body, actions });
}

export function render(el) {
  root = el;
  state.selected = new Set([...state.selected].filter((id) => store.products.some((p) => p.id === id)));
  el.innerHTML = `
    <div class="page-head">
      <div><h1 class="page-title">Sản phẩm</h1><div class="page-sub" id="prod-sub"></div></div>
      <div class="row">
        <button class="btn owner-only" id="btn-import"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>Nhập Excel</button>
        <button class="btn" id="btn-export"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>Xuất Excel</button>
        <button class="btn owner-only" id="btn-cols"><svg viewBox="0 0 24 24"><path d="M12 3v18M3 3h18v18H3z"/></svg>Quản lý cột</button>
        <button class="btn btn-primary owner-only" id="btn-add"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Thêm sản phẩm</button>
        <span class="sheet-tools owner-only" id="sheet-tools"></span>
      </div>
    </div>
    <div class="card" style="margin-bottom:12px">
      <div class="row">
        <input class="input grow" id="prod-q" placeholder="Tìm theo bất kỳ thông tin nào (không dấu)…" value="${esc(state.q)}" style="min-width:220px">
        <select class="select" id="prod-cat" style="width:auto"></select>
        <div class="seg" id="prod-stock">
          <button data-v="all">Tất cả</button><button data-v="low">Sắp hết</button><button data-v="out">Hết hàng</button><button data-v="neg">Tồn âm <span class="seg-count" id="neg-count"></span></button>
        </div>
        <button class="btn btn-danger hidden owner-only" id="btn-bulk-del"></button>
      </div>
    </div>
    <div class="dup-bar hidden owner-only" id="dup-bar" role="status"></div>
    <div class="table-wrap" style="max-height:calc(100vh - 230px)"><table class="table" id="prod-table"></table></div>
    <div class="row" style="justify-content:center;margin-top:12px"><button class="btn hidden" id="btn-more">Xem thêm</button></div>`;

  $('#btn-import', el).onclick = () => openImport(() => render(root));
  $('#btn-export', el).onclick = exportExcel;
  $('#btn-cols', el).onclick = openColumns;
  $('#btn-add', el).onclick = () => openForm(null);
  if (store.isOwner) renderSheetTools();
  $('#prod-q', el).oninput = debounce((e) => { state.q = e.target.value; state.limit = PAGE; renderTable(); }, 150);
  $('#prod-stock', el).onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    state.stockFilter = b.dataset.v;
    state.limit = PAGE;
    renderTable();
  };
  $('#prod-cat', el).onchange = (e) => { state.category = e.target.value; state.limit = PAGE; renderTable(); };
  $('#btn-more', el).onclick = () => { state.limit += PAGE; renderTable(); };
  $('#btn-bulk-del', el).onclick = bulkDelete;
  renderTable();
}

function filtered() {
  let list = store.products;
  if (state.dupOnly) {
    const ids = new Set([...dupGroups().values()].flat().map((p) => p.id));
    list = list.filter((p) => ids.has(p.id)).sort((a, b) => dupKey(a).localeCompare(dupKey(b)) || a.id - b.id);
  }
  if (state.q.trim()) {
    const words = norm(state.q).split(' ');
    list = list.filter((p) => { const idx = store.searchIndex.get(p.id); return idx && words.every((w) => idx.all.includes(w)); });
  }
  const catCol = store.col('category');
  if (catCol && state.category) list = list.filter((p) => String(p[catCol] ?? '') === state.category);
  if (state.stockFilter !== 'all' && store.col('stock')) {
    const low = store.lowStock();
    list = list.filter((p) => {
      const s = store.stock(p) ?? 0;
      if (state.stockFilter === 'neg') return s < 0;
      return state.stockFilter === 'out' ? s <= 0 : s > 0 && s <= low;
    });
  }
  if (state.sort) {
    const c = store.columns.find((x) => x.col === state.sort);
    const num = c?.type === 'REAL';
    list = [...list].sort((a, b) => {
      const x = a[state.sort], y = b[state.sort];
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (num ? (Number(x) - Number(y)) : String(x).localeCompare(String(y), 'vi', { numeric: true })) * state.dir;
    });
  }
  return list;
}

function renderTable() {
  const cols = store.shownColumns();
  const list = filtered();
  const shown = list.slice(0, state.limit);
  const low = store.lowStock();
  const stockCol = store.col('stock');
  const priceCol = store.col('price');

  $('#prod-sub', root).textContent = `${store.products.length} sản phẩm · ${store.columns.length} cột dữ liệu` +
    (state.q || state.stockFilter !== 'all' || state.category ? ` · đang lọc ${list.length}` : '');
  $$('#prod-stock [data-v]', root).forEach((b) => b.classList.toggle('active', b.dataset.v === state.stockFilter));
  $('#prod-stock', root).classList.toggle('hidden', !stockCol);
  const neg = stockCol ? store.products.filter((p) => (store.stock(p) ?? 0) < 0).length : 0;
  $('#neg-count', root).textContent = neg || '';
  $('#neg-count', root).classList.toggle('hidden', !neg);

  const catCol = store.col('category');
  const catSel = $('#prod-cat', root);
  if (catCol) {
    const cats = [...new Set(store.products.map((p) => p[catCol]).filter((v) => v !== null && v !== ''))].sort((a, b) => String(a).localeCompare(String(b), 'vi'));
    catSel.innerHTML = `<option value="">Tất cả ${esc(store.columns.find((c) => c.col === catCol).label.toLowerCase())}</option>` +
      cats.map((c) => `<option${String(c) === state.category ? ' selected' : ''}>${esc(c)}</option>`).join('');
    catSel.classList.remove('hidden');
  } else catSel.classList.add('hidden');

  const groups = dupGroups();
  const dupOf = new Map();
  for (const [k, l] of groups) for (const p of l) dupOf.set(p.id, { key: k, n: l.length });
  const bar = $('#dup-bar', root);
  if (!groups.size && state.dupOnly) state.dupOnly = false;
  bar.classList.toggle('hidden', !groups.size);
  bar.innerHTML = groups.size ? `<svg viewBox="0 0 24 24"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>
    <span class="grow">Có <b>${groups.size}</b> nhóm sản phẩm trùng cả tên và ĐVT (${dupOf.size} sản phẩm, tô vàng). Bấm “Trùng tên” ở từng dòng để chọn sản phẩm giữ lại hoặc xác nhận là sản phẩm khác nhau.</span>
    <button class="btn btn-sm" type="button" data-dup-only>${state.dupOnly ? 'Xem tất cả' : 'Chỉ xem sản phẩm trùng'}</button>` : '';
  bar.onclick = (e) => { if (e.target.closest('[data-dup-only]')) { state.dupOnly = !state.dupOnly; state.limit = PAGE; renderTable(); } };
  const nameCol = store.col('name');

  const table = $('#prod-table', root);
  if (!store.products.length) {
    table.innerHTML = `<tbody><tr><td class="empty">Chưa có sản phẩm nào.<br><br>
      <span class="owner-only"><button class="btn btn-primary" data-act="import">Nhập từ file Excel</button> hoặc <button class="btn" data-act="add">Thêm thủ công</button></span></td></tr></tbody>`;
    table.onclick = (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (a === 'import') openImport(() => render(root)); if (a === 'add') openForm(null); };
    $('#btn-more', root).classList.add('hidden');
    return;
  }
  const allChecked = shown.length && shown.every((p) => state.selected.has(p.id));
  table.innerHTML = `<thead><tr>
      <th style="width:32px"><input type="checkbox" data-all ${allChecked ? 'checked' : ''} aria-label="Chọn tất cả"></th>
      ${cols.map((c) => `<th class="sortable${c.type === 'REAL' ? ' num' : ''}" data-sort="${c.col}">${esc(c.label)}${c.role ? ` <span class="badge" title="${ROLE_LABELS[c.role]}">${ROLE_LABELS[c.role].split(' ')[0]}</span>` : ''}${state.sort === c.col ? (state.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}
      <th></th></tr></thead>
    <tbody>${shown.map((p) => `<tr data-id="${p.id}"${dupOf.has(p.id) ? ' class="dup-row"' : ''}>
      <td><input type="checkbox" data-sel ${state.selected.has(p.id) ? 'checked' : ''}></td>
      ${cols.map((c) => {
        const v = p[c.col];
        if (c.col === stockCol) {
          const s = Number(v) || 0;
          const badge = s < 0 ? '<span class="badge badge-bad" title="Đã bán nhiều hơn số tồn: kiểm kê hoặc nhập hàng để điều chỉnh">Tồn âm</span>'
            : s === 0 ? '<span class="badge badge-bad">Hết</span>' : s <= low ? '<span class="badge badge-warn">Sắp hết</span>' : '';
          return `<td class="num"><button class="btn btn-sm btn-ghost" data-stock title="${store.isOwner ? 'Điều chỉnh tồn kho' : 'Lịch sử tồn kho'}">${badge} <b>${fmtNum(s)}</b></button></td>`;
        }
        const text = c.type === 'REAL' ? (c.col === priceCol ? (v === null || v === undefined ? '' : fmtMoney(v)) : fmtNum(v)) : esc(v ?? '');
        const dup = c.col === nameCol && dupOf.get(p.id);
        return `<td class="${c.type === 'REAL' ? 'num' : ''}"><span class="${store.isOwner ? 'cell-edit' : ''}" data-col="${c.col}"${store.isOwner ? ' title="Bấm để sửa"' : ''}>${text || '<span class="muted">—</span>'}</span>${dup ? ` <button type="button" class="badge badge-warn dup-badge" data-dup="${esc(dup.key)}" title="Có ${dup.n} sản phẩm cùng tên và ĐVT: bấm để xử lý">Trùng tên (${dup.n})</button>` : ''}</td>`;
      }).join('')}
      <td class="actions">
        <button class="btn btn-sm btn-ghost btn-icon owner-only" data-edit title="Sửa"><svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z"/></svg></button>
        <button class="btn btn-sm btn-ghost btn-icon btn-danger owner-only" data-del title="Xóa"><svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>
      </td></tr>`).join('')}
      ${shown.length ? '' : `<tr><td colspan="${cols.length + 2}" class="empty">Không có sản phẩm phù hợp</td></tr>`}
    </tbody>`;

  $('#btn-more', root).classList.toggle('hidden', list.length <= state.limit);
  $('#btn-more', root).textContent = `Xem thêm (${list.length - state.limit} sản phẩm)`;
  updateBulk();

  table.onclick = async (e) => {
    const th = e.target.closest('th[data-sort]');
    if (th) {
      if (state.sort === th.dataset.sort) state.dir = -state.dir; else { state.sort = th.dataset.sort; state.dir = 1; }
      return renderTable();
    }
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const p = store.products.find((x) => x.id === Number(tr.dataset.id));
    if (!p) return;
    const dupBtn = e.target.closest('[data-dup]');
    if (dupBtn) return openDupGroup(dupBtn.dataset.dup);
    if (e.target.closest('[data-stock]')) return openStock(p);
    if (e.target.closest('[data-edit]')) return openForm(p);
    if (e.target.closest('[data-del]')) {
      if (!(await confirmDeleteProducts([p]))) return;
      try { await api.del(`/api/products/${p.id}`); store.removeProducts([p.id]); renderTable(); toast(`Đã xóa sản phẩm “${store.name(p)}”`); } catch (err) { toast(err.message, 'error'); }
      return;
    }
    const cell = e.target.closest('.cell-edit');
    if (cell) inlineEdit(cell, p);
  };
  table.onchange = (e) => {
    if (e.target.matches('[data-all]')) {
      shown.forEach((p) => (e.target.checked ? state.selected.add(p.id) : state.selected.delete(p.id)));
      $$('[data-sel]', table).forEach((c) => (c.checked = e.target.checked));
    } else if (e.target.matches('[data-sel]')) {
      const id = Number(e.target.closest('tr').dataset.id);
      e.target.checked ? state.selected.add(id) : state.selected.delete(id);
    }
    updateBulk();
  };
}

function updateBulk() {
  const b = $('#btn-bulk-del', root);
  b.classList.toggle('hidden', !state.selected.size);
  b.textContent = `Xóa ${state.selected.size} sản phẩm đã chọn`;
}

/** Hỏi lại trước khi xóa sản phẩm, kèm thông tin sản phẩm và lịch sử bán. */
async function confirmDeleteProducts(list) {
  let usage, unpaid;
  try {
    const r = await api.post('/api/products/usage', { ids: list.map((p) => p.id) });
    usage = r.products;
    unpaid = r.unpaid_orders;
  } catch (e) { toast(e.message, 'error'); return false; }
  const cols = store.shownColumns();
  const val = (p, c) => {
    const v = p[c.col];
    if (v === null || v === undefined || v === '') return '<span class="muted">—</span>';
    if (c.role === 'price') return esc(fmtMoney(v));
    return esc(c.type === 'REAL' ? fmtNum(v) : v);
  };
  const sold = (u) => (u ? `${u.orders} đơn · SL ${fmtNum(u.qty)} · ${esc(fmtMoney(u.amount))}` : '<span class="muted">Chưa bán</span>');
  const usedCount = list.filter((p) => usage[p.id]).length;
  let html;
  if (list.length === 1) {
    const p = list[0];
    const u = usage[p.id];
    html = `<div class="cf-orders"><div class="cf-order">
      <div class="cf-head"><b>${esc(store.name(p))}</b>${store.sku(p) ? `<span class="mono small muted">${esc(store.sku(p))}</span>` : ''}</div>
      <table class="cf-items" style="margin-top:6px"><tbody>
        ${cols.map((c) => `<tr><td class="muted" style="width:38%">${esc(c.label)}</td><td>${val(p, c)}</td></tr>`).join('')}
        <tr><td class="muted">Đã bán</td><td>${u ? `<b>${fmtNum(u.qty)}</b> trong <b>${u.orders}</b> đơn · doanh thu <b>${esc(fmtMoney(u.amount))}</b>` : '<span class="muted">Chưa bán lần nào</span>'}</td></tr>
        ${u ? `<tr><td class="muted">Bán gần nhất</td><td>${esc(fmtDate(u.last_sold))}</td></tr>` : ''}
        <tr><td class="muted">Thêm lúc</td><td>${esc(fmtDate(p.created_at) || '—')}</td></tr>
      </tbody></table>
    </div></div>`;
  } else {
    const show = cols.filter((c) => ['sku', 'name', 'unit', 'price', 'stock'].includes(c.role) && (c.role !== 'stock' || store.trackStock));
    html = `<div class="cf-orders"><div class="cf-order" style="padding:6px 8px"><table class="cf-items">
      <thead><tr>${show.map((c) => `<th class="${c.type === 'REAL' ? 'num' : ''}">${esc(c.label)}</th>`).join('')}<th>Đã bán</th></tr></thead>
      <tbody>${list.map((p) => `<tr>${show.map((c) => `<td class="${c.type === 'REAL' ? 'num' : ''}">${val(p, c)}</td>`).join('')}<td class="nowrap">${sold(usage[p.id])}</td></tr>`).join('')}</tbody>
    </table></div></div>`;
  }
  const notes = ['Xóa vĩnh viễn khỏi danh sách sản phẩm, không khôi phục được (trừ khi nhập lại).'];
  if (usedCount) notes.push(`${list.length === 1 ? 'Sản phẩm này' : `${usedCount} sản phẩm`} đã có trong đơn hàng: các đơn và hóa đơn cũ vẫn giữ nguyên tên, giá; nhưng nếu hủy những đơn đó sau này thì tồn kho sẽ không được cộng lại.`);
  if (unpaid) notes.push(`Có ${unpaid} đơn chưa thanh toán chứa ${list.length === 1 ? 'sản phẩm này' : 'các sản phẩm này'}.`);
  return confirmBox(list.length === 1 ? `Xóa sản phẩm “${store.name(list[0])}”?` : `Xóa ${list.length} sản phẩm đã chọn?`, {
    title: 'Xác nhận xóa sản phẩm',
    okLabel: list.length === 1 ? 'Xóa sản phẩm' : `Xóa ${list.length} sản phẩm`,
    cancelLabel: 'Giữ lại',
    danger: true,
    html,
    note: notes.join(' '),
    wide: list.length > 1,
  });
}

async function bulkDelete() {
  const ids = [...state.selected];
  const list = store.products.filter((p) => state.selected.has(p.id));
  if (!ids.length || !(await confirmDeleteProducts(list))) return;
  try {
    await api.post('/api/products/delete', { ids });
    store.removeProducts(ids);
    state.selected.clear();
    renderTable();
    toast(`Đã xóa ${ids.length} sản phẩm`);
  } catch (e) { toast(e.message, 'error'); }
}

function inlineEdit(cell, p) {
  const col = store.columns.find((c) => c.col === cell.dataset.col);
  const input = document.createElement('input');
  input.className = 'input';
  input.value = p[col.col] ?? '';
  if (col.type === 'REAL') { input.value = p[col.col] === null || p[col.col] === undefined ? '' : fmtNum(p[col.col]); moneyInput(input); input.style.textAlign = 'right'; }
  cell.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    if (save) {
      let value = input.value.trim();
      if (col.type === 'REAL' && value !== '') {
        const n = parseNum(value);
        if (Number.isNaN(n)) { toast('Giá trị phải là số', 'error'); renderTable(); return; }
        value = n;
      }
      const old = p[col.col] ?? '';
      if (String(value) !== String(old)) {
        try {
          const updated = await api.put(`/api/products/${p.id}`, { [col.col]: value === '' ? null : value });
          store.upsertProduct(updated);
          toast(`Đã cập nhật ${col.label.toLowerCase()}`);
        } catch (e) { toast(e.message, 'error'); }
      }
    }
    renderTable();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

function openForm(p) {
  const body = document.createElement('form');
  body.className = 'form-grid';
  body.innerHTML = store.shownColumns(true).map((c) => {
    const v = p ? p[c.col] : '';
    const val = v === null || v === undefined ? '' : c.type === 'REAL' ? fmtNum(v) : v;
    const hint = c.role === 'stock' && p ? '<span class="field-hint">Đổi số này sẽ ghi vào lịch sử kho</span>' : '';
    return `<label class="field${c.role === 'name' ? ' full' : ''}"><span>${esc(c.label)}${c.role ? ` <span class="muted">· ${ROLE_LABELS[c.role]}</span>` : ''}</span>
      <input class="input" name="${c.col}" value="${esc(val)}" ${c.type === 'REAL' ? 'data-num inputmode="decimal"' : ''} ${c.role === 'name' ? 'required' : ''}>${hint}</label>`;
  }).join('') || '<div class="muted full">Chưa có cột nào. Hãy thêm cột trong “Quản lý cột” hoặc nhập Excel.</div>';
  $$('[data-num]', body).forEach(moneyInput);
  body.addEventListener('submit', (e) => { e.preventDefault(); $('.modal-foot .btn-primary', m.el).click(); });
  const m = modal({
    title: p ? 'Sửa sản phẩm' : 'Thêm sản phẩm',
    body,
    actions: [
      { label: 'Hủy' },
      {
        label: p ? 'Lưu thay đổi' : 'Thêm sản phẩm', cls: 'btn-primary', onClick: async () => {
          const values = {};
          for (const c of store.columns) {
            // Cột không có ô trong form (vd Tồn kho khi tắt theo dõi tồn): giữ nguyên, không gửi.
            const input = body.elements[c.col];
            if (!input) continue;
            const raw = input.value.trim();
            if (c.type === 'REAL' && raw !== '') {
              const n = parseNum(raw);
              if (Number.isNaN(n)) throw new Error(`“${c.label}” phải là số`);
              values[c.col] = n;
            } else values[c.col] = raw === '' ? null : raw;
          }
          const saved = p ? await api.put(`/api/products/${p.id}`, values) : await api.post('/api/products', values);
          store.upsertProduct(saved);
          renderTable();
          toast(p ? 'Đã lưu sản phẩm' : 'Đã thêm sản phẩm');
        },
      },
    ],
  });
}

async function openStock(p) {
  const cur = store.stock(p) ?? 0;
  const body = document.createElement('div');
  body.innerHTML = `
    <div class="row" style="margin-bottom:14px"><div class="grow"><div class="bold">${esc(store.name(p))}</div><div class="small muted">${esc(store.sku(p))}</div></div>
      <div style="text-align:right"><div class="stat-label">Tồn hiện tại</div><div class="stat-value">${fmtNum(cur)} <span class="small muted">${esc(store.unit(p))}</span></div></div></div>
    <form class="stack${store.isOwner ? '' : ' hidden'}" id="stock-form">
      <div class="seg" id="stock-mode"><button type="button" data-m="in" class="active">Nhập thêm (+)</button><button type="button" data-m="out">Xuất bớt (−)</button><button type="button" data-m="set">Kiểm kê (đặt lại)</button></div>
      <div class="form-grid">
        <label class="field"><span id="stock-amount-label">Số lượng nhập thêm</span><input class="input" name="amount" inputmode="decimal" required></label>
        <label class="field"><span>Lý do / ghi chú</span><input class="input" name="reason" placeholder="vd: Nhập hàng NCC A"></label>
      </div>
      <div class="small muted" id="stock-after"></div>
    </form>
    <div class="small bold" style="margin:16px 0 6px">Lịch sử tồn kho</div>
    <div class="table-wrap" style="max-height:220px"><table class="table small" id="stock-hist"><tbody><tr><td class="muted">Đang tải…</td></tr></tbody></table></div>`;
  let mode = 'in';
  const form = $('#stock-form', body);
  const after = () => {
    const n = parseNum(form.amount.value);
    const v = Number.isNaN(n) ? null : mode === 'in' ? cur + Math.abs(n) : mode === 'out' ? cur - Math.abs(n) : n;
    $('#stock-after', body).textContent = v === null ? '' : `Tồn sau điều chỉnh: ${fmtNum(v)}`;
  };
  $('#stock-mode', body).onclick = (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    mode = b.dataset.m;
    $$('#stock-mode button', body).forEach((x) => x.classList.toggle('active', x === b));
    $('#stock-amount-label', body).textContent = { in: 'Số lượng nhập thêm', out: 'Số lượng xuất bớt', set: 'Số lượng thực tế' }[mode];
    after();
  };
  form.amount.oninput = after;
  const m = modal({
    title: store.isOwner ? 'Điều chỉnh tồn kho' : 'Lịch sử tồn kho',
    body,
    actions: [
      { label: 'Đóng' },
      ...!store.isOwner ? [] : [{
        label: 'Lưu điều chỉnh', cls: 'btn-primary', onClick: async () => {
          const updated = await api.post(`/api/products/${p.id}/stock`, { mode, amount: form.amount.value, reason: form.reason.value });
          store.upsertProduct(updated);
          renderTable();
          toast('Đã cập nhật tồn kho');
        },
      }],
    ],
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); $('.modal-foot .btn-primary', m.el).click(); });
  try {
    const moves = await api.get(`/api/products/${p.id}/moves`);
    $('#stock-hist', body).innerHTML = moves.length
      ? `<thead><tr><th>Thời gian</th><th>Nội dung</th><th class="num">Thay đổi</th><th class="num">Tồn</th></tr></thead><tbody>${moves.map((mv) => `<tr>
          <td class="nowrap">${fmtDate(mv.created_at)}</td><td>${esc(mv.reason || '')}${mv.order_code ? ` <span class="mono">${esc(mv.order_code)}</span>` : ''}</td>
          <td class="num" style="color:${mv.delta < 0 ? 'var(--bad)' : 'var(--ok)'}">${mv.delta > 0 ? '+' : ''}${fmtNum(mv.delta)}</td><td class="num">${fmtNum(mv.balance)}</td></tr>`).join('')}</tbody>`
      : '<tbody><tr><td class="muted">Chưa có biến động</td></tr></tbody>';
  } catch (e) { toast(e.message, 'error'); }
}

// Ảnh hưởng khi xóa cột đang giữ một vai trò nghiệp vụ.
const ROLE_IMPACT = {
  name: 'Màn Bán hàng mất tên sản phẩm để tìm và in hóa đơn; app sẽ tạm lấy cột chữ đầu tiên thay thế.',
  price: 'Bán hàng không tự điền giá nữa, phải nhập tay đơn giá cho từng sản phẩm.',
  stock: 'Ngừng theo dõi tồn kho: bán hàng không trừ kho, không còn cảnh báo sắp hết / hết hàng.',
  sku: 'Không tìm được theo mã; nhập Excel kiểu “Gộp & cập nhật” sẽ so khớp theo Tên thay vì Mã.',
  unit: 'Hóa đơn không còn in đơn vị tính (cái, bộ, kg…).',
  category: 'Mất phân loại danh mục của sản phẩm.',
};

/** Hỏi lại trước khi xóa cột, kèm thống kê dữ liệu đang có trong cột và ảnh hưởng của vai trò. */
function confirmDropColumn(c) {
  const isNum = c.type === 'REAL';
  const filled = store.products.filter((p) => p[c.col] !== null && p[c.col] !== undefined && p[c.col] !== '');
  const counts = new Map();
  for (const p of filled) { const k = String(p[c.col]); counts.set(k, (counts.get(k) || 0) + 1); }
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const fmt = (v) => esc(isNum ? (c.role === 'price' ? fmtMoney(v) : fmtNum(v)) : v);
  const nums = isNum ? filled.map((p) => Number(p[c.col])).filter(Number.isFinite) : [];
  const rows = [
    ['Tên cột', `<b>${esc(c.label)}</b> <span class="mono small muted">${esc(c.col)}</span>`],
    ['Kiểu dữ liệu', isNum ? 'Số' : 'Chữ'],
    ['Vai trò', c.role ? `<span class="badge badge-warn">${esc(ROLE_LABELS[c.role] || c.role)}</span>` : '<span class="muted">Không có</span>'],
    ['Đang hiện', c.visible ? 'Có' : 'Đang ẩn'],
    ['Có dữ liệu', `<b>${fmtNum(filled.length)}</b> / ${fmtNum(store.products.length)} sản phẩm`],
  ];
  if (nums.length) rows.push(['Giá trị', `nhỏ nhất ${fmt(Math.min(...nums))} · lớn nhất ${fmt(Math.max(...nums))}`]);
  const warn = c.role
    ? `<div class="cf-warn"><b>Cột đang giữ vai trò “${esc(ROLE_LABELS[c.role] || c.role)}”.</b> ${esc(ROLE_IMPACT[c.role] || '')}</div>` : '';
  const html = `${warn}<div class="cf-orders"><div class="cf-order">
      <table class="cf-items"><tbody>${rows.map(([k, v]) => `<tr><td class="muted" style="width:32%">${k}</td><td>${v}</td></tr>`).join('')}</tbody></table>
      ${top.length ? `<div class="small bold" style="margin:10px 0 4px">Dữ liệu sẽ mất${counts.size > top.length ? ` (${top.length}/${fmtNum(counts.size)} giá trị phổ biến nhất)` : ''}</div>
      <table class="cf-items"><thead><tr><th>Giá trị</th><th class="num">Số sản phẩm</th></tr></thead>
        <tbody>${top.map(([v, n]) => `<tr><td>${fmt(isNum ? Number(v) : v)}</td><td class="num">${fmtNum(n)}</td></tr>`).join('')}</tbody></table>`
      : '<div class="small muted" style="margin-top:8px">Cột đang trống, không có dữ liệu nào bị mất.</div>'}
    </div></div>`;
  const notes = [];
  notes.push('Dữ liệu trong cột bị xóa vĩnh viễn, không khôi phục được; hóa đơn cũ không bị ảnh hưởng.');
  if (filled.length) notes.push('Chỉ muốn giấu cột mà vẫn giữ dữ liệu: bỏ tick “Hiện” thay vì xóa.');
  return confirmBox(`Xóa cột “${c.label}”${filled.length ? ` và dữ liệu của ${fmtNum(filled.length)} sản phẩm` : ''}?`, {
    title: 'Xác nhận xóa cột',
    okLabel: 'Xóa cột',
    cancelLabel: 'Giữ lại cột',
    danger: true,
    html,
    note: notes.join(' '),
  });
}

function openColumns() {
  const body = document.createElement('div');
  const draw = () => {
    body.innerHTML = `
      <div class="small muted" style="margin-bottom:10px">Đổi tên cột, gán vai trò (để bán hàng biết đâu là tên, giá, tồn kho), ẩn/hiện hoặc xóa cột.</div>
      <div class="table-wrap"><table class="table"><thead><tr><th></th><th>Tên cột</th><th>Kiểu</th><th>Vai trò</th><th>Hiện</th><th></th></tr></thead><tbody>
      ${store.columns.map((c, i) => `<tr data-col="${c.col}">
        <td class="nowrap"><button class="btn btn-ghost btn-icon btn-sm" data-up ${i === 0 ? 'disabled' : ''} title="Lên">↑</button><button class="btn btn-ghost btn-icon btn-sm" data-down ${i === store.columns.length - 1 ? 'disabled' : ''} title="Xuống">↓</button></td>
        <td><input class="input input-sm" data-k="label" value="${esc(c.label)}"></td>
        <td><select class="select input-sm" data-k="type"><option value="TEXT"${c.type === 'TEXT' ? ' selected' : ''}>Văn bản</option><option value="REAL"${c.type === 'REAL' ? ' selected' : ''}>Số</option></select></td>
        <td><select class="select input-sm" data-k="role"><option value="">—</option>${Object.entries(ROLE_LABELS).map(([k, v]) => `<option value="${k}"${c.role === k ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
        <td><input type="checkbox" data-k="visible" ${c.visible ? 'checked' : ''}></td>
        <td><button class="btn btn-ghost btn-icon btn-sm btn-danger" data-drop title="Xóa cột">×</button></td>
      </tr>`).join('')}</tbody></table></div>
      <form class="row" id="col-add" style="margin-top:12px">
        <input class="input grow" name="label" placeholder="Tên cột mới (vd: Màu sắc, Kích thước…)" required>
        <select class="select" name="type" style="width:auto"><option value="TEXT">Văn bản</option><option value="REAL">Số</option></select>
        <button class="btn btn-primary">Thêm cột</button>
      </form>`;
  };
  draw();
  const refresh = async () => { await store.reloadProducts(); draw(); renderTable(); };
  body.addEventListener('change', async (e) => {
    const tr = e.target.closest('tr[data-col]');
    if (!tr || !e.target.dataset.k) return;
    const k = e.target.dataset.k;
    const val = k === 'visible' ? e.target.checked : e.target.value;
    try { await api.put(`/api/columns/${tr.dataset.col}`, { [k]: val }); await refresh(); } catch (err) { toast(err.message, 'error'); }
  });
  body.addEventListener('click', async (e) => {
    const tr = e.target.closest('tr[data-col]');
    if (!tr) return;
    const order = store.columns.map((c) => c.col);
    const i = order.indexOf(tr.dataset.col);
    if (e.target.closest('[data-up]') || e.target.closest('[data-down]')) {
      const j = e.target.closest('[data-up]') ? i - 1 : i + 1;
      [order[i], order[j]] = [order[j], order[i]];
      try { await api.put('/api/columns/order', { order }); await refresh(); } catch (err) { toast(err.message, 'error'); }
    }
    if (e.target.closest('[data-drop]')) {
      const c = store.columns[i];
      if (!(await confirmDropColumn(c))) return;
      try { await api.del(`/api/columns/${c.col}`); await refresh(); toast('Đã xóa cột'); } catch (err) { toast(err.message, 'error'); }
    }
  });
  body.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await api.post('/api/columns', { label: f.label.value, type: f.type.value }); await refresh(); toast('Đã thêm cột'); } catch (err) { toast(err.message, 'error'); }
  });
  modal({ title: 'Quản lý cột sản phẩm', wide: true, body, actions: [{ label: 'Xong', cls: 'btn-primary' }] });
}

function exportExcel() {
  if (!window.XLSX) return toast('Thư viện Excel chưa tải xong', 'error');
  const cols = store.columns;
  const aoa = [cols.map((c) => c.label), ...store.products.map((p) => cols.map((c) => p[c.col] ?? ''))];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = cols.map((c) => ({ wch: Math.min(40, Math.max(10, c.label.length + 2)) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'San pham');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  download(`san-pham-${new Date().toISOString().slice(0, 10)}.xlsx`, new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}
