/* Chess: play the computer or a friend on the same device. */

(function () {
  'use strict';

  const { $, read, write, el } = window.V3Tools;
  const Play = window.V3Play;
  const E = window.ChessEngine;

  const KEY = 'v3-chess';
  const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  const NAMES = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
  const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const LEVELS = { easy: { depth: 1, noise: 180, time: 600 }, medium: { depth: 3, noise: 30, time: 900 }, hard: { depth: 8, time: 1600 } };

  const saved = read(KEY, {});
  const prefs = {
    mode: saved.mode === 'two' ? 'two' : 'cpu',
    level: LEVELS[saved.level] ? saved.level : 'medium',
    side: saved.side === 'b' ? 'b' : 'w',
    flipped: !!saved.flipped,
  };

  let pos, history, legal, result, picked = null, thinking = null, hintTimer = null, focusSq = 52;

  /* ---------- Game state ---------- */

  function remember() {
    write(KEY, Object.assign({}, prefs, { moves: history.map((h) => h.uci), result }));
  }

  function newGame() {
    pos = E.fromFen(E.START);
    history = [];
    result = null;
    picked = null;
    cancelThinking();
    legal = E.legalMoves(pos);
    remember();
    render();
    maybeComputer();
  }

  // Saved games are kept as a list of moves and played back on load.
  function load() {
    pos = E.fromFen(E.START);
    history = [];
    for (const u of Array.isArray(saved.moves) ? saved.moves : []) {
      const moves = E.legalMoves(pos);
      const m = E.fromUci(pos, u, moves);
      if (!m) break;
      history.push({ fen: E.toFen(pos), uci: u, san: E.san(pos, m, moves), move: m });
      E.make(pos, m);
    }
    legal = E.legalMoves(pos);
    result = saved.result && typeof saved.result === 'object' ? saved.result : null;
    if (!result) result = gameOver();
  }

  const human = (colour) => prefs.mode === 'two' || colour === prefs.side;
  const sideName = (c) => (c === 'w' ? 'White' : 'Black');
  const bottomColour = () => { const base = prefs.mode === 'cpu' ? prefs.side : 'w'; return prefs.flipped ? E.other(base) : base; };

  function gameOver() {
    const key = (fen) => fen.split(' ').slice(0, 4).join(' ');
    if (!legal.length) {
      if (E.inCheck(pos)) {
        const winner = E.other(pos.turn);
        return { title: 'Checkmate', text: winnerText(winner) + ' by checkmate.', winner };
      }
      return { title: 'Stalemate', text: sideName(pos.turn) + ' has no legal moves but isn’t in check, so it’s a draw.' };
    }
    if (E.insufficient(pos)) return { title: 'Draw', text: 'Neither side has enough pieces left to checkmate.' };
    if (pos.half >= 100) return { title: 'Draw', text: '50 moves each without a capture or a pawn move.' };
    const now = key(E.toFen(pos));
    if (history.filter((h) => key(h.fen) === now).length >= 2) return { title: 'Draw', text: 'The same position came up three times.' };
    return null;
  }

  function winnerText(winner) {
    if (prefs.mode === 'cpu') return winner === prefs.side ? 'You win' : 'The computer wins';
    return sideName(winner) + ' wins';
  }

  function play(m, fromComputer) {
    const capture = !!pos.board[m.to] || m.flag === 'ep';
    const entry = { fen: E.toFen(pos), uci: E.uci(m), san: E.san(pos, m, legal), move: m };
    E.make(pos, m);
    history.push(entry);
    legal = E.legalMoves(pos);
    picked = null;
    clearHint();
    result = gameOver();
    remember();
    render();
    // Sounds: a soft tap for a move, a knock for a capture, a ping for check.
    if (result) {
      if (result.winner && human(result.winner) && prefs.mode === 'cpu') { Play.sounds.win(); Play.vibrate([40, 40, 120]); }
      else if (result.winner) Play.sounds.bad();
      else Play.tone(440, 200, { type: 'sine', volume: 0.15 });
    } else if (E.inCheck(pos)) Play.tone(880, 120, { type: 'triangle', volume: 0.18 });
    else if (capture) Play.tone(220, 70, { type: 'square', volume: 0.08 });
    else Play.tone(fromComputer ? 360 : 420, 45, { type: 'triangle', volume: 0.12 });
    if (capture || E.inCheck(pos)) Play.vibrate(20);
    maybeComputer();
  }

  /* ---------- The computer ---------- */

  let worker = null, ticket = 0;
  try { worker = new Worker('engine.js'); } catch (_) { worker = null; }
  const waiting = {};
  if (worker) {
    worker.onmessage = (e) => { const done = waiting[e.data.id]; delete waiting[e.data.id]; if (done) done(e.data.move); };
    worker.onerror = () => { worker = null; };
  }

  function ask(fen, options) {
    const id = ++ticket;
    return new Promise((resolve) => {
      if (worker) {
        waiting[id] = resolve;
        worker.postMessage({ id, fen, options });
      } else {
        setTimeout(() => { const r = E.search(E.fromFen(fen), options); resolve(r && E.uci(r.move)); }, 30);
      }
    }).then((move) => ({ id, move }));
  }

  function maybeComputer() {
    if (result || human(pos.turn)) return;
    const started = Date.now();
    const fen = E.toFen(pos);
    const job = ask(fen, LEVELS[prefs.level]);
    thinking = job;
    render();
    job.then(({ move }) => {
      if (thinking !== job || E.toFen(pos) !== fen) return; // undone or a new game since
      // A short pause, so the computer's reply doesn't land the same instant you let go.
      setTimeout(() => {
        if (thinking !== job) return;
        thinking = null;
        const m = E.fromUci(pos, move, legal) || legal[0];
        if (m) play(m, true);
      }, Math.max(0, 380 - (Date.now() - started)));
    });
  }

  function cancelThinking() { thinking = null; }

  function hint() {
    if (result || thinking || !human(pos.turn)) return;
    $('status').textContent = 'Looking for a good move';
    $('status').classList.add('is-thinking');
    const fen = E.toFen(pos);
    ask(fen, { depth: 6, time: 900 }).then(({ move }) => {
      if (E.toFen(pos) !== fen) return;
      const m = E.fromUci(pos, move, legal);
      clearHint();
      if (m) {
        picked = m.from;
        hintTimer = { from: m.from, to: m.to };
        setTimeout(() => { if (hintTimer && hintTimer.to === m.to) { hintTimer = null; render(); } }, 3500);
      }
      render();
    });
  }
  function clearHint() { hintTimer = null; }

  function undo() {
    if (!history.length) return;
    cancelThinking();
    // Against the computer, go back to your own turn.
    do {
      const last = history.pop();
      pos = E.fromFen(last.fen);
    } while (history.length && prefs.mode === 'cpu' && !human(pos.turn));
    legal = E.legalMoves(pos);
    result = null;
    picked = null;
    clearHint();
    remember();
    render();
    maybeComputer();
  }

  /* ---------- Drawing ---------- */

  const squares = [];
  function buildBoard() {
    const board = $('board');
    for (let d = 0; d < 64; d++) {
      const b = el('button', 'ch-sq');
      b.type = 'button';
      b.setAttribute('role', 'gridcell');
      squares.push(b);
      board.appendChild(b);
    }
  }

  const sqAt = (d) => (bottomColour() === 'w' ? d : 63 - d);
  const displayOf = (sq) => (bottomColour() === 'w' ? sq : 63 - sq);

  function pieceNode(p) {
    const n = el('span', 'ch-piece is-' + E.colourOf(p), GLYPH[p.toLowerCase()] + '︎');
    n.setAttribute('aria-hidden', 'true');
    return n;
  }

  function render() {
    const targets = picked === null ? [] : legal.filter((m) => m.from === picked).map((m) => m.to);
    const last = history.length ? history[history.length - 1].move : null;
    const checkSq = E.inCheck(pos) ? pos.board.indexOf(pos.turn === 'w' ? 'K' : 'k') : -1;
    const bottom = bottomColour();
    squares.forEach((b, d) => {
      const sq = sqAt(d);
      const r = sq >> 3, c = sq & 7;
      const p = pos.board[sq];
      b.dataset.sq = sq;
      b.className = 'ch-sq' + ((r + c) % 2 ? ' is-dark' : '') + (last && (last.from === sq || last.to === sq) ? ' is-last' : '')
        + (picked === sq ? ' is-picked' : '') + (targets.includes(sq) ? ' is-target' : '') + (p ? ' has-piece' : '') + (sq === checkSq ? ' is-check' : '')
        + (hintTimer && (hintTimer.from === sq || hintTimer.to === sq) ? ' is-hint' : '');
      const kids = [];
      if (p) kids.push(pieceNode(p));
      if ((d >> 3) === 7) { const f = el('span', 'ch-coord is-file', 'abcdefgh'[c]); f.setAttribute('aria-hidden', 'true'); kids.push(f); }
      if ((d & 7) === 0) { const f = el('span', 'ch-coord is-rank', String(8 - r)); f.setAttribute('aria-hidden', 'true'); kids.push(f); }
      b.replaceChildren(...kids);
      b.tabIndex = sq === focusSq ? 0 : -1;
      b.setAttribute('aria-label', E.sqName(sq) + (p ? ', ' + sideName(E.colourOf(p)).toLowerCase() + ' ' + NAMES[p.toLowerCase()] : ', empty')
        + (targets.includes(sq) ? ', you can move here' : '') + (picked === sq ? ', selected' : ''));
    });
    renderPlayers(bottom);
    renderStatus();
    renderMoves();
    const busy = !!thinking;
    $('undo').disabled = !history.length;
    $('hint').disabled = !!result || busy || !human(pos.turn);
    $('resign').disabled = !!result || (!history.length && prefs.mode === 'cpu');
    $('result').hidden = !result;
    if (result) {
      $('result-title').textContent = result.title;
      $('result-text').textContent = result.text;
    }
    $('cpu-options').hidden = prefs.mode !== 'cpu';
  }

  function renderPlayers(bottom) {
    // Captured pieces: the pieces each side has taken, and who is ahead on material.
    const full = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    const count = { w: {}, b: {} };
    pos.board.forEach((p) => { if (p) { const c = E.colourOf(p), t = p.toLowerCase(); count[c][t] = (count[c][t] || 0) + 1; } });
    const material = (c) => Object.keys(full).reduce((s, t) => s + (count[c][t] || 0) * VALUE[t], 0);
    const lead = material('w') - material('b');
    const fill = (barColour, nameId, takenId, barId) => {
      const them = E.other(barColour);
      const who = prefs.mode === 'cpu' ? (barColour === prefs.side ? 'You' : 'Computer · ' + prefs.level[0].toUpperCase() + prefs.level.slice(1)) : sideName(barColour);
      $(nameId).textContent = who;
      $(barId).style.setProperty('--dot', barColour === 'w' ? '#fff' : '#262626');
      $(barId).classList.toggle('is-turn', !result && pos.turn === barColour);
      const taken = [];
      ['q', 'r', 'b', 'n', 'p'].forEach((t) => {
        const gone = Math.max(0, full[t] - (count[them][t] || 0));
        for (let i = 0; i < gone; i++) taken.push(el('span', '', GLYPH[t] + '︎'));
      });
      const up = barColour === 'w' ? lead : -lead;
      if (up > 0) taken.push(el('span', 'ch-up', '+' + up));
      $(takenId).replaceChildren(...taken);
    };
    fill(E.other(bottom), 'top-name', 'top-taken', 'top-bar');
    fill(bottom, 'bottom-name', 'bottom-taken', 'bottom-bar');
  }

  function renderStatus() {
    const s = $('status');
    s.classList.toggle('is-thinking', !!thinking);
    if (result) s.textContent = result.title;
    else if (thinking) s.textContent = 'Computer is thinking';
    else {
      const check = E.inCheck(pos) ? 'Check! ' : '';
      if (prefs.mode === 'cpu') s.textContent = check + 'Your move';
      else s.textContent = check + sideName(pos.turn) + ' to move';
    }
  }

  function renderMoves() {
    const list = $('moves');
    const items = [];
    for (let i = 0; i < history.length; i += 2) {
      const li = el('li');
      li.append(el('span', 'n', (i / 2 + 1) + '.'), el('span', 'm' + (i === history.length - 1 ? ' is-latest' : ''), history[i].san),
        el('span', 'm' + (i + 1 === history.length - 1 ? ' is-latest' : ''), history[i + 1] ? history[i + 1].san : ''));
      items.push(li);
    }
    list.replaceChildren(...items);
    list.scrollTop = list.scrollHeight;
    $('moves-empty').hidden = history.length > 0;
  }

  /* ---------- Moving pieces ---------- */

  const canMove = () => !result && !thinking && human(pos.turn);

  function tapSquare(sq) {
    if (!canMove()) return;
    const p = pos.board[sq];
    if (picked !== null && picked !== sq) {
      const options = legal.filter((m) => m.from === picked && m.to === sq);
      if (options.length) { choose(options); return; }
    }
    if (p && E.colourOf(p) === pos.turn && picked !== sq) picked = sq;
    else picked = null;
    render();
  }

  // A pawn reaching the far side picks its new piece.
  function choose(options) {
    if (options.length === 1) { play(options[0]); return; }
    const row = $('promo-row');
    row.replaceChildren(...['q', 'r', 'b', 'n'].map((t) => {
      const b = el('button');
      b.type = 'button';
      b.setAttribute('aria-label', NAMES[t]);
      b.append(pieceNode(pos.turn === 'w' ? t.toUpperCase() : t));
      b.addEventListener('click', () => { $('promo').hidden = true; play(options.find((m) => m.promo === t)); });
      return b;
    }));
    $('promo').hidden = false;
    row.querySelector('button').focus();
  }
  $('promo').addEventListener('click', (e) => { if (e.target === $('promo')) { $('promo').hidden = true; picked = null; render(); } });

  // Tap a piece then a square, or drag the piece there.
  const board = $('board');
  let drag = null;
  board.addEventListener('pointerdown', (e) => {
    const sqEl = e.target.closest('.ch-sq');
    if (!sqEl || e.button !== 0) return;
    e.preventDefault();
    const sq = Number(sqEl.dataset.sq);
    const p = pos.board[sq];
    drag = { sq, x: e.clientX, y: e.clientY, moved: false, ghost: null, own: canMove() && p && E.colourOf(p) === pos.turn };
    board.setPointerCapture(e.pointerId);
  });
  board.addEventListener('pointermove', (e) => {
    if (!drag || !drag.own) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      picked = drag.sq;
      render();
      const size = squares[0].getBoundingClientRect().width;
      drag.ghost = el('div', 'ch-ghost');
      drag.ghost.style.width = drag.ghost.style.height = size + 'px';
      drag.ghost.append(pieceNode(pos.board[drag.sq]));
      document.body.appendChild(drag.ghost);
      squares[displayOf(drag.sq)].classList.add('is-dragging');
    }
    drag.ghost.style.left = e.clientX + 'px';
    drag.ghost.style.top = e.clientY + 'px';
  });
  function endDrag(e, cancelled) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.ghost) d.ghost.remove();
    if (!d.moved) { if (!cancelled) tapSquare(d.sq); return; }
    const under = !cancelled && document.elementFromPoint(e.clientX, e.clientY);
    const target = under && under.closest && under.closest('.ch-sq');
    const to = target ? Number(target.dataset.sq) : -1;
    const options = legal.filter((m) => m.from === d.sq && m.to === to);
    if (options.length && canMove()) choose(options);
    else render();
  }
  board.addEventListener('pointerup', (e) => endDrag(e, false));
  board.addEventListener('pointercancel', (e) => endDrag(e, true));

  // Keyboard: arrows move around the board, Enter or Space picks up and puts down.
  board.addEventListener('click', (e) => {
    if (e.detail !== 0) return; // mouse and touch are handled above
    const sqEl = e.target.closest('.ch-sq');
    if (sqEl) { focusSq = Number(sqEl.dataset.sq); tapSquare(focusSq); squares[displayOf(focusSq)].focus(); }
  });
  board.addEventListener('keydown', (e) => {
    const step = { ArrowUp: -8, ArrowDown: 8, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    let d = displayOf(focusSq);
    if ((step === -1 && (d & 7) === 0) || (step === 1 && (d & 7) === 7) || d + step < 0 || d + step > 63) return;
    d += step;
    focusSq = sqAt(d);
    squares.forEach((b) => { b.tabIndex = -1; });
    squares[d].tabIndex = 0;
    squares[d].focus();
  });

  /* ---------- Buttons and settings ---------- */

  function confirmRestart() {
    return !history.length || result || confirm('Start a new game? This game will be lost.');
  }

  $('new-game').addEventListener('click', () => { if (confirmRestart()) newGame(); });
  $('again').addEventListener('click', newGame);
  $('undo').addEventListener('click', undo);
  $('hint').addEventListener('click', hint);
  $('flip').addEventListener('click', () => { prefs.flipped = !prefs.flipped; remember(); render(); });
  $('resign').addEventListener('click', () => {
    if (result || !confirm('Resign this game?')) return;
    const loser = prefs.mode === 'cpu' ? prefs.side : pos.turn;
    cancelThinking();
    result = { title: 'Resigned', text: (prefs.mode === 'cpu' ? 'You resigned. The computer wins.' : sideName(loser) + ' resigned. ' + sideName(E.other(loser)) + ' wins.'), winner: E.other(loser) };
    remember();
    render();
    Play.sounds.bad();
  });

  const modeCtl = Play.segmented($('mode'), prefs.mode, (v) => {
    if (!confirmRestart()) { modeCtl(prefs.mode); return; }
    prefs.mode = v; prefs.flipped = false; newGame();
  });
  const sideCtl = Play.segmented($('side'), prefs.side, (v) => {
    if (!confirmRestart()) { sideCtl(prefs.side); return; }
    prefs.side = v; prefs.flipped = false; newGame();
  });
  // The level can change mid-game: the computer just plays differently from its next move.
  Play.segmented($('level'), prefs.level, (v) => { prefs.level = v; remember(); render(); });

  window.V3Keys.add([
    { keys: ['u'], label: 'U', does: 'Undo', press: '#undo' },
    { keys: ['h'], label: 'H', does: 'Hint', press: '#hint' },
    { keys: ['f'], label: 'F', does: 'Flip the board', press: '#flip' },
    { keys: ['n'], label: 'N', does: 'New game', press: ['#again', '#new-game'] },
    { keys: ['Escape'], label: 'Esc', does: 'Put the piece down', run: () => { if (picked === null) return false; picked = null; $('promo').hidden = true; render(); return true; } },
  ]);

  window.V3Keys.howTo({
    id: 'chess',
    title: 'Chess',
    steps: [
      'Play the computer on Easy, Medium or Hard, or a friend on the same device.',
      'Tap a piece to see where it can go, then tap a square. You can also drag pieces.',
      'Every rule is in: castling, en passant, promotion, check, checkmate and draws.',
      'Stuck? Hint shows a good move in green. Undo takes moves back.',
      'Your game is saved, so you can close the page and carry on later.',
    ],
    tip: 'Early on, bring out your knights and bishops, and castle to keep your king safe.',
  });

  buildBoard();
  load();
  render();
  maybeComputer();

  // Pieces need a redraw if the page is shown again after being kept in memory.
  window.addEventListener('pageshow', render);
})();
