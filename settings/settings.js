(function () {
  'use strict';
  const api = window.SupernovaSettings;
  if (!api) return;
  const $ = (id) => document.getElementById(id);
  const cloakToggle = $('cloakToggle');
  const confirmToggle = $('confirmCloseToggle');
  const grid = $('presetGrid');
  const buttons = new Map();
  let timer;

  function flash(message) {
    const status = $('saveStatus');
    status.textContent = message;
    status.classList.add('is-flash');
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      status.textContent = 'Settings saved on this device';
      status.classList.remove('is-flash');
    }, 1800);
  }
  function render(state) {
    const preset = api.PRESETS[state.cloakPreset];
    cloakToggle.checked = state.tabCloak;
    confirmToggle.checked = state.confirmClose;
    for (const [key, button] of buttons) button.setAttribute('aria-pressed', String(key === state.cloakPreset));
    $('previewFavicon').src = preset.favicon;
    $('previewTabTitle').textContent = preset.title;
    $('previewDomain').textContent = preset.domain;
    $('tabPreview').classList.toggle('is-off', !state.tabCloak);
    $('tabPreview').classList.toggle('is-on', state.tabCloak);
    $('cloakStatus').textContent = state.tabCloak ? 'On' : 'Off';
    $('cloakStatus').classList.toggle('is-on', state.tabCloak);
  }
  for (const [key, preset] of Object.entries(api.PRESETS)) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'preset-card'; button.dataset.preset = key;
    button.setAttribute('aria-pressed', 'false'); button.title = preset.name;
    const icon = document.createElement('img'); icon.src = preset.favicon; icon.alt = '';
    const label = document.createElement('span'); label.className = 'preset-copy';
    const name = document.createElement('span'); name.className = 'preset-name'; name.textContent = preset.name;
    const domain = document.createElement('span'); domain.className = 'preset-domain'; domain.textContent = preset.domain;
    label.append(name, domain);
    const check = document.createElement('span'); check.className = 'preset-check'; check.setAttribute('aria-hidden', 'true'); check.textContent = '✓';
    button.append(icon, label, check);
    button.addEventListener('click', () => { api.update({ tabCloak: true, cloakPreset: key }); flash(`Tab Cloak set to ${preset.name}`); });
    buttons.set(key, button); grid.append(button);
  }
  cloakToggle.addEventListener('change', () => { const s = api.update({ tabCloak: cloakToggle.checked }); flash(s.tabCloak ? 'Tab Cloak turned on' : 'Tab Cloak turned off'); });
  confirmToggle.addEventListener('change', () => { const s = api.update({ confirmClose: confirmToggle.checked }); flash(s.confirmClose ? 'Confirm to Close turned on' : 'Confirm to Close turned off'); });
  $('resetSettings').addEventListener('click', () => { api.reset(); flash('Settings reset to defaults'); });
  render(api.get());
  api.subscribe(render);
})();
