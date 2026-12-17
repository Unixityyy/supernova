/* Shared local preferences for tab appearance and the browser's close prompt. */
(function () {
  'use strict';

  const STORAGE_KEY = 'supernova:settings';
  const DEFAULTS = Object.freeze({ confirmClose: false, tabCloak: false, cloakPreset: 'classroom' });
  const makeIcon = (color, letter) => 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="13" fill="${color}"/><text x="32" y="44" text-anchor="middle" font-family="Arial,sans-serif" font-size="39" font-weight="700" fill="white">${letter}</text></svg>`
  );
  const PRESETS = Object.freeze({
    classroom: { name: 'Google Classroom', domain: 'classroom.google.com', title: 'Google Classroom', color: '#0f9d58', letter: 'C' },
    classlink: { name: 'ClassLink', domain: 'launchpad.classlink.com', title: 'ClassLink', color: '#0b63ce', letter: 'C' },
    drive: { name: 'Google Drive', domain: 'drive.google.com', title: 'My Drive - Google Drive', color: '#188038', letter: 'D' },
    docs: { name: 'Google Docs', domain: 'docs.google.com', title: 'Untitled document - Google Docs', color: '#4285f4', letter: 'D' },
    slides: { name: 'Google Slides', domain: 'docs.google.com', title: 'Untitled presentation - Google Slides', color: '#f4b400', letter: 'S' },
    canvas: { name: 'Canvas', domain: 'canvas.instructure.com', title: 'Dashboard', color: '#e6252f', letter: 'C' },
    schoology: { name: 'Schoology', domain: 'app.schoology.com', title: 'Schoology', color: '#0a67c7', letter: 'S' },
    khan: { name: 'Khan Academy', domain: 'www.khanacademy.org', title: 'Khan Academy', color: '#14bf96', letter: 'K' },
    powerschool: { name: 'PowerSchool', domain: 'powerschool.com', title: 'PowerSchool', color: '#1e3a8a', letter: 'P' },
  });
  Object.values(PRESETS).forEach((preset) => { preset.favicon = makeIcon(preset.color, preset.letter); });

  function normalize(value) {
    const out = { ...DEFAULTS };
    if (!value || typeof value !== 'object') return out;
    out.confirmClose = value.confirmClose === true;
    out.tabCloak = value.tabCloak === true;
    if (typeof value.cloakPreset === 'string' && Object.hasOwn(PRESETS, value.cloakPreset)) out.cloakPreset = value.cloakPreset;
    return out;
  }
  function read() {
    try { return normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')); }
    catch (_) { return { ...DEFAULTS }; }
  }

  const originalTitle = document.title;
  const originalIcons = [...document.querySelectorAll('link[rel~="icon"]')].map((link) => link.getAttribute('href'));
  let state = read();

  function apply(next) {
    state = normalize(next);
    if (state.tabCloak) {
      const preset = PRESETS[state.cloakPreset];
      document.title = preset.title;
      const links = [...document.querySelectorAll('link[rel~="icon"]:not(#sn-cloak-icon)')];
      links.forEach((link) => link.setAttribute('href', preset.favicon));
      let icon = document.getElementById('sn-cloak-icon');
      if (!icon) {
        icon = document.createElement('link'); icon.id = 'sn-cloak-icon'; icon.rel = 'icon';
        document.head.appendChild(icon);
      }
      icon.href = preset.favicon;
    } else {
      document.title = originalTitle;
      [...document.querySelectorAll('link[rel~="icon"]:not(#sn-cloak-icon)')].forEach((link, i) => {
        if (originalIcons[i] != null) link.setAttribute('href', originalIcons[i]);
      });
      document.getElementById('sn-cloak-icon')?.remove();
    }
  }
  function update(changes) {
    const next = normalize({ ...state, ...changes });
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch (_) { /* Keep this tab usable if storage is blocked. */ }
    apply(next);
    window.dispatchEvent(new CustomEvent('supernova:settingschange', { detail: { ...state } }));
    return { ...state };
  }
  function reset() { return update({ ...DEFAULTS }); }
  function subscribe(callback) {
    const handler = (event) => callback(event.detail || { ...state });
    window.addEventListener('supernova:settingschange', handler);
    return () => window.removeEventListener('supernova:settingschange', handler);
  }

  window.addEventListener('beforeunload', (event) => {
    if (!state.confirmClose) return;
    event.preventDefault();
    event.returnValue = '';
  });
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      apply(read());
      window.dispatchEvent(new CustomEvent('supernova:settingschange', { detail: { ...state } }));
    }
  });
  apply(state);
  window.SupernovaSettings = { STORAGE_KEY, DEFAULTS, PRESETS, get: () => ({ ...state }), update, reset, subscribe };
})();
