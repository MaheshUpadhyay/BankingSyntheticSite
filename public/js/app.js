/* Shared helpers for every page. Plain JavaScript, no framework. */
const KW = (() => {
  const API = '/api';

  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const money = (n) => 'INR ' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const day = (iso) => new Date(iso).toISOString().slice(0, 10);

  const token = () => sessionStorage.getItem('token');

  async function api(path, { method = 'GET', body, headers = {}, raw = false } = {}) {
    const res = await fetch(API + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token() ? { Authorization: 'Bearer ' + token() } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && token() && path !== '/auth/login') {
      sessionStorage.clear();
      location.href = '/login.html?expired=1';
      throw new Error('Session expired');
    }
    if (raw) return res;
    const isJson = (res.headers.get('content-type') || '').includes('json');
    const data = isJson ? await res.json() : null;
    if (!res.ok) {
      const err = new Error(data?.error?.message || 'Request failed');
      err.status = res.status;
      err.code = data?.error?.code;
      err.details = data?.error?.details;
      throw err;
    }
    return data;
  }

  function showMessage(el, kind, text) {
    el.className = 'msg ' + kind;
    el.textContent = text;
    el.classList.remove('hidden');
  }
  function hideMessage(el) {
    el.classList.add('hidden');
    el.textContent = '';
  }

  /** Build the header and menu, check the session, and return the logged in user. */
  async function initPage(active) {
    if (!token()) {
      location.href = '/login.html';
      return null;
    }
    const me = await api('/auth/me');
    const user = me.user;
    sessionStorage.setItem('user', JSON.stringify(user));
    const links = [
      ['dashboard', 'Dashboard', '/dashboard.html'],
      ['transfer', 'Transfer', '/transfer.html'],
      ['billpay', 'Pay Bills', '/billpay.html'],
      ['statements', 'Statements', '/statements.html'],
      ['profile', 'Profile', '/profile.html'],
    ];
    if (user.role === 'admin') links.push(['admin', 'Admin', '/admin.html']);
    const visible = user.role === 'admin' ? links.filter((l) => l[0] === 'profile' || l[0] === 'admin') : links;

    document.body.insertAdjacentHTML(
      'afterbegin',
      `<div class="sandbox-banner" data-testid="sandbox-banner">Practice sandbox: synthetic data only. This is not a real bank.</div>
       <header class="top">
         <div class="brand">KW Bank</div>
         <div class="who">
           <span data-testid="welcome-user">${esc(user.fullName)} (${esc(user.role)})</span>
           <span class="timer" data-testid="session-timer"></span>
           <button id="logout-btn" data-testid="logout-button">Log out</button>
         </div>
       </header>
       <nav class="menu" data-testid="main-nav">
         ${visible.map(([key, label, href]) => `<a href="${href}" data-testid="nav-${key}" class="${key === active ? 'active' : ''}">${label}</a>`).join('')}
       </nav>`,
    );

    document.getElementById('logout-btn').addEventListener('click', async () => {
      try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
      sessionStorage.clear();
      location.href = '/login.html?loggedout=1';
    });

    const expiresAt = new Date(me.expiresAt).getTime();
    const timer = document.querySelector('[data-testid="session-timer"]');
    const tick = () => {
      const left = Math.max(0, Math.round((expiresAt - Date.now()) / 1000));
      timer.textContent = `Session ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      if (left <= 0) {
        sessionStorage.clear();
        location.href = '/login.html?expired=1';
      }
    };
    tick();
    setInterval(tick, 1000);
    return user;
  }

  return { api, esc, money, day, token, showMessage, hideMessage, initPage };
})();
