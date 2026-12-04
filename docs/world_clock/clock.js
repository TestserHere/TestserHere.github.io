/* World Clock: your cities' times, a slider to plan a time, a meeting finder, and a big-screen view. */

(function () {
  'use strict';

  const { $, read, write, el, setupTabs } = window.V3Tools;

  const KEY = 'v3-worldclock';
  const HOME = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  /* ---------- Cities ---------- */

  // Well-known cities that share a time zone with a zone named after another city.
  const ALIASES = {
    'Beijing': 'Asia/Shanghai', 'Shenzhen': 'Asia/Shanghai', 'Guangzhou': 'Asia/Shanghai', 'Delhi': 'Asia/Kolkata', 'Mumbai': 'Asia/Kolkata',
    'Bangalore': 'Asia/Kolkata', 'Osaka': 'Asia/Tokyo', 'Washington DC': 'America/New_York', 'Boston': 'America/New_York', 'Miami': 'America/New_York',
    'Atlanta': 'America/New_York', 'San Francisco': 'America/Los_Angeles', 'Seattle': 'America/Los_Angeles', 'Las Vegas': 'America/Los_Angeles',
    'Houston': 'America/Chicago', 'Dallas': 'America/Chicago', 'Austin': 'America/Chicago', 'Canberra': 'Australia/Sydney', 'Wellington': 'Pacific/Auckland',
    'Barcelona': 'Europe/Madrid', 'Munich': 'Europe/Berlin', 'Frankfurt': 'Europe/Berlin', 'Manchester': 'Europe/London', 'Edinburgh': 'Europe/London',
    'Milan': 'Europe/Rome', 'Geneva': 'Europe/Zurich', 'Rio de Janeiro': 'America/Sao_Paulo', 'Abu Dhabi': 'Asia/Dubai', 'Doha': 'Asia/Qatar',
    'Cape Town': 'Africa/Johannesburg', 'Hanoi': 'Asia/Bangkok', 'Kyiv': 'Europe/Kyiv', 'Montreal': 'America/Toronto', 'Ho Chi Minh City': 'Asia/Ho_Chi_Minh',
  };
  const niceName = (zone) => zone.split('/').pop().replace(/_/g, ' ');
  const zones = (() => {
    try { return Intl.supportedValuesOf('timeZone'); } catch (_) { return Object.values(ALIASES).concat(['Europe/London', 'America/New_York', 'Asia/Tokyo', 'Australia/Sydney']); }
  })();
  const CATALOGUE = (() => {
    const list = [];
    const seen = new Set();
    zones.forEach((z) => { if (z.includes('/') && !/^Etc\//.test(z)) { list.push({ name: niceName(z), zone: z }); seen.add(niceName(z)); } });
    Object.entries(ALIASES).forEach(([name, zone]) => { if (!seen.has(name)) list.push({ name, zone }); });
    return list.sort((a, b) => a.name.localeCompare(b.name));
  })();
  const valid = (zone) => { try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch (_) { return false; } };

  const saved = read(KEY, {});
  const defaults = [{ zone: HOME, name: niceName(HOME) }, { zone: 'Europe/London', name: 'London' }, { zone: 'America/New_York', name: 'New York' }, { zone: 'Asia/Tokyo', name: 'Tokyo' }]
    .filter((c, i, all) => all.findIndex((x) => x.zone === c.zone) === i);
  const state = {
    cities: Array.isArray(saved.cities) && saved.cities.length ? saved.cities.filter((c) => c && valid(c.zone)) : defaults,
    format: saved.format === '24' ? '24' : saved.format === '12' ? '12' : (/h23|h24/.test(new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle || '') ? '24' : '12'),
  };
  if (!state.cities.length) state.cities = defaults;
  const remember = () => write(KEY, { cities: state.cities, format: state.format });

  /* ---------- Time maths ---------- */

  const formatters = {};
  function parts(date, zone) {
    if (!formatters[zone]) {
      formatters[zone] = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short' });
    }
    const out = {};
    formatters[zone].formatToParts(date).forEach((p) => { out[p.type] = p.value; });
    return { y: +out.year, mo: +out.month, d: +out.day, h: +out.hour % 24, mi: +out.minute, s: +out.second, wd: out.weekday };
  }
  const dayNumber = (p) => Date.UTC(p.y, p.mo - 1, p.d) / 86400000;
  function offsetMinutes(date, zone) {
    const p = parts(date, zone);
    return Math.round((Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000) / 60000);
  }
  function clockText(p, withSeconds) {
    const mm = String(p.mi).padStart(2, '0');
    const ss = withSeconds ? ':' + String(p.s).padStart(2, '0') : '';
    if (state.format === '24') return { time: String(p.h).padStart(2, '0') + ':' + mm + ss, ampm: '' };
    return { time: ((p.h + 11) % 12 + 1) + ':' + mm + ss, ampm: p.h < 12 ? 'am' : 'pm' };
  }
  const plain = (p) => { const t = clockText(p, false); return t.time + (t.ampm ? ' ' + t.ampm : ''); };
  function dayWord(p, home) {
    const diff = dayNumber(p) - dayNumber(home);
    return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : p.wd;
  }
  function diffText(mins) {
    if (!mins) return 'Same time as you';
    const h = Math.floor(Math.abs(mins) / 60), m = Math.abs(mins) % 60;
    return (h ? h + ' h' : '') + (m ? (h ? ' ' : '') + m + ' min' : '') + (mins > 0 ? ' ahead' : ' behind');
  }
  function sky(hour) {
    if (hour >= 6 && hour < 8) return 'dawn';
    if (hour >= 8 && hour < 17) return 'day';
    if (hour >= 17 && hour < 20) return 'dusk';
    return 'night';
  }

  /* ---------- Clocks tab ---------- */

  let shift = 0; // minutes from now, from the Plan a time slider
  const moment = () => new Date(Date.now() + shift * 60000);

  function renderClocks() {
    const list = $('clocks');
    list.replaceChildren(...state.cities.map((c, i) => {
      const row = el('li', 'wc-row' + (c.zone === HOME ? ' is-home' : ''));
      row.dataset.i = i;
      const name = el('div', 'wc-name');
      name.append(el('span', 'wc-city', c.name), el('span', 'wc-sub'));
      const tools = el('div', 'wc-tools');
      const up = el('button', '', '↑');
      up.type = 'button';
      up.disabled = i === 0;
      up.setAttribute('aria-label', 'Move ' + c.name + ' up');
      up.addEventListener('click', () => { [state.cities[i - 1], state.cities[i]] = [state.cities[i], state.cities[i - 1]]; remember(); renderAll(); });
      const del = el('button', 'wc-del', '×');
      del.type = 'button';
      del.setAttribute('aria-label', 'Remove ' + c.name);
      del.disabled = state.cities.length <= 1;
      del.addEventListener('click', () => { state.cities.splice(i, 1); remember(); renderAll(); });
      const big = el('button', 'wc-solo');
      big.type = 'button';
      big.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
      big.setAttribute('aria-label', 'Show ' + c.name + ' full screen');
      big.title = 'Full screen';
      big.addEventListener('click', () => showOne(i, true));
      tools.append(up, big, del);
      row.append(el('span', 'wc-sky'), name, el('div', 'wc-time'), tools);
      return row;
    }));
    tick();
  }

  function tick() {
    const now = moment();
    const home = parts(now, HOME);
    const homeOffset = offsetMinutes(now, HOME);
    $('clocks').querySelectorAll('.wc-row').forEach((row) => {
      const c = state.cities[Number(row.dataset.i)];
      if (!c) return;
      const p = parts(now, c.zone);
      const t = clockText(p, false);
      const timeBox = row.querySelector('.wc-time');
      const text = t.time + (t.ampm ? '|' + t.ampm : '');
      if (timeBox.dataset.t !== text) {
        timeBox.dataset.t = text;
        timeBox.replaceChildren(t.time, ...(t.ampm ? [el('small', '', t.ampm)] : []));
      }
      const sub = (c.zone === HOME ? 'Your time · ' : '') + dayWord(p, home) + ' · ' + (c.zone === HOME ? p.wd + ' ' + p.d + ' ' + monthName(p.mo) : diffText(offsetMinutes(now, c.zone) - homeOffset));
      const subBox = row.querySelector('.wc-sub');
      if (subBox.textContent !== sub) subBox.textContent = sub;
      row.querySelector('.wc-sky').className = 'wc-sky is-' + sky(p.h);
      row.querySelector('.wc-sky').title = sky(p.h)[0].toUpperCase() + sky(p.h).slice(1);
    });
    if (stage.isOpen()) tickStage();
  }
  const monthName = (m) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];

  // Plan a time: the slider moves every clock by half-hour steps, up to a day either way.
  function setShift(steps) {
    shift = steps * 30;
    $('shift').value = steps;
    $('now').hidden = !shift;
    if (!shift) $('shift-text').textContent = 'Slide to see the time in every city earlier or later.';
    else {
      const p = parts(moment(), HOME);
      const h = Math.floor(Math.abs(shift) / 60), m = Math.abs(shift) % 60;
      $('shift-text').textContent = (h ? h + ' h ' : '') + (m ? m + ' min ' : '') + (shift > 0 ? 'from now' : 'ago') + ': ' + plain(p) + ' ' + dayWord(p, parts(new Date(), HOME)).toLowerCase() + ' your time.';
    }
    tick();
  }
  $('shift').addEventListener('input', () => setShift(Number($('shift').value)));
  $('now').addEventListener('click', () => setShift(0));

  // Adding cities
  function search() {
    const q = $('search').value.trim().toLowerCase();
    const box = $('results');
    if (!q) { box.replaceChildren(); return; }
    const have = new Set(state.cities.map((c) => c.name + '|' + c.zone));
    const matches = CATALOGUE.filter((c) => c.name.toLowerCase().includes(q) || c.zone.toLowerCase().replace(/_/g, ' ').includes(q))
      .sort((a, b) => (b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q)) || a.name.localeCompare(b.name))
      .slice(0, 8);
    const now = new Date();
    const homeOffset = offsetMinutes(now, HOME);
    box.replaceChildren(...(matches.length ? matches.map((c) => {
      const b = el('button');
      b.type = 'button';
      const added = have.has(c.name + '|' + c.zone);
      b.append(c.name + (added ? ' (added)' : ''), el('span', '', plain(parts(now, c.zone)) + ' · ' + diffText(offsetMinutes(now, c.zone) - homeOffset)));
      b.disabled = added;
      b.addEventListener('click', () => {
        state.cities.push({ zone: c.zone, name: c.name });
        remember();
        $('search').value = '';
        search();
        renderAll();
        $('search').focus();
      });
      const li = el('li');
      li.append(b);
      return li;
    }) : [el('li', 'note', 'No city found. Try a nearby big city in the same time zone.')]));
  }
  $('search').addEventListener('input', search);
  $('search').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const first = $('results').querySelector('button:not(:disabled)'); if (first) { e.preventDefault(); first.click(); } }
  });

  /* ---------- Meeting finder ---------- */

  let picked = null; // hour column 0 to 23
  const dateBox = $('meet-date');
  const isoDate = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  dateBox.value = isoDate(new Date());

  function chosenDay() {
    const [y, m, d] = (dateBox.value || isoDate(new Date())).split('-').map(Number);
    return { y, m, d };
  }
  // Each column is one hour of the chosen day, in your own time.
  const columnTime = (h) => { const { y, m, d } = chosenDay(); return new Date(y, m - 1, d, h); };

  function kind(p) {
    const hour = p.h + p.mi / 60;
    const weekend = p.wd === 'Sat' || p.wd === 'Sun';
    if (hour >= 9 && hour < 17 && !weekend) return 'work';
    if (hour >= 7 && hour < 22) return 'awake';
    return 'night';
  }

  function renderMeet() {
    const grid = $('grid');
    const home = parts(columnTime(12), HOME);
    const cols = [];
    for (let h = 0; h < 24; h++) {
      const at = columnTime(h);
      cols.push(state.cities.map((c) => { const p = parts(at, c.zone); return { p, kind: kind(p) }; }));
    }
    const score = cols.map((col) => col.reduce((s, x) => s + (x.kind === 'work' ? 2 : x.kind === 'awake' ? 1 : 0), 0));
    const allWork = cols.map((col) => col.every((x) => x.kind === 'work'));
    const cells = [el('div', 'wc-label', '')];
    for (let h = 0; h < 24; h++) {
      const head = el('button', 'wc-col-head' + (allWork[h] ? ' is-best' : '') + (picked === h ? ' is-picked' : ''), state.format === '24' ? String(h).padStart(2, '0') : ((h + 11) % 12 + 1) + (h < 12 ? 'a' : 'p'));
      head.type = 'button';
      head.setAttribute('aria-label', plain({ h, mi: 0 }) + ' your time');
      head.addEventListener('click', () => pick(h));
      cells.push(head);
    }
    state.cities.forEach((c, i) => {
      const label = el('div', 'wc-label');
      label.append(c.name, el('small', '', c.zone === HOME ? 'Your time' : diffText(offsetMinutes(columnTime(12), c.zone) - offsetMinutes(columnTime(12), HOME))));
      cells.push(label);
      for (let h = 0; h < 24; h++) {
        const { p, kind: k } = cols[h][i];
        const hourText = state.format === '24' ? String(p.h).padStart(2, '0') : String((p.h + 11) % 12 + 1) + (p.h < 12 ? 'a' : 'p');
        const cell = el('button', 'wc-cell is-' + k + (picked === h ? ' is-picked' : ''));
        cell.type = 'button';
        cell.append(hourText);
        const dayShift = dayNumber(p) - dayNumber(home);
        const extra = (p.mi ? ':' + String(p.mi).padStart(2, '0') : '') + (dayShift ? (dayShift > 0 ? ' +1d' : ' −1d') : '');
        if (extra) cell.append(el('small', '', extra.trim()));
        cell.setAttribute('aria-label', c.name + ': ' + plain(p) + ', ' + p.wd + (k === 'work' ? ', working hours' : k === 'night' ? ', night' : ''));
        cell.addEventListener('click', () => pick(h));
        cells.push(cell);
      }
    });
    grid.replaceChildren(...cells);

    // Summary: the best hours, in your time.
    const best = Math.max(...score);
    const goodCols = [];
    for (let h = 0; h < 24; h++) if (allWork[h]) goodCols.push(h);
    const ranges = (hours) => {
      const out = [];
      hours.forEach((h) => { const last = out[out.length - 1]; if (last && last[1] === h) last[1] = h + 1; else out.push([h, h + 1]); });
      return out.map(([a, b]) => plain({ h: a, mi: 0 }) + ' to ' + plain({ h: b % 24, mi: 0 })).join(', ');
    };
    let summary;
    if (state.cities.length < 2) summary = 'Add another city on the Clocks tab to compare.';
    else if (goodCols.length) summary = 'Everyone is in working hours ' + ranges(goodCols) + ', your time.';
    else {
      const nearest = [];
      for (let h = 0; h < 24; h++) if (score[h] === best) nearest.push(h);
      summary = 'No hour is inside working hours for everyone. Closest: ' + ranges(nearest) + ', your time.';
    }
    $('meet-summary').textContent = summary;
    renderPicked();
  }

  function pick(h) {
    picked = picked === h ? null : h;
    renderMeet();
  }

  function renderPicked() {
    const box = $('picked');
    if (picked === null) { box.hidden = true; return; }
    const at = columnTime(picked);
    const home = parts(at, HOME);
    $('picked-title').textContent = home.wd + ' ' + home.d + ' ' + monthName(home.mo) + ', ' + plain(home) + ' your time';
    $('picked-list').replaceChildren(...state.cities.map((c) => {
      const p = parts(at, c.zone);
      const li = el('li');
      li.append(el('span', '', c.name), el('strong', '', plain(p) + ' ' + p.wd + ' ' + p.d + ' ' + monthName(p.mo)));
      return li;
    }));
    box.hidden = false;
  }

  $('copy-picked').addEventListener('click', async () => {
    const at = columnTime(picked);
    const text = state.cities.map((c) => { const p = parts(at, c.zone); return c.name + ': ' + plain(p) + ', ' + p.wd + ' ' + p.d + ' ' + monthName(p.mo); }).join('\n');
    const btn = $('copy-picked');
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied!'; } catch (_) { btn.textContent = 'Couldn’t copy'; }
    setTimeout(() => { btn.textContent = 'Copy times'; }, 2000);
  });
  dateBox.addEventListener('change', () => { picked = null; renderMeet(); });

  /* ---------- Big screen ---------- */

  const stage = window.V3Stage.setup({ stage: $('stage'), title: 'World clocks', onOpen: () => renderStage(), onClose: () => { solo = null; } });

  function layout(n) {
    const box = $('stage-clocks').getBoundingClientRect();
    const w = box.width || window.innerWidth, h = box.height || window.innerHeight * 0.85;
    let best = { cols: 1, rows: 1, size: 0 };
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const size = Math.min(w / cols, h / rows);
      if (size > best.size) best = { cols, rows, size };
    }
    return best;
  }

  const NS = 'http://www.w3.org/2000/svg';
  function face() {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 200 200');
    svg.setAttribute('class', 'wc-face');
    svg.setAttribute('aria-hidden', 'true');
    let html = '<circle class="rim" cx="100" cy="100" r="96"/>';
    for (let i = 0; i < 60; i++) {
      const major = i % 5 === 0;
      const a = (i / 60) * Math.PI * 2;
      const r1 = major ? 78 : 86, r2 = 92;
      html += '<line class="tick' + (major ? ' major' : '') + '" x1="' + (100 + Math.sin(a) * r1).toFixed(1) + '" y1="' + (100 - Math.cos(a) * r1).toFixed(1)
        + '" x2="' + (100 + Math.sin(a) * r2).toFixed(1) + '" y2="' + (100 - Math.cos(a) * r2).toFixed(1) + '"/>';
    }
    html += '<line class="h" x1="100" y1="100" x2="100" y2="52"/><line class="m" x1="100" y1="100" x2="100" y2="30"/>'
      + '<line class="s" x1="100" y1="114" x2="100" y2="24"/><circle class="pin" cx="100" cy="100" r="5"/>';
    svg.innerHTML = html;
    return svg;
  }

  let solo = null; // index of the one city shown on the big screen, or null for all of them

  function showOne(i, full) {
    solo = i;
    if (stage.isOpen()) renderStage();
    else stage.open();
    // Clicking the button counts as a tap, so the browser lets it go straight to full screen.
    if (full && window.V3Stage.canFull() && !document.fullscreenElement) stage.fullScreen();
  }

  function renderStage() {
    const box = $('stage-clocks');
    if (solo !== null && !state.cities[solo]) solo = null;
    const shown = solo === null ? state.cities.map((c, i) => i) : [solo];
    $('stage').querySelector('.stage-title').textContent = solo === null ? 'World clocks' : state.cities[solo].name;
    box.classList.toggle('is-solo', solo !== null);
    const { cols, rows } = layout(shown.length);
    box.style.setProperty('--cols', cols);
    box.style.setProperty('--rows', rows);
    box.replaceChildren(...shown.map((i) => {
      const c = state.cities[i];
      const tile = el('div', 'wc-tile');
      tile.dataset.i = i;
      // Tap a clock to show just that one; tap again to see them all.
      tile.addEventListener('click', () => { solo = solo === null ? i : null; renderStage(); });
      tile.append(face(), el('div', 'wc-tile-city', c.name), el('div', 'wc-tile-time'), el('div', 'wc-tile-day'));
      return tile;
    }));
    tickStage();
  }

  function tickStage() {
    const now = moment();
    const home = parts(now, HOME);
    $('stage-clocks').querySelectorAll('.wc-tile').forEach((tile) => {
      const c = state.cities[Number(tile.dataset.i)];
      if (!c) return;
      const p = parts(now, c.zone);
      const sec = p.s;
      const set = (cls, deg) => tile.querySelector('.' + cls).setAttribute('transform', 'rotate(' + deg.toFixed(2) + ' 100 100)');
      set('h', ((p.h % 12) + p.mi / 60) * 30);
      set('m', (p.mi + sec / 60) * 6);
      set('s', sec * 6);
      const t = clockText(p, false);
      tile.querySelector('.wc-tile-time').replaceChildren(t.time, ...(t.ampm ? [el('small', '', t.ampm)] : []));
      tile.querySelector('.wc-tile-day').textContent = dayWord(p, home) + ', ' + p.wd + ' ' + p.d + ' ' + monthName(p.mo);
      tile.classList.toggle('is-night-tile', sky(p.h) === 'night');
    });
  }
  window.addEventListener('resize', () => { if (stage.isOpen()) renderStage(); });
  $('open-stage').addEventListener('click', () => { solo = null; stage.open(); });

  /* ---------- Start ---------- */

  function renderAll() {
    renderClocks();
    renderMeet();
    if (stage.isOpen()) renderStage();
  }

  window.V3Play.segmented($('format'), state.format, (v) => { state.format = v; remember(); renderAll(); if (shift) setShift(shift / 30); });
  setupTabs(KEY + '-tab', (name) => { if (name === 'meet') renderMeet(); });

  // Tick on the second, so the clocks change together with the real seconds.
  function loop() {
    tick();
    setTimeout(loop, 1000 - (Date.now() % 1000) + 5);
  }

  window.V3Keys.add([
    { keys: ['b'], label: 'B', does: 'Show clocks on the big screen', when: () => !stage.isOpen(), run: () => { stage.open(); return true; } },
    { keys: ['/'], label: '/', does: 'Search for a city', focus: '#search' },
    { keys: ['n'], label: 'N', does: 'Back to now', run: () => { if (!shift) return false; setShift(0); return true; } },
    { keys: ['f'], label: 'F', does: 'Full screen, on the big screen', when: () => stage.isOpen(), run: () => { stage.fullScreen(); return true; } },
  ]);

  window.V3Keys.howTo({
    id: 'worldclock',
    title: 'World Clock',
    steps: [
      'Search to add cities. Use the arrow to move a city up, and × to remove it.',
      'Plan a time: slide to see what time it will be in every city later, or was earlier.',
      'Meeting finder shows a day hour by hour. Bright green is working hours, 9 to 5 on weekdays.',
      'A green hour at the top means everyone is at work then. Tap any hour to see it in every city and copy the times.',
      'Big screen shows large clocks, ready for a class projector or TV. Tap a clock there to show just that one.',
      'To show one city full screen straight away, use the full-screen button on its row.',
    ],
    tip: 'Pick a date in the meeting finder when the clocks change for summer time, and the hours shift to match.',
  });

  renderAll();
  loop();
})();
