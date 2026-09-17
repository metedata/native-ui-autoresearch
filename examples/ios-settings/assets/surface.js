// One observed native screen. Every label, row, panel, and control is editable DOM.
// Only the small Apple icon artworks are raster assets; see provenance.json.
const stateId = 'settings.main.light';
const rows = [
  ['general', 'General', 'general'],
  ['accessibility', 'Accessibility', 'accessibility'],
  ['actionButton', 'Action Button', 'action-button'],
  ['siri', 'Apple Intelligence & Siri', 'intelligence'],
  ['camera', 'Camera', 'camera'],
  ['homeScreen', 'Home Screen & App Library', 'home-screen'],
  ['search', 'Search', 'search'],
  ['standBy', 'StandBy', 'standby']
];
const icon = name => new URL(`./icons/${name}.png`, import.meta.url).href;
const chevron = `<img class="chevron" src="${icon('chevron')}" alt="">`;
const magnifier = `<img data-element-id="magnifyingglass" class="magnifier" src="${icon('magnifier')}" alt="">`;
function row([id, label, asset]) {
  return `<div class="settings-row" role="button" aria-label="${label}" data-element-id="com.apple.settings.${id}"><img class="row-icon" src="${icon(asset)}" alt=""><span data-element-id="label.${id}">${label}</span>${chevron}</div>`;
}
export function mount(container) {
  const doc = container.ownerDocument;
  const root = doc.createElement('section');
  root.className = 'ios-settings';
  root.dataset.captureId = 'settings-screen';
  root.setAttribute('aria-label', 'iOS Settings, one screen reconstruction');
  root.innerHTML = `
    <div class="status-bar" aria-label="9:41, cellular, Wi-Fi, charging">
      <span class="clock" data-element-id="clock">9:41</span>
      <img class="cellular" src="${icon('cellular')}" alt="">
      <img class="wifi" src="${icon('wifi')}" alt="">
      <img class="battery" src="${icon('battery')}" alt="">
    </div>
    <header class="navigation" data-element-id="Settings"><h1 data-element-id="title">Settings</h1></header>
    <div class="account" role="button" data-element-id="com.apple.settings.primaryAppleAccount" aria-label="Apple Account, Sign in to access your iCloud data, the App Store, Apple services, and more.">
      <img class="account-art" data-element-id="apple.id" src="${icon('apple-account')}" alt="">
      <h2 data-element-id="account-title">Apple Account</h2>
      <p data-element-id="account-description">Sign in to access your iCloud data, the<br>App Store, Apple services, and more.</p>${chevron}
    </div>
    <div class="intelligence" role="button" data-element-id="com.apple.settings.followUpItem.com.apple.icloud.gm"><span>Ready for Apple Intelligence</span>${chevron}</div>
    <div class="settings-group" data-element-id="settings-group">${rows.map(row).join('')}</div>
    <div class="screen-time-group"><div class="settings-row" role="button" data-element-id="com.apple.settings.screenTime"><svg class="row-icon" viewBox="0 0 29 29" aria-hidden="true"><rect width="29" height="29" rx="8" fill="#665bdc"/><path d="M10 7h9c0 4-1 4.5-4.5 7.5C18 17.5 19 18 19 22h-9c0-4 1-4.5 4.5-7.5C11 11.5 10 11 10 7zM9 6h11M9 23h11" stroke="white" stroke-width="1.5" fill="none"/></svg><span>Screen Time</span>${chevron}</div></div>
    <div class="bottom-dimming" data-element-id="AdditionalDimmingOverlay" aria-hidden="true"></div>
    <div class="toolbar" role="toolbar" data-element-id="Toolbar" aria-label="Search toolbar"><div class="search-pill" data-element-id="search-field" role="search">${magnifier}<span class="search-label">Search</span><img class="microphone" src="${icon('microphone')}" alt=""></div></div>`;
  container.append(root);
  let destroyed = false;
  const api = {
    async ready() {
      await doc.fonts.ready;
      await Promise.all([...root.querySelectorAll('img')].map(img => img.decode()));
      return api;
    },
    render({state = stateId, props = {}, time = 0} = {}) {
      if (destroyed) throw new Error('Surface is destroyed');
      if (state !== stateId) throw new Error(`This example contains only ${stateId}`);
      if (!Number.isFinite(time)) throw new Error('time must be finite');
      root.dataset.state = state; root.dataset.time = String(time);
      root.querySelector('.clock').textContent = props.clock ?? '9:41';
      return api;
    },
    destroy() { root.remove(); destroyed = true; }
  };
  return api;
}
