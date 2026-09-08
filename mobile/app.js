/* ==========================================================================
   Store Management System — Mobile Application Logic (mobile/app.js)
   Fully synced with LocalStorage & Google Sheets (GSheetSync)
   ========================================================================== */

(function () {
  'use strict';

  /* ==========================================
     1. DEFAULT DATA & INITIAL APP STATE
     ========================================== */
  const DEFAULT_PRODUCTS = [
    { id: 'p1', sku: 'CF-01', name: 'Cà Phê Sữa Đá', category: 'Cà Phê', price: 29000, stock: 95 },
    { id: 'p2', sku: 'CF-02', name: 'Cà Phê Đen Đá', category: 'Cà Phê', price: 25000, stock: 120 },
    { id: 'p3', sku: 'CF-03', name: 'Bạc Xỉu Sài Gòn', category: 'Cà Phê', price: 32000, stock: 48 },
    { id: 'p4', sku: 'TS-01', name: 'Trà Sữa Ô Long', category: 'Trà Sữa', price: 38000, stock: 60 },
    { id: 'p5', sku: 'TS-02', name: 'Trà Đào Cam Sả', category: 'Trà Sữa', price: 35000, stock: 75 },
    { id: 'p6', sku: 'BK-01', name: 'Bánh Croissant Bơ', category: 'Bánh', price: 28000, stock: 30 }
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
    orders: JSON.parse(localStorage.getItem('store_orders')) || [],
    bankQr: JSON.parse(localStorage.getItem('store_bank_qr')) || DEFAULT_BANK_QR,
    gsheetConfig: JSON.parse(localStorage.getItem('store_gsheet_config')) || {
      sheetId: '', clientId: '', clientSecret: '', connected: false
    },
    gsheetSyncEnabled: false,

    // Active POS Cart
    cart: [],
    activeCategory: 'all',
    searchQuery: '',

    // Active Payment Wait Screen State
    pendingOrder: null,
    selectedPaymentStatus: 'paid', // 'paid' or 'unpaid'
    selectedPaymentMethod: 'cash'  // 'cash', 'transfer', 'card', 'debt'
  };

  /* ==========================================
     2. HELPER FUNCTIONS & TOAST
     ========================================== */
  function formatVND(amount) {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount || 0);
  }

  function showToast(msg) {
    const toast = document.getElementById('mobile-toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2500);
  }

  function saveProducts() {
    localStorage.setItem('store_products', JSON.stringify(appState.products));
    if (appState.gsheetSyncEnabled) {
      GSheetSync.syncProducts(appState.products).catch(e => console.error('GSheet Products Sync Err:', e));
    }
  }

  function saveOrders() {
    localStorage.setItem('store_orders', JSON.stringify(appState.orders));
    if (appState.gsheetSyncEnabled) {
      GSheetSync.syncOrders(appState.orders).catch(e => console.error('GSheet Orders Sync Err:', e));
    }
  }

  function saveBankQr() {
    localStorage.setItem('store_bank_qr', JSON.stringify(appState.bankQr));
    if (appState.gsheetSyncEnabled) {
      GSheetSync.syncBankQr(appState.bankQr).catch(e => console.error('GSheet Bank QR Sync Err:', e));
    }
  }

  function saveGSheetConfig() {
    localStorage.setItem('store_gsheet_config', JSON.stringify(appState.gsheetConfig));
  }

  function updateGSheetBadge(connected) {
    const isConn = connected !== undefined ? connected : appState.gsheetConfig.connected;
    const badge = document.getElementById('m-gsheet-badge');
    if (badge) {
      if (isConn) {
        badge.className = 'badge badge-success';
        badge.textContent = '● GSheet Online';
      } else {
        badge.className = 'badge badge-secondary';
        badge.textContent = '● LocalStorage';
      }
    }
  }

  /* ==========================================
     3. THEME TOGGLE (LIGHT / DARK)
     ========================================== */
  function initTheme() {
    document.documentElement.setAttribute('data-theme', appState.theme);
    updateThemeIcons();

    document.getElementById('m-theme-toggle').addEventListener('click', () => {
      appState.theme = appState.theme === 'light' ? 'dark' : 'light';
      localStorage.setItem('store_theme', appState.theme);
      document.documentElement.setAttribute('data-theme', appState.theme);
      updateThemeIcons();
    });
  }

  function updateThemeIcons() {
    const sun = document.getElementById('m-theme-icon-sun');
    const moon = document.getElementById('m-theme-icon-moon');
    if (appState.theme === 'dark') {
      sun.style.display = 'none';
      moon.style.display = 'block';
    } else {
      sun.style.display = 'block';
      moon.style.display = 'none';
    }
  }

  /* ==========================================
     4. TAB NAVIGATION
     ========================================== */
  function initTabNavigation() {
    const navItems = document.querySelectorAll('.mobile-nav .nav-item');
    const tabPages = document.querySelectorAll('.tab-page');

    navItems.forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-tab');

        navItems.forEach(i => i.classList.remove('active'));
        tabPages.forEach(p => p.classList.remove('active'));

        btn.classList.add('active');
        document.getElementById(targetTab).classList.add('active');

        // Render tab content on view switch
        if (targetTab === 'tab-products') renderProductList();
        if (targetTab === 'tab-orders') renderOrderList();
        if (targetTab === 'tab-settings') fillSettingsForm();
      });
    });
  }

  /* ==========================================
     5. POS ORDER CREATION MODULE
     ========================================== */
  function initPosModule() {
    // Search
    document.getElementById('m-pos-search').addEventListener('input', (e) => {
      appState.searchQuery = e.target.value.toLowerCase().trim();
      renderPosProductGrid();
    });

    // Categories
    document.querySelectorAll('#m-category-pills .cat-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        document.querySelectorAll('#m-category-pills .cat-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        appState.activeCategory = pill.getAttribute('data-cat');
        renderPosProductGrid();
      });
    });

    // Open Custom Item Modal
    document.getElementById('btn-open-custom-item').addEventListener('click', () => {
      openModal('modal-custom-item');
    });

    // Custom Item Form submit
    document.getElementById('form-custom-item').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('ci-name-input').value.trim();
      const price = parseFloat(document.getElementById('ci-price-input').value) || 0;
      const qty = parseInt(document.getElementById('ci-qty-input').value) || 1;

      if (!name || price < 0 || qty < 1) return;

      addToCart({
        id: 'custom-' + Date.now(),
        sku: 'MÓN-THỦ-CÔNG',
        name: name,
        price: price,
        isCustom: true
      }, qty);

      closeModal('modal-custom-item');
      document.getElementById('form-custom-item').reset();
      showToast(`Đã thêm "${name}" vào đơn`);
    });

    // Open Cart Sheet
    document.getElementById('btn-open-cart-sheet').addEventListener('click', () => {
      renderCartSheet();
      openModal('modal-cart-sheet');
    });

    // Close Sheet buttons
    document.querySelectorAll('.btn-close-sheet').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const modal = e.target.closest('.m-modal-overlay');
        if (modal) closeModal(modal.id);
      });
    });

    // Modal overlay click to close
    document.querySelectorAll('.m-modal-overlay').forEach(overlay => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeModal(overlay.id);
      });
    });

    // Cart Checkout (Save only)
    document.getElementById('btn-m-checkout-only').addEventListener('click', () => {
      if (appState.cart.length === 0) return;
      triggerCheckoutFlow(false);
    });

    // Cart Checkout & Print
    document.getElementById('btn-m-checkout-print').addEventListener('click', () => {
      if (appState.cart.length === 0) return;
      triggerCheckoutFlow(true);
    });

    renderPosProductGrid();
  }

  function renderPosProductGrid() {
    const grid = document.getElementById('m-product-grid');
    grid.innerHTML = '';

    const filtered = appState.products.filter(p => {
      const matchCat = appState.activeCategory === 'all' || p.category === appState.activeCategory;
      const matchQuery = !appState.searchQuery ||
        p.name.toLowerCase().includes(appState.searchQuery) ||
        (p.sku && p.sku.toLowerCase().includes(appState.searchQuery));
      return matchCat && matchQuery;
    });

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="text-muted text-xs text-center" style="grid-column: span 2; padding: 2rem;">Không tìm thấy sản phẩm nào</div>`;
      return;
    }

    filtered.forEach(p => {
      const cartItem = appState.cart.find(c => c.id === p.id);
      const inCartQty = cartItem ? cartItem.qty : 0;

      const card = document.createElement('div');
      card.className = 'p-item-card';
      card.innerHTML = `
        ${inCartQty > 0 ? `<div class="p-item-badge">${inCartQty}</div>` : ''}
        <div>
          <div class="p-item-name">${p.name}</div>
          <div class="p-item-stock">Kho: <strong>${p.stock}</strong></div>
        </div>
        <div class="p-item-price mt-2">${formatVND(p.price)}</div>
      `;

      card.addEventListener('click', () => {
        if (p.stock <= 0) {
          showToast('⚠️ Sản phẩm đã hết hàng!');
          return;
        }
        addToCart(p, 1);
      });

      grid.appendChild(card);
    });
  }

  function addToCart(product, qty = 1) {
    const existing = appState.cart.find(item => item.id === product.id);
    if (existing) {
      existing.qty += qty;
    } else {
      appState.cart.push({
        id: product.id,
        sku: product.sku || 'N/A',
        name: product.name,
        price: product.price,
        qty: qty,
        isCustom: !!product.isCustom
      });
    }
    updateFloatingCartBar();
    renderPosProductGrid();
  }

  function updateCartQty(index, delta) {
    if (index < 0 || index >= appState.cart.length) return;
    appState.cart[index].qty += delta;
    if (appState.cart[index].qty <= 0) {
      appState.cart.splice(index, 1);
    }
    updateFloatingCartBar();
    renderCartSheet();
    renderPosProductGrid();
  }

  function updateFloatingCartBar() {
    const bar = document.getElementById('m-cart-floating-bar');
    const totalQty = appState.cart.reduce((sum, item) => sum + item.qty, 0);
    const totalPrice = appState.cart.reduce((sum, item) => sum + (item.price * item.qty), 0);

    if (totalQty > 0) {
      bar.style.display = 'flex';
      document.getElementById('m-cart-qty-text').textContent = `${totalQty} món đã chọn`;
      document.getElementById('m-cart-total-text').textContent = formatVND(totalPrice);
    } else {
      bar.style.display = 'none';
      closeModal('modal-cart-sheet');
    }
  }

  function renderCartSheet() {
    const container = document.getElementById('m-cart-items-container');
    container.innerHTML = '';

    let total = 0;
    appState.cart.forEach((item, index) => {
      const itemTotal = item.price * item.qty;
      total += itemTotal;

      const row = document.createElement('div');
      row.className = 'cart-item-row';
      row.innerHTML = `
        <div class="cart-item-info">
          <div class="cart-item-title">${item.name}</div>
          <div class="cart-item-unit">${formatVND(item.price)} × ${item.qty}</div>
        </div>
        <div class="cart-item-controls">
          <button class="qty-btn btn-sub" data-idx="${index}">-</button>
          <span class="font-bold font-mono text-sm">${item.qty}</span>
          <button class="qty-btn btn-add" data-idx="${index}">+</button>
        </div>
      `;

      row.querySelector('.btn-sub').addEventListener('click', () => updateCartQty(index, -1));
      row.querySelector('.btn-add').addEventListener('click', () => updateCartQty(index, 1));
      container.appendChild(row);
    });

    document.getElementById('m-cart-original-total').textContent = formatVND(total);
    document.getElementById('m-cart-final-total').textContent = formatVND(total);
  }

  /* ==========================================
     6. PAYMENT STATUS WAITING SCREEN MODULE
     ========================================== */
  function triggerCheckoutFlow(shouldPrint) {
    closeModal('modal-cart-sheet');

    const total = appState.cart.reduce((sum, i) => sum + (i.price * i.qty), 0);
    const orderId = 'HD-' + Math.floor(100000 + Math.random() * 900000);

    appState.pendingOrder = {
      id: orderId,
      createdAt: new Date().toISOString(),
      items: [...appState.cart],
      originalTotal: total,
      total: total,
      shouldPrint: shouldPrint
    };

    // If shouldPrint == true, build thermal receipt and trigger window.print()
    if (shouldPrint) {
      buildAndPrintReceipt(appState.pendingOrder);
    }

    // Show Payment Status Waiting Overlay
    openPaymentWaitScreen();
  }

  function buildAndPrintReceipt(order) {
    const receiptArea = document.getElementById('print-receipt-area');
    receiptArea.style.display = 'block';

    let itemsHtml = order.items.map(i => `
      <tr>
        <td>${i.name}</td>
        <td style="text-align:center;">${i.qty}</td>
        <td style="text-align:right;">${formatVND(i.price * i.qty)}</td>
      </tr>
    `).join('');

    receiptArea.innerHTML = `
      <div style="text-align:center; font-weight:bold; font-size:14px;">STORE MANAGEMENT SYSTEM</div>
      <div style="text-align:center; font-size:11px;">Mã Đơn: ${order.id}</div>
      <div style="text-align:center; font-size:10px; margin-bottom:8px;">${new Date().toLocaleString('vi-VN')}</div>
      <hr style="border-top:1px dashed #000;">
      <table style="width:100%; font-size:11px; text-align:left;">
        <thead>
          <tr><th>Món</th><th style="text-align:center;">SL</th><th style="text-align:right;">Tiền</th></tr>
        </thead>
        <tbody>${itemsHtml}</tbody>
      </table>
      <hr style="border-top:1px dashed #000;">
      <div style="display:flex; justify-between; font-weight:bold; font-size:12px;">
        <span>TỔNG CỘNG:</span>
        <span>${formatVND(order.total)}</span>
      </div>
      <div style="text-align:center; margin-top:12px; font-size:10px;">Cảm ơn quý khách & Hẹn gặp lại!</div>
    `;

    setTimeout(() => {
      window.print();
      receiptArea.style.display = 'none';
    }, 300);
  }

  function openPaymentWaitScreen() {
    const screen = document.getElementById('payment-wait-screen');
    const order = appState.pendingOrder;
    if (!order || !screen) return;

    document.getElementById('wait-order-title').textContent = `Đơn Hàng ${order.id}`;
    document.getElementById('wait-order-subtitle').textContent = order.shouldPrint ?
      '🖨️ Đang in bill... Vui lòng chọn trạng thái thanh toán' :
      '💾 Vui lòng chọn trạng thái thanh toán để lưu đơn';

    // Reset picks
    appState.selectedPaymentStatus = 'paid';
    appState.selectedPaymentMethod = 'cash';

    updateStatusPicksUI();
    updateMethodBtnsUI();

    screen.style.display = 'flex';
  }

  function initPaymentWaitScreenEvents() {
    // Pick Status
    document.getElementById('pick-status-paid').addEventListener('click', () => {
      appState.selectedPaymentStatus = 'paid';
      updateStatusPicksUI();
    });

    document.getElementById('pick-status-unpaid').addEventListener('click', () => {
      appState.selectedPaymentStatus = 'unpaid';
      updateStatusPicksUI();
    });

    // Pick Method
    document.querySelectorAll('.payment-method-selector .method-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.payment-method-selector .method-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        appState.selectedPaymentMethod = btn.getAttribute('data-method');
        updateMethodBtnsUI();
      });
    });

    // Final Confirm Button
    document.getElementById('btn-confirm-payment-final').addEventListener('click', () => {
      finalizePendingOrder();
    });
  }

  function updateStatusPicksUI() {
    const paidCard = document.getElementById('pick-status-paid');
    const unpaidCard = document.getElementById('pick-status-unpaid');

    if (appState.selectedPaymentStatus === 'paid') {
      paidCard.className = 'status-pick-card active-paid';
      unpaidCard.className = 'status-pick-card';
    } else {
      paidCard.className = 'status-pick-card';
      unpaidCard.className = 'status-pick-card active-unpaid';
    }
  }

  function updateMethodBtnsUI() {
    const qrContainer = document.getElementById('m-qr-preview-container');
    if (appState.selectedPaymentMethod === 'transfer') {
      qrContainer.style.display = 'block';
      const bank = appState.bankQr;
      const amount = appState.pendingOrder ? appState.pendingOrder.total : 0;
      const orderId = appState.pendingOrder ? appState.pendingOrder.id : '';

      const qrUrl = bank.customQrUrl ||
        `https://img.vietqr.io/image/${bank.bankName}-${bank.accNo}-compact2.png?amount=${amount}&addInfo=${orderId}&accountName=${encodeURIComponent(bank.ownerName)}`;

      document.getElementById('m-qr-image').src = qrUrl;
      document.getElementById('m-qr-info').innerHTML = `STK: <strong>${bank.accNo}</strong> (${bank.bankName})<br>Chủ TK: <strong>${bank.ownerName}</strong>`;
    } else {
      qrContainer.style.display = 'none';
    }
  }

  function finalizePendingOrder() {
    const order = appState.pendingOrder;
    if (!order) return;

    const remark = document.getElementById('wait-order-remark').value.trim();

    // 1. Subtract stock for non-custom items
    order.items.forEach(item => {
      if (!item.isCustom) {
        const prod = appState.products.find(p => p.id === item.id);
        if (prod) {
          prod.stock = Math.max(0, prod.stock - item.qty);
        }
      }
    });
    saveProducts();

    // 2. Save complete order
    const fullOrder = {
      id: order.id,
      createdAt: order.createdAt,
      items: order.items,
      originalTotal: order.originalTotal,
      total: order.total,
      method: appState.selectedPaymentMethod,
      paymentStatus: appState.selectedPaymentStatus,
      remark: remark || (appState.selectedPaymentStatus === 'paid' ? 'Đã thu tiền' : 'Ghi nợ/Chưa thu'),
      printed: order.shouldPrint
    };

    appState.orders.unshift(fullOrder);
    saveOrders();

    // 3. Clear state & close screen
    appState.cart = [];
    appState.pendingOrder = null;
    document.getElementById('wait-order-remark').value = '';
    document.getElementById('payment-wait-screen').style.display = 'none';

    updateFloatingCartBar();
    renderPosProductGrid();
    showToast(`✓ Đã lưu đơn ${fullOrder.id} (${fullOrder.paymentStatus === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán'})`);
  }

  /* ==========================================
     7. PRODUCT MANAGEMENT TAB
     ========================================== */
  function renderProductList() {
    const container = document.getElementById('m-product-list-container');
    container.innerHTML = '';

    appState.products.forEach(p => {
      const card = document.createElement('div');
      card.className = 'm-card flex justify-between items-center';
      card.style.display = 'flex';
      card.style.justifyContent = 'space-between';
      card.style.alignItems = 'center';
      card.innerHTML = `
        <div>
          <div class="font-bold text-sm">${p.name}</div>
          <div class="text-xs text-muted">SKU: ${p.sku || 'N/A'} | Danh mục: ${p.category || 'Khác'}</div>
          <div class="font-mono font-bold text-xs mt-1" style="color: var(--accent-black);">${formatVND(p.price)}</div>
        </div>
        <div class="text-right">
          <div class="text-xs text-muted">Tồn kho</div>
          <div class="font-extrabold text-base">${p.stock}</div>
        </div>
      `;
      container.appendChild(card);
    });
  }

  function initProductManagementEvents() {
    document.getElementById('btn-m-add-product').addEventListener('click', () => {
      openModal('modal-add-product');
    });

    document.getElementById('form-add-product').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('ap-name').value.trim();
      const sku = document.getElementById('ap-sku').value.trim() || ('SP-' + Math.floor(1000 + Math.random() * 9000));
      const cat = document.getElementById('ap-cat').value.trim() || 'Khác';
      const price = parseFloat(document.getElementById('ap-price').value) || 0;
      const stock = parseInt(document.getElementById('ap-stock').value) || 0;

      const newProd = {
        id: 'p-' + Date.now(),
        sku: sku,
        name: name,
        category: cat,
        price: price,
        stock: stock
      };

      appState.products.unshift(newProd);
      saveProducts();
      closeModal('modal-add-product');
      document.getElementById('form-add-product').reset();
      renderProductList();
      renderPosProductGrid();
      showToast(`✓ Đã thêm sản phẩm "${name}"`);
    });
  }

  /* ==========================================
     8. ORDERS HISTORY TAB
     ========================================== */
  function renderOrderList() {
    const container = document.getElementById('m-order-list-container');
    container.innerHTML = '';

    const filterStatus = document.getElementById('m-order-filter-status').value;

    const filtered = appState.orders.filter(o => {
      if (filterStatus === 'all') return true;
      return o.paymentStatus === filterStatus;
    });

    if (filtered.length === 0) {
      container.innerHTML = `<div class="text-muted text-xs text-center p-4">Chưa có đơn hàng nào</div>`;
      return;
    }

    filtered.forEach(o => {
      const isPaid = o.paymentStatus === 'paid';
      const statusBadge = isPaid ?
        `<span class="badge badge-success">✔ Đã thanh toán</span>` :
        `<span class="badge badge-warning">⏳ Chưa thanh toán</span>`;

      const card = document.createElement('div');
      card.className = 'm-card';
      card.innerHTML = `
        <div class="flex justify-between items-center mb-1">
          <span class="font-extrabold text-sm">${o.id}</span>
          ${statusBadge}
        </div>
        <div class="text-xs text-muted mb-2">${new Date(o.createdAt).toLocaleString('vi-VN')}</div>
        <div class="text-xs mb-2">
          ${o.items.map(i => `${i.name} (x${i.qty})`).join(', ')}
        </div>
        <div class="flex justify-between items-center border-t pt-2" style="border-top: 1px solid var(--border-color);">
          <span class="text-xs text-muted">PT: ${o.method || 'Tiền mặt'}</span>
          <span class="font-mono font-bold text-sm">${formatVND(o.total)}</span>
        </div>
      `;
      container.appendChild(card);
    });
  }

  function initOrdersHistoryEvents() {
    document.getElementById('m-order-filter-status').addEventListener('change', () => {
      renderOrderList();
    });
  }

  /* ==========================================
     9. SETTINGS & GSHEET MODULE
     ========================================== */
  function fillSettingsForm() {
    const cfg = appState.gsheetConfig;
    const webAppElem = document.getElementById('m-webapp-url');
    if (webAppElem) webAppElem.value = cfg.webAppUrl || '';

    document.getElementById('m-sheet-id').value = cfg.sheetId || '';
    document.getElementById('m-client-id').value = cfg.clientId || '';
    document.getElementById('m-client-secret').value = cfg.clientSecret || '';

    const originElem = document.getElementById('m-origin-display');
    if (originElem) originElem.textContent = window.location.origin;

    const bank = appState.bankQr;
    document.getElementById('m-bank-name').value = bank.bankName || '';
    document.getElementById('m-bank-acc').value = bank.accNo || '';
    document.getElementById('m-bank-owner').value = bank.ownerName || '';

    updateGSheetBadge();
  }

  function initSettingsEvents() {
    // Save GSheet Config Form
    document.getElementById('m-gsheet-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const webAppUrl = document.getElementById('m-webapp-url') ? document.getElementById('m-webapp-url').value.trim() : '';
      appState.gsheetConfig.webAppUrl = webAppUrl;
      appState.gsheetConfig.sheetId = document.getElementById('m-sheet-id').value.trim();
      appState.gsheetConfig.clientId = document.getElementById('m-client-id').value.trim();
      appState.gsheetConfig.clientSecret = document.getElementById('m-client-secret').value.trim();
      saveGSheetConfig();
      showToast('Đã lưu cấu hình Google Sheets!');
    });

    // Test & Connect OAuth / WebApp
    document.getElementById('m-btn-test-oauth').addEventListener('click', async () => {
      const webAppUrl = document.getElementById('m-webapp-url') ? document.getElementById('m-webapp-url').value.trim() : '';
      const sheetId = document.getElementById('m-sheet-id').value.trim();
      const clientId = document.getElementById('m-client-id').value.trim();
      const clientSecret = document.getElementById('m-client-secret').value.trim();

      if (!webAppUrl && (!sheetId || !clientId)) {
        alert('Vui lòng nhập Web App URL (Cách 1) KHUYÊN DÙNG, hoặc nhập đủ Sheet ID & Client ID (Cách 2)!');
        return;
      }

      appState.gsheetConfig.webAppUrl = webAppUrl;
      appState.gsheetConfig.sheetId = sheetId;
      appState.gsheetConfig.clientId = clientId;
      appState.gsheetConfig.clientSecret = clientSecret;
      saveGSheetConfig();

      try {
        GSheetSync.init(clientId, sheetId, clientSecret, webAppUrl);
        showToast('Đang kiểm tra kết nối...');

        await GSheetSync.testConnection();
        await GSheetSync.ensureSheets();

        appState.gsheetSyncEnabled = true;
        appState.gsheetConfig.connected = true;
        saveGSheetConfig();
        updateGSheetBadge(true);
        showToast('✓ Đã kết nối Google Sheets thành công!');

        // Pull cloud data
        const cloudData = await GSheetSync.loadAll();
        if (cloudData.products && cloudData.products.length > 0) {
          appState.products = cloudData.products;
          localStorage.setItem('store_products', JSON.stringify(appState.products));
        }
        if (cloudData.orders && cloudData.orders.length > 0) {
          appState.orders = cloudData.orders;
          localStorage.setItem('store_orders', JSON.stringify(appState.orders));
        }
        renderPosProductGrid();
      } catch (err) {
        showToast('❌ Lỗi kết nối GSheet: ' + err.message);
        updateGSheetBadge(false);
      }
    });

    // Save Bank Form
    document.getElementById('m-bank-form').addEventListener('submit', (e) => {
      e.preventDefault();
      appState.bankQr.bankName = document.getElementById('m-bank-name').value.trim();
      appState.bankQr.accNo = document.getElementById('m-bank-acc').value.trim();
      appState.bankQr.ownerName = document.getElementById('m-bank-owner').value.trim();
      saveBankQr();
      showToast('✓ Đã lưu cấu hình QR Ngân Hàng!');
    });

    // Manual Sync Header Button
    document.getElementById('m-btn-sync').addEventListener('click', async () => {
      if (!appState.gsheetSyncEnabled && (!appState.gsheetConfig.clientId || !appState.gsheetConfig.sheetId)) {
        showToast('Chưa cấu hình GSheet! Vui lòng vào Cấu Hình.');
        return;
      }
      try {
        GSheetSync.init(appState.gsheetConfig.clientId, appState.gsheetConfig.sheetId, appState.gsheetConfig.clientSecret);
        showToast('Đang đồng bộ dữ liệu...');
        await GSheetSync.syncAll(appState.products, appState.orders, appState.bankQr);
        showToast('✓ Đã đồng bộ tất cả lên GSheet!');
      } catch (e) {
        showToast('Lỗi đồng bộ: ' + e.message);
      }
    });
  }

  /* ==========================================
     10. MODAL HELPERS
     ========================================== */
  function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.add('active');
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.remove('active');
  }

  /* ==========================================
     11. INIT ON DOM LOAD
     ========================================== */
  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initTabNavigation();
    initPosModule();
    initPaymentWaitScreenEvents();
    initProductManagementEvents();
    initOrdersHistoryEvents();
    initSettingsEvents();

    // Auto-init GSheetSync if already configured
    const cfg = appState.gsheetConfig;
    if (cfg.clientId && cfg.sheetId) {
      try {
        GSheetSync.init(cfg.clientId, cfg.sheetId, cfg.clientSecret);
        updateGSheetBadge(cfg.connected);
      } catch (e) {}
    }
  });

})();
