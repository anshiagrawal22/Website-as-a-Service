export function renderStoreAdminHtml(
  siteName: string,
  slug: string,
  logoUrl = '',
  apiBaseUrl = ''
): string {
  const cleanBase = apiBaseUrl.trim().replace(/\/+$/, '');
  const cssHref = cleanBase ? `${cleanBase}/storefront.css` : '/storefront.css';
  const safeName = siteName.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeLogo = logoUrl && /^(https?:\/\/|\/uploads\/)/i.test(logoUrl) ? logoUrl : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeName} — Store Admin</title>
  <link rel="stylesheet" href="${cssHref}" />
  <style>
    body { font-family: Inter, system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; }
    .btn-primary { background: #af4418; color: #fff; border-radius: 10px; font-weight: 600; transition: opacity .15s; }
    .btn-primary:hover { opacity: .92; }
    .badge { display: inline-flex; align-items: center; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; }
  </style>
</head>
<body class="min-h-screen">
  <div id="toast" class="fixed bottom-4 right-4 z-50 hidden rounded-xl bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-lg"></div>

  <!-- LOGIN VIEW -->
  <div id="login-view" class="hidden min-h-screen flex items-center justify-center p-4 bg-slate-50">
    <div class="w-full max-w-md card p-8 shadow-sm space-y-6">
      <div class="text-center space-y-2">
        ${safeLogo ? `<img src="${safeLogo}" alt="${safeName}" class="mx-auto h-12 w-12 rounded-xl object-cover border border-slate-200" />` : `<div class="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-800 text-white font-bold text-lg">${safeName.slice(0, 1).toUpperCase()}</div>`}
        <h1 class="text-xl font-bold text-slate-900">${safeName}</h1>
        <p class="text-sm text-slate-500">Store Admin Portal Sign In</p>
      </div>
      <div id="login-error" class="hidden rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"></div>
      <div id="login-notice" class="hidden rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700"></div>
      <form id="login-form" class="space-y-4">
        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">Admin Email</label>
          <input id="login-email" type="email" required autocomplete="email" class="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-700" placeholder="owner@store.com" />
        </div>
        <div id="password-wrap">
          <label class="block text-xs font-semibold text-slate-600 mb-1">Password</label>
          <div class="relative">
            <input id="login-password" type="password" required autocomplete="current-password" class="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 pr-16 text-sm focus:outline-none focus:ring-2 focus:ring-amber-700" placeholder="••••••••" />
            <button type="button" id="toggle-pw" class="absolute right-3 top-2.5 text-xs font-semibold text-slate-500 hover:text-slate-800">Show</button>
          </div>
        </div>
        <button type="submit" id="login-submit" class="btn-primary w-full py-2.5 text-sm">Sign In to Store Admin</button>
        <div class="flex items-center justify-between text-xs pt-1">
          <button type="button" id="forgot-toggle" class="text-slate-500 hover:text-amber-800 font-medium">Forgot password?</button>
          <a href="/" class="text-slate-500 hover:text-slate-800">← Back to Storefront</a>
        </div>
      </form>
    </div>
  </div>

  <!-- DASHBOARD VIEW -->
  <div id="dashboard-view" class="hidden min-h-screen flex flex-col md:flex-row">
    <aside id="sidebar" class="w-full md:w-64 bg-slate-900 text-slate-100 flex flex-col shrink-0">
      <div class="p-5 border-b border-slate-800 flex items-center justify-between">
        <div class="flex items-center gap-3 min-w-0">
          ${safeLogo ? `<img src="${safeLogo}" alt="${safeName}" class="h-8 w-8 rounded-lg object-cover" />` : `<div class="h-8 w-8 rounded-lg bg-amber-700 flex items-center justify-center font-bold text-sm">${safeName.slice(0, 1).toUpperCase()}</div>`}
          <div class="truncate">
            <div class="font-bold text-sm truncate">${safeName}</div>
            <div class="text-[11px] text-slate-400">Store Admin</div>
          </div>
        </div>
      </div>
      <nav class="flex-1 p-3 space-y-1 text-sm" id="nav-links">
        <button data-tab="overview" class="nav-btn w-full text-left px-3 py-2 rounded-lg bg-slate-800 text-white font-medium">Overview</button>
        <button data-tab="orders" class="nav-btn w-full text-left px-3 py-2 rounded-lg text-slate-300 hover:bg-slate-800">Orders</button>
        <button data-tab="products" class="nav-btn w-full text-left px-3 py-2 rounded-lg text-slate-300 hover:bg-slate-800">Products</button>
        <button data-tab="inventory" class="nav-btn w-full text-left px-3 py-2 rounded-lg text-slate-300 hover:bg-slate-800">Inventory</button>
        <button data-tab="customers" class="nav-btn w-full text-left px-3 py-2 rounded-lg text-slate-300 hover:bg-slate-800">Customers</button>
        <button data-tab="inquiries" class="nav-btn w-full text-left px-3 py-2 rounded-lg text-slate-300 hover:bg-slate-800">Inquiries</button>
        <button data-tab="settings" class="nav-btn w-full text-left px-3 py-2 rounded-lg text-slate-300 hover:bg-slate-800">Settings</button>
      </nav>
      <div class="p-3 border-t border-slate-800 space-y-1 text-sm">
        <a href="/" target="_blank" class="block px-3 py-2 rounded-lg text-slate-300 hover:bg-slate-800">View Store ↗</a>
        <button id="logout-btn" class="w-full text-left px-3 py-2 rounded-lg text-red-300 hover:bg-slate-800">Logout</button>
      </div>
    </aside>

    <main class="flex-1 p-5 md:p-8 overflow-auto space-y-6">
      <header class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="page-title" class="text-2xl font-bold text-slate-900">Overview</h2>
          <p id="admin-identity" class="text-xs text-slate-500 mt-0.5"></p>
        </div>
        <button id="refresh-btn" class="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Refresh Data</button>
      </header>
      <div id="tab-content" class="space-y-6"></div>
    </main>
  </div>

  <script>
    (function() {
      const SITE_SLUG = ${JSON.stringify(slug)};
      const API_BASE = ${JSON.stringify(cleanBase ? `${cleanBase}/api` : '/api')};
      const TOKEN_KEY = 'waas_store_admin_token_' + SITE_SLUG;
      let activeTab = 'overview';
      let forgotMode = false;

      const $ = (id) => document.getElementById(id);
      const getToken = () => sessionStorage.getItem(TOKEN_KEY);
      const setToken = (t) => t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY);

      function toast(msg) {
        const el = $('toast');
        el.textContent = msg;
        el.classList.remove('hidden');
        setTimeout(() => el.classList.add('hidden'), 3200);
      }

      async function apiFetch(path, opts = {}) {
        const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
        const token = getToken();
        if (token) headers['Authorization'] = 'Bearer ' + token;
        const res = await fetch(API_BASE + path, { ...opts, headers });
        if (res.status === 401) {
          setToken(null);
          showLogin();
          throw new Error('Session expired. Please sign in again.');
        }
        const text = await res.text();
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch {}
        if (!res.ok) throw new Error(data.message || 'Request failed (' + res.status + ')');
        return data;
      }

      function showLogin() {
        $('dashboard-view').classList.add('hidden');
        $('login-view').classList.remove('hidden');
      }

      function showDashboard(admin) {
        $('login-view').classList.add('hidden');
        $('dashboard-view').classList.remove('hidden');
        $('admin-identity').textContent = 'Signed in as ' + admin.name + ' (' + admin.email + ') · ' + admin.storeRole;
        loadTab(activeTab);
      }

      $('toggle-pw').onclick = () => {
        const pw = $('login-password');
        const isPw = pw.type === 'password';
        pw.type = isPw ? 'text' : 'password';
        $('toggle-pw').textContent = isPw ? 'Hide' : 'Show';
      };

      $('forgot-toggle').onclick = () => {
        forgotMode = !forgotMode;
        $('password-wrap').classList.toggle('hidden', forgotMode);
        $('login-password').required = !forgotMode;
        $('login-submit').textContent = forgotMode ? 'Send Password Reset Link' : 'Sign In to Store Admin';
        $('forgot-toggle').textContent = forgotMode ? 'Back to Sign In' : 'Forgot password?';
        $('login-error').classList.add('hidden');
        $('login-notice').classList.add('hidden');
      };

      $('login-form').onsubmit = async (e) => {
        e.preventDefault();
        $('login-error').classList.add('hidden');
        $('login-notice').classList.add('hidden');
        try {
          const email = $('login-email').value.trim();
          if (forgotMode) {
            const res = await apiFetch('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
            $('login-notice').textContent = res.message;
            $('login-notice').classList.remove('hidden');
            return;
          }
          const password = $('login-password').value;
          const res = await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/login', {
            method: 'POST',
            body: JSON.stringify({ email, password })
          });
          setToken(res.token);
          if (window.location.pathname.endsWith('/login') && window.history.replaceState) {
            window.history.replaceState(null, '', window.location.pathname.replace(/\\/login$/, ''));
          }
          showDashboard(res.admin);
        } catch (err) {
          $('login-error').textContent = err.message;
          $('login-error').classList.remove('hidden');
        }
      };

      $('logout-btn').onclick = async () => {
        try { await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/logout', { method: 'POST' }); } catch {}
        setToken(null);
        showLogin();
      };

      $('refresh-btn').onclick = () => loadTab(activeTab);

      document.querySelectorAll('.nav-btn').forEach((btn) => {
        btn.onclick = () => {
          activeTab = btn.dataset.tab;
          document.querySelectorAll('.nav-btn').forEach((b) => {
            b.classList.toggle('bg-slate-800', b === btn);
            b.classList.toggle('text-white', b === btn);
            b.classList.toggle('text-slate-300', b !== btn);
          });
          loadTab(activeTab);
        };
      });

      async function loadTab(tab) {
        $('page-title').textContent = tab.charAt(0).toUpperCase() + tab.slice(1);
        const container = $('tab-content');
        container.innerHTML = '<div class="card p-6 text-sm text-slate-500">Loading...</div>';
        try {
          if (tab === 'overview') return await renderOverview(container);
          if (tab === 'orders') return await renderOrders(container);
          if (tab === 'products') return await renderProducts(container);
          if (tab === 'inventory') return await renderInventory(container);
          if (tab === 'customers') return await renderCustomers(container);
          if (tab === 'inquiries') return await renderInquiries(container);
          if (tab === 'settings') return await renderSettings(container);
        } catch (err) {
          container.innerHTML = '<div class="card p-6 text-sm text-red-600">' + err.message + '</div>';
        }
      }

      async function renderOverview(el) {
        const data = await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/dashboard');
        const k = data.kpis;
        const cards = [
          ['Total Orders', k.totalOrders],
          ['Confirmed Revenue', '$' + k.confirmedRevenue.toFixed(2)],
          ['Pending Orders', k.pendingOrders + ' ($' + k.pendingRevenue.toFixed(2) + ')'],
          ['Total Products', k.totalProducts],
          ['Low Stock', k.lowStockProducts],
          ['Out of Stock', k.outOfStockProducts],
        ];
        const maxRev = Math.max(1, ...(data.revenueChart || []).map((r) => r.revenue));
        el.innerHTML = \`
          <div class="grid grid-cols-2 lg:grid-cols-3 gap-4">
            \${cards.map(([label, val]) => '<div class="card p-5"><div class="text-xs font-medium text-slate-500">' + label + '</div><div class="mt-2 text-2xl font-bold text-slate-900">' + val + '</div></div>').join('')}
          </div>
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div class="card p-5 space-y-3">
              <h3 class="font-bold text-sm">Confirmed Revenue (Last 14 Days)</h3>
              <div class="space-y-2">
                \${(data.revenueChart || []).length ? data.revenueChart.map(r => '<div class="flex items-center gap-3 text-xs"><span class="w-24 text-slate-500">' + r.date + '</span><div class="flex-1 bg-slate-100 rounded-full h-2.5"><div class="bg-amber-700 h-2.5 rounded-full" style="width:' + Math.round((r.revenue / maxRev) * 100) + '%"></div></div><span class="w-20 text-right font-semibold">$' + r.revenue.toFixed(2) + '</span></div>').join('') : '<p class="text-xs text-slate-400">No confirmed revenue yet.</p>'}
              </div>
            </div>
            <div class="card p-5 space-y-3">
              <h3 class="font-bold text-sm">Low Stock Alerts & Best Sellers</h3>
              <div class="space-y-2 text-xs">
                \${(data.lowStockAlerts || []).map(p => '<div class="flex justify-between rounded-lg bg-amber-50 px-3 py-2 text-amber-900"><span>' + p.name + '</span><span class="font-bold">' + p.stockQty + ' left</span></div>').join('') || '<p class="text-slate-400">No low stock alerts.</p>'}
              </div>
              <div class="pt-2 border-t border-slate-100 space-y-1 text-xs">
                \${(data.bestSellingProducts || []).map(b => '<div class="flex justify-between"><span>' + b.name + '</span><span class="font-semibold">' + b.unitsSold + ' sold ($' + b.revenue.toFixed(2) + ')</span></div>').join('')}
              </div>
            </div>
          </div>\`;
      }

      async function renderOrders(el) {
        const data = await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/orders');
        const orders = data.orders || [];
        el.innerHTML = \`
          <div class="card p-5 space-y-4">
            <div class="flex flex-wrap justify-between gap-3">
              <div class="text-sm font-bold">Orders (\${orders.length})</div>
              <button id="export-orders" class="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50">Export CSV</button>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-left text-xs">
                <thead class="border-b border-slate-200 text-slate-500">
                  <tr><th class="py-2 pr-3">Order</th><th class="py-2 pr-3">Customer</th><th class="py-2 pr-3">Total</th><th class="py-2 pr-3">Payment</th><th class="py-2 pr-3">Status</th><th class="py-2 pr-3">Tracking</th><th class="py-2">Action</th></tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  \${orders.map(o => \`
                    <tr>
                      <td class="py-3 pr-3 font-mono font-semibold">\${o.orderNumber}</td>
                      <td class="py-3 pr-3">\${o.contactEmail}</td>
                      <td class="py-3 pr-3 font-semibold">$\${o.total.toFixed(2)}</td>
                      <td class="py-3 pr-3">\${o.paymentMethod} (\${o.paymentStatus})</td>
                      <td class="py-3 pr-3">
                        <select data-order-status="\${o.id}" class="rounded-lg border border-slate-200 px-2 py-1">
                          \${['pending','paid','processing','shipped','delivered','cancelled','refunded'].map(s => '<option value="' + s + '"' + (o.status === s ? ' selected' : '') + '>' + s + '</option>').join('')}
                        </select>
                      </td>
                      <td class="py-3 pr-3"><input data-tracking="\${o.id}" value="\${o.trackingNumber || ''}" placeholder="Tracking #" class="w-28 rounded-lg border border-slate-200 px-2 py-1" /></td>
                      <td class="py-3"><button data-save-order="\${o.id}" class="btn-primary px-3 py-1 text-xs">Save</button></td>
                    </tr>\`).join('') || '<tr><td colspan="7" class="py-6 text-center text-slate-400">No orders yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>\`;

        $('export-orders').onclick = async () => {
          const res = await fetch(API_BASE + '/store/' + encodeURIComponent(SITE_SLUG) + '/admin/orders?format=csv', {
            headers: { Authorization: 'Bearer ' + getToken() }
          });
          const blob = await res.blob();
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = SITE_SLUG + '-orders.csv';
          a.click();
        };

        el.querySelectorAll('[data-save-order]').forEach((btn) => {
          btn.onclick = async () => {
            const id = btn.dataset.saveOrder;
            const status = el.querySelector('[data-order-status="' + id + '"]').value;
            const trackingNumber = el.querySelector('[data-tracking="' + id + '"]').value;
            await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/orders/' + id, {
              method: 'PATCH',
              body: JSON.stringify({ status, trackingNumber })
            });
            toast('Order updated');
            loadTab('orders');
          };
        });
      }

      async function renderProducts(el) {
        const data = await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/products');
        const products = data.products || [];
        el.innerHTML = \`
          <div class="card p-5 space-y-4">
            <h3 class="font-bold text-sm">Add Product</h3>
            <form id="add-prod-form" class="grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
              <input id="p-name" required placeholder="Product name" class="rounded-lg border border-slate-200 px-3 py-2" />
              <input id="p-cat" placeholder="Category" class="rounded-lg border border-slate-200 px-3 py-2" />
              <input id="p-price" type="number" step="0.01" required placeholder="Price" class="rounded-lg border border-slate-200 px-3 py-2" />
              <input id="p-stock" type="number" required placeholder="Stock" class="rounded-lg border border-slate-200 px-3 py-2" />
              <button type="submit" class="btn-primary px-4 py-2">Add Product</button>
            </form>
          </div>
          <div class="card p-5 overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="border-b border-slate-200 text-slate-500">
                <tr><th class="py-2 pr-3">Name</th><th class="py-2 pr-3">Category</th><th class="py-2 pr-3">Price</th><th class="py-2 pr-3">Stock</th><th class="py-2 pr-3">Status</th><th class="py-2">Actions</th></tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                \${products.map(p => \`
                  <tr>
                    <td class="py-3 pr-3 font-semibold">\${p.name}</td>
                    <td class="py-3 pr-3">\${p.category}</td>
                    <td class="py-3 pr-3">$\${p.price.toFixed(2)}</td>
                    <td class="py-3 pr-3">\${p.stockQty}</td>
                    <td class="py-3 pr-3">\${p.status}</td>
                    <td class="py-3 flex gap-2">
                      <button data-toggle-prod="\${p.id}" data-status="\${p.status}" class="rounded-lg border border-slate-200 px-2.5 py-1">\${p.status === 'active' ? 'Hide' : 'Activate'}</button>
                      <button data-del-prod="\${p.id}" class="rounded-lg border border-red-200 text-red-600 px-2.5 py-1">Delete</button>
                    </td>
                  </tr>\`).join('') || '<tr><td colspan="6" class="py-6 text-center text-slate-400">No products yet.</td></tr>'}
              </tbody>
            </table>
          </div>\`;

        $('add-prod-form').onsubmit = async (e) => {
          e.preventDefault();
          await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/products', {
            method: 'POST',
            body: JSON.stringify({
              name: $('p-name').value,
              category: $('p-cat').value || 'General',
              price: parseFloat($('p-price').value),
              stockQty: parseInt($('p-stock').value, 10)
            })
          });
          toast('Product created');
          loadTab('products');
        };

        el.querySelectorAll('[data-toggle-prod]').forEach((btn) => {
          btn.onclick = async () => {
            const nextStatus = btn.dataset.status === 'active' ? 'hidden' : 'active';
            await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/products/' + btn.dataset.toggleProd, {
              method: 'PUT',
              body: JSON.stringify({ status: nextStatus })
            });
            toast('Product updated');
            loadTab('products');
          };
        });

        el.querySelectorAll('[data-del-prod]').forEach((btn) => {
          btn.onclick = async () => {
            await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/products/' + btn.dataset.delProd, { method: 'DELETE' });
            toast('Product deleted');
            loadTab('products');
          };
        });
      }

      async function renderInventory(el) {
        const data = await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/inventory');
        const items = data.inventory || [];
        el.innerHTML = \`
          <div class="card p-5 space-y-4">
            <div class="flex justify-between items-center">
              <div class="text-sm font-bold">Inventory (\${items.length})</div>
              <button id="export-inv" class="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50">Export CSV</button>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-left text-xs">
                <thead class="border-b border-slate-200 text-slate-500">
                  <tr><th class="py-2 pr-3">Product</th><th class="py-2 pr-3">Category</th><th class="py-2 pr-3">Price</th><th class="py-2 pr-3">Stock</th><th class="py-2 pr-3">Sold</th><th class="py-2 pr-3">Status</th><th class="py-2">Restock</th></tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  \${items.map(i => \`
                    <tr>
                      <td class="py-3 pr-3 font-semibold">\${i.name}</td>
                      <td class="py-3 pr-3">\${i.category}</td>
                      <td class="py-3 pr-3">$\${i.price.toFixed(2)}</td>
                      <td class="py-3 pr-3 font-bold">\${i.stockQty}</td>
                      <td class="py-3 pr-3">\${i.unitsSold}</td>
                      <td class="py-3 pr-3"><span class="badge \${i.inventoryStatus === 'Out of Stock' ? 'bg-red-100 text-red-700' : i.inventoryStatus === 'Low Stock' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}">\${i.inventoryStatus}</span></td>
                      <td class="py-3 flex items-center gap-1.5">
                        <button data-delta="\${i.id}:-1" class="rounded border border-slate-200 px-2 py-0.5">-1</button>
                        <button data-delta="\${i.id}:5" class="rounded border border-slate-200 px-2 py-0.5">+5</button>
                        <button data-delta="\${i.id}:10" class="rounded border border-slate-200 px-2 py-0.5">+10</button>
                      </td>
                    </tr>\`).join('')}
                </tbody>
              </table>
            </div>
          </div>\`;

        $('export-inv').onclick = async () => {
          const res = await fetch(API_BASE + '/store/' + encodeURIComponent(SITE_SLUG) + '/admin/inventory?format=csv', {
            headers: { Authorization: 'Bearer ' + getToken() }
          });
          const blob = await res.blob();
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = SITE_SLUG + '-inventory.csv';
          a.click();
        };

        el.querySelectorAll('[data-delta]').forEach((btn) => {
          btn.onclick = async () => {
            const [id, delta] = btn.dataset.delta.split(':');
            await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/inventory/' + id, {
              method: 'PATCH',
              body: JSON.stringify({ delta: parseInt(delta, 10) })
            });
            toast('Inventory updated');
            loadTab('inventory');
          };
        });
      }

      async function renderCustomers(el) {
        const data = await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/customers');
        const customers = data.customers || [];
        el.innerHTML = \`
          <div class="card p-5 overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="border-b border-slate-200 text-slate-500">
                <tr><th class="py-2 pr-3">Name</th><th class="py-2 pr-3">Email</th><th class="py-2 pr-3">Phone</th><th class="py-2 pr-3">Orders</th><th class="py-2">Confirmed Spending</th></tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                \${customers.map(c => '<tr><td class="py-3 pr-3 font-semibold">' + c.name + '</td><td class="py-3 pr-3">' + c.email + '</td><td class="py-3 pr-3">' + (c.phone || '—') + '</td><td class="py-3 pr-3">' + c.totalOrders + '</td><td class="py-3 font-semibold">$' + c.totalConfirmedSpending.toFixed(2) + '</td></tr>').join('') || '<tr><td colspan="5" class="py-6 text-center text-slate-400">No customers yet.</td></tr>'}
              </tbody>
            </table>
          </div>\`;
      }

      async function renderInquiries(el) {
        const data = await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/inquiries');
        const inquiries = data.inquiries || [];
        el.innerHTML = \`
          <div class="space-y-3">
            \${inquiries.map(i => \`
              <div class="card p-5 flex flex-wrap justify-between gap-4 text-xs">
                <div class="space-y-1 max-w-2xl">
                  <div class="font-bold text-sm">\${i.name} <span class="text-slate-400 font-normal">(\${i.email})</span></div>
                  <div class="text-slate-600">\${i.message}</div>
                </div>
                <div class="flex items-center gap-2">
                  <select data-inq="\${i.id}" class="rounded-lg border border-slate-200 px-2.5 py-1.5">
                    \${['new','read','replied','resolved','archived'].map(s => '<option value="' + s + '"' + (i.status === s ? ' selected' : '') + '>' + s + '</option>').join('')}
                  </select>
                </div>
              </div>\`).join('') || '<div class="card p-6 text-sm text-slate-400">No inquiries yet.</div>'}
          </div>\`;

        el.querySelectorAll('[data-inq]').forEach((sel) => {
          sel.onchange = async () => {
            await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/inquiries/' + sel.dataset.inq, {
              method: 'PATCH',
              body: JSON.stringify({ status: sel.value })
            });
            toast('Inquiry status updated');
          };
        });
      }

      async function renderSettings(el) {
        const data = await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/settings');
        const s = data.settings;
        el.innerHTML = \`
          <form id="settings-form" class="card p-6 space-y-4 max-w-xl text-xs">
            <div class="grid grid-cols-2 gap-4">
              <div><label class="block font-semibold mb-1">Currency</label><input id="s-curr" value="\${s.currency}" class="w-full rounded-lg border border-slate-200 px-3 py-2" /></div>
              <div><label class="block font-semibold mb-1">Shipping Rate</label><input id="s-ship" type="number" step="0.01" value="\${s.shippingRate}" class="w-full rounded-lg border border-slate-200 px-3 py-2" /></div>
              <div><label class="block font-semibold mb-1">Tax Rate (%)</label><input id="s-tax" type="number" step="0.01" value="\${s.taxRate}" class="w-full rounded-lg border border-slate-200 px-3 py-2" /></div>
              <div class="flex items-center gap-2 pt-5"><input id="s-cod" type="checkbox" \${s.codEnabled ? 'checked' : ''} /><label for="s-cod" class="font-semibold">Enable Cash on Delivery</label></div>
            </div>
            <button type="submit" class="btn-primary px-5 py-2.5 text-xs">Save Store Settings</button>
          </form>\`;

        $('settings-form').onsubmit = async (e) => {
          e.preventDefault();
          await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/settings', {
            method: 'PUT',
            body: JSON.stringify({
              currency: $('s-curr').value,
              shippingRate: parseFloat($('s-ship').value) || 0,
              taxRate: parseFloat($('s-tax').value) || 0,
              codEnabled: $('s-cod').checked
            })
          });
          toast('Store settings saved');
        };
      }

      async function bootstrap() {
        const token = getToken();
        if (!token) {
          showLogin();
          return;
        }
        try {
          const res = await apiFetch('/store/' + encodeURIComponent(SITE_SLUG) + '/admin/me');
          showDashboard(res.admin);
        } catch {
          showLogin();
        }
      }
      bootstrap();
    })();
  </script>
</body>
</html>`;
}
