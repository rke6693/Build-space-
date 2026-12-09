// DOM side of the tracker: panels, search, timeline, labels, formatting.
const $ = (id) => document.getElementById(id);
const LOCALE = navigator.language || 'en-US';
const nf = new Intl.NumberFormat(LOCALE);
const store = {
  get(k, d) { try { const v = localStorage.getItem('sleighline.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sleighline.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};
export { store };

const fmtYouTime = new Intl.DateTimeFormat(LOCALE, { hour: 'numeric', minute: '2-digit' });
const fmtYouDay = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtUTC = new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fmtShifted = new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
const fmtShiftedDay = new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const viewerOffsetAt = (ms) => -new Date(ms).getTimezoneOffset();

export function fmtDur(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (d > 0) return `${d}d ${h}h ${String(m).padStart(2, '0')}m`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(ss).padStart(2, '0')}s`;
  return `${ss}s`;
}

function fmtClockBig(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const hh = String(Math.floor((s % 86400) / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return d > 0 ? `${d} day${d === 1 ? '' : 's'} ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;
}

const ICONS = {
  gift: '<rect x="3.5" y="9" width="17" height="11.5" rx="2"/><path d="M12 9v11.5M3.5 13h17M12 9c-1.6-3.6-5.6-4-5.6-1.6C6.4 9 9.6 9 12 9zm0 0c1.6-3.6 5.6-4 5.6-1.6C17.6 9 14.4 9 12 9z"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  star: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  home: '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>',
};
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const fmtLat = (v) => `${Math.abs(v).toFixed(1)}°${v >= 0 ? 'N' : 'S'}`;
const fmtLon = (v) => `${Math.abs(v).toFixed(1)}°${v >= 0 ? 'E' : 'W'}`;

export function createUI({ route, S, prefs, actions, setChip = () => {} }) {
  const el = {};
  for (const id of ['status', 'status-text', 'countdown', 'cd', 'cd-sub', 'now-label', 'now-local', 'now-name', 'now-sub', 'gifts',
    'st-dist', 'st-speed', 'st-stops', 'st-moon', 'next-name', 'next-eta', 'units', 'mine-result', 'mine-name', 'mine-when',
    'mine-count', 'mine-fly', 'mine-clear', 'mine-copy', 'search', 'q', 'sugg', 'upnext', 'next-count', 'play', 'play-ico', 'scrub', 'ticks',
    'clock-utc', 'clock-you', 'live', 'lbl-next', 'lbl-mine', 'about', 'about-close', 'info', 'snd', 'fs', 'snd-wave',
    'log-pct', 'log-bar', 'log-start', 'log-left', 'log-countries', 'log-rate', 'log-heading', 'log-sun', 'log-recent',
    'map-pos', 'toasts', 'cap-name', 'cap-sub']) {
    el[id] = $(id);
  }
  const span = [route.takeoff - 3600, route.landing + 1800];
  let dragging = false;
  let selIdx = -1;
  let suggestions = [];
  const set = (node, text) => { if (node.textContent !== text) node.textContent = text; };

  // ---------- camera, sound, fullscreen, about
  for (const b of document.querySelectorAll('#cams button')) {
    b.addEventListener('click', () => actions.setCam(b.dataset.cam));
  }
  el.snd.addEventListener('click', () => actions.toggleSound());
  el.fs.addEventListener('click', () => toggleFullscreen());
  const about = (on) => {
    el.about.classList.toggle('on', on);
    if (on) el['about-close'].focus();
  };
  el.info.addEventListener('click', () => about(true));
  el['about-close'].addEventListener('click', () => about(false));
  el.about.addEventListener('click', (e) => { if (e.target === el.about) about(false); });
  el.status.addEventListener('click', () => actions.setMode('live'));

  // ---------- tabs (the consolidated window, and phones)
  const tabs = [...document.querySelectorAll('#tabs button[data-tab]')];
  for (const b of tabs) {
    b.addEventListener('click', () => {
      for (const o of tabs) o.setAttribute('aria-pressed', String(o === b));
      for (const c of document.querySelectorAll('.cards .card')) c.classList.toggle('show', c.id === b.dataset.tab);
      store.set('tab', b.dataset.tab);
      actions.tabChanged?.();
    });
  }

  // ---------- units
  const usesImperial = /^en-(US|LR)|^my\b/i.test(LOCALE);
  S.units = store.get('units', usesImperial ? 'imperial' : 'metric');
  const paintUnits = () => set(el.units, S.units === 'metric' ? 'Kilometres' : 'Miles');
  function setUnits(u) {
    S.units = u === 'imperial' ? 'imperial' : 'metric';
    store.set('units', S.units);
    paintUnits();
    actions.unitsChanged?.();
  }
  el.units.addEventListener('click', () => setUnits(S.units === 'metric' ? 'imperial' : 'metric'));
  paintUnits();
  const dist = (km) => (S.units === 'metric' ? `${nf.format(Math.round(km))} km` : `${nf.format(Math.round(km * 0.621371))} mi`);
  const speed = (kmh) => (S.units === 'metric' ? `${nf.format(Math.round(kmh / 100) * 100)} km/h` : `${nf.format(Math.round(kmh * 0.0621371) * 10)} mph`);

  // ---------- timeline
  el.play.addEventListener('click', () => actions.togglePlay());
  for (const b of document.querySelectorAll('#speeds button')) {
    b.addEventListener('click', () => actions.setSpeed(+b.dataset.speed));
  }
  el.live.addEventListener('click', () => actions.setMode('live'));
  const toSec = (v) => span[0] + (span[1] - span[0]) * (v / 10000);
  el.scrub.addEventListener('input', () => { dragging = true; actions.scrubTo(toSec(+el.scrub.value)); });
  el.scrub.addEventListener('change', () => { dragging = false; });
  el.scrub.addEventListener('pointerup', () => { dragging = false; });
  function paintTicks() {
    const w = el.ticks.clientWidth || 600;
    const step = w < 360 ? 12 : w < 620 ? 6 : 3;
    const out = [];
    const first = Math.ceil(span[0] / 3600 / step) * step;
    for (let h = first; h * 3600 <= span[1]; h += step) {
      const p = ((h * 3600 - span[0]) / (span[1] - span[0])) * 100;
      const hh = String(h % 24).padStart(2, '0');
      out.push(`<span style="left:${p.toFixed(2)}%">${hh}:00${h === first ? ' UTC' : ''}</span>`);
    }
    el.ticks.innerHTML = out.join('');
  }
  new ResizeObserver(paintTicks).observe(el.ticks);

  function paintTransport() {
    el.play.setAttribute('aria-label', S.playing ? 'Pause' : 'Play');
    el['play-ico'].innerHTML = S.playing ? '<path d="M8 5v14M16 5v14"/>' : '<path d="M7 5l12 7-12 7z"/>';
    for (const b of document.querySelectorAll('#speeds button')) {
      b.setAttribute('aria-pressed', String(S.mode === 'preview' && +b.dataset.speed === S.speed));
    }
    el.live.setAttribute('aria-pressed', String(S.mode === 'live'));
    for (const b of document.querySelectorAll('#cams button')) b.setAttribute('aria-pressed', String(b.dataset.cam === S.cam));
  }

  // ---------- your stop
  function showMine() {
    const has = S.mine >= 0;
    el['mine-result'].classList.toggle('on', has);
    el.search.style.display = has ? 'none' : '';
  }
  function pick(i) {
    S.mine = i;
    S.mineGuessed = false;
    store.set('mine', { name: route.name[i], country: route.country[i] });
    el.q.value = '';
    closeSugg();
    showMine();
    actions.mineChanged?.();
  }
  function closeSugg() { el.sugg.classList.remove('on'); el.q.setAttribute('aria-expanded', 'false'); selIdx = -1; }
  function renderSugg() {
    el.sugg.innerHTML = '';
    suggestions.forEach((i, k) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.id = `sg-${k}`;
      li.setAttribute('aria-selected', String(k === selIdx));
      const b = document.createElement('b');
      b.textContent = route.name[i];
      const sp = document.createElement('span');
      sp.textContent = route.label(i);
      li.append(b, sp);
      li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(i); });
      el.sugg.append(li);
    });
    if (!suggestions.length && el.q.value.trim().length >= 2) {
      const li = document.createElement('li');
      li.textContent = 'No stop by that name. Try the nearest larger town.';
      el.sugg.append(li);
    }
    el.sugg.classList.toggle('on', el.sugg.children.length > 0);
    el.q.setAttribute('aria-expanded', String(el.sugg.children.length > 0));
    placeSugg();
  }
  // the list floats above the windows so a window's edge never clips it
  function placeSugg() {
    if (!el.sugg.classList.contains('on')) return;
    const r = el.q.getBoundingClientRect();
    const st = el.sugg.style;
    const roomAbove = r.top - 12;
    const roomBelow = innerHeight - r.bottom - 12;
    st.left = `${r.left}px`;
    st.width = `${r.width}px`;
    if (roomAbove > roomBelow) {
      st.top = '';
      st.bottom = `${innerHeight - r.top + 6}px`;
      st.maxHeight = `${Math.min(300, roomAbove - 6)}px`;
    } else {
      st.bottom = '';
      st.top = `${r.bottom + 6}px`;
      st.maxHeight = `${Math.min(300, roomBelow - 6)}px`;
    }
  }
  addEventListener('resize', placeSugg);
  el.q.addEventListener('input', () => { suggestions = route.search(el.q.value); selIdx = suggestions.length ? 0 : -1; renderSugg(); });
  el.q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!suggestions.length) return;
      selIdx = (selIdx + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length;
      renderSugg();
      el.q.setAttribute('aria-activedescendant', `sg-${selIdx}`);
    } else if (e.key === 'Enter' && selIdx >= 0) {
      e.preventDefault();
      pick(suggestions[selIdx]);
    } else if (e.key === 'Escape') closeSugg();
  });
  el.q.addEventListener('blur', () => setTimeout(closeSugg, 120));
  el['mine-clear'].addEventListener('click', () => { S.mine = -1; store.set('mine', null); showMine(); el.q.focus(); });
  el['mine-fly'].addEventListener('click', () => { if (S.mine >= 0) actions.flyToStop(S.mine); });
  el['mine-copy'].addEventListener('click', async () => {
    const m = S.mine;
    if (m < 0) return;
    const arr = route.stopTime(m, S.day0);
    const text = `Santa reaches ${route.name[m]} (${route.label(m)}) around ${fmtShiftedDay.format(arr + route.off[m] * 60000)} local time. Tracked with Sleighline.`;
    if (await copyText(text)) toast(['Copied ', { b: route.name[m] }, '’s arrival time'], { icon: 'check' });
    else toast(['This browser blocked copying. The time is ', { b: fmtShiftedDay.format(arr + route.off[m] * 60000) }, ' local.'], { icon: 'info' });
  });
  async function copyText(text) {
    try {
      // some embeds never answer the permission request: give up after a moment
      await Promise.race([navigator.clipboard.writeText(text), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 1500))]);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
        document.body.append(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch { return false; }
    }
  }

  // ---------- toasts
  function toast(parts, { icon = 'gift', kind = '', ms = 6500 } = {}) {
    const t = document.createElement('div');
    t.className = `toast${kind ? ` ${kind}` : ''}`;
    t.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon] || ICONS.gift}</svg>`;
    const p = document.createElement('div');
    for (const part of [].concat(parts)) {
      if (typeof part === 'string') p.append(part);
      else { const b = document.createElement('b'); b.textContent = part.b; p.append(b); }
    }
    t.append(p);
    el.toasts.append(t);
    while (el.toasts.children.length > 3) el.toasts.firstElementChild.remove();
    const bye = () => { t.classList.add('out'); setTimeout(() => t.remove(), 400); };
    t.addEventListener('click', bye);
    setTimeout(bye, ms);
    return t;
  }

  // restore saved stop, or guess one from the viewer's time zone
  const saved = store.get('mine', null);
  S.mine = -1;
  S.mineGuessed = false;
  if (saved) {
    const i = route.name.findIndex((n, k) => n === saved.name && route.country[k] === saved.country);
    if (i >= 0) S.mine = i;
  } else {
    const g = route.guessFromTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (g >= 0) { S.mine = g; S.mineGuessed = true; }
  }
  showMine();
  const tab = store.get('tab', null);
  if (tab) document.querySelector(`#tabs button[data-tab="${tab}"]`)?.click();

  // ---------- alerts for your stop, and milestones along the way
  let prevMine = { i: -1, dt: null };
  let prevS = null;
  let prevGifts = 0;
  const GIFT_STEP = 5e8;
  const giftWords = (k) => (k % 2 === 0 ? `${k / 2} billion` : k === 1 ? '500 million' : `${(k / 2).toFixed(1)} billion`);
  function events(s, st, simMs) {
    if (S.mine >= 0) {
      const name = route.name[S.mine];
      const dt = (route.stopTime(S.mine, S.day0) - simMs) / 1000;
      if (prevMine.i === S.mine && prevMine.dt !== null && Math.abs(dt - prevMine.dt) < 600 && prefs.alerts) {
        const was = prevMine.dt;
        if (was > 1800 && dt <= 1800) { toast([{ b: name }, ': Santa arrives in 30 minutes'], { icon: 'pin', kind: 'mine' }); actions.chime('soft'); }
        else if (was > 600 && dt <= 600) { toast([{ b: name }, ': 10 minutes until Santa arrives'], { icon: 'pin', kind: 'mine' }); actions.chime('soft'); }
        else if (was > 60 && dt <= 60) { toast([{ b: name }, ': one minute to go. Time to be asleep!'], { icon: 'pin', kind: 'mine' }); actions.chime('soft'); }
        else if (was > 0 && dt <= 0) { toast(['Santa is delivering to ', { b: name }, ' right now'], { icon: 'gift', kind: 'mine', ms: 9000 }); actions.chime('arrive'); }
      }
      prevMine = { i: S.mine, dt };
    } else prevMine = { i: -1, dt: null };

    if (prevS !== null && s > prevS && s - prevS < 600 && prefs.milestones) {
      const crossed = (t) => prevS < t && s >= t;
      if (crossed(route.takeoff)) { toast([{ b: 'Santa has left the North Pole.' }, ' First stop: ', route.name[0]], { icon: 'star' }); actions.chime('soft'); }
      const k0 = Math.floor(prevGifts / GIFT_STEP);
      const k1 = Math.floor(st.gifts / GIFT_STEP);
      if (k1 > k0 && k1 > 0) { toast([{ b: `${giftWords(k1)} gifts` }, ' delivered so far'], { icon: 'gift' }); actions.chime('soft'); }
      if (crossed(route.t[route.n - 1])) { toast(['Last stop: ', { b: route.name[route.n - 1] }, '. Santa turns for home'], { icon: 'star' }); actions.chime('soft'); }
      if (crossed(route.landing)) { toast([{ b: 'Santa is home.' }, ' Every gift delivered. Merry Christmas!'], { icon: 'home', ms: 10000 }); actions.chime('arrive'); }
    }
    prevS = s;
    prevGifts = st.gifts;
  }

  // ---------- journey window
  function journey(s, st, simMs, tele) {
    const span0 = route.takeoff;
    const span1 = route.landing;
    const frac = Math.max(0, Math.min(1, (s - span0) / (span1 - span0)));
    set(el['log-pct'], `${Math.floor(frac * 100)}% of the night`);
    el['log-bar'].style.width = `${(frac * 100).toFixed(2)}%`;
    set(el['log-start'], `${nf.format(st.visited)} of ${nf.format(route.n)} stops`);
    set(el['log-left'], s < span0 ? `takeoff in ${fmtDur((span0 - s) * 1000)}` : s < span1 ? `${fmtDur((span1 - s) * 1000)} to landing` : 'landed');
    const i = st.phase === 'prep' || st.phase === 'outbound' ? -1 : Math.min(route.n - 1, st.i);
    const nC = i < 0 ? 0 : route.countriesCum[i];
    const flag = i < 0 ? '' : route.flag(route.lastNewCountry[i]);
    set(el['log-countries'], `${nf.format(nC)} of ${nf.format(route.nCountries)}${flag ? ` ${flag}` : ''}`);
    el['log-countries'].title = i < 0 ? '' : `Latest country: ${route.country[route.lastNewCountry[i]]}`;
    set(el['log-rate'], st.phase === 'flying' && tele.rate >= 1 ? nf.format(Math.round(tele.rate)) : '–');
    const hovering = st.phase === 'prep' || st.phase === 'home';
    const hd = ((tele.heading % 360) + 360) % 360;
    set(el['log-heading'], hovering ? 'Hovering' : `${Math.round(hd)}° ${COMPASS[Math.round(hd / 22.5) % 16]}`);
    const a = tele.sunAlt;
    const word = a > 0 ? 'daylight' : a > -6 ? 'twilight' : a > -12 ? 'nautical dusk' : a > -18 ? 'deep dusk' : 'night';
    set(el['log-sun'], `${a > 0 ? '+' : a < 0 ? '−' : ''}${Math.abs(Math.round(a))}° · ${word}`);

    // recently delivered
    const rows = [];
    for (let k = i; k >= 0 && rows.length < 5; k--) rows.push(k);
    const sig = rows.join(',') + (rows.length ? `:${Math.floor((simMs - route.stopTime(rows[0], S.day0)) / 10000)}` : '');
    if (el['log-recent'].dataset.sig !== sig) {
      el['log-recent'].dataset.sig = sig;
      el['log-recent'].innerHTML = '';
      for (const k of rows) {
        const li = document.createElement('li');
        const b = document.createElement('b');
        const f = route.flag(k);
        b.textContent = `${f ? `${f} ` : ''}${route.name[k]}`;
        b.title = route.label(k);
        const em = document.createElement('em');
        em.className = 'num';
        em.textContent = `${fmtDur(Math.max(0, simMs - route.stopTime(k, S.day0)))} ago`;
        li.append(b, em);
        el['log-recent'].append(li);
      }
      if (!rows.length) {
        const li = document.createElement('li');
        li.textContent = 'No deliveries yet.';
        el['log-recent'].append(li);
      }
    }
    return nC;
  }

  // ---------- per-tick update (about 8 Hz)
  function update(info) {
    const { s, st, now, moon, tele } = info;
    const simMs = S.day0 + s * 1000;
    const takeoffMs = S.day0 + route.takeoff * 1000;
    const before = now < takeoffMs;
    const year = new Date(S.day0).getUTCFullYear();

    // status pill and countdown
    let status;
    if (S.mode === 'live') status = before ? `Live · Santa departs in ${fmtDur(takeoffMs - now)}` : now > S.day0 + route.landing * 1000 ? `Live · Santa is home` : `Live · Christmas Eve ${year}`;
    else status = before ? `Preview · live ${innerWidth <= 600 ? 'in' : 'tracking in'} ${fmtDur(takeoffMs - 3600e3 - now)}` : `Replay · Christmas Eve ${year}`;
    set(el['status-text'], status);
    el.status.classList.toggle('live', S.mode === 'live');
    el.status.title = S.mode === 'live' ? 'Following Santa in real time' : 'Tap to follow Santa live';
    const showCd = S.mode === 'live' && before;
    el.countdown.classList.toggle('on', showCd);
    if (showCd) {
      set(el.cd, fmtClockBig(takeoffMs - now));
      set(el['cd-sub'], `${fmtYouDay.format(takeoffMs)} your time`);
    }

    // where is Santa
    const i = st.i;
    let label = 'Now over';
    let name;
    let sub;
    let off = 0;
    if (st.phase === 'prep') { label = 'Getting ready'; name = 'North Pole'; sub = 'Final checks before takeoff'; }
    else if (st.phase === 'outbound') { label = 'Just took off'; name = 'Arctic Ocean'; sub = `Heading south to ${route.name[0]}`; off = route.off[0]; }
    else if (st.phase === 'return') { label = 'Flying home'; name = 'Pacific Ocean'; sub = 'Every gift delivered, back to the North Pole'; }
    else if (st.phase === 'home') { label = 'Back home'; name = 'North Pole'; sub = `${nf.format(route.n)} stops, every gift delivered`; }
    else {
      const k = st.frac < 0.5 ? i : i + 1;
      label = st.frac < 0.5 ? 'Just delivered to' : 'Arriving at';
      name = route.name[k];
      sub = route.label(k);
      off = route.off[k];
    }
    set(el['now-label'], label);
    set(el['now-name'], name);
    set(el['now-sub'], sub);
    set(el['now-local'], st.phase === 'flying' || st.phase === 'outbound' ? `${fmtShifted.format(simMs + off * 60000)} local` : '');
    set(el['st-dist'], dist(st.km));
    set(el['st-speed'], speed(st.speedKmh));
    set(el['st-stops'], `${nf.format(st.visited)} of ${nf.format(route.n)}`);
    set(el['st-moon'], `${Math.round(moon.illum * 100)}%${moon.illum > 0.97 ? ' · full' : moon.waxing ? ' · waxing' : ' · waning'}`);

    const nxt = st.phase === 'prep' || st.phase === 'outbound' ? 0 : i + 1;
    if (nxt < route.n && st.phase !== 'home' && st.phase !== 'return') {
      set(el['next-name'], route.name[nxt]);
      set(el['next-eta'], `in ${fmtDur(route.stopTime(nxt, S.day0) - simMs)}`);
    } else {
      set(el['next-name'], 'North Pole');
      set(el['next-eta'], st.phase === 'home' ? 'landed' : `in ${fmtDur(S.day0 + route.landing * 1000 - simMs)}`);
    }

    // up next
    const rows = [];
    for (let k = nxt; k < Math.min(route.n, nxt + 6); k++) rows.push(k);
    const sig = rows.join(',') + (rows.length ? Math.floor((route.stopTime(rows[0], S.day0) - simMs) / 1000) : '');
    if (el.upnext.dataset.sig !== sig) {
      el.upnext.dataset.sig = sig;
      el.upnext.innerHTML = '';
      for (const k of rows) {
        const li = document.createElement('li');
        const b = document.createElement('b');
        b.textContent = route.name[k];
        const em = document.createElement('em');
        em.className = 'num';
        em.textContent = fmtDur(route.stopTime(k, S.day0) - simMs);
        const sp = document.createElement('span');
        sp.textContent = route.label(k);
        const t = document.createElement('span');
        t.className = 'num';
        t.style.textAlign = 'right';
        t.textContent = `${fmtShifted.format(route.stopTime(k, S.day0) + route.off[k] * 60000)} local`;
        li.append(b, em, sp, t);
        el.upnext.append(li);
      }
      if (!rows.length) {
        const li = document.createElement('li');
        li.textContent = 'All stops delivered.';
        el.upnext.append(li);
      }
    }
    set(el['next-count'], `${nf.format(Math.max(0, route.n - st.visited))} to go`);
    setChip('p-now', name);
    setChip('stack', name);
    setChip('p-next', nxt < route.n && st.phase !== 'home' && st.phase !== 'return' ? `${route.name[nxt]} · ${el['next-eta'].textContent.replace(/^in /, '')}` : 'North Pole');

    // your stop
    if (S.mine >= 0) {
      const m = S.mine;
      const arr = route.stopTime(m, S.day0);
      set(el['mine-name'], route.name[m]);
      const localStr = fmtShiftedDay.format(arr + route.off[m] * 60000);
      const sameZone = viewerOffsetAt(arr) === route.off[m];
      set(el['mine-when'], `${S.mineGuessed ? 'Guessed from your time zone. ' : ''}${route.label(m)} · around ${localStr} local${sameZone ? '' : ` (${fmtYouTime.format(arr)} your time)`}`);
      const ref = S.mode === 'live' ? now : simMs;
      const dt = arr - ref;
      set(el['mine-count'], dt > 0 ? `Santa arrives in ${fmtDur(dt)}` : `Santa visited ${fmtDur(-dt)} ago`);
      setChip('p-mine', dt > 0 ? `${route.name[m]} · ${fmtDur(dt)}` : `${route.name[m]} · visited`);
    } else setChip('p-mine', 'Set your town');

    // fade a list's last row when its window is too short to show it all
    for (const l of [el.upnext, el['log-recent']]) l.classList.toggle('clip', l.scrollHeight > l.clientHeight + 2);

    // journey, map readout, immersive caption
    const nC = journey(s, st, simMs, tele);
    setChip('p-log', `${nf.format(nC)} countries`);
    const pos = `${fmtLat(tele.lat)} ${fmtLon(tele.lon)}`;
    set(el['map-pos'], pos);
    setChip('p-map', pos);
    set(el['cap-name'], name);
    set(el['cap-sub'], `${sub} · ${nf.format(Math.floor(st.gifts))} gifts delivered`);
    events(s, st, simMs);

    // clock + scrubber
    set(el['clock-utc'], `${fmtUTC.format(simMs)} UTC`);
    set(el['clock-you'], `${fmtYouTime.format(simMs)} your time`);
    if (!dragging) {
      const v = Math.round(((s - span[0]) / (span[1] - span[0])) * 10000);
      el.scrub.value = String(Math.max(0, Math.min(10000, v)));
    }
    el.scrub.style.setProperty('--p', `${(+el.scrub.value / 100).toFixed(2)}%`);
    paintTransport();
  }

  function updateGifts(g) {
    set(el.gifts, nf.format(Math.floor(g)));
  }

  function placeLabel(node, text, xy) {
    if (!xy) { node.classList.remove('on'); return; }
    set(node, text);
    node.style.transform = `translate(${xy[0].toFixed(1)}px, ${xy[1].toFixed(1)}px) translate(-50%, -130%)`;
    node.classList.add('on');
  }

  function toggleFullscreen() {
    const d = document;
    if (d.fullscreenElement) d.exitFullscreen?.().catch(() => {});
    else d.documentElement.requestFullscreen?.().catch(() => {});
  }

  return {
    update, updateGifts, placeLabel, paintTransport, el, toast, setUnits, toggleFullscreen,
    about, get aboutOpen() { return el.about.classList.contains('on'); },
    closeSugg,
  };
}
