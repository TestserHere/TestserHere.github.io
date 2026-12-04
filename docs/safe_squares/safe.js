/* Safe Squares: open every square that isn't a trap. Numbers say how many traps touch a square. */

(function () {
  'use strict';

  const { $, read, write, el, formatDuration } = window.V3Tools;
  const Play = window.V3Play;

  const LEVELS = {
    easy: { size: 9, traps: 10 },
    medium: { size: 12, traps: 24 },
    hard: { size: 16, traps: 44 },
  };
  const KEY = 'v3-safesquares';
  const saved = read(KEY, {});
  const prefs = {
    level: LEVELS[saved.level] ? saved.level : 'easy',
    tapMode: saved.tapMode === 'flag' ? 'flag' : 'open',
    stats: saved.stats || {}, // level -> { played, won, best }
  };
  const remember = () => write(KEY, prefs);

  let size, traps, trap, open, flag, numbers, started, over, opened, timer, startTime, cursor;
  const cells = [];

  const neighbours = (i) => {
    const r = Math.floor(i / size), c = i % size, out = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < size && cc >= 0 && cc < size) out.push(rr * size + cc);
    }
    return out;
  };

  /* ---------- New game ---------- */

  function newGame() {
    ({ size, traps } = LEVELS[prefs.level]);
    trap = new Array(size * size).fill(false);
    open = new Array(size * size).fill(false);
    flag = new Array(size * size).fill(false);
    numbers = new Array(size * size).fill(0);
    started = false;
    over = false;
    opened = 0;
    cursor = Math.floor(size / 2) * size + Math.floor(size / 2);
    stopTimer();
    $('time').textContent = '0:00';
    $('result').hidden = true;
    const board = $('board');
    board.style.setProperty('--size', size);
    board.classList.remove('is-over');
    cells.length = 0;
    const rows = [];
    for (let r = 0; r < size; r++) {
      const row = el('div');
      row.setAttribute('role', 'row');
      row.style.display = 'contents';
      for (let c = 0; c < size; c++) {
        const i = r * size + c;
        const cell = el('button', 'ss-cell');
        cell.type = 'button';
        cell.setAttribute('role', 'gridcell');
        cell.tabIndex = i === cursor ? 0 : -1;
        cell.dataset.i = i;
        cells.push(cell);
        row.appendChild(cell);
      }
      rows.push(row);
    }
    board.replaceChildren(...rows);
    cells.forEach(label);
    showCount();
    showStats();
  }

  // Traps are placed on the first tap, away from that square and its neighbours, so the first tap always opens an area.
  function placeTraps(first) {
    const keepClear = new Set([first, ...neighbours(first)]);
    const spots = [];
    for (let i = 0; i < size * size; i++) if (!keepClear.has(i)) spots.push(i);
    Play.shuffle(spots).slice(0, traps).forEach((i) => { trap[i] = true; });
    for (let i = 0; i < size * size; i++) numbers[i] = neighbours(i).filter((n) => trap[n]).length;
    started = true;
    startTime = Date.now();
    timer = setInterval(tick, 250);
    const s = stats();
    s.played++;
    remember();
    showStats();
  }

  function tick() { $('time').textContent = formatDuration(Math.floor((Date.now() - startTime) / 1000)); }
  function stopTimer() { clearInterval(timer); timer = null; }

  /* ---------- Moves ---------- */

  function reveal(i) {
    if (over || open[i] || flag[i]) return;
    if (!started) placeTraps(i);
    if (trap[i]) { lose(i); return; }
    // Open this square, and spread out from any square with no traps around it.
    const stack = [i];
    while (stack.length) {
      const j = stack.pop();
      if (open[j] || flag[j]) continue;
      open[j] = true;
      opened++;
      paint(j);
      if (numbers[j] === 0) neighbours(j).forEach((n) => { if (!open[n] && !trap[n]) stack.push(n); });
    }
    Play.tone(520, 30, { type: 'triangle', volume: 0.08 });
    if (opened === size * size - traps) win();
  }

  // Tapping an open number whose traps are all flagged opens the rest of its neighbours.
  function chord(i) {
    if (over || !open[i] || !numbers[i]) return;
    const around = neighbours(i);
    if (around.filter((n) => flag[n]).length !== numbers[i]) {
      Play.vibrate(20);
      return;
    }
    around.forEach((n) => { if (!over && !open[n] && !flag[n]) reveal(n); });
  }

  function toggleFlag(i) {
    if (over || open[i]) return;
    flag[i] = !flag[i];
    paint(i);
    showCount();
    Play.tone(flag[i] ? 760 : 380, 40, { type: 'triangle', volume: 0.08 });
    Play.vibrate(15);
  }

  function act(i, wantFlag) {
    if (over) return;
    if (open[i]) { chord(i); return; }
    if (wantFlag) toggleFlag(i); else reveal(i);
  }

  /* ---------- Ending ---------- */

  function stats() {
    if (!prefs.stats[prefs.level]) prefs.stats[prefs.level] = { played: 0, won: 0, best: null };
    return prefs.stats[prefs.level];
  }

  function finish(won) {
    over = true;
    stopTimer();
    $('board').classList.add('is-over');
    const seconds = Math.floor((Date.now() - startTime) / 1000);
    $('time').textContent = formatDuration(seconds);
    return seconds;
  }

  function win() {
    const seconds = finish(true);
    const s = stats();
    s.won++;
    const record = s.best === null || seconds < s.best;
    if (record) s.best = seconds;
    remember();
    // Flag the traps that were left, to show the finished board.
    trap.forEach((t, i) => { if (t && !flag[i]) { flag[i] = true; paint(i); } });
    showCount();
    showStats();
    $('result-title').textContent = 'Cleared!';
    $('result-text').textContent = 'You found every safe square in ' + formatDuration(seconds) + (record ? '. A new best time!' : '.');
    $('result').hidden = false;
    Play.sounds.win();
    Play.vibrate([40, 40, 120]);
  }

  function lose(i) {
    finish(false);
    trap.forEach((t, j) => {
      if (t && !flag[j]) cells[j].classList.add('is-open', 'is-trap');
      if (!t && flag[j]) cells[j].classList.add('is-wrong');
    });
    cells[i].classList.add('is-boom');
    cells.forEach(label);
    $('result-title').textContent = 'Boom!';
    const left = size * size - traps - opened;
    $('result-text').textContent = 'That one was a trap. ' + left + (left === 1 ? ' safe square was' : ' safe squares were') + ' left.';
    $('result').hidden = false;
    showStats();
    Play.sounds.bad();
    Play.vibrate([80, 40, 80]);
  }

  /* ---------- Drawing ---------- */

  function paint(i) {
    const cell = cells[i];
    cell.classList.toggle('is-open', open[i]);
    cell.classList.toggle('is-flag', flag[i] && !open[i]);
    cell.classList.toggle('has-number', open[i] && numbers[i] > 0);
    cell.textContent = open[i] && numbers[i] ? String(numbers[i]) : '';
    if (open[i] && numbers[i]) cell.dataset.n = numbers[i]; else delete cell.dataset.n;
    label(cell, i);
  }

  function label(cell, i) {
    if (typeof cell === 'number') { i = cell; cell = cells[i]; }
    const where = 'Row ' + (Math.floor(i / size) + 1) + ', column ' + (i % size + 1) + ': ';
    let what = 'hidden';
    if (cell.classList.contains('is-trap')) what = 'trap';
    else if (open[i]) what = numbers[i] ? numbers[i] + (numbers[i] === 1 ? ' trap' : ' traps') + ' nearby' : 'clear';
    else if (flag[i]) what = 'flagged';
    cell.setAttribute('aria-label', where + what);
  }

  function showCount() { $('left').textContent = traps - flag.filter(Boolean).length; }

  function showStats() {
    const s = prefs.stats[prefs.level] || { played: 0, won: 0, best: null };
    $('stat-won').textContent = s.won;
    $('stat-played').textContent = s.played;
    $('stat-best').textContent = s.best === null ? '–' : formatDuration(s.best);
  }

  function moveCursor(to, focus) {
    cells[cursor].tabIndex = -1;
    cursor = to;
    cells[cursor].tabIndex = 0;
    if (focus) cells[cursor].focus();
  }

  /* ---------- Input ---------- */

  const board = $('board');
  const cellOf = (target) => target.closest && target.closest('.ss-cell');
  let press = null; // a press and hold flags the square

  board.addEventListener('pointerdown', (e) => {
    const cell = cellOf(e.target);
    if (!cell || e.button !== 0) return;
    const i = Number(cell.dataset.i);
    press = { i, held: false, timer: setTimeout(() => { press.held = true; if (!open[i]) toggleFlag(i); }, 420) };
  });
  const cancelPress = () => { if (press) clearTimeout(press.timer); };
  board.addEventListener('pointerup', cancelPress);
  board.addEventListener('pointercancel', () => { cancelPress(); press = null; });
  board.addEventListener('pointerleave', cancelPress);
  board.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus where it is, so Enter doesn't press a square by surprise

  board.addEventListener('click', (e) => {
    const cell = cellOf(e.target);
    if (!cell) return;
    const i = Number(cell.dataset.i);
    if (press && press.held && press.i === i) { press = null; return; }
    press = null;
    moveCursor(i, false);
    act(i, e.detail > 0 && prefs.tapMode === 'flag');
  });

  board.addEventListener('contextmenu', (e) => {
    const cell = cellOf(e.target);
    if (!cell) return;
    e.preventDefault();
    cancelPress();
    if (press && press.held) { press = null; return; }
    press = null;
    const i = Number(cell.dataset.i);
    moveCursor(i, false);
    if (open[i]) chord(i); else toggleFlag(i);
  });

  board.addEventListener('keydown', (e) => {
    const cell = cellOf(e.target);
    if (!cell) return;
    const r = Math.floor(cursor / size), c = cursor % size;
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (step) {
      e.preventDefault();
      const rr = Math.min(size - 1, Math.max(0, r + step[0]));
      const cc = Math.min(size - 1, Math.max(0, c + step[1]));
      moveCursor(rr * size + cc, true);
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      e.stopPropagation();
      if (open[cursor]) chord(cursor); else toggleFlag(cursor);
    }
  });

  $('new-game').addEventListener('click', newGame);
  $('again').addEventListener('click', newGame);

  Play.segmented($('level'), prefs.level, (v) => { prefs.level = v; remember(); newGame(); });
  Play.segmented($('tap-mode'), prefs.tapMode, (v) => { prefs.tapMode = v; remember(); });

  window.V3Keys.add([
    { keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], label: 'Arrows', does: 'Move around the board', run: () => { cells[cursor].focus(); return true; } },
    { keys: ['Enter', ' '], label: 'Enter or Space', does: 'Open the square', run: () => { cells[cursor].focus(); act(cursor, false); return true; } },
    { keys: ['f'], label: 'F', does: 'Flag or unflag the square', run: () => { cells[cursor].focus(); if (open[cursor]) chord(cursor); else toggleFlag(cursor); return true; } },
    { keys: ['n'], label: 'N', does: 'New game', run: () => { newGame(); return true; } },
    { keys: ['t'], label: 'T', does: 'Switch between tap to open and tap to flag', press: () => '#tap-mode [data-value="' + (prefs.tapMode === 'open' ? 'flag' : 'open') + '"]' },
  ]);

  window.V3Keys.howTo({
    id: 'safesquares',
    title: 'Safe Squares',
    steps: [
      'Some squares hide traps. Open all the other squares to win.',
      'Your first tap is always safe.',
      'A number shows how many traps touch that square, including corners.',
      'Think a square is a trap? Flag it: right-click, press and hold, or switch to Tap to flag.',
      'When a number has all its traps flagged, tap it to open every square around it.',
    ],
    tip: 'Look for a 1 touching only one hidden square: that square must be a trap.',
  });

  newGame();
})();
