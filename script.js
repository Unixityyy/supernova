import {
  login, handleCallback, getValidAccessToken, getCurrentUser, logout,
  initGR2, getGR2Base, setGR2Base, clearGR2Base, buildPresence, sendPresence,
  getCachedAccessToken, getPresenceEndpoint,
} from './auth.js';

const K = (name) => `supernova:${name}`;

let hideWatched = localStorage.getItem(K('watched')) === 'true';
let currentType = 'all';
let currentSort = 'title';
let searchQuery = '';
let currentPresence = null;
let playbackRequestId = 0;
let presenceTokenRefreshTimer = null;
let backendUrl = '';

// Continue Watching / resume state
const PROGRESS_KEY = K('progress');
const RESUME_MIN_SECONDS = 15;   // ignore trivial positions
const RESUME_NEAR_END = 0.97;    // treat as finished this close to the end
const progressKeyFor = (sub) => (sub ? `${PROGRESS_KEY}:${sub}` : PROGRESS_KEY);
let progressKey = progressKeyFor(getCurrentUser()?.sub);
let progressStore = readProgress(progressKey);
let currentPlayback = null;
let lastProgressSave = 0;
// CATALOG:START
let mediaCache = [
 {
  "id": "c1c4887472",
  "type": "movie",
  "title": "Backrooms",
  "year": 2026,
  "rating": 7.0,
  "cover": "https://image.tmdb.org/t/p/w300/rhGx6E3qRNMgj3i5su2oukNHwIQ.jpg",
  "tmdb_id": 1083381
 },
 {
  "id": "57c1d9b81a",
  "type": "movie",
  "title": "Jurassic Park",
  "year": 1993,
  "rating": 8.0,
  "cover": "https://image.tmdb.org/t/p/w300/oU7Oq2kFAAlGqbU4VoAE36g4hoI.jpg",
  "tmdb_id": 329
 },
 {
  "id": "a183b59100",
  "type": "movie",
  "title": "Puss in Boots: The Last Wish",
  "year": 2022,
  "rating": 8.2,
  "cover": "https://image.tmdb.org/t/p/w300/kuf6dutpsT0vSVehic3EZIqkOBt.jpg",
  "tmdb_id": 315162
 },
 {
  "id": "ff0ba1459d",
  "type": "movie",
  "title": "Talk to Me",
  "year": 2023,
  "rating": 7.1,
  "cover": "https://image.tmdb.org/t/p/w300/kdPMUMJzyYAc4roD52qavX0nLIC.jpg",
  "tmdb_id": 1008042
 },
 {
  "id": "c2a83a3b2a",
  "type": "show",
  "title": "Daredevil: Born Again",
  "year": 2025,
  "rating": 8.1,
  "cover": "https://image.tmdb.org/t/p/w300/xDUoAsU8lQHOOoRkFiBuarmACDN.jpg",
  "tmdb_id": 202555,
  "seasons": 1,
  "episodes": {
   "1": [
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9
   ]
  }
 },
 {
  "id": "28f1bb7931",
  "type": "show",
  "title": "Death Note",
  "year": 2006,
  "rating": 8.6,
  "cover": "https://image.tmdb.org/t/p/w300/tCZFfYTIwrR7n94J6G14Y4hAFU6.jpg",
  "tmdb_id": 13916,
  "seasons": 1,
  "episodes": {
   "1": [
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    11,
    12,
    13,
    14,
    15,
    16,
    17,
    18,
    19,
    20,
    21,
    22,
    23,
    24,
    25,
    26,
    27,
    28,
    29,
    30,
    31,
    32,
    33,
    34,
    35,
    36,
    37
   ]
  }
 },
 {
  "id": "aac437930a",
  "type": "show",
  "title": "The Mentalist",
  "year": 2008,
  "rating": 8.4,
  "cover": "https://image.tmdb.org/t/p/w300/k0kMdO52LpC5JWgd0uWEH7gqcCe.jpg",
  "tmdb_id": 5920,
  "seasons": 2,
  "episodes": {
   "2": [
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    11,
    12,
    13,
    14,
    15,
    16,
    17,
    18,
    19,
    20,
    21,
    22,
    23
   ],
   "1": [
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    11,
    12,
    13,
    14,
    15,
    16,
    17,
    18,
    19,
    20,
    21,
    22,
    23
   ]
  }
 }
];
// CATALOG:END
const DEFAULT_API = 'https://supernova.unixityyy.dev';
let API = DEFAULT_API;

async function loadConfig() {
  try {
    const res = await fetch('config.json', { cache: 'no-store' });
    if (!res.ok) return;
    const cfg = await res.json();
    const url = typeof cfg.backendUrl === 'string' ? cfg.backendUrl.trim() : '';
    if (url) API = url.replace(/\/+$/, '');
  } catch { /* keep the built-in default */ }
}

async function api(path, body) {
  const token = await getValidAccessToken();
  if (!token) { doLogin(); throw new Error('Sign in first'); }
  const res = await fetch(API + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Server responded ${res.status}`);
  return res.json();
}

const TAGLINES = [
  () => `${mediaCache.length} titles`,
  "w cinema",
  "made with html, css, javascript, and <b><i>love</i></b>",
  "unixityyy was here",
  "so was pwr",
  "no ads, no algorithm, just whatever got downloaded",
  "spoiler alert: the movie ends",
  "it's not buffering, it's building suspense",
  "the credits are the best part",
  "resume where you fell asleep",
  "if it breaks, blame dns",
  "critically unacclaimed",
  "1 seat, unlimited popcorn",
  "no guardian, only vibes",
  "yes teach this is educational",
  "do not tell the MPAA",
  "powered by a pi 4 and sheer will",
  "cheese",
  "skibidi dop dop dop yes yes",
  "i use arch btw",
  "coming soon: something you already own",
  "the intermission is a snack break",
  "dont fail art school. we know how that went last time."
];

function pickTagline() {
  const t = TAGLINES[Math.floor(Math.random() * TAGLINES.length)];
  return typeof t === 'function' ? t() : t;
}

const grid = document.getElementById('media-grid');
const sortFilter = document.getElementById('sortFilter');
const watchedToggle = document.getElementById('watchedToggle');
const taglineEl = document.getElementById('tagline');
const statsEl = document.getElementById('stats');
const authStatus = document.getElementById('auth-status');
const continueSection = document.getElementById('continue-section');
const continueGrid = document.getElementById('continue-grid');
const searchInput = document.getElementById('searchInput');
const searchClear = document.getElementById('searchClear');
const searchKbd = document.getElementById('searchKbd');
const emptyState = document.getElementById('empty-state');
const emptyCopy = document.getElementById('empty-copy');
const typeButtons = [...document.querySelectorAll('.seg')];

let addMediaModal, playbackModal, playbackVideo, playbackTitle, playbackAuthRequired, playbackLoginBtn, playbackStatus;

function dialogController(el) {
  return {
    show() { if (!el.open) el.showModal(); },
    hide() { if (el.open) el.close(); },
  };
}

async function init() {
  taglineEl.innerHTML = pickTagline();

  document.querySelectorAll('.sn-dialog').forEach((dlg) => {
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.querySelectorAll('[data-close]').forEach((btn) => { btn.onclick = () => dlg.close(); });
  });

  watchedToggle.checked = hideWatched;
  watchedToggle.onchange = () => {
    hideWatched = watchedToggle.checked;
    localStorage.setItem(K('watched'), hideWatched);
    render();
  };

  typeButtons.forEach((btn) => {
    const active = btn.dataset.type === currentType;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
    btn.onclick = () => {
      currentType = btn.dataset.type;
      typeButtons.forEach((b) => {
        const on = b === btn;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      render();
    };
  });

  sortFilter.onchange = () => { currentSort = sortFilter.value; render(); };

  searchInput.addEventListener('input', applySearch);
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { searchInput.value = ''; applySearch(); searchInput.blur(); }
  });
  searchClear.onclick = () => { searchInput.value = ''; applySearch(); searchInput.focus(); };
  document.getElementById('empty-reset').onclick = resetFilters;

  document.addEventListener('keydown', (e) => {
    const el = e.target;
    const typing = el instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
    if (e.key === '/' && !typing) { e.preventDefault(); searchInput.focus(); }
  });

  await loadConfig();

  initAuth();
  loadMedia();

  const addModalEl = document.getElementById('addMediaModal');
  const playModalEl = document.getElementById('playbackModal');
  if (addModalEl) addMediaModal = dialogController(addModalEl);
  if (playModalEl) {
    playbackModal = dialogController(playModalEl);
    playbackVideo = document.getElementById('playbackVideo');
    playbackTitle = document.getElementById('playbackTitle');
    playbackAuthRequired = document.getElementById('playbackAuthRequired');
    playbackLoginBtn = document.getElementById('playbackLoginBtn');
    playbackStatus = document.getElementById('playbackStatus');

    const showBuffering = () => setPlaybackStatus('Buffering…');
    playbackVideo.addEventListener('loadstart', showBuffering);
    playbackVideo.addEventListener('waiting', showBuffering);
    playbackVideo.addEventListener('stalled', showBuffering);
    playbackVideo.addEventListener('canplay', () => setPlaybackStatus(''));
    playbackVideo.addEventListener('playing', () => setPlaybackStatus(''));
    playbackVideo.addEventListener('error', () => {
      if (playbackVideo.currentSrc) setPlaybackStatus('Unable to load video');
    });
    playbackVideo.addEventListener('ended', handlePlaybackEnded);
    playbackVideo.addEventListener('pause', () => savePlaybackProgress());
    playbackVideo.addEventListener('timeupdate', () => {
      if (Date.now() - lastProgressSave < 5000) return;
      savePlaybackProgress();
    });

    playModalEl.addEventListener('close', () => {
      savePlaybackProgress();
      currentPlayback = null;
      playbackRequestId += 1;
      finishPresence();
      playbackVideo.pause();
      playbackVideo.removeAttribute('src');
      playbackVideo.replaceChildren();
      playbackVideo.load();
      setPlaybackStatus('');
      playbackAuthRequired.style.display = 'none';
      render();
    });

    window.addEventListener('pagehide', () => {
      savePlaybackProgress({ keepalive: true });
      playbackRequestId += 1;
      finishPresence({ keepalive: true });
    });
  }

  const addForm = document.getElementById('addMediaForm');
  const addType = document.getElementById('addType');
  const addSeasonsGroup = document.getElementById('addSeasonsGroup');

  addType.onchange = () => {
    addSeasonsGroup.style.display = addType.value === 'show' ? 'block' : 'none';
  };

  addForm.onsubmit = async (e) => {
    e.preventDefault();
    const title = document.getElementById('addTitle').value.trim();
    const type = addType.value;
    const year = parseInt(document.getElementById('addYear').value) || 0;
    const seasons = parseInt(document.getElementById('addSeasons').value) || 1;

    if (!title) return alert('Title required');

    try {
      await api('/api/request', { title, type, year, seasons });
      addMediaModal.hide();
      addForm.reset();
      addSeasonsGroup.style.display = 'none';
      alert(`Request sent for "${title}"`);
    } catch (err) {
      alert('Failed to send request: ' + err.message);
    }
  };

  document.getElementById('addMediaBtn').onclick = (e) => {
    e.preventDefault();
    addMediaModal.show();
  };
}

async function loadMedia() {
  render();
  if (!(await getValidAccessToken())) return;
  try {
    const seen = new Set(await api('/api/watched'));
    mediaCache.forEach(m => { m.watched = seen.has(m.id); });
    render();
  } catch (err) { console.error(err); }
  try { await syncProgressWithCloud(); } catch (err) { console.error(err); }
}

async function initAuth() {
  const urlParams = new URLSearchParams(location.search);
  if (urlParams.has('code') || urlParams.has('error')) {
    try {
      const result = await handleCallback();
      const returnTo = sessionStorage.getItem('supernova:oauth_return');
      sessionStorage.removeItem('supernova:oauth_return');
      if (result) location.href = returnTo || location.pathname;
      return;
    } catch (e) {
      console.error('Auth callback failed:', e);
      authStatus.innerHTML = `<span class="text-danger small">${escapeHtml(e.message)}</span>`;
    }
  }

  try { await initGR2(); } catch { /* not configured yet — Login will ask */ }
  updateAuthUI();
}

async function updateAuthUI() {
  const user = getCurrentUser();
  const token = await getValidAccessToken();
  const base = getGR2Base();

  if (user && token) {
    const name = user.name || user.preferred_username || user.sub || 'Account';
    const initial = String(name).trim().charAt(0).toUpperCase() || '•';
    authStatus.innerHTML = `
      <div class="user-chip" title="Signed in as ${escapeHtml(name)}">
        <span class="avatar" aria-hidden="true">${escapeHtml(initial)}</span>
        <span class="user-name">${escapeHtml(name)}</span>
      </div>
      <button class="btn btn-icon" type="button" onclick="changeGR2()" title="GR2 server" aria-label="GR2 server settings">⚙</button>
      <button class="btn btn-ghost btn-sm" type="button" onclick="doLogout()">Sign out</button>
    `;
  } else {
    authStatus.innerHTML = `
      <button class="btn btn-icon" type="button" onclick="changeGR2()" title="GR2 server" aria-label="GR2 server settings">⚙</button>
      <button class="btn btn-primary btn-sm" type="button" onclick="doLogin()">${base ? 'Sign in' : 'Connect GR2'}</button>
    `;
  }
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

window.doLogin = async () => {
  try {
    if (!getGR2Base()) {
      const url = prompt('GR2 address (e.g. https://neegy.book-co.com)');
      if (!url) return;
      setGR2Base(url.trim());
    }
    await initGR2(true);
    await login();
  } catch (e) {
    authStatus.innerHTML = `<span class="text-danger small">${escapeHtml(e.message)}</span>`;
  }
};

window.changeGR2 = async () => {
  const url = prompt('GR2 address (blank to clear)', getGR2Base() || '');
  if (url === null) return;
  if (url.trim()) setGR2Base(url.trim());
  else clearGR2Base();
  await logout();
  try { await initGR2(true); } catch {}
  updateAuthUI();
};

window.doLogout = async () => {
  await finishPresence();
  await logout();
  updateAuthUI();
};

function keepPresenceTokenFresh() {
  if (presenceTokenRefreshTimer !== null) return;
  presenceTokenRefreshTimer = window.setInterval(() => {
    void getValidAccessToken();
  }, 15000);
}

function stopPresenceTokenRefresh() {
  if (presenceTokenRefreshTimer === null) return;
  clearInterval(presenceTokenRefreshTimer);
  presenceTokenRefreshTimer = null;
}

function finishPresence({ keepalive = false, progress } = {}) {
  if (!currentPresence) {
    stopPresenceTokenRefresh();
    return;
  }

  const duration = Number(playbackVideo?.duration);
  const currentTime = Number(playbackVideo?.currentTime);
  const currentProgress = Number.isFinite(duration) && duration > 0 && Number.isFinite(currentTime)
    ? Math.max(0, Math.min(100, Math.floor((currentTime / duration) * 100)))
    : Number(currentPresence.progress || 0);
  const payload = {
    ...currentPresence,
    status: 'finished',
    progress: Number.isFinite(progress) ? progress : currentProgress,
    watched_at: new Date().toISOString(),
  };
  const token = keepalive ? getCachedAccessToken() : null;
  currentPresence = null;
  stopPresenceTokenRefresh();
  if (keepalive && !token) return;
  return sendPresence(payload, { keepalive, token });
}

function setPlaybackStatus(message) {
  if (!playbackStatus) return;
  playbackStatus.textContent = message;
  playbackStatus.style.display = message ? 'block' : 'none';
}

/* ---------- Continue Watching ---------- */

function readProgress(key = progressKey) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

function writeProgress() {
  try { localStorage.setItem(progressKey, JSON.stringify(progressStore)); }
  catch { /* storage full or blocked */ }
}

const progressSyncQueue = new Set();
let progressSyncRunning = false;

async function progressRequest(method, path, body, { keepalive = false, token = null } = {}) {
  const t = token || await getValidAccessToken();
  if (!t) return null;
  const res = await fetch(API + path, {
    method,
    keepalive,
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Server responded ${res.status}`);
  return res.json().catch(() => ({}));
}

function pushProgressEntry(id, entry, options = {}) {
  if (entry) return progressRequest('POST', '/api/progress', { id, ...entry }, options);
  return progressRequest('DELETE', `/api/progress/${encodeURIComponent(id)}`, undefined, options);
}

function queueProgressSync(id) {
  progressSyncQueue.add(id);
  if (progressSyncRunning) return;
  progressSyncRunning = true;
  void (async () => {
    try {
      while (progressSyncQueue.size) {
        const nextId = progressSyncQueue.values().next().value;
        progressSyncQueue.delete(nextId);
        try { await pushProgressEntry(nextId, progressStore[nextId]); }
        catch { /* offline — local copy remains */ }
      }
    } finally { progressSyncRunning = false; }
  })();
}

function cloudSyncProgress(id, { keepalive = false } = {}) {
  if (keepalive) {
    const token = getCachedAccessToken();
    if (!token) return;
    void pushProgressEntry(id, progressStore[id], { keepalive: true, token }).catch(() => {});
    return;
  }
  queueProgressSync(id);
}

function deleteProgress(id, options = {}) {
  if (!(id in progressStore)) return;
  delete progressStore[id];
  writeProgress();
  cloudSyncProgress(id, options);
}

function ensureUserProgressStore(user) {
  const sub = user?.sub;
  if (!sub) return;
  const key = progressKeyFor(sub);
  let changed = false;
  if (key !== progressKey) {
    progressKey = key;
    progressStore = readProgress(key);
    changed = true;
  }
  if (!localStorage.getItem(key)) {
    const legacy = readProgress(PROGRESS_KEY);
    if (Object.keys(legacy).length) {
      progressStore = { ...legacy, ...progressStore };
      writeProgress();
      try { localStorage.removeItem(PROGRESS_KEY); } catch {}
      changed = true;
    }
  }
  if (changed) render();
}

async function syncProgressWithCloud() {
  ensureUserProgressStore(getCurrentUser());
  let cloud;
  try { cloud = await progressRequest('GET', '/api/progress'); }
  catch (err) { console.error('Progress sync fetch failed:', err); return; }
  if (!cloud || typeof cloud !== 'object' || Array.isArray(cloud)) return;

  const merged = { ...progressStore };
  const toPush = new Set();
  for (const [id, entry] of Object.entries(cloud)) {
    if (!entry || typeof entry !== 'object') continue;
    const local = progressStore[id];
    const cloudAt = Number(entry.updatedAt) || 0;
    const localAt = Number(local?.updatedAt) || 0;
    if (!local || cloudAt > localAt) merged[id] = entry;
    else if (localAt > cloudAt) toPush.add(id);
  }
  for (const [id, entry] of Object.entries(progressStore)) {
    if (!(id in cloud) && Number(entry?.updatedAt) > 0) toPush.add(id);
  }
  progressStore = merged;
  writeProgress();
  render();
  for (const id of toPush) {
    try { await pushProgressEntry(id, progressStore[id]); }
    catch (err) { console.error('Progress sync push failed:', err); break; }
  }
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const pad = (n) => String(n).padStart(2, '0');
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function resumePointFor(m, season, episode) {
  const entry = progressStore[m.id];
  if (!entry) return 0;
  if (m.type === 'show' && (Number(entry.season) !== Number(season) || Number(entry.episode) !== Number(episode))) return 0;
  const time = Number(entry.time) || 0;
  return time >= RESUME_MIN_SECONDS ? time : 0;
}

function savePlaybackProgress({ keepalive = false } = {}) {
  lastProgressSave = Date.now();
  if (!currentPlayback) return;
  const { id, type, season, episode } = currentPlayback;
  const time = Number(playbackVideo?.currentTime);
  const duration = Number(playbackVideo?.duration);
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0) return;
  if (time >= duration * RESUME_NEAR_END) { deleteProgress(id, { keepalive }); return; }
  if (time < RESUME_MIN_SECONDS) return;
  progressStore[id] = {
    time: Math.floor(time),
    duration: Math.floor(duration),
    updatedAt: Date.now(),
    ...(type === 'show' ? { season: Number(season), episode: Number(episode) } : {}),
  };
  writeProgress();
  cloudSyncProgress(id, { keepalive });
}

function nextEpisodeOf(m, season, episode) {
  const seasons = Object.keys(m.episodes || {}).sort((a, b) => a - b);
  const current = String(season);
  const list = (m.episodes?.[current] || []).map(Number).sort((a, b) => a - b);
  const index = list.indexOf(Number(episode));
  if (index >= 0 && index < list.length - 1) return { season: Number(current), episode: list[index + 1] };
  const nextSeason = seasons[seasons.indexOf(current) + 1];
  if (!nextSeason) return null;
  const nextList = (m.episodes[nextSeason] || []).map(Number).sort((a, b) => a - b);
  return nextList.length ? { season: Number(nextSeason), episode: nextList[0] } : null;
}

function handlePlaybackEnded() {
  finishPresence({ progress: 100 });
  const context = currentPlayback;
  if (!context) return;
  currentPlayback = null;
  const m = mediaCache.find(x => x.id === context.id);
  const next = m && m.type === 'show' ? nextEpisodeOf(m, context.season, context.episode) : null;
  if (next) {
    progressStore[m.id] = { time: 0, duration: 0, season: next.season, episode: next.episode, updatedAt: Date.now() };
    writeProgress();
    cloudSyncProgress(m.id);
  } else {
    deleteProgress(context.id);
  }
  render();
}

function continueLabel(m, entry) {
  const time = Number(entry.time) || 0;
  const duration = Number(entry.duration) || 0;
  if (m.type === 'show' && entry.season) {
    const where = `S${entry.season} · E${entry.episode}`;
    if (time <= 0) return `${where} · Next up`;
    return duration ? `${where} · ${formatTime(time)} / ${formatTime(duration)}` : `${where} · ${formatTime(time)}`;
  }
  if (time <= 0) return 'Ready to play';
  return duration ? `${formatTime(time)} / ${formatTime(duration)}` : formatTime(time);
}

function continueCard(m, entry) {
  const el = document.createElement('article');
  el.className = 'media-card continue-card';
  const time = Number(entry.time) || 0;
  const duration = Number(entry.duration) || 0;
  const percent = duration > 0 ? Math.max(0, Math.min(100, Math.round((time / duration) * 100))) : 0;
  const where = m.type === 'show' && entry.season ? `S${entry.season} · E${entry.episode}` : '';
  el.innerHTML = `
    <div class="poster">
      <img src="${escapeHtml(m.cover || 'placeholder-cover.svg')}" alt="${escapeHtml(m.title)} poster"
           loading="lazy" decoding="async"
           onerror="this.onerror=null;this.src='placeholder-cover.svg'">
      ${where ? `<span class="episode-chip">${where}</span>` : ''}
      <button class="continue-remove" type="button" onclick="dismissProgress('${m.id}')"
              title="Remove from Continue Watching"
              aria-label="Remove ${escapeHtml(m.title)} from Continue Watching">✕</button>
      <div class="poster-progress" role="progressbar" aria-label="Playback progress"
           aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100">
        <span style="width:${percent}%"></span>
      </div>
    </div>
    <h3 class="media-title">${escapeHtml(m.title)}</h3>
    <div class="media-meta">${escapeHtml(continueLabel(m, entry))}</div>
    <div class="media-actions">
      <button class="btn btn-primary btn-sm" type="button" onclick="playMedia('${m.id}')">Resume</button>
    </div>`;
  return el;
}

function renderContinue() {
  if (!continueSection || !continueGrid) return;
  const entries = Object.entries(progressStore)
    .map(([id, entry]) => ({ m: mediaCache.find(x => x.id === id), entry }))
    .filter(({ m, entry }) => m && entry && Number(entry.updatedAt) > 0)
    .sort((a, b) => Number(b.entry.updatedAt) - Number(a.entry.updatedAt));
  continueGrid.replaceChildren(...entries.map(({ m, entry }) => continueCard(m, entry)));
  continueSection.hidden = entries.length === 0;
}

window.dismissProgress = (id) => {
  deleteProgress(id);
  render();
};

function normalize(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function applySearch() {
  searchQuery = searchInput.value.trim();
  searchClear.hidden = !searchQuery;
  searchKbd.hidden = !!searchQuery;
  render();
}

function resetFilters() {
  searchQuery = '';
  searchInput.value = '';
  searchClear.hidden = true;
  searchKbd.hidden = false;
  currentType = 'all';
  hideWatched = false;
  watchedToggle.checked = false;
  localStorage.setItem(K('watched'), false);
  typeButtons.forEach((b) => {
    const on = b.dataset.type === 'all';
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  render();
}

function getFiltered() {
  const q = normalize(searchQuery);
  let m = [...mediaCache];
  if (currentType !== 'all') m = m.filter(x => x.type === currentType);
  if (hideWatched) m = m.filter(x => !x.watched);
  if (q) m = m.filter(x => normalize(x.title).includes(q));
  m.sort((a, b) => {
    if (currentSort === 'year') return (b.year || 0) - (a.year || 0);
    if (currentSort === 'rating') return (b.rating || 0) - (a.rating || 0);
    return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
  });
  return m;
}

function card(m) {
  const el = document.createElement('article');
  el.className = 'media-card';
  const resume = progressStore[m.id];
  const action = m.watched ? 'Rewatch' : resume ? 'Resume' : 'Watch';
  const rating = Number(m.rating);
  const seasons = Number(m.seasons) || 1;
  const kind = m.type === 'movie' ? 'Movie' : `${seasons} season${seasons === 1 ? '' : 's'}`;
  el.innerHTML = `
    <button class="poster" type="button" onclick="playMedia('${m.id}')" aria-label="Play ${escapeHtml(m.title)}">
      <img src="${escapeHtml(m.cover || 'placeholder-cover.svg')}" alt="${escapeHtml(m.title)} poster"
           loading="lazy" decoding="async"
           onerror="this.onerror=null;this.src='placeholder-cover.svg'">
      ${rating > 0 ? `<span class="badge-rating">★ ${rating.toFixed(1)}</span>` : ''}
      ${m.watched ? '<span class="badge-watched" aria-label="Watched">✓</span>' : ''}
      <span class="poster-play" aria-hidden="true"><span>▶</span></span>
    </button>
    <h3 class="media-title">${escapeHtml(m.title)}</h3>
    <div class="media-meta">
      <span class="meta-year">${m.year}${m.end ? '–' + m.end : ''}</span>
      <span class="meta-dot" aria-hidden="true"></span>
      <span>${kind}</span>
    </div>
    <div class="media-actions">
      <button class="btn btn-primary btn-sm" type="button" onclick="playMedia('${m.id}')">${action}</button>
      <button class="btn btn-icon ${m.watched ? 'is-on' : ''}" type="button" onclick="toggleWatched('${m.id}')"
              title="${m.watched ? 'Mark unwatched' : 'Mark watched'}"
              aria-label="${m.watched ? 'Mark unwatched' : 'Mark watched'}"
              aria-pressed="${m.watched ? 'true' : 'false'}">✓</button>
    </div>`;
  return el;
}

function render() {
  const media = getFiltered();
  grid.replaceChildren(...media.map(card));

  const total = mediaCache.length;
  const movies = mediaCache.filter(m => m.type === 'movie').length;
  const shows = mediaCache.filter(m => m.type === 'show').length;
  const watched = mediaCache.filter(m => m.watched).length;

  const bits = [`<strong>${media.length}</strong> of ${total} titles`, `${movies} movies`, `${shows} shows`, `${watched} watched`];
  if (searchQuery) bits.push(`matching “${escapeHtml(searchQuery)}”`);
  if (hideWatched) bits.push('watched hidden');
  statsEl.innerHTML = bits.join(' · ');

  const empty = media.length === 0;
  emptyState.hidden = !empty;
  if (empty) {
    emptyCopy.textContent = searchQuery
      ? `No titles match “${searchQuery}”.`
      : currentType === 'movie' ? 'No movies here yet.'
      : currentType === 'show' ? 'No shows here yet.'
      : 'The library is empty.';
  }

  renderContinue();
}

async function loadVideo(m, season, episode) {
  const requestId = ++playbackRequestId;
  savePlaybackProgress();
  playbackVideo.pause();
  playbackVideo.removeAttribute('src');
  playbackVideo.replaceChildren();
  playbackVideo.load();
  setPlaybackStatus('Buffering…');

  try {
    const r = await api('/api/play', { id: m.id, season, episode });
    if (requestId !== playbackRequestId) return;

    if (r.subs) {
      const t = document.createElement('track');
      Object.assign(t, { kind: 'captions', label: 'CC', srclang: 'en', src: API + r.subs });
      playbackVideo.appendChild(t);
    }

    const resumeAt = resumePointFor(m, season, episode);
    if (resumeAt) {
      const seek = () => {
        playbackVideo.removeEventListener('loadedmetadata', seek);
        if (requestId !== playbackRequestId) return;
        const duration = Number(playbackVideo.duration);
        if (!Number.isFinite(duration) || duration <= 0 || resumeAt >= duration - 5) return;
        playbackVideo.currentTime = resumeAt;
        setPlaybackStatus(`Resuming at ${formatTime(resumeAt)}`);
        window.setTimeout(() => {
          if (playbackStatus?.textContent?.startsWith('Resuming')) setPlaybackStatus('');
        }, 3000);
      };
      playbackVideo.addEventListener('loadedmetadata', seek);
    }

    playbackVideo.src = API + r.video;
    currentPlayback = { id: m.id, type: m.type, season, episode };
    lastProgressSave = Date.now();
    currentPresence = buildPresence({ ...m, season, episode }, 'watching', 0);
    keepPresenceTokenFresh();
    void sendPresence(currentPresence);
    playbackVideo.load();

    const playAttempt = playbackVideo.play();
    if (playAttempt && typeof playAttempt.catch === 'function') {
      playAttempt.catch((err) => {
        if (requestId !== playbackRequestId || err?.name === 'AbortError') return;
        setPlaybackStatus(err?.name === 'NotAllowedError' ? 'Press Play to start' : 'Unable to start playback');
      });
    }
  } catch (err) {
    if (requestId !== playbackRequestId) return;
    setPlaybackStatus('');
    alert('Could not play: ' + err.message);
  }
}

window.playMedia = async (id) => {
  const m = mediaCache.find(x => x.id === id);
  if (!m) return;
  if (!(await getValidAccessToken())) return doLogin();
  playbackTitle.textContent = m.title;
  const picker = document.getElementById('episodePicker');
  const seasonSel = document.getElementById('seasonSelect');
  const epSel = document.getElementById('episodeSelect');
  picker.style.display = m.type === 'show' ? 'flex' : 'none';
  playbackModal.show();
  if (m.type !== 'show') return loadVideo(m);
  const saved = progressStore[m.id];
  const play = () => loadVideo(m, +seasonSel.value, +epSel.value);
  const fillEpisodes = (season, preferred) => {
    const list = (m.episodes[season] || []).map(Number).sort((a, b) => a - b);
    epSel.replaceChildren(...list.map(n => new Option(`Episode ${n}`, n)));
    if (preferred != null && list.includes(Number(preferred))) epSel.value = String(preferred);
  };
  const seasons = Object.keys(m.episodes).sort((a, b) => a - b);
  seasonSel.replaceChildren(...seasons.map(n => new Option(`Season ${n}`, n)));
  if (saved?.season != null && seasons.includes(String(saved.season))) seasonSel.value = String(saved.season);
  fillEpisodes(seasonSel.value, saved?.episode);
  seasonSel.onchange = () => { fillEpisodes(seasonSel.value); play(); };
  epSel.onchange = play;
  play();
};

window.toggleWatched = async (id) => {
  const m = mediaCache.find(x => x.id === id);
  if (!m) return;
  try {
    m.watched = (await api(`/api/media/${id}/watch`, {})).watched;
    render();
  } catch (err) { alert(err.message); }
};

init().catch((err) => { console.error('Supernova failed to start:', err); });
