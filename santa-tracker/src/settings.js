// Saved preferences and the settings popover.
import { store } from './ui.js';

const $ = (id) => document.getElementById(id);

const defaults = () => ({
  layout: 'spread',
  // which windows start minimised: the journey waits in the dock, and on
  // shorter screens the map does too
  min: { 'p-now': false, 'p-mine': false, 'p-next': false, 'p-log': true, 'p-map': innerHeight < 860, stack: false, timeline: false },
  layers: { route: true, stops: true, labels: true, trail: true, clouds: true, aurora: true, airglow: true },
  quality: 'auto',
  alerts: true,
  milestones: true,
  director: false,
  caption: false,
  volume: 80,
});

function merge(dst, src) {
  for (const k of Object.keys(dst)) {
    if (!src || !(k in src)) continue;
    const a = dst[k];
    const b = src[k];
    if (a && typeof a === 'object') merge(a, b);
    else if (typeof a === typeof b) dst[k] = b;
  }
}

export function loadPrefs() {
  const p = defaults();
  const saved = store.get('prefs', null);
  if (saved && typeof saved === 'object') merge(p, saved);
  if (!['spread', 'stack'].includes(p.layout)) p.layout = 'spread';
  if (!['auto', 'high', 'saver'].includes(p.quality)) p.quality = 'auto';
  p.volume = Math.max(0, Math.min(100, p.volume));
  return p;
}

export const savePrefs = (p) => store.set('prefs', p);

const getPath = (o, path) => path.split('.').reduce((a, k) => a?.[k], o);
function setPath(o, path, v) {
  const ks = path.split('.');
  const last = ks.pop();
  ks.reduce((a, k) => a[k], o)[last] = v;
}

export function createSettings({ prefs, save, S, actions }) {
  const pop = $('settings');
  const btn = $('set-btn');
  const bells = $('set-bells');
  const music = $('set-music');
  const songNow = $('song-now');
  const songDefault = songNow.textContent;
  let open = false;

  function sync() {
    for (const inp of pop.querySelectorAll('input[data-pref]')) {
      const v = getPath(prefs, inp.dataset.pref);
      if (inp.type === 'checkbox') inp.checked = !!v;
      else inp.value = String(v);
    }
    for (const b of pop.querySelectorAll('[data-pref-layout]')) b.setAttribute('aria-pressed', String(b.dataset.prefLayout === prefs.layout));
    for (const b of pop.querySelectorAll('[data-pref-quality]')) b.setAttribute('aria-pressed', String(b.dataset.prefQuality === prefs.quality));
    for (const b of pop.querySelectorAll('[data-units]')) b.setAttribute('aria-pressed', String(b.dataset.units === S.units));
    const a = actions.audioState();
    bells.checked = a.bells;
    music.checked = a.music;
  }

  function setOpen(on, { focus = true } = {}) {
    open = on;
    pop.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    if (on) {
      sync();
      if (focus) $('set-close').focus({ preventScroll: true });
    } else if (focus && pop.contains(document.activeElement)) btn.focus({ preventScroll: true });
  }
  btn.addEventListener('click', () => setOpen(!open));
  $('set-close').addEventListener('click', () => setOpen(false));
  addEventListener('pointerdown', (e) => {
    if (open && !pop.contains(e.target) && !btn.contains(e.target)) setOpen(false, { focus: false });
  });

  for (const inp of pop.querySelectorAll('input[data-pref]')) {
    const path = inp.dataset.pref;
    const ev = inp.type === 'range' ? 'input' : 'change';
    inp.addEventListener(ev, () => {
      setPath(prefs, path, inp.type === 'checkbox' ? inp.checked : +inp.value);
      save();
      actions.applyPrefs(path);
    });
  }
  for (const b of pop.querySelectorAll('[data-pref-layout]')) {
    b.addEventListener('click', () => { actions.setLayout(b.dataset.prefLayout); sync(); });
  }
  for (const b of pop.querySelectorAll('[data-pref-quality]')) {
    b.addEventListener('click', () => {
      prefs.quality = b.dataset.prefQuality;
      save();
      actions.applyPrefs('quality');
      sync();
    });
  }
  for (const b of pop.querySelectorAll('[data-units]')) {
    b.addEventListener('click', () => { actions.setUnits(b.dataset.units); sync(); });
  }
  for (const b of document.querySelectorAll('[data-act]')) {
    b.addEventListener('click', () => {
      const a = b.dataset.act;
      if (a === 'immersive') { setOpen(false, { focus: false }); actions.toggleImmersive(); }
      else if (a === 'min-all') actions.minimizeAll();
      else if (a === 'restore-all') actions.restoreAll();
    });
  }
  $('lay').addEventListener('click', () => actions.setLayout(prefs.layout === 'stack' ? 'spread' : 'stack'));

  bells.addEventListener('change', async () => { bells.checked = await actions.setBells(bells.checked); });
  music.addEventListener('change', async () => { music.checked = await actions.setMusic(music.checked); });

  // keyboard shortcuts and about dialogs
  const keys = $('keys');
  const showKeys = (on) => {
    keys.classList.toggle('on', on);
    if (on) { setOpen(false, { focus: false }); $('keys-close').focus(); }
  };
  $('keys-btn').addEventListener('click', () => showKeys(true));
  $('keys-close').addEventListener('click', () => showKeys(false));
  keys.addEventListener('click', (e) => { if (e.target === keys) showKeys(false); });
  $('about-btn').addEventListener('click', () => { setOpen(false, { focus: false }); actions.showAbout(true); });

  return {
    sync,
    setOpen,
    toggle: () => setOpen(!open),
    get open() { return open; },
    showKeys,
    get keysOpen() { return keys.classList.contains('on'); },
    setSong(title) { songNow.textContent = title ? `Now playing: ${title}` : songDefault; },
  };
}
