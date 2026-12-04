/* Score Keeper: players or teams, plus and minus, undo, a score to play to, and a big-screen view. */

(function () {
  'use strict';

  const { $, read, write, el } = window.V3Tools;
  const Play = window.V3Play;

  const COLOURS = ['#ff453a', '#0a84ff', '#30a14e', '#ff9f0a', '#bf5af2', '#14b8a6', '#ff375f', '#6366f1', '#a16207', '#64748b', '#db2777', '#0891b2'];
  const TEAM_NAMES = ['Red', 'Blue', 'Green', 'Orange', 'Purple', 'Teal'];
  const KEY = 'v3-scorekeeper';
  const MAX_PLAYERS = 12;

  const saved = read(KEY, {});
  const state = {
    players: Array.isArray(saved.players) ? saved.players : [],
    history: Array.isArray(saved.history) ? saved.history.slice(-200) : [],
    step: [1, 2, 5, 10].includes(saved.step) ? saved.step : 1,
    goal: saved.goal === 'low' ? 'low' : 'high',
    target: Number(saved.target) > 0 ? Number(saved.target) : null,
    nextId: saved.nextId || 1,
    won: saved.won || null, // id of the player who reached the target, so it's only announced once
  };
  const remember = () => write(KEY, state);
  const byId = (id) => state.players.find((p) => p.id === id);

  /* ---------- Changing scores ---------- */

  function freeColour() {
    const used = new Set(state.players.map((p) => p.colour));
    return COLOURS.find((c) => !used.has(c)) || COLOURS[state.players.length % COLOURS.length];
  }

  function addPlayer(name, colour) {
    if (state.players.length >= MAX_PLAYERS) return null;
    const player = { id: state.nextId++, name: name.trim().slice(0, 24) || 'Player ' + (state.players.length + 1), colour: colour || freeColour(), score: 0 };
    state.players.push(player);
    remember();
    return player;
  }

  function change(id, delta) {
    const p = byId(id);
    if (!p || !delta) return;
    p.score += delta;
    state.history.push({ id, delta, at: Date.now() });
    if (state.history.length > 200) state.history.shift();
    remember();
    Play.tone(delta > 0 ? 660 + Math.min(delta, 10) * 20 : 330, 60, { type: 'triangle', volume: 0.12 });
    render({ bump: id, delta });
    checkTarget(p);
  }

  function undo() {
    const last = state.history.pop();
    if (!last) return false;
    const p = byId(last.id);
    if (p) p.score -= last.delta;
    if (state.won && !reachedTarget(byId(state.won))) state.won = null;
    remember();
    render({ bump: last.id, delta: -last.delta });
    return true;
  }

  function reachedTarget(p) {
    if (!p || !state.target) return false;
    return p.score >= state.target;
  }

  // With a score to play to, the first to reach it wins. (In lowest-wins games, reaching it means you're out, and whoever is lowest wins.)
  function checkTarget(p) {
    if (!state.target || state.won || p.score < state.target) return;
    state.won = p.id;
    remember();
    let winner = p;
    let line = 'reached ' + state.target + ' first';
    if (state.goal === 'low') {
      winner = ranked()[0];
      line = p.name + ' reached ' + state.target + '. Lowest score wins';
    }
    showWinner(winner, line);
  }

  function ranked() {
    return state.players.slice().sort((a, b) => (state.goal === 'high' ? b.score - a.score : a.score - b.score));
  }

  // Leaders: everyone tied for the best score, as long as someone has scored.
  function leaders() {
    if (state.players.length < 2 || state.players.every((p) => p.score === state.players[0].score)) return [];
    const best = ranked()[0].score;
    return state.players.filter((p) => p.score === best);
  }

  /* ---------- Main page ---------- */

  function renderList() {
    const lead = new Set(leaders().map((p) => p.id));
    const list = $('players');
    // Keep a name box that's being typed in, so re-drawing doesn't steal the cursor.
    const active = document.activeElement;
    const editing = active && active.classList.contains('sk-name') ? Number(active.closest('.sk-row').dataset.id) : null;
    list.replaceChildren(...state.players.map((p) => {
      const row = el('li', 'sk-row' + (lead.has(p.id) ? ' is-leader' : ''));
      row.dataset.id = p.id;
      row.style.setProperty('--c', p.colour);
      const dot = el('span', 'sk-dot');
      const name = el('input', 'sk-name');
      name.value = p.name;
      name.maxLength = 24;
      name.setAttribute('aria-label', 'Name');
      name.addEventListener('input', () => { p.name = name.value.slice(0, 24); remember(); renderStage(); });
      name.addEventListener('blur', () => { if (!p.name.trim()) { p.name = 'Player ' + (state.players.indexOf(p) + 1); name.value = p.name; remember(); renderStage(); } });
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
      const score = el('span', 'sk-score', String(p.score));
      score.setAttribute('aria-live', 'polite');
      const minus = el('button', 'sk-pm', '−');
      minus.type = 'button';
      minus.setAttribute('aria-label', 'Take ' + state.step + ' from ' + p.name);
      minus.addEventListener('click', () => change(p.id, -state.step));
      const plus = el('button', 'sk-pm is-plus', '+');
      plus.type = 'button';
      plus.setAttribute('aria-label', 'Add ' + state.step + ' to ' + p.name);
      plus.addEventListener('click', () => change(p.id, state.step));
      const remove = el('button', 'sk-remove', '×');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove ' + p.name);
      remove.addEventListener('click', () => {
        if (p.score !== 0 && !confirm('Remove ' + p.name + '? Their score of ' + p.score + ' will be lost.')) return;
        state.players = state.players.filter((x) => x !== p);
        state.history = state.history.filter((h) => h.id !== p.id);
        if (state.won === p.id) state.won = null;
        remember();
        render();
      });
      row.append(dot, name, score, minus, plus, remove);
      return row;
    }));
    if (editing !== null) {
      const box = list.querySelector('.sk-row[data-id="' + editing + '"] .sk-name');
      if (box) { const at = active.selectionStart; box.focus(); try { box.setSelectionRange(at, at); } catch (_) { /* fine */ } }
    }
    $('empty').hidden = state.players.length > 0;
    const top = leaders();
    $('leader-note').textContent = top.length === 1 ? top[0].name + ' is winning' : top.length > 1 ? 'Tied at the top' : '';
    $('undo').disabled = !state.history.length;
    $('add-form').hidden = state.players.length >= MAX_PLAYERS;
    $('quick').hidden = state.players.length > 0;
    renderHistory();
  }

  function renderHistory() {
    const recent = state.history.slice(-8).reverse();
    $('history-group').hidden = !recent.length;
    $('history').replaceChildren(...recent.map((h) => {
      const p = byId(h.id);
      const li = el('li');
      const who = el('strong', '', p ? p.name : 'Removed');
      li.append(who, el('span', '', (h.delta > 0 ? '+' : '−') + Math.abs(h.delta)));
      return li;
    }));
  }

  /* ---------- Big screen ---------- */

  const stage = window.V3Stage.setup({
    stage: $('stage'),
    title: 'Scores',
    onOpen: () => renderStage(),
  });

  function layout(n) {
    // Pick the grid that gives the biggest tiles for this many players on this screen.
    const box = $('tiles').getBoundingClientRect();
    const w = box.width || window.innerWidth, h = box.height || window.innerHeight * 0.8;
    let best = { cols: 1, rows: 1, size: 0 };
    for (let cols = 1; cols <= Math.max(1, n); cols++) {
      const rows = Math.ceil(n / cols);
      const size = Math.min(w / cols, (h / rows) * 1.3);
      if (size > best.size) best = { cols, rows, size };
    }
    return best;
  }

  function renderStage(bump) {
    if (!stage.isOpen()) return;
    const tiles = $('tiles');
    const n = state.players.length;
    const { cols, rows } = layout(n);
    tiles.style.setProperty('--cols', cols);
    tiles.style.setProperty('--rows', rows);
    const lead = new Set(leaders().map((p) => p.id));
    if (!n) {
      tiles.replaceChildren(el('div', 'sk-stage-empty', 'Add players or teams to show their scores here.'));
      return;
    }
    tiles.replaceChildren(...state.players.map((p, i) => {
      const tile = el('div', 'sk-tile');
      tile.style.setProperty('--c', p.colour);
      tile.dataset.id = p.id;
      if (i < 9) tile.append(el('span', 'sk-tile-key keys-only', String(i + 1)));
      if (lead.has(p.id)) tile.append(el('span', 'sk-tile-badge', lead.size > 1 ? 'Tied' : 'Leading'));
      tile.append(el('div', 'sk-tile-name', p.name));
      const score = el('div', 'sk-tile-score' + (bump && bump.bump === p.id ? ' is-bump' : ''), String(p.score));
      tile.append(score);
      if (bump && bump.bump === p.id) {
        const f = el('div', 'sk-float', (bump.delta > 0 ? '+' : '−') + Math.abs(bump.delta));
        tile.append(f);
        setTimeout(() => f.remove(), 950);
      }
      const buttons = el('div', 'sk-tile-buttons');
      const minus = el('button', '', '−');
      minus.type = 'button';
      minus.setAttribute('aria-label', 'Take ' + state.step + ' from ' + p.name);
      minus.addEventListener('click', () => change(p.id, -state.step));
      const plus = el('button', '', '+');
      plus.type = 'button';
      plus.setAttribute('aria-label', 'Add ' + state.step + ' to ' + p.name);
      plus.addEventListener('click', () => change(p.id, state.step));
      buttons.append(minus, plus);
      tile.append(buttons);
      return tile;
    }));
    const banner = $('stage-banner');
    const top = leaders();
    const goalText = state.target ? 'Playing to ' + state.target : '';
    const leadText = top.length === 1 ? top[0].name + ' is winning' : top.length > 1 ? 'Tied at the top' : '';
    banner.textContent = [leadText, goalText].filter(Boolean).join(' · ');
    banner.hidden = !banner.textContent;
  }

  window.addEventListener('resize', () => renderStage());

  function render(bump) {
    renderList();
    renderStage(bump);
  }

  /* ---------- Winner ---------- */

  function showWinner(p, line) {
    const box = $('win');
    const card = el('div', 'sk-win-card');
    card.style.setProperty('--c', p.colour);
    const ok = el('button', '', 'Keep playing');
    ok.type = 'button';
    ok.addEventListener('click', hideWinner);
    card.append(el('p', '', line), el('h2', '', p.name + ' wins!'), ok);
    box.replaceChildren(card);
    box.hidden = false;
    ok.focus();
    Play.sounds.win();
    Play.vibrate([40, 40, 120]);
  }
  function hideWinner() { $('win').hidden = true; }
  $('win').addEventListener('click', (e) => { if (e.target === $('win')) hideWinner(); });

  /* ---------- Controls ---------- */

  $('add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const box = $('add-name');
    if (addPlayer(box.value)) { box.value = ''; render(); }
    box.focus();
  });

  $('quick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-teams]');
    if (!b) return;
    const n = Number(b.dataset.teams);
    for (let i = 0; i < n; i++) addPlayer(TEAM_NAMES[i] + ' team', ['#ff453a', '#0a84ff', '#30a14e', '#ff9f0a', '#bf5af2', '#14b8a6'][i]);
    render();
  });

  $('undo').addEventListener('click', undo);
  $('reset').addEventListener('click', () => {
    if (!state.players.some((p) => p.score) || !confirm('Set every score back to 0?')) return;
    state.players.forEach((p) => { p.score = 0; });
    state.history = [];
    state.won = null;
    remember();
    render();
  });
  $('clear').addEventListener('click', () => {
    if (state.players.length && !confirm('Remove every player and score?')) return;
    state.players = [];
    state.history = [];
    state.won = null;
    remember();
    render();
  });

  const target = $('target');
  target.value = state.target || '';
  target.addEventListener('change', () => {
    const v = Math.round(Number(target.value));
    state.target = v > 0 ? Math.min(v, 100000) : null;
    target.value = state.target || '';
    state.won = null;
    remember();
    render();
  });

  Play.segmented($('step'), String(state.step), (v) => { state.step = Number(v); remember(); render(); });
  Play.segmented($('goal'), state.goal, (v) => { state.goal = v; remember(); render(); });
  $('open-stage').addEventListener('click', () => stage.open());

  /* ---------- Keys ---------- */

  // On the big screen: 1 to 9 add points to that tile, Shift with a number takes them away.
  document.addEventListener('keydown', (e) => {
    if (!stage.isOpen() || e.ctrlKey || e.metaKey || e.altKey || !$('win').hidden) return;
    const m = /^Digit([1-9])$/.exec(e.code) || /^Numpad([1-9])$/.exec(e.code);
    if (m) {
      const p = state.players[Number(m[1]) - 1];
      if (p) { e.preventDefault(); change(p.id, e.shiftKey ? -state.step : state.step); }
      return;
    }
    if (e.key === 'u' || e.key === 'U') { e.preventDefault(); undo(); }
    else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); stage.fullScreen(); }
  });

  window.V3Keys.add([
    // The big screen has its own keys (below the list), so these only work on the main page.
    { keys: ['b'], label: 'B', does: 'Show on the big screen', when: () => !stage.isOpen(), run: () => { stage.open(); return true; } },
    { keys: ['u'], label: 'U', does: 'Undo the last change', when: () => !stage.isOpen(), run: () => undo() },
    { keys: ['a'], label: 'A', does: 'Add a player or team', when: () => !stage.isOpen(), focus: '#add-name' },
  ]);

  window.V3Keys.howTo({
    id: 'scorekeeper',
    title: 'Score Keeper',
    steps: [
      'Add players or teams, or tap a quick choice like 4 teams. Tap a name to change it.',
      'Use + and − to change scores. Points per tap sets how much each tap is worth.',
      'Set a score to play to if you like: the first to reach it wins.',
      'Show on big screen fills the screen with big, colourful scores. Use Full screen on a class projector or TV.',
      'On the big screen, keys 1 to 9 add points to each tile, and Shift with a number takes them away.',
    ],
    tip: 'Made a mistake? Undo takes back the last change, as many times as you need.',
  });

  render();
})();
