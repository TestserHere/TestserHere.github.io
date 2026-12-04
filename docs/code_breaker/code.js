/* Code Breaker: find the hidden colour code. Two ways to get clues:
   Colour by colour: each guessed colour is marked green (right place), white (in the code, wrong place) or grey (not in the code).
   Totals only: dots say how many are in the right place and how many are the right colour in the wrong place, but not which. */

(function () {
  'use strict';

  const { $, read, write, el } = window.V3Tools;
  const Play = window.V3Play;

  const KEY = 'v3-codebreaker';
  const NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink', 'Brown'];
  const LEVELS = {
    easy: { pegs: 4, colors: 6, repeats: false, guesses: 10, note: '4 colours from 6. No colour is used twice.' },
    normal: { pegs: 4, colors: 6, repeats: true, guesses: 10, note: '4 colours from 6. Colours can repeat.' },
    hard: { pegs: 5, colors: 8, repeats: true, guesses: 10, note: '5 colours from 8. Colours can repeat.' },
  };
  const MODES = {
    marked: 'Each colour you guess is marked: green is the right place, white is in the code but somewhere else, grey is not in the code.',
    dots: 'You only get totals: a filled dot for each colour in the right place, a ring for each right colour in the wrong place. They don’t say which.',
  };
  const MARK_WORDS = { exact: 'right place', near: 'wrong place', none: 'not in the code' };

  const saved = read(KEY, {});
  const state = {
    mode: MODES[saved.mode] ? saved.mode : 'marked',
    level: LEVELS[saved.level] ? saved.level : 'normal',
    stats: saved.stats && typeof saved.stats === 'object' ? saved.stats : {}, // "mode level" -> { played, won, best }
  };
  const remember = () => write(KEY, { mode: state.mode, level: state.level, stats: state.stats });

  let game = null; // { code, rules, mode, guesses: [[...]], current: [], over }

  const rules = () => LEVELS[state.level];
  const statKey = () => state.mode + ' ' + state.level;

  function peg(color, label) {
    const p = el(label ? 'button' : 'span', 'peg' + (color === undefined || color === null ? ' is-empty' : ' c' + color));
    if (label) p.type = 'button';
    if (color !== undefined && color !== null) {
      p.textContent = String(color + 1);
      p.setAttribute('aria-label', NAMES[color]);
    }
    return p;
  }

  function makeCode(r) {
    const pool = Array.from({ length: r.colors }, (_, i) => i);
    if (!r.repeats) return Play.shuffle(pool).slice(0, r.pegs);
    return Array.from({ length: r.pegs }, () => Play.int(r.colors));
  }

  /* For each guessed colour: 'exact', 'near' or 'none'. Right places are counted first, then each leftover
     colour in the code can explain one wrong-place guess, from left to right. */
  function marks(code, guess) {
    const out = guess.map((g, i) => (g === code[i] ? 'exact' : 'none'));
    const left = {};
    code.forEach((c, i) => { if (out[i] !== 'exact') left[c] = (left[c] || 0) + 1; });
    guess.forEach((g, i) => {
      if (out[i] === 'exact' || !left[g]) return;
      out[i] = 'near';
      left[g]--;
    });
    return out;
  }
  const totals = (code, guess) => {
    const m = marks(code, guess);
    return [m.filter((x) => x === 'exact').length, m.filter((x) => x === 'near').length];
  };

  /* ---------- Playing ---------- */

  function newGame() {
    $('done').hidden = true;
    game = { code: makeCode(rules()), rules: rules(), mode: state.mode, guesses: [], current: [], over: false };
    render();
  }

  function render() {
    const r = game.rules;
    const marked = game.mode === 'marked';
    const board = $('board');
    board.className = 'cb-board' + (marked ? ' is-marked' : '');
    board.replaceChildren();
    for (let row = 0; row < r.guesses; row++) {
      const guess = game.guesses[row];
      const isCurrent = !game.over && row === game.guesses.length;
      const line = el('li', 'cb-line' + (isCurrent ? ' is-current' : !guess ? ' is-future' : ''));
      const pegs = el('div', 'cb-row');
      const shown = guess || (isCurrent ? game.current : []);
      const m = guess ? marks(game.code, guess) : null;
      for (let i = 0; i < r.pegs; i++) {
        const p = peg(shown[i]);
        if (isCurrent && i === game.current.length) p.classList.add('is-next');
        if (marked) {
          // Colour by colour: a bar under each peg.
          const cell = el('span', 'cb-cell');
          cell.append(p, el('span', 'cb-mark' + (m ? ' is-' + m[i] : '')));
          pegs.appendChild(cell);
        } else {
          pegs.appendChild(p);
        }
      }
      line.append(el('span', 'cb-num', String(row + 1)), pegs);
      if (guess) {
        const [exact, near] = totals(game.code, guess);
        if (marked) {
          line.setAttribute('aria-label', 'Guess ' + (row + 1) + ': ' + guess.map((c, i) => NAMES[c] + ' ' + MARK_WORDS[m[i]]).join(', ') + '.');
        } else {
          line.setAttribute('aria-label', 'Guess ' + (row + 1) + ': ' + guess.map((c) => NAMES[c]).join(', ') + '. ' + exact + ' right place, ' + near + ' wrong place.');
        }
      }
      if (!marked) {
        const fb = el('div', 'cb-feedback' + (r.pegs === 5 ? ' is-5' : ''));
        if (guess) {
          const [exact, near] = totals(game.code, guess);
          for (let i = 0; i < r.pegs; i++) fb.appendChild(el('span', 'fb' + (i < exact ? ' is-exact' : i < exact + near ? ' is-near' : '')));
        }
        line.appendChild(fb);
      }
      board.appendChild(line);
    }
    $('palette').replaceChildren(...Array.from({ length: r.colors }, (_, c) => {
      const b = peg(c, true);
      b.disabled = game.over || game.current.length >= r.pegs || (!r.repeats && game.current.includes(c));
      b.addEventListener('click', () => add(c));
      return b;
    }));
    $('check').disabled = game.over || game.current.length < r.pegs;
    $('undo').disabled = game.over || !game.current.length;
    $('info').textContent = 'Guess ' + Math.min(game.guesses.length + 1, r.guesses) + ' of ' + r.guesses;
    const s = state.stats[statKey()];
    $('stats').textContent = s ? 'Won ' + s.won + ' of ' + s.played : '';
    $('key-marked').hidden = !marked;
    $('key-dots').hidden = marked;
  }

  function add(c) {
    const r = game.rules;
    if (game.over || game.current.length >= r.pegs || (!r.repeats && game.current.includes(c))) return;
    game.current.push(c);
    Play.tone(300 + c * 60, 60, { type: 'triangle', volume: 0.12 });
    render();
  }

  function undo() {
    if (game.over || !game.current.length) return;
    game.current.pop();
    render();
  }

  function check() {
    const r = game.rules;
    if (game.over || game.current.length < r.pegs) return;
    const guess = game.current.slice();
    game.guesses.push(guess);
    game.current = [];
    const won = totals(game.code, guess)[0] === r.pegs;
    if (won || game.guesses.length >= r.guesses) {
      game.over = true;
      record(won);
      render();
      return finish(won);
    }
    Play.sounds.tick();
    render();
  }

  function record(won) {
    const s = state.stats[statKey()] || (state.stats[statKey()] = { played: 0, won: 0, best: 0 });
    s.played++;
    if (won) {
      s.won++;
      if (!s.best || game.guesses.length < s.best) s.best = game.guesses.length;
    }
    remember();
  }

  function finish(won) {
    $('done').hidden = false;
    $('done-title').textContent = won ? 'Cracked it!' : 'Out of guesses';
    $('done-code').replaceChildren(...game.code.map((c) => peg(c)));
    const n = game.guesses.length;
    const best = state.stats[statKey()] && state.stats[statKey()].best;
    $('done-text').textContent = won
      ? 'You found the code in ' + n + (n === 1 ? ' guess' : ' guesses') + '.' + (best ? ' Your best here: ' + best + '.' : '')
      : 'This was the code.';
    if (won) Play.sounds.win(); else Play.sounds.end();
    $('done').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  $('undo').addEventListener('click', undo);
  $('check').addEventListener('click', check);
  $('again').addEventListener('click', newGame);

  const showNotes = () => {
    $('mode-note').textContent = MODES[state.mode];
    $('level-note').textContent = rules().note;
  };
  Play.segmented($('mode'), state.mode, (v) => { state.mode = v; remember(); showNotes(); newGame(); });
  Play.segmented($('level'), state.level, (v) => { state.level = v; remember(); showNotes(); newGame(); });
  showNotes();
  newGame();

  window.V3Keys.add([
    { keys: ['1', '2', '3', '4', '5', '6', '7', '8'], label: '1 to 8', does: 'Add a colour (the number is shown on each colour)', run: (key) => {
      const c = Number(key) - 1;
      if (!game || c >= game.rules.colors) return false;
      add(c);
      return true;
    } },
    { keys: ['Backspace', 'Delete'], label: 'Backspace', does: 'Delete the last colour', run: () => { undo(); return true; } },
    { keys: ['Enter'], label: 'Enter', does: 'Check your guess, or start a new code', press: ['#check', '#again'] },
    { keys: ['n'], label: 'N', does: 'New code', press: '#again' },
    { keys: ['m'], label: 'M', does: 'Switch between Colour by colour and Totals only', run: () => { $('mode').querySelector('[aria-pressed="false"]').click(); return true; } },
  ]);
  window.V3Keys.howTo({
    id: 'codebreaker',
    title: 'Code Breaker',
    steps: [
      'There’s a secret code of coloured pegs. Work it out in 10 guesses or fewer.',
      'Tap colours to fill a row, then press Check.',
      'Colour by colour: a bar under each colour you guessed. Green means right colour, right place. White means the colour is in the code but somewhere else. Grey means it isn’t in the code.',
      'Totals only (harder): you just get counts. A filled dot for each right colour in the right place, a ring for each right colour in the wrong place, but not which ones.',
      'Use the clues from each guess to narrow it down.',
    ],
    tip: 'Each colour also has a number, so you can play by number if colours are hard to tell apart.',
  });
})();
