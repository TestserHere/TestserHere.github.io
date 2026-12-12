/* Typing Race: type a text against computer racers and a ghost of your own earlier race.

   A ghost is the list of times at which you reached each letter of the text. Played back, it types
   exactly as fast as you did: on a longer text it carries on at your average speed after its end. */

(function () {
  'use strict';

  const { $, read, write, el, formatDuration } = window.V3Tools;
  const { segmented, sounds, shuffle, random } = window.V3Play;

  const SETTINGS_KEY = 'v3-race-settings';
  const GHOSTS_KEY = 'v3-race-ghosts';
  const STATS_KEY = 'v3-race-stats';
  const WORDS_PER_RACE = 30;

  const LEVELS = { slow: 25, medium: 45, fast: 70, pro: 100 };
  const BOTS = [
    { name: 'Robo', icon: '🤖', spread: 1.12 },
    { name: 'Turbo', icon: '🚙', spread: 1 },
    { name: 'Dash', icon: '🛵', spread: 0.86 },
  ];

  const settings = Object.assign({ opponents: 'both', ghost: 'best', level: 'medium', mode: 'sentences' }, read(SETTINGS_KEY, {}));
  let ghosts = read(GHOSTS_KEY, {}) || {};
  let stats = read(STATS_KEY, {}) || {};

  /* Race state */
  let text = '';
  let textIndex = -1;
  let words = [];
  let state = 'ready'; // ready, countdown, racing, done
  let wordAt = 0; // index of the word being typed
  let committed = 0; // letters done in the finished words
  let progress = 0; // letters right so far, including the current word
  let times = []; // ms at which each letter was first reached
  let keys = 0;
  let mistakes = 0;
  let startAt = 0;
  let finishMs = 0;
  let racers = [];
  let frame = 0;
  let countdownTimer = 0;
  let afterTimer = 0;

  const saveSettings = () => write(SETTINGS_KEY, settings);
  const wpm = (letters, ms) => (ms > 0 ? Math.round((letters / 5) / (ms / 60000)) : 0);
  const clock = (ms) => formatDuration(Math.floor(ms / 1000));

  /* Texts */
  function newText() {
    if (settings.mode === 'words') {
      text = shuffle(window.RACE_WORDS).slice(0, WORDS_PER_RACE).join(' ');
      textIndex = -1;
    } else {
      let next;
      do next = Math.floor(random() * window.RACE_TEXTS.length);
      while (next === textIndex && window.RACE_TEXTS.length > 1);
      textIndex = next;
      text = window.RACE_TEXTS[next];
    }
    words = text.split(' ');
  }

  /* Ghosts */
  function ghostRun() {
    const saved = ghosts[settings.mode];
    return saved ? saved[settings.ghost] || null : null;
  }

  function ghostLetters(ghost, ms) {
    const list = ghost.times;
    const last = list[list.length - 1];
    if (ms >= last) return list.length + (ms - last) * (list.length / last);
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid] <= ms) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function ghostFinish(ghost, length) {
    const list = ghost.times;
    if (length <= list.length) return list[length - 1];
    const last = list[list.length - 1];
    return last + (length - list.length) * (last / list.length);
  }

  /* Racers */
  function buildRacers() {
    racers = [{ kind: 'you', name: 'You', icon: '🏎️', p: 0, done: 0 }];
    const ghost = ghostRun();
    if ((settings.opponents === 'ghost' || settings.opponents === 'both') && ghost) {
      racers.push({
        kind: 'ghost', name: 'Ghost', icon: '👻', p: 0, ghost,
        note: ghost.wpm + ' wpm, ' + (settings.ghost === 'best' ? 'your best' : 'your last race'),
        done: ghostFinish(ghost, text.length),
      });
    }
    if (settings.opponents === 'cpu' || settings.opponents === 'both') {
      const count = settings.opponents === 'both' ? 2 : 3;
      BOTS.slice(0, count).forEach((bot) => {
        const target = LEVELS[settings.level] * bot.spread * (0.94 + random() * 0.12);
        racers.push({
          kind: 'bot', name: bot.name, icon: bot.icon, p: 0, letters: 0, done: 0,
          speed: target * 5 / 60000, // letters per ms
          wobble: 1, wobbleUntil: 0, pauseUntil: 0,
          note: Math.round(target) + ' wpm',
        });
      });
    }
  }

  function renderTrack() {
    const lanes = racers.map((racer) => {
      const lane = el('li', 'tr-lane is-' + racer.kind);
      const name = el('div', 'tr-name');
      name.append(el('span', '', racer.name));
      racer.label = el('small', '', racer.note || '');
      name.append(racer.label);
      const road = el('div', 'tr-road');
      racer.car = el('span', 'tr-car', racer.icon);
      racer.car.setAttribute('aria-hidden', 'true');
      road.append(racer.car);
      lane.append(name, road);
      lane.setAttribute('aria-label', racer.name);
      return lane;
    });
    const wantsGhost = settings.opponents === 'ghost' || settings.opponents === 'both';
    if (wantsGhost && !racers.some((r) => r.kind === 'ghost')) {
      const lane = el('li', 'tr-empty', '👻 No ghost yet. Finish a race and it will race you next time.');
      lanes.push(lane);
    }
    $('track').replaceChildren(...lanes);
    racers.forEach(moveCar);
  }

  const moveCar = (racer) => racer.car.style.setProperty('--p', Math.min(1, racer.p).toFixed(4));

  /* The text, coloured as you type */
  function renderText() {
    const box = $('text');
    box.classList.toggle('is-waiting', state === 'ready' || state === 'countdown');
    if (state === 'ready' || state === 'countdown' || state === 'done') {
      box.textContent = text;
      return;
    }
    const typed = $('type').value;
    const word = words[wordAt];
    const target = wordAt < words.length - 1 ? word + ' ' : word;
    let good = 0;
    while (good < typed.length && good < target.length && typed[good] === target[good]) good++;
    const wrong = Math.min(typed.length - good, target.length - good);
    const wordEnd = committed + word.length;
    const parts = [
      ['done', text.slice(0, committed)],
      ['word-now ok', text.slice(committed, committed + good)],
      ['word-now bad', text.slice(committed + good, committed + good + wrong)],
    ];
    const at = committed + good + wrong;
    if (at < wordEnd) {
      parts.push(['word-now here', text.slice(at, at + 1)], ['word-now', text.slice(at + 1, wordEnd)]);
      parts.push(['', text.slice(wordEnd)]);
    } else {
      parts.push(['here', text.slice(at, at + 1)], ['', text.slice(at + 1)]);
    }
    box.replaceChildren(...parts.filter(([, s]) => s).map(([cls, s]) => (cls ? el('span', cls, s) : document.createTextNode(s))));
    $('type').classList.toggle('is-bad', typed.length > good);
  }

  /* Typing */
  $('type').addEventListener('beforeinput', (event) => {
    if (state !== 'racing') return;
    if (/^insert(FromPaste|FromDrop)/.test(event.inputType)) {
      event.preventDefault();
      return;
    }
    if (!event.inputType.startsWith('insert') || !event.data) return;
    // Count each new letter, and whether it was the right one.
    const input = $('type');
    const before = input.value.slice(0, input.selectionStart);
    const word = words[wordAt];
    const target = wordAt < words.length - 1 ? word + ' ' : word;
    let pos = before.length;
    let clean = target.startsWith(before);
    for (const ch of event.data) {
      keys++;
      if (!(clean && target[pos] === ch)) {
        mistakes++;
        clean = false;
      }
      pos++;
    }
  });
  ['paste', 'drop'].forEach((type) => $('type').addEventListener(type, (event) => event.preventDefault()));

  $('type').addEventListener('input', () => {
    if (state !== 'racing') return;
    const input = $('type');
    const last = wordAt === words.length - 1;
    const word = words[wordAt];
    const target = last ? word : word + ' ';
    const typed = input.value;

    let good = 0;
    while (good < typed.length && good < target.length && typed[good] === target[good]) good++;
    reach(committed + good);

    if (typed === target) {
      committed += target.length;
      wordAt++;
      input.value = '';
      if (last) {
        finish();
        return;
      }
    }
    renderText();
  });

  function reach(letters) {
    const now = performance.now() - startAt;
    while (times.length < letters) times.push(Math.round(now));
    progress = Math.max(progress, letters);
  }

  /* The race */
  function setRunning(on) {
    $('pre-race').hidden = on;
    $('in-race').hidden = !on;
    $('settings').setAttribute('aria-disabled', String(on));
    $('forget').disabled = on;
  }

  function prepare(sameText) {
    cancelAnimationFrame(frame);
    clearTimeout(countdownTimer);
    clearTimeout(afterTimer);
    if (!sameText || !text) newText();
    state = 'ready';
    wordAt = 0;
    committed = 0;
    progress = 0;
    times = [];
    keys = 0;
    mistakes = 0;
    $('type').value = '';
    $('type').disabled = true;
    $('type').classList.remove('is-bad');
    $('type').placeholder = 'Press Start, then type here';
    $('result').hidden = true;
    $('countdown').hidden = true;
    setRunning(false);
    buildRacers();
    renderTrack();
    renderText();
    showLive(0);
  }

  function start() {
    if (state !== 'ready') prepare(true);
    state = 'countdown';
    setRunning(true);
    renderText();
    const box = $('countdown');
    let n = 3;
    const step = () => {
      box.hidden = false;
      box.classList.toggle('is-go', n === 0);
      box.textContent = n || 'Go!';
      // Restart the pop animation for each number.
      box.style.animation = 'none';
      void box.offsetWidth;
      box.style.animation = '';
      if (n > 0) {
        sounds.tick();
        n--;
        countdownTimer = setTimeout(step, 800);
      } else {
        sounds.go();
        go();
        countdownTimer = setTimeout(() => { box.hidden = true; }, 500);
      }
    };
    step();
  }

  function go() {
    state = 'racing';
    startAt = performance.now();
    const input = $('type');
    input.disabled = false;
    input.placeholder = '';
    input.focus();
    renderText();
    frame = requestAnimationFrame(tick);
  }

  function tick(now) {
    const ms = now - startAt;
    const length = text.length;
    let moving = false;

    racers.forEach((racer) => {
      if (racer.kind === 'you') {
        racer.p = progress / length;
      } else if (racer.kind === 'ghost') {
        racer.p = ghostLetters(racer.ghost, ms) / length;
      } else if (!racer.done) {
        // Computer racers speed up and slow down a little, and now and then stop to fix a typo.
        if (ms > racer.wobbleUntil) {
          racer.wobble = 0.75 + random() * 0.5;
          racer.wobbleUntil = ms + 400 + random() * 900;
          if (random() < 0.12) racer.pauseUntil = ms + 250 + random() * 600;
        }
        if (ms > racer.pauseUntil) racer.letters += (racer.speed * racer.wobble) * Math.min(100, ms - (racer.last || 0));
        racer.last = ms;
        racer.p = racer.letters / length;
        if (racer.p >= 1) {
          racer.done = ms;
          racer.label.textContent = racer.note + ' · ' + clock(ms);
        }
      }
      if (racer.kind !== 'you' && racer.p < 1) moving = true;
      moveCar(racer);
    });

    if (state === 'racing') {
      showLive(ms);
      if (ms > 10 * 60000) {
        stop();
        return;
      }
    }
    if (state === 'racing' || moving) frame = requestAnimationFrame(tick);
  }

  function showLive(ms) {
    $('live-wpm').textContent = wpm(progress, ms);
    $('live-acc').textContent = keys ? Math.round(100 * (keys - mistakes) / keys) : 100;
    $('live-time').textContent = clock(ms);
  }

  function finish() {
    state = 'done';
    finishMs = times[times.length - 1] || Math.round(performance.now() - startAt);
    const you = racers[0];
    you.p = 1;
    you.done = finishMs;
    moveCar(you);
    $('type').disabled = true;
    $('type').classList.remove('is-bad');
    renderText();
    setRunning(false);
    $('pre-race').hidden = true; // the result has its own buttons

    const speed = wpm(text.length, finishMs);
    const accuracy = keys ? Math.round(100 * (keys - mistakes) / keys) : 100;
    you.label.textContent = speed + ' wpm · ' + clock(finishMs);
    showLive(finishMs);

    // Place: anyone already over the line, or a ghost that would have been, is ahead of you.
    const ahead = racers.slice(1).filter((r) => (r.kind === 'ghost' ? r.done < finishMs : r.done && r.done < finishMs));
    const others = racers.length - 1;
    const place = ahead.length + 1;

    const mode = settings.mode;
    const modeStats = stats[mode] || { best: 0, races: 0 };
    const isBest = speed > modeStats.best;
    modeStats.best = Math.max(modeStats.best, speed);
    modeStats.races++;
    stats[mode] = modeStats;
    write(STATS_KEY, stats);

    const runGhost = racers.find((r) => r.kind === 'ghost');
    const ghost = { wpm: speed, acc: accuracy, at: Date.now(), times: times.slice() };
    const store = ghosts[mode] || {};
    store.last = ghost;
    if (!store.best || speed > store.best.wpm) store.best = ghost;
    ghosts[mode] = store;
    write(GHOSTS_KEY, ghosts);

    let title;
    if (!others) title = isBest ? 'New best!' : 'Finished!';
    else if (place === 1) title = 'You won!';
    else title = ['', '', '2nd place', '3rd place', '4th place'][place] || 'Finished';
    $('result-title').textContent = title;
    $('res-wpm').textContent = speed;
    $('res-acc').textContent = accuracy + '%';
    $('res-time').textContent = clock(finishMs);

    const lines = [];
    if (runGhost) {
      const gap = Math.abs(runGhost.done - finishMs) / 1000;
      lines.push(runGhost.done > finishMs
        ? 'You beat your ghost by ' + gap.toFixed(1) + ' seconds.'
        : 'Your ghost was ' + gap.toFixed(1) + ' seconds faster.');
    }
    if (isBest && (others || modeStats.races > 1)) lines.push('That is your best speed yet.');
    else if (!isBest) lines.push('Your best is ' + modeStats.best + ' wpm.');
    if (accuracy < 90) lines.push('Tip: fewer mistakes is the quickest way to get faster.');
    $('result-text').textContent = lines.join(' ');
    $('result').hidden = false;
    (place === 1 ? sounds.win : sounds.end)();
    renderStats();
    $('next').focus({ preventScroll: true });

    // Let the others reach the line, then stop drawing.
    afterTimer = setTimeout(() => cancelAnimationFrame(frame), 15000);
  }

  function stop() {
    prepare(true);
  }

  function renderStats() {
    const s = stats[settings.mode];
    $('best').textContent = s && s.best ? s.best + ' wpm' : '–';
    $('races').textContent = s ? s.races : 0;
    const ghost = ghostRun();
    $('ghost-note').textContent = ghost
      ? 'Your ghost types at ' + ghost.wpm + ' words a minute.'
      : 'Finish a race in this text style to make a ghost.';
  }

  /* Settings */
  function showSettings() {
    const ghostOn = settings.opponents === 'ghost' || settings.opponents === 'both';
    const cpuOn = settings.opponents === 'cpu' || settings.opponents === 'both';
    $('ghost-setting').hidden = !ghostOn;
    $('cpu-setting').hidden = !cpuOn;
    renderStats();
  }

  function change(key, sameText) {
    return (value) => {
      if (state === 'racing' || state === 'countdown') return;
      settings[key] = value;
      saveSettings();
      showSettings();
      prepare(sameText);
    };
  }

  segmented($('opponents'), settings.opponents, change('opponents', true));
  segmented($('ghost-kind'), settings.ghost, change('ghost', true));
  segmented($('level'), settings.level, change('level', true));
  segmented($('mode'), settings.mode, change('mode', false));

  $('start').addEventListener('click', start);
  $('new-text').addEventListener('click', () => prepare(false));
  $('quit').addEventListener('click', stop);
  $('again').addEventListener('click', () => { prepare(true); start(); });
  $('next').addEventListener('click', () => { prepare(false); start(); });
  $('forget').addEventListener('click', () => {
    if (!window.confirm('Forget your ghosts and best scores?')) return;
    ghosts = {};
    stats = {};
    write(GHOSTS_KEY, ghosts);
    write(STATS_KEY, stats);
    showSettings();
    prepare(true);
  });

  // Tapping the text puts you back in the typing box.
  $('text').addEventListener('click', () => { if (state === 'racing') $('type').focus(); });

  window.V3Keys.add([
    { keys: ['Enter'], label: 'Enter', does: 'Start, or next race', press: ['#next', '#start'] },
    { keys: ['Escape'], label: 'Esc', does: 'Stop the race', press: '#quit' },
    { keys: ['a'], label: 'A', does: 'Same text again', press: '#again' },
    { keys: ['n'], label: 'N', does: 'New text', press: '#new-text' },
  ]);

  showSettings();
  prepare(false);
})();
