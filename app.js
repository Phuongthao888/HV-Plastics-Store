/* ==========================================================================
   Store Management System - Core JavaScript (app.js)
   Handles State, B&W Light/Dark Theme, Accent-Insensitive Search,
   Order Status Waiting Modal, Auto Inventory Sync, Item Returns,
   Paired Invoices View & Google Sheets Cloud Sync (SAN_PHAM / DON_HANG / QR_NGAN_HANG).
   ========================================================================== */

(function () {
  'use strict';

  // ==========================================
  // 1. STATE & STORAGE MANAGEMENT
  // ==========================================

  const DEFAULT_PRODUCTS = [
    { id: 'p1', sku: 'CF001', name: 'Cà phê Sữa Đá', category: 'Cà Phê', price: 29000, stock: 150 },
    { id: 'p2', sku: 'CF002', name: 'Cà phê Muối Cháy', category: 'Cà Phê', price: 35000, stock: 85 },
    { id: 'p3', sku: 'CF003', name: 'Bạc Xỉu Sài Gòn', category: 'Cà Phê', price: 32000, stock: 120 },
    { id: 'p4', sku: 'TS001', name: 'Trà Sữa Ô Long Lài', category: 'Trà Sữa', price: 42000, stock: 60 },
    { id: 'p5', sku: 'TS002', name: 'Trà Đào Cam Sả', category: 'Trà Trái Cây', price: 39000, stock: 45 },
    { id: 'p6', sku: 'BK001', name: 'Bánh Croissant Bơ Tỏi', category: 'Bánh Ngọt', price: 28000, stock: 20 },
    { id: 'p7', sku: 'BK002', name: 'Bánh Tiramisu Truyền Thống', category: 'Bánh Ngọt', price: 45000, stock: 12 }
  ];

  const DEFAULT_ORDERS = [
    {
      id: 'ORD-1001',
      date: new Date(Date.now() - 3600000 * 2).toISOString(),
      items: [
        { id: 'p2', name: 'Cà phê Muối Cháy', price: 35000, qty: 2, total: 70000 },
        { id: 'p6', name: 'Bánh Croissant Bơ Tỏi', price: 28000, qty: 1, total: 28000 }
      ],
      originalTotal: 98000,
      total: 98000,
      method: 'cash',
      paymentStatus: 'paid',
      remark: 'Tiền mặt',
      returnInfo: null
    },
    {
      id: 'ORD-1002',
      date: new Date(Date.now() - 3600000 * 24).toISOString(),
      items: [
        { id: 'p4', name: 'Trà Sữa Ô Long Lài', price: 42000, qty: 3, total: 126000 }
      ],
      originalTotal: 126000,
      total: 126000,
      method: 'transfer',
      paymentStatus: 'paid',
      remark: 'Chuyển khoản',
      returnInfo: null
    },
    {
      id: 'ORD-1003',
      date: new Date(Date.now() - 3600000 * 48).toISOString(),
      items: [
        { id: 'p3', name: 'Bạc Xỉu Sài Gòn', price: 32000, qty: 5, total: 160000 },
        { id: 'p7', name: 'Bánh Tiramisu Truyền Thống', price: 45000, qty: 2, total: 90000 }
      ],
      originalTotal: 250000,
      total: 218000, // Adjusted after return
      method: 'debt',
      paymentStatus: 'unpaid',
      remark: 'Công nợ',
      returnInfo: {
        returnId: 'RET-1003',
        returnDate: new Date(Date.now() - 3600000 * 12).toISOString(),
        returnedItems: [
          { id: 'p3', name: 'Bạc Xỉu Sài Gòn', price: 32000, returnedQty: 1, totalRefund: 32000 }
        ],
        refundAmount: 32000,
        adjustedTotal: 218000
      }
    }
  ];

  const DEFAULT_BANK_QR = {
    bankName: 'MBBank',
    accNo: '0988888888',
    ownerName: 'CỬA HÀNG STORE CONTROL',
    customQrUrl: ''
  };

  const appState = {
    theme: localStorage.getItem('store_theme') || 'light',
    products: JSON.parse(localStorage.getItem('store_products')) || DEFAULT_PRODUCTS,
    orders: JSON.parse(localStorage.getItem('store_orders')) || DEFAULT_ORDERS,
    bankQr: JSON.parse(localStorage.getItem('store_bank_qr')) || DEFAULT_BANK_QR,
    gsheetConfig: JSON.parse(localStorage.getItem('store_gsheet_config')) || {
      webAppUrl: '',
      sheetId: '',
      clientId: '',
      clientSecret: '',
      connected: false
    },
    gsheetSyncEnabled: false,  // true khi đã authenticate thành công
    currentOrderItems: [],
    activeOrderId: null,
    pendingPrint: false,
    selectedOrderStatus: null,
    currentReturnOrderId: null,
    paymentRemarkFilter: 'all',
    paymentStatusFilter: 'all',
    dashboardPeriod: 'day',
    salesChart: null,
    paymentChart: null
  };

  // Save helpers — LocalStorage + optional GSheet cloud sync
  function saveProducts() {
    localStorage.setItem('store_products', JSON.stringify(appState.products));
    if (appState.gsheetSyncEnabled) {
      GSheetSync.saveProducts(appState.products)
        .then(() => appendSyncLog('✓ SAN_PHAM synced'))
        .catch(e => appendSyncLog('✗ SAN_PHAM: ' + e.message));
    }
  }
  function saveOrders() {
    localStorage.setItem('store_orders', JSON.stringify(appState.orders));
    if (appState.gsheetSyncEnabled) {
      GSheetSync.saveOrders(appState.orders)
        .then(() => appendSyncLog('✓ DON_HANG synced'))
        .catch(e => appendSyncLog('✗ DON_HANG: ' + e.message));
    }
  }
  function saveBankQr() {
    localStorage.setItem('store_bank_qr', JSON.stringify(appState.bankQr));
    if (appState.gsheetSyncEnabled) {
      GSheetSync.saveBankQr(appState.bankQr)
        .then(() => appendSyncLog('✓ QR_NGAN_HANG synced'))
        .catch(e => appendSyncLog('✗ QR_NGAN_HANG: ' + e.message));
    }
  }
  function saveGSheetConfig() {
    localStorage.setItem('store_gsheet_config', JSON.stringify(appState.gsheetConfig));
  }

  // Sync log helper
  function appendSyncLog(msg) {
    const container = document.getElementById('sync-log-container');
    const logEl = document.getElementById('sync-log');
    if (!container || !logEl) return;
    container.style.display = 'block';
    const time = new Date().toLocaleTimeString('vi-VN');
    logEl.innerHTML += `<div>[${time}] ${msg}</div>`;
    logEl.scrollTop = logEl.scrollHeight;
  }

  // Update GSheet connected badge & button states
  function updateGSheetBadge() {
    const badge = document.getElementById('gsheet-status-badge');
    const text = document.getElementById('gsheet-status-text');
    const syncIndicator = document.getElementById('sync-status-indicator');
    const syncNowBtn = document.getElementById('btn-sync-now');

    if (appState.gsheetSyncEnabled) {
      badge.classList.add('connected');
      text.textContent = 'GSheet: Online';
      if (syncIndicator) syncIndicator.textContent = '● Online (Google Sheets)';
      if (syncNowBtn) syncNowBtn.disabled = false;
    } else if (appState.gsheetConfig.sheetId) {
      badge.classList.remove('connected');
      text.textContent = 'GSheet: Chưa kết nối';
      if (syncIndicator) syncIndicator.textContent = '● Offline (LocalStorage)';
      if (syncNowBtn) syncNowBtn.disabled = true;
    } else {
      badge.classList.remove('connected');
      text.textContent = 'Chưa cấu hình GSheet';
      if (syncIndicator) syncIndicator.textContent = '● Offline (LocalStorage)';
      if (syncNowBtn) syncNowBtn.disabled = true;
    }
  }

  // ==========================================
  // 2. HELPER FUNCTIONS
  // ==========================================

  function removeVietnameseAccents(str) {
    if (!str) return '';
    return str
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .trim();
  }

  function formatVND(amount) {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })
      .format(amount || 0);
  }

  function formatDate(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${hours}:${mins} - ${day}/${month}/${year}`;
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `<span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      setTimeout(() => toast.remove(), 250);
    }, 3000);
  }

  // ==========================================
  // 3. THEME TOGGLE (LIGHT / DARK B&W)
  // ==========================================

  function initTheme() {
    document.documentElement.setAttribute('data-theme', appState.theme);
    updateThemeIcons();

    const themeBtn = document.getElementById('theme-toggle-btn');
    themeBtn.addEventListener('click', () => {
      appState.theme = appState.theme === 'light' ? 'dark' : 'light';
      localStorage.setItem('store_theme', appState.theme);
      document.documentElement.setAttribute('data-theme', appState.theme);
      updateThemeIcons();
      renderDashboardCharts();
      renderPairedInvoicesTable();
      showToast(`Đã chuyển sang giao diện ${appState.theme === 'dark' ? 'Tối' : 'Sáng'}`);
    });
  }

  function updateThemeIcons() {
    const sunIcon = document.getElementById('theme-sun-icon');
    const moonIcon = document.getElementById('theme-moon-icon');
    if (appState.theme === 'dark') {
      sunIcon.style.display = 'none';
      moonIcon.style.display = 'block';
    } else {
      sunIcon.style.display = 'block';
      moonIcon.style.display = 'none';
    }
  }

  // ==========================================
  // 4. NAVIGATION MODULE SWITCHING
  // ==========================================

  function initNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    const views = document.querySelectorAll('.module-view');

    navItems.forEach(item => {
      item.addEventListener('click', () => {
        const target = item.getAttribute('data-target');
        navItems.forEach(n => n.classList.remove('active'));
        views.forEach(v => v.classList.remove('active'));

        item.classList.add('active');
        document.getElementById(`view-${target}`).classList.add('active');

        if (target === 'dashboard') renderDashboard();
        if (target === 'products') renderProductsTable();
        if (target === 'payments') renderPairedInvoicesTable();
      });
    });
  }

  // ==========================================
  // 5. PRODUCT MANAGEMENT MODULE
  // ==========================================

  function renderProductsTable() {
    const tbody = document.getElementById('products-table-body');
    const searchVal = removeVietnameseAccents(document.getElementById('product-search-input').value);
    const catVal = document.getElementById('product-category-filter').value;

    const categories = Array.from(new Set(appState.products.map(p => p.category)));
    const catFilterSelect = document.getElementById('product-category-filter');
    catFilterSelect.innerHTML = `<option value="all">Tất cả danh mục (${categories.length})</option>` +
      categories.map(c => `<option value="${c}" ${c === catVal ? 'selected' : ''}>${c}</option>`).join('');

    const filtered = appState.products.filter(p => {
      const matchSearch = !searchVal ||
        removeVietnameseAccents(p.name).includes(searchVal) ||
        removeVietnameseAccents(p.sku).includes(searchVal) ||
        removeVietnameseAccents(p.category).includes(searchVal);
      const matchCat = catVal === 'all' || p.category === catVal;
      return matchSearch && matchCat;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted" style="padding: 2rem;">Không tìm thấy sản phẩm phù hợp.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(p => {
      let stockBadgeClass = 'badge-paid';
      let stockStatusText = 'Còn hàng';
      if (p.stock <= 0) {
        stockBadgeClass = 'badge-unpaid';
        stockStatusText = 'Hết hàng';
      } else if (p.stock <= 10) {
        stockBadgeClass = 'badge-method';
        stockStatusText = 'Sắp hết';
      }

      return `
        <tr>
          <td class="font-mono font-bold">${p.sku}</td>
          <td class="font-bold">${p.name}</td>
          <td><span class="badge badge-method">${p.category}</span></td>
          <td>
            <input type="number" class="form-control receipt-price-input inline-price-edit" data-id="${p.id}" value="${p.price}" step="1000" min="0">
          </td>
          <td>
            <input type="number" class="form-control receipt-item-input inline-stock-edit" data-id="${p.id}" value="${p.stock}" min="0">
          </td>
          <td><span class="badge ${stockBadgeClass}">${stockStatusText}</span></td>
          <td class="text-right">
            <button class="btn btn-outline btn-sm btn-edit-product" data-id="${p.id}">Sửa</button>
            <button class="btn btn-outline btn-sm btn-delete-product" data-id="${p.id}" style="color: #ef4444; border-color: #fca5a5;">Xóa</button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('.inline-price-edit').forEach(input => {
      input.addEventListener('change', (e) => {
        const id = e.target.getAttribute('data-id');
        const newPrice = parseFloat(e.target.value) || 0;
        const prod = appState.products.find(p => p.id === id);
        if (prod) {
          prod.price = newPrice;
          saveProducts();
          showToast(`Đã cập nhật giá cho ${prod.name}: ${formatVND(newPrice)}`);
        }
      });
    });

    tbody.querySelectorAll('.inline-stock-edit').forEach(input => {
      input.addEventListener('change', (e) => {
        const id = e.target.getAttribute('data-id');
        const newStock = parseInt(e.target.value) || 0;
        const prod = appState.products.find(p => p.id === id);
        if (prod) {
          prod.stock = newStock;
          saveProducts();
          renderProductsTable();
          showToast(`Đã cập nhật tồn kho cho ${prod.name}: ${newStock}`);
        }
      });
    });

    tbody.querySelectorAll('.btn-edit-product').forEach(btn => {
      btn.addEventListener('click', () => openProductModal(btn.getAttribute('data-id')));
    });

    tbody.querySelectorAll('.btn-delete-product').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        const prod = appState.products.find(p => p.id === id);
        if (confirm(`Bạn có chắc muốn xóa sản phẩm "${prod.name}"?`)) {
          appState.products = appState.products.filter(p => p.id !== id);
          saveProducts();
          renderProductsTable();
          renderQuickProductGrid();
          showToast(`Đã xóa sản phẩm ${prod.name}`);
        }
      });
    });
  }

  function initProductEvents() {
    document.getElementById('product-search-input').addEventListener('input', renderProductsTable);
    document.getElementById('product-category-filter').addEventListener('change', renderProductsTable);
    document.getElementById('btn-add-product').addEventListener('click', () => openProductModal(null));

    document.querySelectorAll('.btn-close-modal').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('active'));
      });
    });

    document.getElementById('product-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('product-id-field').value;
      const sku = document.getElementById('product-sku-field').value.trim();
      const name = document.getElementById('product-name-field').value.trim();
      const category = document.getElementById('product-category-field').value.trim();
      const price = parseFloat(document.getElementById('product-price-field').value) || 0;
      const stock = parseInt(document.getElementById('product-stock-field').value) || 0;

      if (id) {
        const prod = appState.products.find(p => p.id === id);
        if (prod) {
          prod.sku = sku;
          prod.name = name;
          prod.category = category;
          prod.price = price;
          prod.stock = stock;
        }
      } else {
        appState.products.unshift({
          id: 'p_' + Date.now(),
          sku: sku || 'SKU' + Math.floor(Math.random() * 1000),
          name,
          category,
          price,
          stock
        });
      }

      saveProducts();
      document.getElementById('product-modal').classList.remove('active');
      renderProductsTable();
      renderQuickProductGrid();
      showToast('Đã lưu sản phẩm thành công!');
    });

    // Excel Import
    document.getElementById('btn-import-excel').addEventListener('click', () => {
      document.getElementById('excel-modal').classList.add('active');
      document.getElementById('excel-preview-container').style.display = 'none';
      document.getElementById('btn-confirm-import').disabled = true;
    });

    let parsedExcelData = [];
    document.getElementById('excel-file-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = function (evt) {
        try {
          const data = new Uint8Array(evt.target.result);
          const workbook = XLSX.read(data, { type: 'array' });
          const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
          const jsonRows = XLSX.utils.sheet_to_json(firstSheet);

          parsedExcelData = jsonRows.map((row, idx) => ({
            sku: row['SKU'] || row['Mã'] || row['Mã SP'] || ('IMP' + (100 + idx)),
            name: row['Tên sản phẩm'] || row['Tên'] || row['Name'] || 'Sản phẩm mới',
            category: row['Danh mục'] || row['Nhóm'] || 'Khác',
            price: parseFloat(row['Giá'] || row['Đơn giá'] || row['Price'] || 0),
            stock: parseInt(row['Tồn kho'] || row['Số lượng'] || row['Stock'] || 0)
          }));

          const previewTbody = document.querySelector('#excel-preview-table tbody');
          previewTbody.innerHTML = parsedExcelData.slice(0, 5).map(r => `
            <tr>
              <td>${r.sku}</td>
              <td>${r.name}</td>
              <td>${r.category}</td>
              <td>${formatVND(r.price)}</td>
              <td>${r.stock}</td>
            </tr>
          `).join('');

          document.getElementById('excel-row-count').textContent = parsedExcelData.length;
          document.getElementById('excel-preview-container').style.display = 'block';
          document.getElementById('btn-confirm-import').disabled = false;
        } catch (err) {
          alert('Không thể đọc file Excel. Vui lòng kiểm tra định dạng file .xlsx hoặc .csv');
        }
      };
      reader.readAsArrayBuffer(file);
    });

    document.getElementById('btn-confirm-import').addEventListener('click', () => {
      if (parsedExcelData.length === 0) return;
      parsedExcelData.forEach(item => {
        const existing = appState.products.find(p => p.sku === item.sku);
        if (existing) {
          existing.name = item.name;
          existing.category = item.category;
          existing.price = item.price;
          existing.stock += item.stock;
        } else {
          appState.products.push({
            id: 'p_' + Date.now() + Math.random().toString(36).substr(2, 5),
            ...item
          });
        }
      });

      saveProducts();
      document.getElementById('excel-modal').classList.remove('active');
      renderProductsTable();
      renderQuickProductGrid();
      showToast(`Đã nhập ${parsedExcelData.length} sản phẩm từ Excel!`);
    });

    // Excel Export
    document.getElementById('btn-export-excel').addEventListener('click', () => {
      const exportData = appState.products.map(p => ({
        'Mã SKU': p.sku,
        'Tên Sản Phẩm': p.name,
        'Danh Mục': p.category,
        'Giá Bán (VNĐ)': p.price,
        'Tồn Kho': p.stock
      }));

      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Sản Phẩm');
      XLSX.writeFile(workbook, `Danh_Sach_San_Pham_${new Date().toISOString().slice(0,10)}.xlsx`);
    });
  }

  function openProductModal(id) {
    const modal = document.getElementById('product-modal');
    const title = document.getElementById('product-modal-title');
    const form = document.getElementById('product-form');
    form.reset();

    if (id) {
      const prod = appState.products.find(p => p.id === id);
      if (prod) {
        title.textContent = 'Chỉnh Sửa Sản Phẩm';
        document.getElementById('product-id-field').value = prod.id;
        document.getElementById('product-sku-field').value = prod.sku;
        document.getElementById('product-name-field').value = prod.name;
        document.getElementById('product-category-field').value = prod.category;
        document.getElementById('product-price-field').value = prod.price;
        document.getElementById('product-stock-field').value = prod.stock;
      }
    } else {
      title.textContent = 'Thêm Sản Phẩm Mới';
      document.getElementById('product-id-field').value = '';
      document.getElementById('product-sku-field').value = 'SKU' + Math.floor(100 + Math.random() * 900);
    }
    modal.classList.add('active');
  }

  // ==========================================
  // 6. ORDER CREATION & RECEIPT SLIP MODULE
  // ==========================================

  function initOrderModule() {
    renderQuickProductGrid();
    setupProductSearch();
    setupCustomItemEntry();
    setupPaymentMethodRadio();
    setupOrderExportButtons();
    setupOrderStatusModal();
    updateReceiptView();
  }

  function renderQuickProductGrid() {
    const grid = document.getElementById('quick-product-grid');
    grid.innerHTML = appState.products.slice(0, 8).map(p => `
      <div class="card" style="padding: 0.6rem; cursor: pointer; text-align: center; font-size: 0.8rem;" data-id="${p.id}">
        <div style="font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${p.name}</div>
        <div style="color: var(--text-muted); font-family: var(--font-mono);">${formatVND(p.price)}</div>
        <div class="text-xs text-muted">Kho: ${p.stock}</div>
      </div>
    `).join('');

    grid.querySelectorAll('.card').forEach(card => {
      card.addEventListener('click', () => {
        const id = card.getAttribute('data-id');
        const prod = appState.products.find(p => p.id === id);
        if (prod) addProductToOrder(prod);
      });
    });
  }

  function setupProductSearch() {
    const searchInput = document.getElementById('order-product-search');
    const searchResults = document.getElementById('order-search-results');

    searchInput.addEventListener('input', () => {
      const query = removeVietnameseAccents(searchInput.value);
      if (!query) {
        searchResults.classList.remove('active');
        return;
      }

      const matches = appState.products.filter(p =>
        removeVietnameseAccents(p.name).includes(query) ||
        removeVietnameseAccents(p.sku).includes(query)
      );

      if (matches.length === 0) {
        searchResults.innerHTML = `<div class="p-3 text-muted text-xs text-center">Không tìm thấy sản phẩm</div>`;
      } else {
        searchResults.innerHTML = matches.map(p => `
          <div class="search-item" data-id="${p.id}">
            <div class="search-item-info">
              <span class="search-item-title">${p.name}</span>
              <span class="search-item-meta">SKU: ${p.sku} | Tồn kho: ${p.stock}</span>
            </div>
            <span class="search-item-price">${formatVND(p.price)}</span>
          </div>
        `).join('');

        searchResults.querySelectorAll('.search-item').forEach(item => {
          item.addEventListener('click', () => {
            const id = item.getAttribute('data-id');
            const prod = appState.products.find(p => p.id === id);
            if (prod) addProductToOrder(prod);
            searchInput.value = '';
            searchResults.classList.remove('active');
          });
        });
      }

      searchResults.classList.add('active');
    });

    document.addEventListener('click', (e) => {
      if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
        searchResults.classList.remove('active');
      }
    });
  }

  function setupCustomItemEntry() {
    document.getElementById('btn-add-custom-item').addEventListener('click', () => {
      const nameInput = document.getElementById('custom-item-name');
      const priceInput = document.getElementById('custom-item-price');
      const qtyInput = document.getElementById('custom-item-qty');

      const name = nameInput.value.trim() || 'Món Tùy Chỉnh';
      const price = parseFloat(priceInput.value) || 0;
      const qty = parseInt(qtyInput.value) || 1;

      appState.currentOrderItems.push({
        id: 'cust_' + Date.now(),
        name,
        price,
        qty,
        total: price * qty
      });

      nameInput.value = '';
      priceInput.value = '';
      qtyInput.value = '1';

      updateReceiptView();
      showToast(`Đã thêm món điền tay: ${name}`);
    });
  }

  function addProductToOrder(prod) {
    const existing = appState.currentOrderItems.find(i => i.id === prod.id);
    if (existing) {
      existing.qty += 1;
      existing.total = existing.qty * existing.price;
    } else {
      appState.currentOrderItems.push({
        id: prod.id,
        name: prod.name,
        price: prod.price,
        qty: 1,
        total: prod.price
      });
    }
    updateReceiptView();
  }

  function updateReceiptView() {
    const tbody = document.getElementById('receipt-items-body');
    const orderIdElem = document.getElementById('receipt-order-id');
    const dateTimeElem = document.getElementById('receipt-date-time');

    if (!appState.activeOrderId) {
      appState.activeOrderId = 'ORD-' + Math.floor(1000 + Math.random() * 9000);
    }

    orderIdElem.textContent = `Đơn hàng: #${appState.activeOrderId}`;
    dateTimeElem.textContent = `Ngày: ${formatDate(new Date().toISOString())}`;

    if (appState.currentOrderItems.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted" style="padding: 1.5rem 0;">Chưa chọn sản phẩm nào vào đơn hàng</td></tr>`;
      document.getElementById('receipt-total-qty').textContent = '0';
      document.getElementById('receipt-total-amount').textContent = '0 ₫';
      return;
    }

    let totalQty = 0;
    let totalAmt = 0;

    tbody.innerHTML = appState.currentOrderItems.map((item, idx) => {
      totalQty += item.qty;
      totalAmt += item.total;

      return `
        <tr>
          <td>
            <div class="font-bold">${item.name}</div>
          </td>
          <td style="text-align: center;">
            <input type="number" class="form-control receipt-item-input order-qty-change" data-index="${idx}" value="${item.qty}" min="1">
          </td>
          <td style="text-align: right;">
            <input type="number" class="form-control receipt-price-input order-price-change" data-index="${idx}" value="${item.price}" step="1000" min="0">
          </td>
          <td style="text-align: right;" class="font-mono font-bold">${formatVND(item.total)}</td>
          <td style="text-align: right;">
            <button class="btn-remove-line" data-index="${idx}" style="background:none; border:none; color:#ef4444; cursor:pointer;">&times;</button>
          </td>
        </tr>
      `;
    }).join('');

    document.getElementById('receipt-total-qty').textContent = totalQty;
    document.getElementById('receipt-total-amount').textContent = formatVND(totalAmt);

    tbody.querySelectorAll('.order-qty-change').forEach(input => {
      input.addEventListener('change', (e) => {
        const idx = parseInt(e.target.getAttribute('data-index'));
        const newQty = parseInt(e.target.value) || 1;
        appState.currentOrderItems[idx].qty = newQty;
        appState.currentOrderItems[idx].total = newQty * appState.currentOrderItems[idx].price;
        updateReceiptView();
      });
    });

    tbody.querySelectorAll('.order-price-change').forEach(input => {
      input.addEventListener('change', (e) => {
        const idx = parseInt(e.target.getAttribute('data-index'));
        const newPrice = parseFloat(e.target.value) || 0;
        appState.currentOrderItems[idx].price = newPrice;
        appState.currentOrderItems[idx].total = appState.currentOrderItems[idx].qty * newPrice;
        updateReceiptView();
      });
    });

    tbody.querySelectorAll('.btn-remove-line').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-index'));
        appState.currentOrderItems.splice(idx, 1);
        updateReceiptView();
      });
    });
  }

  function setupPaymentMethodRadio() {
    const radios = document.getElementsByName('payment_method');
    const qrContainer = document.getElementById('bank-qr-container');
    const debtContainer = document.getElementById('debt-notice-container');

    radios.forEach(radio => {
      radio.addEventListener('change', (e) => {
        const method = e.target.value;
        if (method === 'transfer') {
          qrContainer.style.display = 'block';
          debtContainer.style.display = 'none';
          updateBankQrPreview();
        } else if (method === 'debt') {
          qrContainer.style.display = 'none';
          debtContainer.style.display = 'block';
        } else {
          qrContainer.style.display = 'none';
          debtContainer.style.display = 'none';
        }
      });
    });
  }

  function updateBankQrPreview() {
    const qrImg = document.getElementById('receipt-qr-img');
    const detailsDiv = document.getElementById('qr-bank-details');

    const totalAmt = appState.currentOrderItems.reduce((sum, i) => sum + i.total, 0);
    const { bankName, accNo, ownerName, customQrUrl } = appState.bankQr;

    if (customQrUrl) {
      qrImg.src = customQrUrl;
      qrImg.style.display = 'inline-block';
    } else {
      const qrUrl = `https://img.vietqr.io/image/${bankName}-${accNo}-compact.png?amount=${totalAmt}&addInfo=DH${appState.activeOrderId}&accountName=${encodeURIComponent(ownerName)}`;
      qrImg.src = qrUrl;
      qrImg.style.display = 'inline-block';
    }

    detailsDiv.innerHTML = `<strong>${bankName}</strong> - STK: <strong>${accNo}</strong><br>CTK: ${ownerName}`;
  }

  function setupOrderExportButtons() {
    document.getElementById('btn-reset-order').addEventListener('click', () => {
      if (confirm('Bạn có chắc muốn làm mới / xóa đơn hàng hiện tại?')) {
        resetOrder();
      }
    });

    document.getElementById('btn-export-invoice').addEventListener('click', () => {
      if (appState.currentOrderItems.length === 0) {
        alert('Vui lòng chọn ít nhất 1 sản phẩm vào đơn hàng!');
        return;
      }
      appState.pendingPrint = false;
      openOrderStatusModal();
    });

    document.getElementById('btn-export-and-print').addEventListener('click', () => {
      if (appState.currentOrderItems.length === 0) {
        alert('Vui lòng chọn ít nhất 1 sản phẩm vào đơn hàng!');
        return;
      }
      appState.pendingPrint = true;
      openOrderStatusModal();
    });
  }

  function openOrderStatusModal() {
    const totalAmt = appState.currentOrderItems.reduce((sum, i) => sum + i.total, 0);
    const methodRadio = document.querySelector('input[name="payment_method"]:checked').value;
    let remarkText = 'Tiền mặt';
    if (methodRadio === 'transfer') remarkText = 'Chuyển khoản';
    if (methodRadio === 'debt') remarkText = 'Công nợ';

    document.getElementById('pending-order-id').textContent = `#${appState.activeOrderId}`;
    document.getElementById('pending-order-total').textContent = formatVND(totalAmt);
    document.getElementById('pending-order-method-badge').innerHTML = `<span class="badge badge-method">Phương thức: ${remarkText}</span>`;

    // Reset status selection
    appState.selectedOrderStatus = null;
    document.getElementById('opt-status-paid').style.borderColor = 'var(--border-color)';
    document.getElementById('opt-status-unpaid').style.borderColor = 'var(--border-color)';
    document.getElementById('btn-confirm-order-status').disabled = true;

    document.getElementById('order-status-modal').classList.add('active');
  }

  function setupOrderStatusModal() {
    const optPaid = document.getElementById('opt-status-paid');
    const optUnpaid = document.getElementById('opt-status-unpaid');
    const confirmBtn = document.getElementById('btn-confirm-order-status');

    optPaid.addEventListener('click', () => {
      appState.selectedOrderStatus = 'paid';
      optPaid.style.borderColor = 'var(--text-main)';
      optUnpaid.style.borderColor = 'var(--border-color)';
      confirmBtn.disabled = false;
    });

    optUnpaid.addEventListener('click', () => {
      appState.selectedOrderStatus = 'unpaid';
      optUnpaid.style.borderColor = 'var(--text-main)';
      optPaid.style.borderColor = 'var(--border-color)';
      confirmBtn.disabled = false;
    });

    confirmBtn.addEventListener('click', () => {
      if (!appState.selectedOrderStatus) return;

      const methodRadio = document.querySelector('input[name="payment_method"]:checked').value;
      let remarkText = 'Tiền mặt';
      if (methodRadio === 'transfer') remarkText = 'Chuyển khoản';
      if (methodRadio === 'debt') remarkText = 'Công nợ';

      const totalAmt = appState.currentOrderItems.reduce((sum, i) => sum + i.total, 0);

      const newOrder = {
        id: appState.activeOrderId,
        date: new Date().toISOString(),
        items: [...appState.currentOrderItems],
        originalTotal: totalAmt,
        total: totalAmt,
        method: methodRadio,
        paymentStatus: appState.selectedOrderStatus,
        remark: remarkText,
        isPrinted: appState.pendingPrint,
        returnInfo: null
      };

      // 1. Save order
      appState.orders.unshift(newOrder);
      saveOrders();

      // 2. DEDUCT INVENTORY STOCK
      appState.currentOrderItems.forEach(item => {
        const prod = appState.products.find(p => p.id === item.id);
        if (prod) {
          prod.stock = Math.max(0, prod.stock - item.qty);
        }
      });
      saveProducts();

      document.getElementById('order-status-modal').classList.remove('active');

      // 3. Trigger Print if requested
      if (appState.pendingPrint) {
        window.print();
      }

      showToast(`Đã xuất đơn hàng #${newOrder.id} (${newOrder.paymentStatus === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán'})!`);

      resetOrder();
      renderProductsTable();
      renderDashboard();
      renderPairedInvoicesTable();
    });
  }

  function resetOrder() {
    appState.currentOrderItems = [];
    appState.activeOrderId = 'ORD-' + Math.floor(1000 + Math.random() * 9000);
    updateReceiptView();
  }

  // ==========================================
  // 7. RETURN ITEMS MODULE (XỬ LÝ TRẢ HÀNG)
  // ==========================================

  function initReturnItemsModule() {
    const confirmBtn = document.getElementById('btn-confirm-return');
    confirmBtn.addEventListener('click', () => {
      const order = appState.orders.find(o => o.id === appState.currentReturnOrderId);
      if (!order) return;

      const returnRows = document.querySelectorAll('.return-item-qty-input');
      const returnedItems = [];
      let totalRefund = 0;

      returnRows.forEach(input => {
        const itemIdx = parseInt(input.getAttribute('data-index'));
        const qtyToReturn = parseInt(input.value) || 0;
        if (qtyToReturn > 0) {
          const item = order.items[itemIdx];
          const refundPrice = item.price * qtyToReturn;
          totalRefund += refundPrice;
          returnedItems.push({
            id: item.id,
            name: item.name,
            price: item.price,
            returnedQty: qtyToReturn,
            totalRefund: refundPrice
          });

          // RESTORE RETURNED QUANTITY BACK TO PRODUCT INVENTORY
          const prod = appState.products.find(p => p.id === item.id);
          if (prod) {
            prod.stock += qtyToReturn;
          }
        }
      });

      if (returnedItems.length === 0) {
        alert('Vui lòng chọn số lượng sản phẩm trả lại lớn hơn 0!');
        return;
      }

      const newAdjustedTotal = Math.max(0, order.originalTotal - totalRefund);

      order.returnInfo = {
        returnId: 'RET-' + order.id.replace('ORD-', ''),
        returnDate: new Date().toISOString(),
        returnedItems,
        refundAmount: totalRefund,
        adjustedTotal: newAdjustedTotal
      };
      order.total = newAdjustedTotal;

      saveOrders();
      saveProducts();

      document.getElementById('return-items-modal').classList.remove('active');
      showToast(`Đã ghi nhận trả hàng cho đơn #${order.id} và hoàn lại tồn kho!`);

      renderProductsTable();
      renderDashboard();
      renderPairedInvoicesTable();
    });
  }

  function openReturnModal(orderId) {
    const order = appState.orders.find(o => o.id === orderId);
    if (!order) return;

    appState.currentReturnOrderId = orderId;
    document.getElementById('return-modal-order-id').textContent = `#${order.id}`;
    document.getElementById('return-modal-order-date').textContent = formatDate(order.date);

    const tbody = document.getElementById('return-items-table-body');
    tbody.innerHTML = order.items.map((item, idx) => `
      <tr>
        <td class="font-bold">${item.name}</td>
        <td class="text-center font-mono">${item.qty}</td>
        <td class="text-right font-mono">${formatVND(item.price)}</td>
        <td class="text-center">
          <input type="number" class="form-control receipt-item-input return-item-qty-input" data-index="${idx}" data-price="${item.price}" value="0" min="0" max="${item.qty}">
        </td>
        <td class="text-right font-mono font-bold line-refund-amt">0 ₫</td>
      </tr>
    `).join('');

    updateReturnSum(order.originalTotal);

    tbody.querySelectorAll('.return-item-qty-input').forEach(input => {
      input.addEventListener('change', () => updateReturnSum(order.originalTotal));
      input.addEventListener('input', () => updateReturnSum(order.originalTotal));
    });

    document.getElementById('return-items-modal').classList.add('active');
  }

  function updateReturnSum(originalTotal) {
    let totalRefund = 0;
    const rows = document.querySelectorAll('#return-items-table-body tr');

    rows.forEach(row => {
      const input = row.querySelector('.return-item-qty-input');
      const lineRefundCell = row.querySelector('.line-refund-amt');
      if (input) {
        const qty = parseInt(input.value) || 0;
        const price = parseFloat(input.getAttribute('data-price')) || 0;
        const refund = qty * price;
        totalRefund += refund;
        lineRefundCell.textContent = formatVND(refund);
      }
    });

    const newTotal = Math.max(0, originalTotal - totalRefund);

    document.getElementById('return-sum-original').textContent = formatVND(originalTotal);
    document.getElementById('return-sum-refund').textContent = `- ${formatVND(totalRefund)}`;
    document.getElementById('return-sum-new-total').textContent = formatVND(newTotal);
  }

  // ==========================================
  // 8. PAIRED INVOICES VIEW (HÓA ĐƠN ĐI THEO CẶP)
  // ==========================================

  function renderPairedInvoicesTable() {
    const container = document.getElementById('paired-invoices-container');
    const remarkFilter = appState.paymentRemarkFilter;
    const statusFilter = appState.paymentStatusFilter;

    let totalPaid = 0;
    let countPaid = 0;
    let totalUnpaid = 0;
    let countUnpaid = 0;

    appState.orders.forEach(o => {
      if (o.paymentStatus === 'paid') {
        totalPaid += o.total;
        countPaid++;
      } else {
        totalUnpaid += o.total;
        countUnpaid++;
      }
    });

    document.getElementById('payment-summary-paid').textContent = formatVND(totalPaid);
    document.getElementById('payment-count-paid').textContent = `${countPaid} đơn hàng`;
    document.getElementById('payment-summary-unpaid').textContent = formatVND(totalUnpaid);
    document.getElementById('payment-count-unpaid').textContent = `${countUnpaid} đơn hàng`;

    const filtered = appState.orders.filter(o => {
      const matchRemark = remarkFilter === 'all' || o.method === remarkFilter;
      const matchStatus = statusFilter === 'all' || o.paymentStatus === statusFilter;
      return matchRemark && matchStatus;
    });

    if (filtered.length === 0) {
      container.innerHTML = `<div class="card text-center text-muted" style="padding: 2.5rem;">Không có cặp hóa đơn nào khớp bộ lọc.</div>`;
      return;
    }

    container.innerHTML = filtered.map(o => {
      const isPaid = o.paymentStatus === 'paid';
      const statusBadge = isPaid
        ? `<span class="badge badge-paid">Đã thanh toán</span>`
        : `<span class="badge badge-unpaid">Chưa thanh toán</span>`;

      const origItemsList = o.items.map(i => `
        <div class="flex justify-between text-xs py-1" style="border-bottom: 1px dashed var(--border-color);">
          <span>${i.name} (x${i.qty})</span>
          <span class="font-mono">${formatVND(i.total)}</span>
        </div>
      `).join('');

      let adjustedColHtml = '';

      if (o.returnInfo) {
        const ret = o.returnInfo;
        const retItemsList = ret.returnedItems.map(i => `
          <div class="flex justify-between text-xs py-1" style="border-bottom: 1px dashed var(--border-color); color: #ef4444;">
            <span>Trả lại: ${i.name} (x${i.returnedQty})</span>
            <span class="font-mono">- ${formatVND(i.totalRefund)}</span>
          </div>
        `).join('');

        adjustedColHtml = `
          <div class="invoice-col invoice-col-adjusted">
            <div>
              <span class="col-tag tag-adjusted">HÓA ĐƠN ĐIỀU CHỈNH #${ret.returnId}</span>
              <div class="text-xs text-muted mb-2">Ngày trả: ${formatDate(ret.returnDate)}</div>
              
              <div class="mb-3">
                <div class="text-xs font-bold mb-1">Chi tiết hàng trả lại:</div>
                ${retItemsList}
              </div>
            </div>

            <div style="border-top: 1px solid var(--border-color); padding-top: 0.75rem;">
              <div class="flex justify-between text-xs mb-1" style="color: #ef4444;">
                <span>Số tiền đã hoàn trả (-):</span>
                <span class="font-mono font-bold">- ${formatVND(ret.refundAmount)}</span>
              </div>
              <div class="flex justify-between text-sm font-bold">
                <span>TỔNG TIỀN MỚI SAU ĐIỀU CHỈNH:</span>
                <span class="font-mono text-lg" style="color: var(--text-main);">${formatVND(ret.adjustedTotal)}</span>
              </div>
            </div>
          </div>
        `;
      } else {
        adjustedColHtml = `
          <div class="invoice-col invoice-col-adjusted">
            <div class="empty-adjustment-state">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="margin-bottom: 0.5rem;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>
              <div>(Để trống - Chưa phát sinh trả hàng)</div>
              <div class="text-xs text-muted mt-1">Đơn hàng giữ nguyên theo hóa đơn gốc</div>
            </div>
          </div>
        `;
      }

      return `
        <div class="paired-invoice-card">
          <div class="paired-header">
            <div>
              <strong class="font-mono" style="font-size: 1rem;">CẶP HÓA ĐƠN #${o.id}</strong>
              <span class="text-xs text-muted" style="margin-left: 0.75rem;">Khởi tạo: ${formatDate(o.date)}</span>
            </div>
            <div class="flex gap-2 items-center">
              <span class="badge badge-method">Phương thức: ${o.remark}</span>
              ${statusBadge}
            </div>
          </div>

          <div class="paired-grid">
            <!-- CỘT 1: HÓA ĐƠN GỐC -->
            <div class="invoice-col invoice-col-original">
              <div>
                <span class="col-tag tag-original">HÓA ĐƠN GỐC #${o.id}</span>
                <div class="text-xs font-bold mb-1 mt-1">Danh sách sản phẩm mua:</div>
                <div class="mb-3">
                  ${origItemsList}
                </div>
              </div>

              <div>
                <div class="flex justify-between text-sm font-bold mb-3" style="border-top: 1px solid var(--border-color); padding-top: 0.6rem;">
                  <span>Tổng tiền hóa đơn gốc:</span>
                  <span class="font-mono text-base">${formatVND(o.originalTotal)}</span>
                </div>

                <div class="flex gap-2 justify-between">
                  <button class="btn btn-outline btn-sm btn-toggle-status" data-id="${o.id}">
                    ${isPaid ? 'Đổi sang chưa trả' : 'Đánh dấu Đã Thanh Toán'}
                  </button>
                  <button class="btn btn-secondary btn-sm btn-trigger-return" data-id="${o.id}">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>
                    ${o.returnInfo ? 'Sửa Trả Hàng' : 'Xử Lý Trả Hàng'}
                  </button>
                </div>
              </div>
            </div>

            <!-- CỘT 2: HÓA ĐƠN ĐIỀU CHỈNH / TRẢ HÀNG -->
            ${adjustedColHtml}
          </div>
        </div>
      `;
    }).join('');

    container.querySelectorAll('.btn-toggle-status').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        const order = appState.orders.find(o => o.id === id);
        if (order) {
          order.paymentStatus = order.paymentStatus === 'paid' ? 'unpaid' : 'paid';
          saveOrders();
          renderPairedInvoicesTable();
          renderDashboard();
          showToast(`Đã chuyển đơn #${order.id} sang ${order.paymentStatus === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán'}`);
        }
      });
    });

    container.querySelectorAll('.btn-trigger-return').forEach(btn => {
      btn.addEventListener('click', () => {
        openReturnModal(btn.getAttribute('data-id'));
      });
    });
  }

  function initPaymentEvents() {
    const remarkTabs = document.querySelectorAll('#payment-remark-tabs .tab-btn');
    remarkTabs.forEach(tab => {
      tab.addEventListener('click', () => {
        remarkTabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        appState.paymentRemarkFilter = tab.getAttribute('data-remark');
        renderPairedInvoicesTable();
      });
    });

    const statusTabs = document.querySelectorAll('#payment-status-tabs .tab-btn');
    statusTabs.forEach(tab => {
      tab.addEventListener('click', () => {
        statusTabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        appState.paymentStatusFilter = tab.getAttribute('data-status');
        renderPairedInvoicesTable();
      });
    });
  }

  // ==========================================
  // 9. DASHBOARD MODULE
  // ==========================================

  function renderDashboard() {
    let totalRev = 0;
    let totalOrders = appState.orders.length;
    let unpaidDebt = 0;

    appState.orders.forEach(o => {
      totalRev += o.total;
      if (o.paymentStatus === 'unpaid') {
        unpaidDebt += o.total;
      }
    });

    const avgOrder = totalOrders > 0 ? totalRev / totalOrders : 0;

    document.getElementById('stat-total-revenue').textContent = formatVND(totalRev);
    document.getElementById('stat-total-orders').textContent = totalOrders;
    document.getElementById('stat-avg-order').textContent = formatVND(avgOrder);
    document.getElementById('stat-unpaid-debt').textContent = formatVND(unpaidDebt);

    renderDashboardCharts();
  }

  function renderDashboardCharts() {
    const isDark = appState.theme === 'dark';
    const textColor = isDark ? '#f3f4f6' : '#111827';
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.08)';

    const salesCtx = document.getElementById('salesChart').getContext('2d');
    if (appState.salesChart) appState.salesChart.destroy();

    const dateMap = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = `${d.getDate()}/${d.getMonth() + 1}`;
      dateMap[key] = 0;
    }

    appState.orders.forEach(o => {
      const d = new Date(o.date);
      const key = `${d.getDate()}/${d.getMonth() + 1}`;
      if (dateMap[key] !== undefined) {
        dateMap[key] += o.total;
      }
    });

    appState.salesChart = new Chart(salesCtx, {
      type: 'line',
      data: {
        labels: Object.keys(dateMap),
        datasets: [{
          label: 'Doanh Số (VNĐ)',
          data: Object.values(dateMap),
          borderColor: textColor,
          backgroundColor: isDark ? 'rgba(243, 244, 246, 0.1)' : 'rgba(17, 24, 39, 0.05)',
          fill: true,
          tension: 0.3,
          borderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: textColor } }
        },
        scales: {
          x: { ticks: { color: textColor }, grid: { color: gridColor } },
          y: { ticks: { color: textColor }, grid: { color: gridColor } }
        }
      }
    });

    const paymentCtx = document.getElementById('paymentMethodChart').getContext('2d');
    if (appState.paymentChart) appState.paymentChart.destroy();

    let cashTotal = 0, transferTotal = 0, debtTotal = 0;
    appState.orders.forEach(o => {
      if (o.method === 'cash') cashTotal += o.total;
      if (o.method === 'transfer') transferTotal += o.total;
      if (o.method === 'debt') debtTotal += o.total;
    });

    appState.paymentChart = new Chart(paymentCtx, {
      type: 'doughnut',
      data: {
        labels: ['Tiền mặt', 'Chuyển khoản', 'Công nợ'],
        datasets: [{
          data: [cashTotal, transferTotal, debtTotal],
          backgroundColor: isDark
            ? ['#f3f4f6', '#9ca3af', '#374151']
            : ['#111827', '#4b5563', '#9ca3af'],
          borderWidth: 1,
          borderColor: isDark ? '#181b21' : '#ffffff'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { color: textColor } }
        }
      }
    });
  }

  function initDashboardEvents() {
    const tabs = document.querySelectorAll('#view-dashboard .filter-tabs .tab-btn');
    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        tabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        appState.dashboardPeriod = tab.getAttribute('data-period');
        renderDashboard();
      });
    });
  }

  // ==========================================
  // 10. SETTINGS & GSHEET CONFIG MODULE
  // ==========================================

  function initSettingsModule() {
    const cfg = appState.gsheetConfig;
    const webAppElem = document.getElementById('gsheet-webapp-url-input');
    if (webAppElem) webAppElem.value = cfg.webAppUrl || '';

    document.getElementById('gsheet-id-input').value = cfg.sheetId || '';
    document.getElementById('gsheet-client-id-input').value = cfg.clientId || '';
    document.getElementById('gsheet-client-secret-input').value = cfg.clientSecret || '';

    const originElem = document.getElementById('current-origin-display');
    if (originElem) originElem.textContent = window.location.origin;

    updateGSheetBadge();

    // Auto-init GSheetSync if configured
    if (cfg.webAppUrl || (cfg.clientId && cfg.sheetId)) {
      try {
        GSheetSync.init(cfg.clientId, cfg.sheetId, cfg.clientSecret, cfg.webAppUrl);
      } catch (e) {}
    }

    // Save config form
    document.getElementById('gsheet-config-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const webAppUrl = document.getElementById('gsheet-webapp-url-input') ? document.getElementById('gsheet-webapp-url-input').value.trim() : '';
      appState.gsheetConfig.webAppUrl = webAppUrl;
      appState.gsheetConfig.sheetId = document.getElementById('gsheet-id-input').value.trim();
      appState.gsheetConfig.clientId = document.getElementById('gsheet-client-id-input').value.trim();
      appState.gsheetConfig.clientSecret = document.getElementById('gsheet-client-secret-input').value.trim();
      saveGSheetConfig();
      showToast('Đã lưu cấu hình GSheet!');
      updateGSheetBadge();
    });

    // Test & Connect button — handles both WebApp URL and OAuth Client ID
    document.getElementById('btn-test-gsheet').addEventListener('click', async () => {
      const webAppUrl = document.getElementById('gsheet-webapp-url-input') ? document.getElementById('gsheet-webapp-url-input').value.trim() : '';
      const sheetId = document.getElementById('gsheet-id-input').value.trim();
      const clientId = document.getElementById('gsheet-client-id-input').value.trim();
      const clientSecret = document.getElementById('gsheet-client-secret-input').value.trim();

      if (!webAppUrl && (!sheetId || !clientId)) {
        alert('Vui lòng nhập Google Apps Script Web App URL (Phương thức 1) KHUYÊN DÙNG, hoặc nhập đủ Sheet ID & Client ID (Phương thức 2)!');
        return;
      }

      appState.gsheetConfig.webAppUrl = webAppUrl;
      appState.gsheetConfig.sheetId = sheetId;
      appState.gsheetConfig.clientId = clientId;
      appState.gsheetConfig.clientSecret = clientSecret;
      saveGSheetConfig();

      try {
        // Init GSheetSync with latest config
        GSheetSync.init(clientId, sheetId, clientSecret, webAppUrl);

        if (webAppUrl) {
          appendSyncLog('Đang kết nối tới Google Apps Script Web App...');
          showToast('Đang kết nối tới Apps Script Web App...');
        } else {
          appendSyncLog('Đang xác thực OAuth... (popup đăng nhập Google sẽ mở)');
          showToast('Đang mở cửa sổ xác thực Google OAuth...');
        }

        // Trigger connection test
        await GSheetSync.testConnection();

        appendSyncLog('✓ Kết nối Google Sheets thành công!');
        appendSyncLog('Đang kiểm tra / tạo sheet tabs...');

        // Ensure all sheet tabs exist
        await GSheetSync.ensureSheets();
        appendSyncLog('✓ Đã xác nhận sheet tabs: SAN_PHAM | DON_HANG | QR_NGAN_HANG');

        // Try to load existing data from cloud
        appendSyncLog('Đang tải dữ liệu từ Google Sheets...');
        const cloudData = await GSheetSync.loadAll();

        if (cloudData.products && cloudData.products.length > 0) {
          appState.products = cloudData.products;
          localStorage.setItem('store_products', JSON.stringify(appState.products));
          appendSyncLog(`✓ Đã tải ${cloudData.products.length} sản phẩm từ SAN_PHAM`);
        } else {
          appendSyncLog('ℹ SAN_PHAM: Sheet trống, dữ liệu local sẽ được dùng');
        }

        if (cloudData.orders && cloudData.orders.length > 0) {
          appState.orders = cloudData.orders;
          localStorage.setItem('store_orders', JSON.stringify(appState.orders));
          appendSyncLog(`✓ Đã tải ${cloudData.orders.length} đơn hàng từ DON_HANG`);
        } else {
          appendSyncLog('ℹ DON_HANG: Sheet trống, dữ liệu local sẽ được dùng');
        }

        if (cloudData.bankQr && cloudData.bankQr.bankName) {
          appState.bankQr = cloudData.bankQr;
          localStorage.setItem('store_bank_qr', JSON.stringify(appState.bankQr));
          appendSyncLog('✓ Đã tải cấu hình QR ngân hàng từ QR_NGAN_HANG');
        }

        // Enable sync
        appState.gsheetSyncEnabled = true;
        appState.gsheetConfig.connected = true;
        saveGSheetConfig();
        updateGSheetBadge();
        showToast('✓ Đã kết nối Google Sheets thành công! Dữ liệu đã được đồng bộ.');

        // Re-render UI with latest data
        renderProductsTable();
        renderPairedInvoicesTable();
        renderDashboard();

      } catch (err) {
        appendSyncLog('✗ Lỗi kết nối: ' + err.message);
        showToast('Lỗi kết nối GSheet: ' + err.message);
      }
    });

    // Sync Now button — push all local data to GSheet
    document.getElementById('btn-sync-now').addEventListener('click', async () => {
      if (!appState.gsheetSyncEnabled) return;
      const btn = document.getElementById('btn-sync-now');
      btn.disabled = true;
      btn.textContent = 'Đang đồng bộ...';
      try {
        appendSyncLog('Bắt đầu đồng bộ toàn bộ dữ liệu...');
        await GSheetSync.syncAll(appState.products, appState.orders, appState.bankQr);
        appendSyncLog('✓ Đã đồng bộ hoàn tất: SAN_PHAM + DON_HANG + QR_NGAN_HANG');
        showToast('✓ Đã đồng bộ toàn bộ dữ liệu lên Google Sheets!');
      } catch (err) {
        appendSyncLog('✗ Đồng bộ thất bại: ' + err.message);
        showToast('Lỗi đồng bộ: ' + err.message);
      } finally {
        btn.disabled = false;
        btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg> Đồng Bộ Ngay Lên GSheet`;
      }
    });

    // Bank QR form
    const bq = appState.bankQr;
    document.getElementById('bank-name-input').value = bq.bankName;
    document.getElementById('bank-acc-input').value = bq.accNo;
    document.getElementById('bank-owner-input').value = bq.ownerName;

    document.getElementById('bank-qr-form').addEventListener('submit', (e) => {
      e.preventDefault();
      appState.bankQr.bankName = document.getElementById('bank-name-input').value.trim();
      appState.bankQr.accNo = document.getElementById('bank-acc-input').value.trim();
      appState.bankQr.ownerName = document.getElementById('bank-owner-input').value.trim().toUpperCase();

      const fileInput = document.getElementById('bank-qr-file-input');
      if (fileInput.files && fileInput.files[0]) {
        const reader = new FileReader();
        reader.onload = function (evt) {
          appState.bankQr.customQrUrl = evt.target.result;
          saveBankQr();
          showToast('Đã lưu thông tin tài khoản & ảnh QR ngân hàng!');
        };
        reader.readAsDataURL(fileInput.files[0]);
      } else {
        saveBankQr();
        showToast('Đã lưu thông tin tài khoản ngân hàng!');
      }
    });
  }

  window.copyAppsScriptCode = function() {
    const codeElem = document.getElementById('apps-script-code-text');
    if (codeElem) {
      navigator.clipboard.writeText(codeElem.textContent);
      showToast('📋 Đã copy mã Apps Script vào bộ nhớ tạm!');
    }
  };

  // ==========================================
  // 11. INITIALIZATION ENTRY POINT
  // ==========================================

  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initNavigation();
    initProductEvents();
    initOrderModule();
    initReturnItemsModule();
    initPaymentEvents();
    initDashboardEvents();
    initSettingsModule();

    // Initial render
    renderDashboard();
    renderProductsTable();
    renderPairedInvoicesTable();
  });

})();
