import {
  initGR2, login, logout, getValidAccessToken, getCurrentUser,
} from '../auth.js';

const DEFAULT_API = 'https://supernova.unixityyy.dev';
let API = DEFAULT_API;

async function loadConfig() {
  try {
    const res = await fetch('../config.json', { cache: 'no-store' });
    if (!res.ok) return;
    const cfg = await res.json();
    const url = typeof cfg.backendUrl === 'string' ? cfg.backendUrl.trim() : '';
    if (url) API = url.replace(/\/+$/, '');
  } catch { /* keep the built-in default */ }
}
const root = document.getElementById('admin-root');
const authStatus = document.getElementById('admin-auth-status');
let overview = null;
let me = null;

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const formatTime = (seconds) => {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const pad = (n) => String(n).padStart(2, '0');
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
};

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(Number(value) || value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

async function adminApi(path, { method = 'GET', body } = {}) {
  const token = await getValidAccessToken();
  if (!token) throw Object.assign(new Error('Not authenticated'), { status: 401 });
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Server responded ${res.status}`), { status: res.status });
  return data;
}

function renderAuthStatus() {
  const user = getCurrentUser();
  if (!user) {
    authStatus.replaceChildren();
    return;
  }
  authStatus.innerHTML = `
    <div class="d-flex align-items-center gap-2">
      <span class="muted small">Signed in as</span>
      <strong>${escapeHtml(user.preferred_username || user.name || user.sub || '')}</strong>
      <button class="btn btn-outline-danger btn-sm" id="admin-logout-btn">Logout</button>
    </div>
  `;
  document.getElementById('admin-logout-btn').onclick = async () => {
    await logout();
    me = null;
    overview = null;
    renderLogin();
  };
}

function renderLogin(message = '') {
  renderAuthStatus();
  root.innerHTML = `
    <div class="admin-card mx-auto p-4 p-md-5 text-center" style="max-width: 520px;">
      <div style="font-size: 2.5rem;" class="mb-2">🔐</div>
      <h1 class="h4 mb-2" style="color: var(--glow); font-weight: 800;">Admin access</h1>
      <p class="muted mb-4">Sign in with an authorized GR2 account to open the admin panel.</p>
      ${message ? `<div class="alert alert-danger py-2">${escapeHtml(message)}</div>` : ''}
      <button id="admin-login-btn" class="btn btn-primary">Login with GR2</button>
    </div>
  `;
  document.getElementById('admin-login-btn').onclick = async () => {
    try {
      let base = null;
      try { base = (await initGR2()).base; } catch {}
      if (!base) {
        await initGR2(true).catch(() => {});
      }
      await login({ returnTo: '/admin/' });
    } catch (err) {
      renderLogin(err.message);
    }
  };
}

function renderDenied(username) {
  renderAuthStatus();
  root.innerHTML = `
    <div class="admin-card mx-auto p-4 p-md-5 text-center" style="max-width: 560px;">
      <div style="font-size: 2.5rem;" class="mb-2">⛔</div>
      <h1 class="h4 mb-2">Access denied</h1>
      <p class="muted mb-0">${username ? `The account <strong>@${escapeHtml(username)}</strong> is not allowed to access the admin panel.` : 'This account is not allowed to access the admin panel.'}</p>
    </div>
  `;
}

function progressForUser(user, mediaById) {
  const entries = Object.entries(user.progress || {})
    .filter(([, entry]) => entry && typeof entry === 'object')
    .sort((a, b) => (Number(b[1].updatedAt) || 0) - (Number(a[1].updatedAt) || 0));
  if (!entries.length) return '<div class="muted small">No continue watching entries.</div>';
  return entries.map(([id, entry]) => {
    const media = mediaById[id];
    const title = media ? media.title : id;
    const time = Number(entry.time) || 0;
    const duration = Number(entry.duration) || 0;
    const percent = duration > 0 ? Math.max(0, Math.min(100, Math.round((time / duration) * 100))) : 0;
    const where = media?.type === 'show' && entry.season
      ? `S${entry.season} · E${entry.episode} · ${time <= 0 ? 'Next up' : `${formatTime(time)}${duration ? ` / ${formatTime(duration)}` : ''}`}`
      : time <= 0 ? 'Ready to play' : `${formatTime(time)}${duration ? ` / ${formatTime(duration)}` : ''}`;
    return `
      <div class="progress-chip mb-2">
        <div class="d-flex justify-content-between align-items-start gap-2">
          <div>
            <div class="fw-semibold small">${escapeHtml(title)}</div>
            <div class="muted small">${escapeHtml(where)} · updated ${escapeHtml(formatDate(entry.updatedAt))}</div>
          </div>
          <button class="btn btn-outline-danger btn-sm admin-delete-progress" data-sub="${escapeHtml(user.sub)}" data-mid="${escapeHtml(id)}" title="Remove entry">✕</button>
        </div>
        <div class="progress" role="progressbar" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-bar" style="width:${percent}%"></div>
        </div>
      </div>`;
  }).join('');
}

function renderUser(user, mediaById) {
  const watched = (user.watched || []).map((id) => mediaById[id]?.title || id);
  const username = user.username ? `@${user.username}` : 'unknown username';
  const displayName = user.name && user.name !== user.username ? ` · ${user.name}` : '';
  return `
    <div class="user-card p-3 mb-3">
      <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
        <div>
          <div class="fw-bold">${escapeHtml(username)}${escapeHtml(displayName)}</div>
          <div class="muted small">sub ${escapeHtml(user.sub)}${user.last_seen ? ` · last seen ${escapeHtml(formatDate(user.last_seen))}` : ''}</div>
        </div>
        <div class="d-flex gap-2">
          <button class="btn btn-outline-secondary btn-sm admin-clear-watched" data-sub="${escapeHtml(user.sub)}">Clear watched</button>
          <button class="btn btn-outline-danger btn-sm admin-clear-progress" data-sub="${escapeHtml(user.sub)}">Clear continue watching</button>
        </div>
      </div>
      <div class="row g-3">
        <div class="col-lg-6">
          <div class="muted small text-uppercase fw-semibold mb-2">Continue Watching (${Object.keys(user.progress || {}).length})</div>
          ${progressForUser(user, mediaById)}
        </div>
        <div class="col-lg-6">
          <div class="muted small text-uppercase fw-semibold mb-2">Watched (${watched.length})</div>
          ${watched.length
            ? `<div class="d-flex flex-wrap gap-2">${user.watched.map((id, index) => `
                <span class="badge badge-soft rounded-pill d-inline-flex align-items-center gap-1 px-2 py-1">
                  ${escapeHtml(watched[index])}
                  <button class="btn-close btn-close-white admin-delete-watched p-0" style="font-size:.55rem" data-sub="${escapeHtml(user.sub)}" data-mid="${escapeHtml(id)}" aria-label="Remove watched ${escapeHtml(watched[index])}"></button>
                </span>`).join('')}</div>`
            : '<div class="muted small">No watched titles.</div>'}
        </div>
      </div>
    </div>`;
}

function renderRequests(requests) {
  if (!requests.length) return '<tr><td colspan="3" class="muted">No requests yet.</td></tr>';
  return requests.map((item) => {
    const payload = item.request;
    const label = payload && typeof payload === 'object'
      ? (payload.request || payload.message || payload.msg || JSON.stringify(payload))
      : String(payload ?? '');
    return `<tr>
      <td class="small muted text-nowrap">${escapeHtml(formatDate(item.ts))}</td>
      <td class="small"><span class="badge badge-soft rounded-pill">sub ${escapeHtml(item.sub)}</span></td>
      <td class="small">${escapeHtml(label)}</td>
    </tr>`;
  }).join('');
}

function renderDashboard() {
  const stats = overview?.stats || {};
  const users = overview?.users || [];
  const catalog = overview?.catalog || [];
  const mediaById = Object.fromEntries(catalog.map((m) => [m.id, m]));
  const statCards = [
    ['Titles', stats.media], ['Movies', stats.movies], ['Shows', stats.shows],
    ['Users', stats.users], ['Watched entries', stats.watched_entries],
    ['Continue entries', stats.progress_entries], ['Requests', stats.requests],
  ].map(([label, value]) => `
    <div class="col-6 col-md-4 col-xl">
      <div class="admin-card stat-card p-3 h-100">
        <div class="stat-value">${escapeHtml(value ?? 0)}</div>
        <div class="stat-label">${escapeHtml(label)}</div>
      </div>
    </div>`).join('');

  root.innerHTML = `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <div>
        <h1 class="h3 mb-1" style="color: var(--glow); font-weight: 800;">Admin panel</h1>
        <div class="muted small">Signed in as @${escapeHtml(me?.username || '')}</div>
      </div>
      <button id="admin-refresh-btn" class="btn btn-outline-secondary btn-sm">Refresh</button>
    </div>
    <div class="row g-2 mb-4">${statCards}</div>
    <section class="mb-4">
      <h2 class="h5 mb-3">Users <span class="muted small fw-normal">(${users.length})</span></h2>
      ${users.length ? users.map((user) => renderUser(user, mediaById)).join('') : '<div class="admin-card p-4 muted">No user activity recorded yet.</div>'}
    </section>
    <section class="mb-4">
      <h2 class="h5 mb-3">Recent requests</h2>
      <div class="admin-card p-2">
        <div class="table-responsive">
          <table class="table admin-table mb-0 align-middle">
            <thead><tr><th>When</th><th>User</th><th>Request</th></tr></thead>
            <tbody>${renderRequests(overview?.requests || [])}</tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  document.getElementById('admin-refresh-btn').onclick = loadOverview;
  root.querySelectorAll('.admin-delete-progress').forEach((button) => {
    button.onclick = () => runAction(`/api/admin/progress/${encodeURIComponent(button.dataset.sub)}/${encodeURIComponent(button.dataset.mid)}`);
  });
  root.querySelectorAll('.admin-delete-watched').forEach((button) => {
    button.onclick = () => runAction(`/api/admin/watched/${encodeURIComponent(button.dataset.sub)}/${encodeURIComponent(button.dataset.mid)}`);
  });
  root.querySelectorAll('.admin-clear-progress').forEach((button) => {
    button.onclick = () => { if (confirm('Clear all continue watching entries for this user?')) runAction(`/api/admin/progress/${encodeURIComponent(button.dataset.sub)}`); };
  });
  root.querySelectorAll('.admin-clear-watched').forEach((button) => {
    button.onclick = () => { if (confirm('Clear all watched titles for this user?')) runAction(`/api/admin/watched/${encodeURIComponent(button.dataset.sub)}`); };
  });
}

async function runAction(path) {
  try {
    await adminApi(path, { method: 'DELETE' });
    await loadOverview();
  } catch (err) {
    alert('Action failed: ' + err.message);
  }
}

async function loadOverview() {
  root.innerHTML = '<div class="text-center text-muted py-5">Loading admin data…</div>';
  try {
    overview = await adminApi('/api/admin/overview');
    renderDashboard();
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      renderLogin();
      return;
    }
    root.innerHTML = `<div class="admin-card p-4 text-danger">Failed to load admin data: ${escapeHtml(err.message)}</div>`;
  }
}

async function init() {
  await loadConfig();
  try { await initGR2(); } catch { /* not configured yet */ }
  const token = await getValidAccessToken();
  if (!token) {
    renderLogin();
    return;
  }
  try {
    me = await adminApi('/api/admin/me');
  } catch (err) {
    if (err.status === 403) {
      renderDenied(getCurrentUser()?.preferred_username || err.username || '');
      return;
    }
    renderLogin(err.status === 401 ? 'Your session expired. Sign in again.' : err.message);
    return;
  }
  renderAuthStatus();
  await loadOverview();
}

init().catch((err) => { console.error('Supernova admin failed to start:', err); });
