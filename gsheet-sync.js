/* ==========================================================================
   gsheet-sync.js — Google Sheets Dual-Mode Sync Layer
   Mỗi loại dữ liệu (Products, Orders, BankQR) sẽ được lưu vào 1 Sheet Tab
   riêng biệt (sheetName khác nhau) trong cùng 1 Google Spreadsheet.

   Hỗ trợ 2 phương thức kết nối:
     1. Google Apps Script Web App URL (KHUYÊN DÙNG — Đơn giản nhất, không cần GCP OAuth)
     2. Google Identity Services (GIS) — OAuth 2.0 Client ID & Client Secret
   ========================================================================== */

(function (global) {
  'use strict';

  /* ==========
     CONSTANTS
  ========== */
  const SCOPES = 'https://www.googleapis.com/auth/spreadsheets';
  const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';

  const SHEET_NAMES = {
    PRODUCTS: 'SAN_PHAM',
    ORDERS: 'DON_HANG',
    BANK_QR: 'QR_NGAN_HANG'
  };

  const HEADERS = {
    PRODUCTS: ['ID', 'SKU', 'Tên Sản Phẩm', 'Danh Mục', 'Giá Bán', 'Tồn Kho'],
    ORDERS: [
      'Mã Đơn', 'Ngày Tạo', 'Chi Tiết Sản Phẩm (JSON)', 'Tổng Tiền Gốc', 'Tổng Tiền Hiện Tại',
      'Phương Thức', 'Remark', 'Trạng Thái Thanh Toán', 'Đã In Bill',
      'Thông Tin Trả Hàng (JSON)'
    ],
    BANK_QR: ['Tên Ngân Hàng', 'Số Tài Khoản', 'Chủ Tài Khoản', 'Ảnh QR URL']
  };

  /* ========================
     STATE
  ======================== */
  let _accessToken = null;
  let _tokenExpiresAt = 0;
  let _spreadsheetId = '';
  let _clientId = '';
  let _clientSecret = '';
  let _webAppUrl = '';

  let _tokenClient = null;
  let _pendingResolve = null;
  let _pendingReject = null;

  /* ========================
     PUBLIC API
  ======================== */
  const GSheetSync = {

    /**
     * Khởi tạo GSheetSync với thông số cấu hình
     */
    init(clientId, spreadsheetId, clientSecret, webAppUrl) {
      _clientId = (clientId || '').trim();
      _spreadsheetId = (spreadsheetId || '').trim();
      _clientSecret = (clientSecret || '').trim();
      _webAppUrl = (webAppUrl || '').trim();

      // Nếu dùng Apps Script Web App URL -> không cần GIS OAuth
      if (_webAppUrl) return;

      if (!clientId || !spreadsheetId) return;

      if (typeof google === 'undefined' || !google.accounts || !google.accounts.oauth2) {
        console.warn('Google Identity Services script (gsi/client) chưa sẵn sàng.');
        return;
      }

      _tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: SCOPES,
        callback: (tokenResponse) => {
          if (tokenResponse.error) {
            console.error('OAuth Response Error:', tokenResponse);
            const errDetail = tokenResponse.error_description || tokenResponse.error;
            if (_pendingReject) _pendingReject(new Error(`OAuth Error: ${errDetail}`));
            return;
          }
          _accessToken = tokenResponse.access_token;
          _tokenExpiresAt = Date.now() + (tokenResponse.expires_in - 60) * 1000;
          if (_pendingResolve) _pendingResolve(_accessToken);
        },
        error_callback: (err) => {
          console.error('OAuth Init Error Callback:', err);
          if (_pendingReject) _pendingReject(new Error(err.message || 'Lỗi mở cửa sổ OAuth'));
        }
      });
    },

    /**
     * Authenticate via GIS OAuth (chỉ dùng khi không dùng WebApp URL)
     */
    authenticate() {
      if (_webAppUrl) return Promise.resolve('WEB_APP_MODE');

      return new Promise((resolve, reject) => {
        if (_accessToken && Date.now() < _tokenExpiresAt) {
          resolve(_accessToken);
          return;
        }
        if (!_tokenClient) {
          if (_clientId && _spreadsheetId && typeof google !== 'undefined' && google.accounts && google.accounts.oauth2) {
            this.init(_clientId, _spreadsheetId, _clientSecret, _webAppUrl);
          }
          if (!_tokenClient) {
            reject(new Error('GSheetSync chưa được khởi tạo. Vui lòng điền WebApp URL hoặc Client ID & Sheet ID.'));
            return;
          }
        }
        _pendingResolve = resolve;
        _pendingReject = reject;

        try {
          _tokenClient.requestAccessToken({ prompt: 'select_account consent' });
        } catch (e) {
          reject(new Error(`Không thể mở Popup OAuth: ${e.message}`));
        }
      });
    },

    /**
     * Kiểm tra kết nối
     */
    async testConnection() {
      // 1. Dùng Google Apps Script Web App
      if (_webAppUrl) {
        const res = await fetch(_webAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'ping' })
        });
        if (!res.ok) throw new Error('Không thể kết nối tới Google Apps Script Web App URL.');
        const data = await res.json();
        if (!data.success) throw new Error(data.error || 'Google Apps Script trả về lỗi.');
        return data;
      }

      // 2. Dùng OAuth 2.0 REST API v4
      const token = await this.authenticate();
      const res = await fetch(`${SHEETS_API}/${_spreadsheetId}?fields=spreadsheetId,sheets.properties`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error?.message || 'Không thể kết nối tới Google Sheet');
      }
      return await res.json();
    },

    /**
     * Đảm bảo các Sheet tab tồn tại
     */
    async ensureSheets() {
      if (_webAppUrl) return; // Apps Script tự động khởi tạo tab

      const token = await this.authenticate();
      const res = await fetch(`${SHEETS_API}/${_spreadsheetId}?fields=sheets.properties`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      const existingNames = (data.sheets || []).map(s => s.properties.title);

      const sheetsToCreate = Object.values(SHEET_NAMES).filter(n => !existingNames.includes(n));
      if (sheetsToCreate.length === 0) return;

      const requests = sheetsToCreate.map(title => ({
        addSheet: { properties: { title } }
      }));

      await fetch(`${SHEETS_API}/${_spreadsheetId}:batchUpdate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ requests })
      });

      for (const name of sheetsToCreate) {
        const headerKey = Object.keys(SHEET_NAMES).find(k => SHEET_NAMES[k] === name);
        const headers = HEADERS[headerKey];
        if (headers) {
          await this._writeRange(token, `${name}!A1`, [headers]);
        }
      }
    },

    /* ======================
       PRODUCTS — SAN_PHAM
    ====================== */

    async saveProducts(products) {
      if (_webAppUrl) {
        return this._callWebApp({ action: 'save_products', products });
      }

      const token = await this.authenticate();
      await this.ensureSheets();

      const rows = [
        HEADERS.PRODUCTS,
        ...products.map(p => [p.id, p.sku, p.name, p.category, p.price, p.stock])
      ];
      await this._clearAndWrite(token, SHEET_NAMES.PRODUCTS, rows);
    },

    async loadProducts() {
      if (_webAppUrl) {
        const data = await this._callWebApp({ action: 'load_all' });
        return data.products || null;
      }

      const token = await this.authenticate();
      const rows = await this._readRange(token, `${SHEET_NAMES.PRODUCTS}!A1:Z`);
      if (!rows || rows.length < 2) return null;

      return rows.slice(1).map(r => ({
        id: r[0] || '',
        sku: r[1] || '',
        name: r[2] || '',
        category: r[3] || '',
        price: parseFloat(r[4]) || 0,
        stock: parseInt(r[5]) || 0
      })).filter(p => p.name);
    },

    /* ======================
       ORDERS — DON_HANG
    ====================== */

    async saveOrders(orders) {
      if (_webAppUrl) {
        return this._callWebApp({ action: 'save_orders', orders });
      }

      const token = await this.authenticate();
      await this.ensureSheets();

      const METHOD_MAP = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', card: 'Thẻ ATM/POS', debt: 'Công nợ' };

      const rows = [
        HEADERS.ORDERS,
        ...orders.map(o => {
          // Tính total an toàn — tránh 0 hoặc undefined bị mất
          const origTotal = (o.originalTotal != null && o.originalTotal !== '') ? Number(o.originalTotal) : Number(o.total) || 0;
          const curTotal = (o.total != null && o.total !== '') ? Number(o.total) : origTotal;

          // Format ngày tạo dễ đọc: "08/09/2026 11:51:38" thay vì ISO string
          let dateStr = o.createdAt || o.date || '';
          try {
            if (dateStr) {
              const d = new Date(dateStr);
              if (!isNaN(d.getTime())) {
                dateStr = d.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
              }
            }
          } catch (e) {}

          // Map phương thức thanh toán sang tiếng Việt
          const methodVN = METHOD_MAP[o.method] || o.method || 'Tiền mặt';

          // Trạng thái in bill — fix operator precedence
          const isPrinted = (o.printed === true || o.isPrinted === true) ? 'Có' : 'Không';

          return [
            o.id || '',
            dateStr,
            JSON.stringify(o.items || []),
            origTotal,
            curTotal,
            methodVN,
            o.remark || '',
            o.paymentStatus === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán',
            isPrinted,
            o.returnInfo ? JSON.stringify(o.returnInfo) : ''
          ];
        })
      ];
      await this._clearAndWrite(token, SHEET_NAMES.ORDERS, rows);
    },

    async loadOrders() {
      if (_webAppUrl) {
        const data = await this._callWebApp({ action: 'load_all' });
        return data.orders || null;
      }

      const token = await this.authenticate();
      const rows = await this._readRange(token, `${SHEET_NAMES.ORDERS}!A1:Z`);
      if (!rows || rows.length < 2) return null;

      return rows.slice(1).map(r => {
        let items = [];
        let returnInfo = null;
        try { items = JSON.parse(r[2] || '[]'); } catch (e) {}
        try { if (r[9]) returnInfo = JSON.parse(r[9]); } catch (e) {}

        return {
          id: r[0],
          createdAt: r[1],
          date: r[1],
          items,
          originalTotal: parseFloat(r[3]) || 0,
          total: parseFloat(r[4]) || 0,
          method: r[5] || 'cash',
          remark: r[6] || '',
          paymentStatus: r[7] || 'unpaid',
          printed: r[8] === 'Có',
          isPrinted: r[8] === 'Có',
          returnInfo
        };
      }).filter(o => o.id);
    },

    /* ======================
       BANK QR — QR_NGAN_HANG
    ====================== */

    async saveBankQr(bankQr) {
      if (_webAppUrl) {
        return this._callWebApp({ action: 'save_bank_qr', bankQr });
      }

      const token = await this.authenticate();
      await this.ensureSheets();

      const rows = [
        HEADERS.BANK_QR,
        [bankQr.bankName || '', bankQr.accNo || '', bankQr.ownerName || '', bankQr.customQrUrl || '']
      ];
      await this._clearAndWrite(token, SHEET_NAMES.BANK_QR, rows);
    },

    async loadBankQr() {
      if (_webAppUrl) {
        const data = await this._callWebApp({ action: 'load_all' });
        return data.bankQr || null;
      }

      const token = await this.authenticate();
      const rows = await this._readRange(token, `${SHEET_NAMES.BANK_QR}!A1:Z`);
      if (!rows || rows.length < 2) return null;

      const r = rows[1];
      return {
        bankName: r[0] || '',
        accNo: r[1] || '',
        ownerName: r[2] || '',
        customQrUrl: r[3] || ''
      };
    },

    /* ======================
       FULL SYNC
    ====================== */

    async syncAll(products, orders, bankQr) {
      if (_webAppUrl) {
        return this._callWebApp({ action: 'sync_all', products, orders, bankQr });
      }

      await this.ensureSheets();
      await Promise.all([
        this.saveProducts(products),
        this.saveOrders(orders),
        this.saveBankQr(bankQr)
      ]);
    },

    async loadAll() {
      if (_webAppUrl) {
        return this._callWebApp({ action: 'load_all' });
      }

      const [products, orders, bankQr] = await Promise.all([
        this.loadProducts(),
        this.loadOrders(),
        this.loadBankQr()
      ]);
      return { products, orders, bankQr };
    },

    /* ======================
       PRIVATE HELPERS
    ====================== */

    async _callWebApp(payload) {
      if (!_webAppUrl) throw new Error('Chưa cấu hình Google Apps Script Web App URL.');
      const res = await fetch(_webAppUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error('Lỗi gọi kết nối Google Apps Script Web App URL.');
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Apps Script báo lỗi.');
      return data;
    },

    async _readRange(token, range) {
      const url = `${SHEETS_API}/${_spreadsheetId}/values/${encodeURIComponent(range)}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error?.message || `Không thể đọc dữ liệu: ${range}`);
      }
      const data = await res.json();
      return data.values || [];
    },

    async _writeRange(token, range, values) {
      const url = `${SHEETS_API}/${_spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`;
      const res = await fetch(url, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ range, majorDimension: 'ROWS', values })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error?.message || `Lỗi ghi range: ${range}`);
      }
    },

    async _clearAndWrite(token, sheetName, values) {
      const clearUrl = `${SHEETS_API}/${_spreadsheetId}/values/${encodeURIComponent(sheetName + '!A1:Z10000')}:clear`;
      await fetch(clearUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      }).catch(() => {});

      await this._writeRange(token, `${sheetName}!A1`, values);
    }

  };

  global.GSheetSync = GSheetSync;

})(typeof window !== 'undefined' ? window : this);
