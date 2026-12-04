/* Word Wheel: nine letters, one in the middle. Make words of four or more letters that use the middle letter,
   each letter tile once per word. One word uses all nine. */

(function () {
  'use strict';

  const { $, read, write, el } = window.V3Tools;
  const Play = window.V3Play;
  const Daily = window.V3Daily;

  const KEY = 'v3-wheel';
  const MIN = 4;
  const MAIN = new Set(window.WHEEL_WORDS.main.split(' '));
  const BONUS = new Set(window.WHEEL_WORDS.bonus.split(' '));
  // Plural nine-letter words make dull wheels, so they're left out.
  const PUZZLES = window.WHEEL_WORDS.puzzles.split(' ').map((p) => p.split(':')).filter(([w]) => !w.endsWith('s'));
  const RANKS = [[0, 'Warming up'], [0.1, 'Good start'], [0.25, 'Nice going'], [0.4, 'Great'], [0.6, 'Amazing'], [0.8, 'Word whiz'], [1, 'Every word!']];

  const saved = read(KEY, {});
  const state = {
    mode: saved.mode === 'practice' ? 'practice' : 'daily',
    daily: saved.daily && saved.daily.day === Daily.today() ? saved.daily : null,
    practice: saved.practice || null,
  };
  const remember = () => write(KEY, state);

  let puzzle = null; // { word, centre, outer: [letters], answers: [...], progress: { found, bonus, revealed } }
  let typed = []; // tile numbers: 0 is the middle, 1 to 8 go round the wheel

  const count = (w) => { const c = {}; for (const ch of w) c[ch] = (c[ch] || 0) + 1; return c; };
  function fits(word, have) {
    const need = count(word);
    return Object.keys(need).every((ch) => (have[ch] || 0) >= need[ch]);
  }
  function answersFor(letters, centre) {
    const have = count(letters);
    const out = [];
    MAIN.forEach((w) => { if (w.length >= MIN && w.length <= 9 && w.includes(centre) && fits(w, have)) out.push(w); });
    return out.sort((a, b) => a.length - b.length || a.localeCompare(b));
  }

  /* ---------- Setting up a wheel ---------- */

  function build(word, centre, outer, progress) {
    // The middle tile takes one copy of the centre letter; the rest go round the wheel.
    if (!outer) {
      const rest = word.split('');
      rest.splice(rest.indexOf(centre), 1);
      outer = rest;
    }
    puzzle = { word, centre, outer, answers: answersFor(word, centre), progress };
    typed = [];
    $('message').textContent = '';
    $('answers').hidden = true;
    drawWheel();
    render();
  }

  function startDaily() {
    const day = Daily.today();
    const random = Daily.rng('wheel-' + day);
    const [word, centre] = Daily.pick(PUZZLES, random);
    const rest = word.split('');
    rest.splice(rest.indexOf(centre), 1);
    if (!state.daily) state.daily = { day, found: [], bonus: [], revealed: false };
    build(word, centre, Daily.shuffle(rest, random), state.daily);
  }

  function startPractice(fresh) {
    if (fresh || !state.practice) {
      const [word, centre] = Play.pick(PUZZLES);
      const rest = word.split('');
      rest.splice(rest.indexOf(centre), 1);
      state.practice = { word, centre, outer: Play.shuffle(rest), found: [], bonus: [], revealed: false };
      remember();
    }
    const p = state.practice;
    build(p.word, p.centre, p.outer, p);
  }

  function start() {
    $('new').hidden = state.mode !== 'practice';
    $('share').hidden = state.mode !== 'daily';
    if (state.mode === 'daily') startDaily(); else startPractice(false);
  }

  /* ---------- The wheel ---------- */

  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs, parent) => {
    const n = document.createElementNS(NS, tag);
    Object.keys(attrs).forEach((k) => n.setAttribute(k, attrs[k]));
    if (parent) parent.appendChild(n);
    return n;
  };
  const tileLetter = (t) => (t === 0 ? puzzle.centre : puzzle.outer[t - 1]);

  function drawWheel() {
    const root = svg('svg', { viewBox: '0 0 300 300', role: 'presentation' });
    const C = 150, R = 146, r = 58;
    for (let i = 0; i < 8; i++) {
      // Each outer letter sits in a slice of the ring, starting at the top.
      const a0 = (i / 8) * Math.PI * 2 - Math.PI / 2 - Math.PI / 8;
      const a1 = a0 + Math.PI / 4;
      const p = (a, rad) => (C + Math.cos(a) * rad).toFixed(2) + ' ' + (C + Math.sin(a) * rad).toFixed(2);
      const d = 'M' + p(a0, r) + ' L' + p(a0, R) + ' A' + R + ' ' + R + ' 0 0 1 ' + p(a1, R) + ' L' + p(a1, r) + ' A' + r + ' ' + r + ' 0 0 0 ' + p(a0, r) + ' Z';
      const g = svg('g', { 'data-tile': i + 1 }, root);
      svg('path', { class: 'ww-seg', d }, g);
      const mid = (a0 + a1) / 2;
      const t = svg('text', { class: 'ww-letter', x: (C + Math.cos(mid) * (r + R) / 2).toFixed(1), y: (C + Math.sin(mid) * (r + R) / 2).toFixed(1) }, g);
      t.textContent = puzzle.outer[i];
      const hit = svg('path', { class: 'ww-hit', d, tabindex: 0, role: 'button', 'aria-label': puzzle.outer[i].toUpperCase() }, g);
      hit.addEventListener('click', () => press(i + 1));
      hit.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); press(i + 1); } });
      svg('path', { class: 'ww-ring', d }, g);
    }
    const g = svg('g', { 'data-tile': 0 }, root);
    svg('circle', { class: 'ww-centre', cx: C, cy: C, r: r - 4 }, g);
    const t = svg('text', { class: 'ww-letter is-centre', x: C, y: C }, g);
    t.textContent = puzzle.centre;
    const hit = svg('circle', { class: 'ww-hit', cx: C, cy: C, r: r - 4, tabindex: 0, role: 'button', 'aria-label': puzzle.centre.toUpperCase() + ', middle letter' }, g);
    hit.addEventListener('click', () => press(0));
    hit.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); press(0); } });
    svg('circle', { class: 'ww-ring', cx: C, cy: C, r: r - 4 }, g);
    $('wheel').replaceChildren(root);
  }

  function showTyped() {
    const entry = $('entry');
    entry.replaceChildren(...typed.map((t) => el('span', t === 0 ? 'is-centre' : '', tileLetter(t))), el('span', 'ww-caret'));
    entry.setAttribute('aria-label', 'Your word: ' + (typed.map(tileLetter).join('') || 'empty'));
    $('wheel').querySelectorAll('[data-tile]').forEach((g) => {
      const used = typed.includes(Number(g.dataset.tile));
      g.querySelector('.ww-seg, .ww-centre').classList.toggle('is-used', used);
      g.querySelector('.ww-letter').classList.toggle('is-used', used);
    });
  }

  function press(tile) {
    if (puzzle.progress.revealed || typed.includes(tile) || typed.length >= 9) return false;
    typed.push(tile);
    $('message').textContent = '';
    Play.tone(500 + typed.length * 40, 40, { type: 'triangle', volume: 0.1 });
    showTyped();
    return true;
  }

  // Typing a letter uses a free tile with that letter (the middle one last, so it stays free for later).
  function typeLetter(ch) {
    const tiles = [1, 2, 3, 4, 5, 6, 7, 8, 0].filter((t) => tileLetter(t) === ch && !typed.includes(t));
    if (!tiles.length) { shake(); return false; }
    return press(tiles[0]);
  }

  function backspace() {
    if (!typed.length) return false;
    typed.pop();
    showTyped();
    return true;
  }

  function shuffle() {
    // Only the outer letters move. Typed tiles are cleared, since they'd now point at other letters.
    puzzle.outer = Play.shuffle(puzzle.outer);
    if (state.mode === 'practice') { state.practice.outer = puzzle.outer; remember(); }
    typed = [];
    drawWheel();
    showTyped();
  }

  function shake() {
    const entry = $('entry');
    entry.classList.remove('is-shake');
    void entry.offsetWidth;
    entry.classList.add('is-shake');
  }

  /* ---------- Checking words ---------- */

  function say(text) { $('message').textContent = text; }

  function submit() {
    if (puzzle.progress.revealed) return;
    const word = typed.map(tileLetter).join('');
    if (!word) return;
    const p = puzzle.progress;
    let fresh = null;
    if (word.length < MIN) { say('Words need at least ' + MIN + ' letters.'); shake(); Play.sounds.bad(); }
    else if (!word.includes(puzzle.centre)) { say('Every word must use the middle letter, ' + puzzle.centre.toUpperCase() + '.'); shake(); Play.sounds.bad(); }
    else if (p.found.includes(word) || p.bonus.includes(word)) { say('You already found ' + word.toUpperCase() + '.'); shake(); }
    else if (puzzle.answers.includes(word)) {
      p.found.push(word);
      fresh = word;
      if (word.length === 9) { say('The nine-letter word! ' + word.toUpperCase()); Play.sounds.win(); Play.vibrate([40, 40, 120]); }
      else { say(['Nice!', 'Good one!', 'Yes!', 'Great word!'][word.length % 4]); Play.sounds.good(); }
    } else if (BONUS.has(word) || MAIN.has(word)) {
      p.bonus.push(word);
      fresh = word;
      say('Bonus word! It’s rarer, so it doesn’t count towards the total.');
      Play.tone(880, 120, { type: 'triangle', volume: 0.15 });
    } else { say(word.toUpperCase() + ' isn’t in the word list.'); shake(); Play.sounds.bad(); }
    typed = [];
    showTyped();
    remember();
    render(fresh);
  }

  /* ---------- Showing progress ---------- */

  function render(fresh) {
    const p = puzzle.progress;
    const total = puzzle.answers.length;
    const share = total ? p.found.length / total : 0;
    $('found-count').textContent = p.found.length;
    $('total').textContent = total;
    $('bar').style.width = (share * 100).toFixed(1) + '%';
    let rank = RANKS[0][1];
    RANKS.forEach(([at, name]) => { if (share >= at) rank = name; });
    $('rank').textContent = rank + (p.found.some((w) => w.length === 9) ? ' · nine-letter word found' : '');
    const words = p.found.slice().sort((a, b) => b.length - a.length || a.localeCompare(b));
    $('found').replaceChildren(...words.map((w) => el('li', (w.length === 9 ? 'is-nine' : '') + (w === fresh ? ' is-new' : ''), w)),
      ...p.bonus.map((w) => el('li', 'is-bonus' + (w === fresh ? ' is-new' : ''), w)));
    $('found-empty').hidden = p.found.length + p.bonus.length > 0;
    $('bonus-note').textContent = p.bonus.length ? p.bonus.length + (p.bonus.length === 1 ? ' bonus word' : ' bonus words') : '';
    renderHints();
    const done = p.revealed;
    ['delete', 'shuffle', 'enter'].forEach((id) => { $(id).disabled = done; });
    $('reveal').hidden = done;
    if (done) showAnswers();
    else $('answers').hidden = true;
    showTyped();
  }

  function renderHints() {
    const left = puzzle.answers.filter((w) => !puzzle.progress.found.includes(w));
    const lengths = [...new Set(puzzle.answers.map((w) => w.length))].sort((a, b) => a - b);
    const letters = [...new Set(puzzle.answers.map((w) => w[0]))].sort();
    const table = $('hint-table');
    table.style.gridTemplateColumns = 'auto repeat(' + (lengths.length + 1) + ', minmax(30px, 1fr))';
    const cells = [el('span', 'h', ''), ...lengths.map((n) => el('span', 'h', String(n))), el('span', 'h', 'All')];
    letters.forEach((ch) => {
      const row = left.filter((w) => w[0] === ch);
      cells.push(el('span', 'h', ch.toUpperCase()));
      lengths.forEach((n) => {
        const k = row.filter((w) => w.length === n).length;
        cells.push(el('span', k ? 'c' : 'z', k ? String(k) : '–'));
      });
      cells.push(el('span', row.length ? 'c' : 'z', String(row.length)));
    });
    table.replaceChildren(...cells);
  }

  function showAnswers() {
    const p = puzzle.progress;
    $('answers-title').textContent = 'All ' + puzzle.answers.length + ' answers';
    $('all-answers').replaceChildren(...puzzle.answers.slice().sort((a, b) => b.length - a.length || a.localeCompare(b))
      .map((w) => el('li', (p.found.includes(w) ? 'is-found' : '') + (w.length === 9 ? ' is-nine' : ''), w)));
    $('answers').hidden = false;
  }

  /* ---------- Buttons ---------- */

  // A mouse click or tap shouldn't leave a letter or button focused, or the next Enter would press it again
  // instead of checking the word. Keyboard users still tab round as normal.
  document.querySelectorAll('#wheel, .ww-actions').forEach((n) => n.addEventListener('mousedown', (e) => e.preventDefault()));

  $('delete').addEventListener('click', backspace);
  $('shuffle').addEventListener('click', shuffle);
  $('enter').addEventListener('click', submit);
  $('reveal').addEventListener('click', () => {
    if (state.mode === 'daily' && !confirm('Show all of today’s answers? You won’t be able to find more today.')) return;
    puzzle.progress.revealed = true;
    remember();
    render();
    $('answers').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('new').addEventListener('click', () => startPractice(true));
  $('share').addEventListener('click', async () => {
    const p = puzzle.progress;
    const nine = p.found.some((w) => w.length === 9);
    const text = 'Word Wheel, ' + Daily.label(Daily.today()) + ': ' + p.found.length + ' of ' + puzzle.answers.length + ' words'
      + (nine ? ', found the nine-letter word' : '') + '\n' + location.href.split('?')[0];
    $('share').textContent = (await Daily.share(text)) ? 'Copied!' : 'Couldn’t copy';
    setTimeout(() => { $('share').textContent = 'Copy result'; }, 2000);
  });

  Play.segmented($('mode'), state.mode, (v) => { state.mode = v; remember(); start(); });

  window.V3Keys.add([
    { keys: 'abcdefghijklmnopqrstuvwxyz'.split(''), label: 'A to Z', does: 'Type a letter from the wheel', run: (key) => typeLetter(key) || true },
    { keys: ['Enter'], label: 'Enter', does: 'Check your word', run: () => { submit(); return true; } },
    { keys: ['Backspace'], label: 'Backspace', does: 'Delete the last letter', run: () => backspace() || true },
    { keys: [' '], label: 'Space', does: 'Shuffle the letters', run: () => { shuffle(); return true; } },
    { keys: ['Escape'], label: 'Esc', does: 'Clear your word', run: () => { if (!typed.length) return false; typed = []; showTyped(); return true; } },
  ]);

  window.V3Keys.howTo({
    id: 'wheel',
    title: 'Word Wheel',
    steps: [
      'Make words of four letters or more from the wheel. Tap the letters, or type them.',
      'Every word must use the middle letter. Each letter tile can be used once per word.',
      'One word uses all nine letters. Finding it is the big prize.',
      'Common words count towards your total. Rarer words are accepted as bonus words.',
      'Daily: the same wheel for everyone today. Practice: as many wheels as you like.',
      'Stuck? Open Hints to see how many words are left by first letter and length.',
    ],
    tip: 'Try adding endings like -ED, -ER and -ING to words you’ve already found.',
  });

  start();
})();
