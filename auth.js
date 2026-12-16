// Supernova Auth Client — GR2 OAuth2/OIDC (public PKCE client)
// GR2 address is configured at runtime. Keys are namespaced for shared localStorage.

const CONFIG_URL = new URL('config.json', import.meta.url).href;
const BASE_KEY = 'supernova:gr2_base';
const PREVIOUS_GR2_BASE = 'https://skibidi.railwaysoundsystem.co.uk';
const TOKEN_KEY = 'supernova:gr2_tokens';
const USER_KEY = 'supernova:gr2_user';

class AuthError extends Error {
  constructor(message, { code, status } = {}) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
  }
}

let gr2 = null;
let refreshing = null;

// ===== Config =====

export async function initGR2(force = false) {
  if (gr2 && !force) return gr2;

  let cfg = {};
  try {
    const res = await fetch(CONFIG_URL, { cache: 'no-store' });
    if (res.ok) cfg = await res.json();
  } catch {}

  const configBase = String(cfg.gr2BaseUrl ?? '').trim().replace(/\/+$/, '');
  const savedBase = localStorage.getItem(BASE_KEY);
  if (savedBase?.replace(/\/+$/, '') === PREVIOUS_GR2_BASE && configBase && configBase !== PREVIOUS_GR2_BASE) {
    localStorage.setItem(BASE_KEY, configBase);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  const configured = String(localStorage.getItem(BASE_KEY) ?? configBase).trim();
  if (!configured) throw new Error('GR2 address not set — click GR2 to add it');

  // "same-origin" is only for a GR2-hosted build; the default is the explicit address
  const base = (configured === 'same-origin' ? location.origin : configured).replace(/\/+$/, '');

  let disc = null;
  try {
    const res = await fetch(`${base}/.well-known/openid-configuration`, { cache: 'no-store' });
    if (res.ok) disc = await res.json();
  } catch {}

  gr2 = {
    base,
    clientId: cfg.clientId || 'supernova',
    redirectUri: pageRedirectUri(),
    issuer: disc?.issuer || base,
    authorizeEndpoint: disc?.authorization_endpoint || `${base}/api/oauth/authorize`,
    tokenEndpoint: disc?.token_endpoint || `${base}/api/oauth/token`,
    userinfoEndpoint: disc?.userinfo_endpoint || `${base}/api/oauth/userinfo`,
    jwksUri: disc?.jwks_uri || `${base}/.well-known/jwks.json`,
    presenceEndpoint: cfg.presenceEndpoint || `${base}/api/v1/presence/watch`,
    scopes: cfg.scopes || 'openid profile',
  };
  return gr2;
}

function pageRedirectUri() {
  let path = location.pathname.replace(/index\.html$/, '');
  // The admin page shares the root OAuth client and callback.
  if (path === '/admin' || path === '/admin/') return `${location.origin}/`;
  if (!path.endsWith('/') && !/\.[^/]+$/.test(path)) path += '/';
  return `${location.origin}${path}`;
}

export function getGR2Base() {
  return gr2?.base || localStorage.getItem(BASE_KEY) || null;
}

export function setGR2Base(url) {
  localStorage.setItem(BASE_KEY, url.replace(/\/+$/, ''));
  gr2 = null;
}

export function clearGR2Base() {
  localStorage.removeItem(BASE_KEY);
  gr2 = null;
}

export function getPresenceEndpoint() {
  const base = getGR2Base();
  return gr2?.presenceEndpoint || (base ? `${base}/api/v1/presence/watch` : null);
}

// ===== Auth =====

export async function login({ returnTo } = {}) {
  const c = await initGR2();

  const state = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const pkce = await generatePKCE();
  sessionStorage.setItem('supernova:oauth_state', state);
  sessionStorage.setItem('supernova:oauth_pkce_verifier', pkce.verifier);
  sessionStorage.setItem('supernova:oauth_base', c.base);
  if (returnTo) sessionStorage.setItem('supernova:oauth_return', returnTo);
  else sessionStorage.removeItem('supernova:oauth_return');

  const params = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: c.redirectUri,
    response_type: 'code',
    scope: c.scopes,
    state,
    code_challenge: pkce.challenge,
    code_challenge_method: 'S256',
  });

  // Full-page redirect; GR2 rejects popups and iframes
  location.href = `${c.authorizeEndpoint}?${params}`;
}

export async function handleCallback() {
  const c = await initGR2();

  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');
  const description = params.get('error_description');
  const savedState = sessionStorage.getItem('supernova:oauth_state');
  const savedBase = sessionStorage.getItem('supernova:oauth_base');

  if (state !== savedState) throw new Error('Sign-in expired. Try again.');
  if (savedBase && savedBase !== c.base) {
    setGR2Base(savedBase);
    return handleCallback();
  }

  if (error === 'access_denied') {
    cleanupOAuthParams();
    return null;
  }
  if (error) throw new Error(description || `OAuth error: ${error}`);
  if (!code) throw new Error('No authorization code');

  const verifier = sessionStorage.getItem('supernova:oauth_pkce_verifier');
  const tokens = await exchangeCode(c, code, verifier);
  const user = await fetchUserinfo(c, tokens.access_token);

  saveTokens(tokens, c.base);
  saveUser(user);
  cleanupOAuthParams();

  return { tokens, user };
}

export async function getValidAccessToken() {
  const tokens = loadTokens();
  if (!tokens || tokens.base !== getGR2Base()) return null;

  if (tokens.expires_at && tokens.expires_at < Date.now() + 30000) {
    try {
      return await forceRefresh();
    } catch {
      // 429/503/network: keep tokens, try again later
      return null;
    }
  }
  return tokens.access_token;
}

export function getCachedAccessToken() {
  const tokens = loadTokens();
  if (!tokens || tokens.base !== getGR2Base()) return null;
  if (tokens.expires_at && tokens.expires_at < Date.now()) return null;
  return tokens.access_token;
}

async function forceRefresh() {
  if (refreshing) return refreshing;
  refreshing = doRefresh().finally(() => { refreshing = null; });
  return refreshing;
}

async function doRefresh() {
  const tokens = loadTokens();
  if (!tokens?.refresh_token) {
    clearTokens();
    return null;
  }

  let c;
  try { c = await initGR2(); } catch { return null; }
  if (tokens.base !== c.base) {
    clearTokens();
    return null;
  }

  try {
    const fresh = await refreshTokens(c, tokens.refresh_token);
    // GR2 rotates refresh tokens; the old one dies 60s after replacement
    saveTokens(fresh, c.base, tokens);
    return fresh.access_token;
  } catch (e) {
    if (e.code === 'invalid_grant' || e.status === 400 || e.status === 401) {
      clearTokens();
      return null;
    }
    throw e;
  }
}

export function getCurrentUser() {
  return loadUser();
}

export async function logout() {
  clearTokens();
  clearUser();
}

// ===== Presence =====

export function buildPresence(media, status = 'watching', progress = 0) {
  return {
    media_type: media.type,
    title: String(media.title).slice(0, 200),
    year: media.year,
    tmdb_id: media.tmdb_id,
    season: media.season,
    episode: media.episode,
    episode_title: media.episode_title,
    progress,
    watched_at: new Date().toISOString(),
    status,
  };
}

export async function sendNowWatching(media, status = 'watching', progress = 0) {
  return sendPresence(buildPresence(media, status, progress));
}

export async function sendPresence(payload, { keepalive = false, token = null } = {}) {
  const t = token || await getValidAccessToken();
  const endpoint = getPresenceEndpoint();
  if (!t) return { ok: false, error: 'Not authenticated', status: 401 };
  if (!endpoint) return { ok: false, error: 'GR2 not configured' };

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      keepalive,
      headers: {
        'Authorization': `Bearer ${t}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (res.status === 401 && !keepalive) {
      let fresh = null;
      try {
        fresh = await forceRefresh();
      } catch (e) {
        // 429/503/network: tokens are kept, so don't claim the user is signed out
        return { ok: false, error: e.message, status: e.status || 0 };
      }
      if (fresh) return sendPresence(payload, { keepalive, token: fresh });
      return { ok: false, error: 'Not authenticated', status: 401 };
    }
    if (res.status === 429) {
      return { ok: false, error: 'Too many requests — wait a minute.', status: 429 };
    }
    if (res.status === 503) {
      return { ok: false, error: 'GR2 is under maintenance. Try again later.', status: 503 };
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, error: data.error_description || `HTTP ${res.status}`, status: res.status };
    }
    return await res.json().catch(() => ({ ok: true }));
  } catch (e) {
    console.error('Presence push failed:', e);
    return { ok: false, error: e.message };
  }
}

// ===== Internals =====

async function generatePKCE() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return { verifier, challenge };
}

function base64url(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

async function readTokenResponse(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AuthError(
      data.error_description || data.error || `Token request failed (${res.status})`,
      { code: data.error, status: res.status }
    );
  }
  return normalizeTokens(data);
}

async function exchangeCode(c, code, verifier) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: c.redirectUri,
    client_id: c.clientId,
    code_verifier: verifier,
  });

  const res = await fetch(c.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  return readTokenResponse(res);
}

async function refreshTokens(c, refreshToken) {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: c.clientId,
  });

  const res = await fetch(c.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  return readTokenResponse(res);
}

function normalizeTokens(raw) {
  return {
    ...raw,
    expires_at: Date.now() + (raw.expires_in ? raw.expires_in * 1000 : 3600 * 1000),
  };
}

async function fetchUserinfo(c, accessToken) {
  const res = await fetch(c.userinfoEndpoint, {
    headers: { 'Authorization': `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`Userinfo failed: ${res.status}`);
  return res.json();
}

function saveTokens(tokens, base, previous) {
  if (!tokens.refresh_token && previous?.refresh_token) {
    tokens.refresh_token = previous.refresh_token;
  }
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ ...tokens, base }));
}
function loadTokens() {
  const t = localStorage.getItem(TOKEN_KEY);
  return t ? JSON.parse(t) : null;
}
function clearTokens() { localStorage.removeItem(TOKEN_KEY); }

function saveUser(user) { localStorage.setItem(USER_KEY, JSON.stringify(user)); }
function loadUser() { const u = localStorage.getItem(USER_KEY); return u ? JSON.parse(u) : null; }
function clearUser() { localStorage.removeItem(USER_KEY); }

function cleanupOAuthParams() {
  history.replaceState({}, '', location.pathname);
  sessionStorage.removeItem('supernova:oauth_state');
  sessionStorage.removeItem('supernova:oauth_pkce_verifier');
  sessionStorage.removeItem('supernova:oauth_base');
}

// ===== ID token (RS256) =====

let jwksCache = null;
let jwksBase = null;

export async function validateIDToken(idToken) {
  if (!idToken) return null;
  const c = await initGR2();

  const [headerB64, payloadB64, sig] = idToken.split('.');
  const header = JSON.parse(atob(headerB64));
  const payload = JSON.parse(atob(payloadB64));

  if (payload.iss !== c.issuer) throw new Error('Invalid issuer');
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(c.clientId)) throw new Error('Invalid audience');
  if (payload.exp * 1000 < Date.now()) throw new Error('Token expired');

  const keys = await getJWKS(c);
  const key = keys.find(k => k.kid === header.kid);
  if (!key) throw new Error('Key not found in JWKS');

  const cryptoKey = await crypto.subtle.importKey(
    'jwk', key, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']
  );
  const data = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, base64urlToBuffer(sig), data);

  if (!valid) throw new Error('Invalid signature');
  return payload;
}

async function getJWKS(c) {
  if (jwksCache && jwksBase === c.base) return jwksCache;
  const res = await fetch(c.jwksUri);
  const { keys } = await res.json();
  jwksCache = keys;
  jwksBase = c.base;
  return keys;
}

function base64urlToBuffer(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = str.length % 4;
  if (pad) str += '='.repeat(4 - pad);
  return Uint8Array.from(atob(str), c => c.charCodeAt(0)).buffer;
}
