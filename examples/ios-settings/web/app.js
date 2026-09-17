import { mount } from '../assets/surface.js';
const state = new URLSearchParams(location.search).get('state') || 'settings.main.light';
const surface = mount(document.querySelector('#app'));
window.__nativeUI = {ready: () => surface.ready(), seek: time => surface.render({state, time})};
surface.render({state, time: 0});
await surface.ready(); document.body.dataset.ready = 'true';
