// Nhập Excel không cố định cột: đọc tiêu đề trong file, mỗi cột thành một cột SQLite.
// Người dùng chỉ cần xác nhận cột nào là Tên / Giá / Tồn kho... để dùng khi bán hàng.
import { $, $$, esc, norm, parseNum, toast, modal } from '../utils.js';
import { api } from '../api.js';
import { store, ROLE_LABELS } from '../store.js';

const HINTS = {
  name: ['ten san pham', 'ten sp', 'ten hang', 'ten hang hoa', 'ten', 'san pham', 'mat hang', 'hang hoa', 'product', 'product name', 'name', 'item'],
  price: ['gia ban', 'don gia', 'gia ban le', 'gia le', 'gia', 'price', 'unit price'],
  stock: ['ton kho', 'so luong ton', 'ton', 'so luong', 'sl', 'qty', 'quantity', 'stock'],
  sku: ['ma san pham', 'ma sp', 'ma hang', 'ma vach', 'ma', 'sku', 'code', 'barcode'],
  category: ['danh muc', 'nhom hang', 'nhom', 'loai hang', 'loai', 'category', 'group'],
  unit: ['don vi tinh', 'dvt', 'don vi', 'unit', 'uom'],
};

function tokens(s) { return norm(s).split(/[^a-z0-9]+/).filter(Boolean); }

function scoreHeader(header, hint) {
  const h = tokens(header);
  const k = tokens(hint);
  if (!h.length || !k.length) return 0;
  if (h.join(' ') === k.join(' ')) return 100 + k.length;
  if (k.every((w, i) => h[i] === w)) return 50 + k.length;
  for (let i = 0; i + k.length <= h.length; i++) if (k.every((w, j) => h[i + j] === w)) return 20 + k.length;
  return 0;
}

function guessRoles(headers, types) {
  const roles = headers.map(() => '');
  for (const role of ['sku', 'name', 'price', 'stock', 'unit', 'category']) {
    let best = -1, bestScore = 0;
    headers.forEach((h, i) => {
      if (roles[i]) return;
      if ((role === 'price' || role === 'stock') && types[i] !== 'REAL') return;
      const s = Math.max(...HINTS[role].map((hint) => scoreHeader(h, hint)));
      if (s > bestScore) { bestScore = s; best = i; }
    });
    if (best >= 0) roles[best] = role;
  }
  if (!roles.includes('name')) {
    const i = types.findIndex((t, j) => t === 'TEXT' && !roles[j]);
    if (i >= 0) roles[i] = 'name';
  }
  return roles;
}

function cellValue(v) {
  if (v instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return v;
}

function detectType(values) {
  const filled = values.filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
  if (!filled.length) return 'TEXT';
  // Mã có số 0 đầu (vd "00123") giữ dạng văn bản.
  const numeric = filled.every((v) => typeof v === 'number' || (!/^0\d/.test(String(v).trim()) && !Number.isNaN(parseNum(v))));
  return numeric ? 'REAL' : 'TEXT';
}

export function openImport(onDone) {
  if (!window.XLSX) { toast('Thư viện đọc Excel chưa tải xong, thử lại sau giây lát', 'error'); return; }
  let wb = null, aoa = [], headerRow = 0, rowOffset = 0, cols = [];
  const filled = (v) => v !== null && v !== undefined && String(v).trim() !== '';
  const dataRows = () => aoa.slice(headerRow + 1).filter((r) => r.some(filled));
  const empty = store.products.length === 0;

  const body = document.createElement('div');
  body.innerHTML = `
    <div id="imp-step1">
      <label class="dropzone" id="imp-drop">
        <input type="file" accept=".xlsx,.xls,.xlsm,.csv,.ods" hidden id="imp-file">
        <div class="bold">Chọn hoặc kéo thả file Excel vào đây</div>
        <div class="small muted">.xlsx, .xls, .csv, .ods — file có cột gì, hệ thống tạo cột đó</div>
      </label>
    </div>
    <div id="imp-step2" class="hidden stack">
      <div class="row">
        <label class="field" style="min-width:160px"><span>Sheet</span><select class="select" id="imp-sheet"></select></label>
        <label class="field" style="width:130px"><span>Dòng tiêu đề</span><input class="input" type="number" min="1" id="imp-header" value="1"></label>
        <div class="grow small muted" id="imp-summary" style="align-self:flex-end;padding-bottom:8px"></div>
      </div>
      <div>
        <div class="small bold" style="margin-bottom:6px">Các cột sẽ được tạo / cập nhật trong cơ sở dữ liệu</div>
        <div class="table-wrap import-cols" style="max-height:300px"><table class="table">
          <thead><tr><th style="width:36px">Nhập</th><th>Cột trong Excel</th><th>Kiểu dữ liệu</th><th>Dùng làm</th><th>Ví dụ</th></tr></thead>
          <tbody id="imp-cols"></tbody></table></div>
        <div class="small muted" style="margin-top:6px">“Dùng làm” giúp màn hình Bán hàng biết cột nào là tên, giá, tồn kho. Các cột khác vẫn được lưu, hiển thị và tìm kiếm được.</div>
      </div>
      <div>
        <div class="small bold" style="margin-bottom:6px">Cách nhập ${empty ? '<span class="muted">(kho đang trống — cột sẽ được tạo đúng theo file)</span>' : ''}</div>
        <div class="stack" style="gap:6px">
          <label class="check"><input type="radio" name="imp-mode" value="merge" checked> <span><b>Gộp &amp; cập nhật</b> — trùng Mã SP (hoặc Tên nếu không có mã) thì cập nhật, chưa có thì thêm mới</span></label>
          <label class="check"><input type="radio" name="imp-mode" value="append"> <span><b>Thêm mới tất cả</b> — giữ nguyên dữ liệu cũ, thêm toàn bộ dòng trong file</span></label>
          <label class="check"><input type="radio" name="imp-mode" value="replace"> <span><b>Thay thế toàn bộ</b> — xóa hết sản phẩm và cột hiện có, dựng lại đúng theo file Excel</span></label>
        </div>
      </div>
      <div>
        <div class="small bold" style="margin-bottom:6px">Xem trước <span class="muted" id="imp-preview-note"></span></div>
        <div class="table-wrap" style="max-height:220px"><table class="table small" id="imp-preview"></table></div>
      </div>
    </div>`;

  const m = modal({
    title: 'Nhập sản phẩm từ Excel',
    wide: true,
    body,
    actions: [
      { label: 'Hủy' },
      { label: 'Nhập dữ liệu', cls: 'btn-primary', onClick: () => submit() },
    ],
  });
  const importBtn = $('.modal-foot .btn-primary', m.el);
  importBtn.disabled = true;

  const fileInput = $('#imp-file', body);
  const drop = $('#imp-drop', body);
  fileInput.onchange = () => fileInput.files[0] && readFile(fileInput.files[0]);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]); });

  async function readFile(file) {
    try {
      const buf = await file.arrayBuffer();
      wb = XLSX.read(buf, { type: 'array', cellDates: true, dense: true });
      const sel = $('#imp-sheet', body);
      sel.innerHTML = wb.SheetNames.map((n) => `<option>${esc(n)}</option>`).join('');
      sel.onchange = () => loadSheet(sel.value);
      $('#imp-step1', body).innerHTML = `<div class="row"><span class="badge">${esc(file.name)}</span><label class="btn btn-sm">Chọn file khác<input type="file" hidden accept=".xlsx,.xls,.xlsm,.csv,.ods"></label></div>`;
      $('#imp-step1 input', body).onchange = (e) => e.target.files[0] && readFile(e.target.files[0]);
      $('#imp-step2', body).classList.remove('hidden');
      loadSheet(wb.SheetNames[0]);
    } catch (e) {
      toast('Không đọc được file: ' + e.message, 'error');
    }
  }

  function loadSheet(name) {
    const ws = wb.Sheets[name];
    // Giữ dòng trống để số dòng khớp với Excel; rowOffset = dòng bắt đầu của vùng dữ liệu trong sheet.
    rowOffset = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).s.r : 0;
    aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true }).map((r) => r.map(cellValue));
    headerRow = Math.max(0, aoa.findIndex((r) => r.filter(filled).length >= 2));
    $('#imp-header', body).value = headerRow + 1 + rowOffset;
    $('#imp-header', body).onchange = (e) => { headerRow = Math.max(0, Number(e.target.value) - 1 - rowOffset); buildColumns(); };
    buildColumns();
  }

  function buildColumns() {
    const header = aoa[headerRow] || [];
    const rows = dataRows();
    const width = Math.max(header.length, ...rows.slice(0, 200).map((r) => r.length), 0);
    const seen = new Map();
    const headers = [];
    for (let i = 0; i < width; i++) {
      let h = header[i] === null || header[i] === undefined || String(header[i]).trim() === '' ? `Cột ${i + 1}` : String(header[i]).trim();
      const k = norm(h);
      if (seen.has(k)) { seen.set(k, seen.get(k) + 1); h = `${h} (${seen.get(k)})`; } else seen.set(k, 1);
      headers.push(h);
    }
    const types = headers.map((_, i) => detectType(rows.map((r) => r[i])));
    const existing = new Map(store.columns.map((c) => [norm(c.label), c]));
    const guessed = guessRoles(headers, types);
    cols = headers.map((h, i) => {
      const ex = existing.get(norm(h));
      const hasData = rows.some((r) => r[i] !== null && r[i] !== undefined && String(r[i]).trim() !== '');
      return {
        header: h,
        type: ex ? ex.type : types[i],
        role: ex?.role || (store.columns.some((c) => c.role === guessed[i] && norm(c.label) !== norm(h)) ? '' : guessed[i]),
        include: hasData || !!ex,
        existing: !!ex,
        sample: rows.map((r) => r[i]).find((v) => v !== null && v !== undefined && String(v).trim() !== '') ?? '',
      };
    });
    // Gộp vào kho đang có: nếu vai trò đã thuộc cột khác trong hệ thống thì vẫn gợi ý theo file khi chế độ thay thế.
    if (currentMode() === 'replace' || empty) cols.forEach((c, i) => { c.role = guessed[i]; c.type = types[i]; });
    renderCols();
    renderPreview();
  }

  function currentMode() { return $('input[name=imp-mode]:checked', body)?.value || 'merge'; }
  $$('input[name=imp-mode]', body).forEach((r) => r.addEventListener('change', () => { if (aoa.length) buildColumns(); }));

  function renderCols() {
    const roleOpts = (sel) => `<option value="">— Thông tin thêm —</option>` +
      Object.entries(ROLE_LABELS).map(([k, v]) => `<option value="${k}"${sel === k ? ' selected' : ''}>${v}</option>`).join('');
    $('#imp-cols', body).innerHTML = cols.map((c, i) => `<tr data-i="${i}">
      <td><input type="checkbox" data-k="include" ${c.include ? 'checked' : ''}></td>
      <td><b>${esc(c.header)}</b> ${c.existing && currentMode() !== 'replace' && !empty ? '<span class="badge">đã có</span>' : '<span class="badge badge-info">cột mới</span>'}</td>
      <td><select class="select input-sm" data-k="type"><option value="TEXT"${c.type === 'TEXT' ? ' selected' : ''}>Văn bản</option><option value="REAL"${c.type === 'REAL' ? ' selected' : ''}>Số</option></select></td>
      <td><select class="select input-sm" data-k="role">${roleOpts(c.role)}</select></td>
      <td class="small muted" style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.sample)}</td>
    </tr>`).join('');
    $('#imp-cols', body).onchange = (e) => {
      const tr = e.target.closest('tr');
      const c = cols[Number(tr.dataset.i)];
      const k = e.target.dataset.k;
      if (k === 'include') c.include = e.target.checked;
      if (k === 'type') c.type = e.target.value;
      if (k === 'role') {
        const role = e.target.value;
        if (role) cols.forEach((o) => { if (o !== c && o.role === role) o.role = ''; });
        c.role = role;
        if (role === 'price' || role === 'stock') c.type = 'REAL';
        if (role) c.include = true;
        renderCols();
      }
      renderPreview();
    };
  }

  function renderPreview() {
    const rows = dataRows();
    const used = cols.map((c, i) => ({ ...c, i })).filter((c) => c.include);
    const sample = rows.slice(0, 15);
    $('#imp-preview', body).innerHTML = `<thead><tr>${used.map((c) => `<th>${esc(c.header)}${c.role ? `<br><span class="badge">${ROLE_LABELS[c.role]}</span>` : ''}</th>`).join('')}</tr></thead>
      <tbody>${sample.map((r) => `<tr>${used.map((c) => `<td class="${c.type === 'REAL' ? 'num' : ''}">${esc(r[c.i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody>`;
    $('#imp-preview-note', body).textContent = rows.length > 15 ? `(15 / ${rows.length} dòng)` : `(${rows.length} dòng)`;
    const hasName = used.some((c) => c.role === 'name');
    $('#imp-summary', body).innerHTML = `${rows.length} dòng dữ liệu · ${used.length}/${cols.length} cột được nhập` +
      (hasName ? '' : ' · <span style="color:var(--warn)">Nên chọn một cột “Tên sản phẩm”</span>');
    importBtn.disabled = !used.length || !rows.length;
  }

  async function submit() {
    const mode = currentMode();
    const rows = dataRows();
    if (mode === 'replace' && store.products.length) {
      if (!window.confirm(`Thay thế toàn bộ sẽ xóa ${store.products.length} sản phẩm và các cột hiện có. Lịch sử đơn hàng vẫn được giữ. Tiếp tục?`)) return false;
    }
    importBtn.textContent = 'Đang nhập…';
    try {
      const res = await api.post('/api/products/import', {
        mode,
        columns: cols.map((c) => ({ header: c.header, type: c.type, role: c.role || null, include: c.include })),
        rows,
      });
      await store.reloadProducts();
      toast(`Đã nhập: ${res.inserted} thêm mới, ${res.updated} cập nhật${res.columnsAdded.length ? `, ${res.columnsAdded.length} cột mới` : ''}`);
      onDone?.();
    } finally {
      importBtn.textContent = 'Nhập dữ liệu';
    }
  }
}
