/* Shared local preferences for tab appearance and the browser's close prompt. */
(function () {
  'use strict';

  const STORAGE_KEY = 'supernova:settings';
  const DEFAULTS = Object.freeze({ confirmClose: false, tabCloak: false, cloakPreset: 'classroom' });
  const PRESETS = Object.freeze({
    classroom: { name: 'Google Classroom', domain: 'classroom.google.com', title: 'Google Classroom', favicon: 'https://www.gstatic.com/classroom/ic_product_classroom_32.png' },
    classlink: { name: 'ClassLink', domain: 'launchpad.classlink.com', title: 'ClassLink', favicon: '/settings/icons/classlink.png' },
    drive: { name: 'Google Drive', domain: 'drive.google.com', title: 'My Drive - Google Drive', favicon: 'https://drive.google.com/favicon.ico' },
    docs: { name: 'Google Docs', domain: 'docs.google.com', title: 'Untitled document - Google Docs', favicon: 'https://ssl.gstatic.com/images/branding/productlogos/docs_2026/v2/ico/docs_2026_32dp.ico' },
    slides: { name: 'Google Slides', domain: 'slides.google.com', title: 'Untitled presentation - Google Slides', favicon: 'https://ssl.gstatic.com/images/branding/productlogos/slides_2026/v2/ico/slides_2026_32dp.ico' },
    canvas: { name: 'Canvas', domain: 'canvas.instructure.com', title: 'Dashboard', favicon: '/settings/icons/canvas.png' },
    schoology: { name: 'Schoology', domain: 'app.schoology.com', title: 'Schoology', favicon: '/settings/icons/schoology.ico' },
    khan: { name: 'Khan Academy', domain: 'www.khanacademy.org', title: 'Khan Academy', favicon: '/settings/icons/khan.png' },
    powerschool: { name: 'PowerSchool', domain: 'powerschool.com', title: 'PowerSchool', favicon: '/settings/icons/powerschool.png' },
  });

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
