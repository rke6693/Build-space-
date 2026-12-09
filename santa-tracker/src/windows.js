// Window management for the HUD: every panel can be minimised into the dock
// (as a chip that keeps showing a live value), all panels can be consolidated
// into one tabbed window, and immersive view hides everything but the picture.
const $ = (id) => document.getElementById(id);

const ICON = {
  'p-now': '<path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  'p-mine': '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>',
  'p-next': '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  'p-log': '<path d="M4 19V5M4 19h16"/><path d="M7 15l4-4 3 3 5-6"/>',
  'p-map': '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>',
  stack: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M9 4v5"/>',
  min: '<path d="M6 12h12"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  all: '<rect x="3" y="5" width="8" height="6" rx="1.5"/><rect x="13" y="5" width="8" height="6" rx="1.5"/><rect x="3" y="13" width="18" height="6" rx="1.5"/>',
};
export const PANELS = [
  ['p-now', 'Santa now'],
  ['p-mine', 'Your stop'],
  ['p-next', 'Up next'],
  ['p-log', 'Journey'],
  ['p-map', 'Live map'],
];
const svg = (p) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;

export function createWindows({ prefs, save, onLayout }) {
  const body = document.body;
  const hud = $('hud');
  const deck = $('deck');
  const dock = $('dock');
  const tl = $('timeline');
  const narrow = matchMedia('(max-width: 860px)');
  let immersive = false;
  const chipVal = {};

  const stacked = () => narrow.matches || prefs.layout === 'stack';

  // a minimise button in the corner of every panel
  for (const [id, label] of PANELS) {
    const el = $(id);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ib pmin';
    b.dataset.panel = id;
    b.setAttribute('aria-label', `Minimise ${label}`);
    b.title = 'Minimise';
    b.innerHTML = svg(ICON.min);
    b.addEventListener('click', () => minimize(id));
    el.prepend(b);
  }
  $('stack-min').innerHTML = svg(ICON.min);
  $('stack-min').addEventListener('click', () => minimize('stack'));
  $('tl-min').addEventListener('click', () => (prefs.min.timeline ? restore('timeline') : minimize('timeline')));

  function chip(id, label, icon) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip panel';
    b.dataset.panel = id;
    b.setAttribute('aria-label', `Restore ${label}`);
    b.innerHTML = `${svg(icon)}<span class="cl">${label}</span><b class="cv num"></b>`;
    b.querySelector('.cv').textContent = chipVal[id] || '';
    b.addEventListener('click', () => (id === 'all' ? restoreAll() : restore(id)));
    return b;
  }

  function rebuildDock() {
    dock.innerHTML = '';
    const items = [];
    if (stacked()) {
      if (prefs.min.stack) items.push(['stack', 'Panels', ICON.stack]);
    } else {
      for (const [id, label] of PANELS) if (prefs.min[id]) items.push([id, label.replace('Santa now', 'Now').replace('Live map', 'Map'), ICON[id]]);
    }
    for (const it of items) dock.append(chip(...it));
    const hidden = items.length + (prefs.min.timeline ? 1 : 0);
    if (hidden >= 2) dock.append(chip('all', 'Show all', ICON.all));
    dock.classList.toggle('on', dock.children.length > 0);
  }

  function apply() {
    const st = stacked();
    hud.classList.toggle('layout-stack', st);
    hud.classList.toggle('layout-spread', !st);
    for (const [id] of PANELS) $(id).classList.toggle('min', !st && !!prefs.min[id]);
    deck.classList.toggle('min', st && !!prefs.min.stack);
    tl.classList.toggle('min', !!prefs.min.timeline);
    const tb = $('tl-min');
    tb.innerHTML = svg(prefs.min.timeline ? ICON.up : ICON.min);
    tb.setAttribute('aria-label', prefs.min.timeline ? 'Expand timeline' : 'Minimise timeline');
    tb.title = prefs.min.timeline ? 'Expand' : 'Minimise';
    // in the tabbed layout make sure one card is showing
    if (st && !deck.querySelector('.card.show')) document.querySelector('#tabs button[data-tab]')?.click();
    rebuildDock();
    for (const b of document.querySelectorAll('[data-pref-layout]')) b.setAttribute('aria-pressed', String(b.dataset.prefLayout === prefs.layout));
    const lay = $('lay');
    if (lay) lay.setAttribute('aria-pressed', String(prefs.layout === 'stack'));
    save();
    onLayout?.();
  }

  function minimize(id) {
    prefs.min[id] = true;
    apply();
    const c = dock.querySelector(`[data-panel="${id}"]`);
    (c || $('tl-min')).focus({ preventScroll: true });
  }

  function restore(id) {
    prefs.min[id] = false;
    apply();
    if (id === 'stack') deck.querySelector('#tabs button[aria-pressed="true"]')?.focus({ preventScroll: true });
    else if (id !== 'timeline') $(id).querySelector('.pmin')?.focus({ preventScroll: true });
  }

  function anyOpen() {
    if (!prefs.min.timeline) return true;
    if (stacked()) return !prefs.min.stack;
    return PANELS.some(([id]) => !prefs.min[id]);
  }

  function minimizeAll() {
    for (const [id] of PANELS) prefs.min[id] = true;
    prefs.min.stack = true;
    prefs.min.timeline = true;
    apply();
  }

  function restoreAll() {
    for (const [id] of PANELS) prefs.min[id] = false;
    prefs.min.stack = false;
    prefs.min.timeline = false;
    apply();
  }

  const toggleAll = () => (anyOpen() ? minimizeAll() : restoreAll());

  function setLayout(l) {
    prefs.layout = l;
    apply();
  }

  // ---------- immersive view
  const exitBtn = $('imm-exit');
  let wakeTimer = 0;
  function wake() {
    if (!immersive) return;
    body.classList.add('imm-wake');
    body.classList.remove('imm-idle');
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(() => {
      body.classList.remove('imm-wake');
      if (immersive) body.classList.add('imm-idle'); // hide the pointer too
    }, 2600);
  }
  function setImmersive(on) {
    immersive = on;
    body.classList.toggle('imm', on);
    for (const b of document.querySelectorAll('[data-act="immersive"]')) b.setAttribute('aria-pressed', String(on));
    if (on) {
      // drop focus from the hidden controls; Tab reaches the exit button
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      wake();
    } else {
      body.classList.remove('imm-wake', 'imm-idle');
      $('imm').focus({ preventScroll: true });
    }
    onLayout?.();
  }
  exitBtn.addEventListener('click', () => setImmersive(false));
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) addEventListener(ev, wake, { passive: true });

  narrow.addEventListener?.('change', apply);

  return {
    apply,
    minimize,
    restore,
    toggleAll,
    minimizeAll,
    restoreAll,
    setLayout,
    stacked,
    setImmersive,
    toggleImmersive: () => setImmersive(!immersive),
    get immersive() { return immersive; },
    setChip(id, text) {
      if (chipVal[id] === text) return;
      chipVal[id] = text;
      const c = dock.querySelector(`[data-panel="${id}"] .cv`);
      if (c) c.textContent = text;
    },
  };
}
