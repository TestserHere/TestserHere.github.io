/* Minesweeper: dig every square that isn't a mine. Numbers tell you how many mines touch a square. */

(function () {
  'use strict';

  const { $, read, write, el } = window.V3Tools;
  const Play = window.V3Play;

  // Hard is wide on a computer and turned on its side on a phone.
  const LEVELS = {
    easy: { cols: 9, rows: 9, mines: 10, max: 72 },
    medium: { cols: 16, rows: 16, mines: 40, max: 52 },
    hard: { cols: 30, rows: 16, mines: 99, max: 46 },
  };
  const KEY = 'v3-minesweeper';
  const saved = read(KEY, {});
  const prefs = {
    level: LEVELS[saved.level] ? saved.level : 'easy',
    sound: saved.sound !== false,
    stats: saved.stats || {},
  };
  const remember = () => write(KEY, prefs);

  let cols, rows, mines, mine, open, flag, count, started, over, dug, timer, startTime, flagMode = false, cursor = 0;
  const cells = [];

  const nb = (i) => {
    const r = Math.floor(i / cols), c = i % cols, out = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) out.push(rr * cols + cc);
    }
    return out;
  };

  const sound = (...a) => { if (prefs.sound) Play.tone(...a); };

  /* ---------- New game ---------- */

  function newGame() {
    const L = LEVELS[prefs.level];
    const narrow = innerWidth() < 620;
    cols = L.cols; rows = L.rows; mines = L.mines;
    if (narrow && cols > rows) [cols, rows] = [rows, cols];
    const n = cols * rows;
    mine = new Array(n).fill(false);
    open = new Array(n).fill(false);
    flag = new Array(n).fill(false);
    count = new Array(n).fill(0);
    started = false; over = false; dug = 0;
    cursor = Math.floor(rows / 2) * cols + Math.floor(cols / 2);
    clearInterval(timer);
    $('time').textContent = '000';
    $('end').hidden = true;
    const field = $('field');
    field.classList.remove('is-over');
    field.style.setProperty('--cols', cols);
    cells.length = 0;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < n; i++) {
      const cell = el('div', 'ms-cell' + (((Math.floor(i / cols) + i % cols) % 2) ? ' is-alt' : ''));
      cell.dataset.i = i;
      cell.setAttribute('role', 'gridcell');
      cell.tabIndex = i === cursor ? 0 : -1;
      cells.push(cell);
      frag.appendChild(cell);
    }
    field.replaceChildren(frag);
    cells.forEach((c, i) => label(i));
    size();
    showFlags();
    showStats();
  }

  // The page's width inside its padding.
  function innerWidth() {
    const wrap = $('game').parentElement;
    const st = getComputedStyle(wrap);
    return wrap.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
  }

  // Squares as big as fit the screen, up to a comfortable size.
  function size() {
    const width = innerWidth();
    // On a computer the whole field fits on screen; on a phone it fills the width and the page scrolls.
    const height = width < 620 ? Infinity : Math.max(window.innerHeight - 190, 320);
    const cell = Math.max(18, Math.floor(Math.min(LEVELS[prefs.level].max, width / cols, height / rows)));
    $('field').style.setProperty('--cell', cell + 'px');
    const fx = $('fx');
    fx.width = cols * cell * devicePixelRatio;
    fx.height = rows * cell * devicePixelRatio;
  }

  // Mines go down after the first dig, never on or next to it, so the first dig always opens an area.
  function lay(first) {
    const keep = new Set([first, ...nb(first)]);
    const spots = [];
    for (let i = 0; i < cols * rows; i++) if (!keep.has(i)) spots.push(i);
    Play.shuffle(spots).slice(0, mines).forEach((i) => { mine[i] = true; });
    for (let i = 0; i < cols * rows; i++) count[i] = nb(i).filter((j) => mine[j]).length;
    started = true;
    startTime = Date.now();
    timer = setInterval(() => { $('time').textContent = String(Math.min(999, Math.floor((Date.now() - startTime) / 1000))).padStart(3, '0'); }, 250);
    stats().played++;
    remember();
    showStats();
  }

  /* ---------- Digging and flagging ---------- */

  function dig(i) {
    if (over || open[i] || flag[i]) return;
    if (!started) lay(i);
    if (mine[i]) { lose(i); return; }
    // Open outwards from squares with no mines around them, a ring at a time, so it ripples.
    const opened = [];
    const queue = [i];
    const seen = new Set(queue);
    while (queue.length) {
      const j = queue.shift();
      if (open[j] || flag[j]) continue;
      open[j] = true;
      dug++;
      opened.push(j);
      if (count[j] === 0) nb(j).forEach((k) => { if (!seen.has(k) && !open[k] && !mine[k]) { seen.add(k); queue.push(k); } });
    }
    const origin = cells[i];
    opened.forEach((j, n) => {
      const d = Math.hypot(Math.floor(j / cols) - Math.floor(i / cols), j % cols - i % cols);
      const delay = Math.min(d * 18, 400);
      if (opened.length > 1 && delay) setTimeout(() => paint(j, true), delay); else paint(j, true);
      if (n < 24) setTimeout(() => clods(j), Math.min(delay, 300));
    });
    void origin;
    sound(opened.length > 6 ? 300 : 420, opened.length > 6 ? 120 : 50, { type: 'triangle', volume: 0.12 });
    Play.vibrate(10);
    if (dug === cols * rows - mines) win();
  }

  // Clicking a number whose mines are all flagged digs every other square around it.
  function chord(i) {
    if (over || !open[i] || !count[i]) return;
    const around = nb(i);
    if (around.filter((j) => flag[j]).length !== count[i]) {
      around.forEach((j) => { if (!open[j] && !flag[j]) { cells[j].style.filter = 'brightness(1.25)'; setTimeout(() => { cells[j].style.filter = ''; }, 160); } });
      return;
    }
    around.forEach((j) => { if (!over && !open[j] && !flag[j]) dig(j); });
  }

  function toggleFlag(i) {
    if (over || open[i]) return;
    if (!flag[i] && flag.filter(Boolean).length >= mines) { $('flags').parentElement.animate([{ transform: 'scale(1.3)' }, { transform: 'scale(1)' }], 250); }
    flag[i] = !flag[i];
    paint(i);
    if (flag[i]) { cells[i].classList.remove('is-planted'); void cells[i].offsetWidth; cells[i].classList.add('is-planted'); }
    showFlags();
    sound(flag[i] ? 760 : 360, 45, { type: 'triangle', volume: 0.1 });
    Play.vibrate(15);
  }

  function act(i, wantFlag) {
    if (over) return;
    if (open[i]) chord(i);
    else if (wantFlag) toggleFlag(i);
    else dig(i);
  }

  /* ---------- The end ---------- */

  function stats() {
    if (!prefs.stats[prefs.level]) prefs.stats[prefs.level] = { played: 0, won: 0, best: null, streak: 0 };
    return prefs.stats[prefs.level];
  }

  function stopClock() {
    clearInterval(timer);
    over = true;
    $('field').classList.add('is-over');
    return Math.floor((Date.now() - startTime) / 1000);
  }

  function win() {
    const seconds = stopClock();
    const s = stats();
    s.won++;
    s.streak = (s.streak || 0) + 1;
    const record = s.best === null || seconds < s.best;
    if (record) s.best = seconds;
    remember();
    showStats();
    // Flags pop up on every mine.
    let k = 0;
    mine.forEach((m, i) => { if (m && !flag[i]) { flag[i] = true; setTimeout(() => { paint(i); cells[i].classList.add('is-planted'); }, 30 * k++); } });
    showFlags();
    sound(660, 120, { type: 'triangle', volume: 0.15 });
    setTimeout(() => { if (prefs.sound) Play.sounds.win(); }, 150);
    Play.vibrate([40, 40, 120]);
    setTimeout(() => showEnd(record ? 'New best time!' : 'You win!', seconds, s.best), Math.min(900, 30 * k + 400));
  }

  function lose(i) {
    stopClock();
    const s = stats();
    s.streak = 0;
    remember();
    showStats();
    cells[i].classList.add('is-boom');
    open[i] = true;
    paint(i);
    cells[i].classList.add('is-mine');
    $('field').classList.add('is-shake');
    setTimeout(() => $('field').classList.remove('is-shake'), 450);
    sound(110, 400, { type: 'sawtooth', volume: 0.2 });
    Play.vibrate([90, 50, 90]);
    // The other mines show up one by one, nearest first; wrong flags get a cross.
    const rest = [];
    mine.forEach((m, j) => { if (m && j !== i && !flag[j]) rest.push(j); });
    const dist = (j) => Math.hypot(Math.floor(j / cols) - Math.floor(i / cols), j % cols - i % cols);
    rest.sort((a, b) => dist(a) - dist(b));
    const gap = Math.max(12, Math.min(70, 1400 / Math.max(rest.length, 1)));
    rest.forEach((j, n) => setTimeout(() => {
      cells[j].classList.add('is-mine');
      label(j);
      if (n % 3 === 0) sound(150 + Math.random() * 80, 60, { type: 'square', volume: 0.05 });
    }, 250 + n * gap));
    flag.forEach((f, j) => { if (f && !mine[j]) cells[j].classList.add('is-wrong'); });
    setTimeout(() => showEnd('Game over', null, s.best), 450 + rest.length * gap + 300);
  }

  const clockText = (s) => (s === null || s === undefined ? '–' : s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + String(s % 60).padStart(2, '0') + 's');

  function showEnd(title, seconds, best) {
    if (!over) return;
    $('end-title').textContent = title;
    $('end-time').textContent = clockText(seconds);
    $('end-best').textContent = clockText(best);
    $('end').hidden = false;
    $('again').focus({ preventScroll: true });
  }

  /* ---------- Drawing ---------- */

  function paint(i, fresh) {
    const cell = cells[i];
    cell.classList.toggle('is-open', open[i]);
    cell.classList.toggle('is-flag', flag[i] && !open[i]);
    if (!flag[i]) cell.classList.remove('is-planted');
    cell.classList.toggle('has-n', open[i] && count[i] > 0 && !mine[i]);
    if (open[i] && count[i] && !mine[i]) { cell.textContent = count[i]; cell.dataset.n = count[i]; } else { cell.textContent = ''; delete cell.dataset.n; }
    if (fresh) { cell.classList.remove('is-dug'); void cell.offsetWidth; cell.classList.add('is-dug'); }
    edges(i);
    nb(i).forEach(edges);
    label(i);
  }

  // A dug square gets a soft edge where it meets the grass, so the holes look dug in.
  function edges(i) {
    const cell = cells[i];
    if (!open[i]) { cell.style.boxShadow = ''; return; }
    const r = Math.floor(i / cols), c = i % cols;
    const grass = (rr, cc) => rr >= 0 && rr < rows && cc >= 0 && cc < cols && !open[rr * cols + cc];
    const w = 'calc(var(--cell) * 0.08)';
    const parts = [];
    if (grass(r - 1, c)) parts.push('inset 0 ' + w + ' 0 #5e9a3e');
    if (grass(r, c - 1)) parts.push('inset ' + w + ' 0 0 #5e9a3e');
    if (grass(r, c + 1)) parts.push('inset calc(' + w + ' * -1) 0 0 #5e9a3e');
    if (grass(r + 1, c)) parts.push('inset 0 calc(' + w + ' * -1) 0 #5e9a3e');
    cell.style.boxShadow = parts.join(', ');
  }

  function label(i) {
    const cell = cells[i];
    let what = 'covered';
    if (cell.classList.contains('is-mine')) what = 'mine';
    else if (open[i]) what = count[i] ? count[i] + (count[i] === 1 ? ' mine' : ' mines') + ' nearby' : 'clear';
    else if (flag[i]) what = 'flagged';
    cell.setAttribute('aria-label', 'Row ' + (Math.floor(i / cols) + 1) + ', column ' + (i % cols + 1) + ': ' + what);
  }

  function showFlags() { $('flags').textContent = mines - flag.filter(Boolean).length; }

  function showStats() {
    const s = prefs.stats[prefs.level] || { played: 0, won: 0, streak: 0 };
    $('stat-won').textContent = s.won;
    $('stat-played').textContent = s.played;
    $('stat-streak').textContent = s.streak || 0;
  }

  /* ---------- Bits of soil flying up ---------- */

  const fx = $('fx');
  const ctx = fx.getContext && fx.getContext('2d');
  const bits = [];
  let raf = null;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clods(i) {
    if (!ctx || reduce) return;
    const cell = parseFloat(getComputedStyle($('field')).getPropertyValue('--cell')) * devicePixelRatio;
    const x = (i % cols + 0.5) * cell, y = (Math.floor(i / cols) + 0.5) * cell;
    for (let k = 0; k < 3; k++) {
      bits.push({ x, y, vx: (Math.random() - 0.5) * cell * 0.25, vy: -cell * (0.12 + Math.random() * 0.14), size: cell * (0.08 + Math.random() * 0.08), life: 1,
        colour: ['#7ec55a', '#72b84f', '#5e9a3e', '#c9a46c'][Math.floor(Math.random() * 4)], g: cell * 0.018 });
    }
    if (!raf) raf = requestAnimationFrame(step);
  }

  function step() {
    ctx.clearRect(0, 0, fx.width, fx.height);
    for (let k = bits.length - 1; k >= 0; k--) {
      const b = bits[k];
      b.x += b.vx; b.y += b.vy; b.vy += b.g; b.life -= 0.03;
      if (b.life <= 0 || b.y > fx.height) { bits.splice(k, 1); continue; }
      ctx.globalAlpha = Math.min(1, b.life * 1.5);
      ctx.fillStyle = b.colour;
      ctx.fillRect(b.x - b.size / 2, b.y - b.size / 2, b.size, b.size);
    }
    ctx.globalAlpha = 1;
    raf = bits.length ? requestAnimationFrame(step) : null;
  }

  /* ---------- Input ---------- */

  const field = $('field');
  const cellOf = (t) => t.closest && t.closest('.ms-cell');
  let press = null; // press and hold places a flag

  field.addEventListener('pointerdown', (e) => {
    const cell = cellOf(e.target);
    if (!cell || e.button !== 0) return;
    const i = Number(cell.dataset.i);
    press = { i, held: false, timer: setTimeout(() => { if (press && !open[i]) { press.held = true; toggleFlag(i); } }, 400) };
  });
  const letGo = () => { if (press) clearTimeout(press.timer); };
  field.addEventListener('pointerup', letGo);
  field.addEventListener('pointerleave', letGo);
  field.addEventListener('pointercancel', () => { letGo(); press = null; });
  field.addEventListener('mousedown', (e) => e.preventDefault()); // keeps Enter from pressing a square by surprise

  field.addEventListener('click', (e) => {
    const cell = cellOf(e.target);
    if (!cell) return;
    const i = Number(cell.dataset.i);
    if (press && press.held && press.i === i) { press = null; return; }
    press = null;
    moveCursor(i, false);
    act(i, flagMode);
  });

  field.addEventListener('contextmenu', (e) => {
    const cell = cellOf(e.target);
    if (!cell) return;
    e.preventDefault();
    letGo();
    if (press && press.held) { press = null; return; }
    press = null;
    const i = Number(cell.dataset.i);
    moveCursor(i, false);
    if (open[i]) chord(i); else toggleFlag(i);
  });

  function moveCursor(i, focus) {
    if (cells[cursor]) cells[cursor].tabIndex = -1;
    cursor = i;
    cells[cursor].tabIndex = 0;
    if (focus) cells[cursor].focus();
  }

  field.addEventListener('keydown', (e) => {
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (step) {
      e.preventDefault();
      const r = Math.min(rows - 1, Math.max(0, Math.floor(cursor / cols) + step[0]));
      const c = Math.min(cols - 1, Math.max(0, cursor % cols + step[1]));
      moveCursor(r * cols + c, true);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault(); e.stopPropagation();
      act(cursor, false);
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault(); e.stopPropagation();
      if (open[cursor]) chord(cursor); else toggleFlag(cursor);
    }
  });

  function setTool(flagging) {
    flagMode = flagging;
    $('tool').setAttribute('aria-pressed', String(flagging));
    $('tool-label').textContent = flagging ? 'Flag' : 'Dig';
  }
  $('tool').addEventListener('click', (e) => { setTool(!flagMode); if (e.detail > 0) e.currentTarget.blur(); });
  $('sound').setAttribute('aria-pressed', String(prefs.sound));
  $('sound').addEventListener('click', (e) => {
    prefs.sound = !prefs.sound;
    remember();
    $('sound').setAttribute('aria-pressed', String(prefs.sound));
    $('sound').setAttribute('aria-label', prefs.sound ? 'Sound on' : 'Sound off');
    if (e.detail > 0) e.currentTarget.blur();
  });

  $('level').value = prefs.level;
  $('level').addEventListener('change', () => {
    if (started && !over && !confirm('Start a new game? This one will be lost.')) { $('level').value = prefs.level; return; }
    prefs.level = $('level').value;
    remember();
    setTool(false);
    newGame();
    $('level').blur();
  });
  $('again').addEventListener('click', () => { setTool(false); newGame(); });

  // Turning a phone or resizing the window: resize squares, and rebuild Hard if it should turn.
  let lastNarrow = null;
  window.addEventListener('resize', () => {
    const narrow = innerWidth() < 620;
    if (prefs.level === 'hard' && lastNarrow !== null && narrow !== lastNarrow && !started) newGame();
    else size();
    lastNarrow = narrow;
  });

  window.V3Keys.add([
    { keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], label: 'Arrows', does: 'Move around the field', run: () => { cells[cursor].focus(); return true; } },
    { keys: ['Enter', ' '], label: 'Enter or Space', does: 'Dig the square', run: () => { if (over) return false; cells[cursor].focus(); act(cursor, false); return true; } },
    { keys: ['f'], label: 'F', does: 'Flag the square', run: () => { if (over) return false; cells[cursor].focus(); if (open[cursor]) chord(cursor); else toggleFlag(cursor); return true; } },
    { keys: ['t'], label: 'T', does: 'Switch between Dig and Flag', run: () => { setTool(!flagMode); return true; } },
    { keys: ['n'], label: 'N', does: 'New game', run: () => { if (started && !over && !confirm('Start a new game?')) return true; setTool(false); newGame(); return true; } },
  ]);

  window.V3Keys.howTo({
    id: 'minesweeper',
    title: 'Minesweeper',
    steps: [
      'Dig every square that doesn’t hide a mine. Your first dig is always safe.',
      'A number shows how many mines touch that square, corners included.',
      'Sure a square has a mine? Flag it: right-click, press and hold, or switch to Flag in the green bar.',
      'Click a number when all its mines are flagged to dig every square around it.',
      'Pick Easy, Medium or Hard at the top left. Your best times are kept.',
    ],
    tip: 'A 1 touching just one covered square means that square is a mine.',
  });

  lastNarrow = innerWidth() < 620;
  newGame();
})();
