/* Big-screen view for the Version 3 apps: fills the window, can go full screen, keeps the screen awake.
   Made for showing on a class projector or TV.

   const stage = V3Stage.setup({ stage: element, title: 'Scores', onOpen, onClose });
   stage.open(); stage.close(); stage.isOpen();
   The stage element's content is the app's own; a top bar with Full screen and Close is added to it. */

window.V3Stage = (function () {
  'use strict';

  let styled = false;
  function addStyle() {
    if (styled) return;
    styled = true;
    const style = document.createElement('style');
    style.textContent = [
      '.stage{position:fixed;inset:0;z-index:50;display:flex;flex-direction:column;gap:clamp(8px,2vmin,20px);',
      'padding:clamp(10px,2.4vmin,28px);padding-top:max(clamp(10px,2.4vmin,28px),env(safe-area-inset-top));',
      'background:var(--bg,#000);color:var(--text,#fff);overflow:hidden}',
      '.stage[hidden]{display:none}',
      '.stage-bar{flex:none;display:flex;align-items:center;gap:8px}',
      '.stage-title{flex:1;min-width:0;margin:0;font-size:clamp(18px,3vmin,30px);font-weight:700;letter-spacing:-0.01em;',
      'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.stage-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:clamp(36px,5vmin,48px);',
      'padding:0 clamp(10px,1.6vmin,16px);border:0;border-radius:980px;background:var(--fill,#2c2c2e);color:var(--text,#fff);',
      'font:600 clamp(14px,1.9vmin,18px)/1 inherit;cursor:pointer}',
      '.stage-btn svg{width:1.15em;height:1.15em;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}',
      '.stage-btn:focus-visible{outline:3px solid var(--blue,#0a84ff);outline-offset:2px}',
      '.stage-btn[hidden]{display:none}',
      '.stage-body{flex:1;min-height:0;display:flex;flex-direction:column}',
      '.stage.is-idle,.stage.is-idle *{cursor:none!important}',
      '.stage.is-idle .stage-bar{opacity:0.25;transition:opacity .4s}',
      'html.stage-open,html.stage-open body{overflow:hidden}',
      '@media (max-width:480px){.stage-btn .stage-btn-text{display:none}}',
    ].join('');
    document.head.appendChild(style);
  }

  const ICON_FULL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  const ICON_SMALL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
  const ICON_CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  const canFull = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const fullNow = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function enterFull() {
    const root = document.documentElement;
    const go = root.requestFullscreen || root.webkitRequestFullscreen;
    if (go) { const r = go.call(root); if (r && r.catch) r.catch(() => {}); }
  }
  function exitFull() {
    const leave = document.exitFullscreen || document.webkitExitFullscreen;
    if (leave && fullNow()) { const r = leave.call(document); if (r && r.catch) r.catch(() => {}); }
  }

  function setup(options) {
    addStyle();
    const stage = options.stage;
    stage.classList.add('stage');
    stage.hidden = true;
    stage.setAttribute('role', 'dialog');
    stage.setAttribute('aria-modal', 'true');
    stage.setAttribute('aria-label', options.title || 'Big screen');

    // Wrap the app's content and add the top bar.
    const body = document.createElement('div');
    body.className = 'stage-body';
    while (stage.firstChild) body.appendChild(stage.firstChild);
    const bar = document.createElement('div');
    bar.className = 'stage-bar';
    const title = document.createElement('h2');
    title.className = 'stage-title';
    title.textContent = options.title || '';
    const full = document.createElement('button');
    full.type = 'button';
    full.className = 'stage-btn';
    full.hidden = !canFull();
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'stage-btn';
    close.innerHTML = ICON_CLOSE + '<span class="stage-btn-text">Close</span>';
    close.setAttribute('aria-label', 'Close big screen');
    if (options.tools) options.tools.forEach((t) => bar.appendChild(t));
    bar.prepend(title);
    bar.append(full, close);
    stage.append(bar, body);

    function showFullButton() {
      const on = fullNow();
      full.innerHTML = (on ? ICON_SMALL : ICON_FULL) + '<span class="stage-btn-text">' + (on ? 'Exit full screen' : 'Full screen') + '</span>';
      full.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    }
    showFullButton();
    document.addEventListener('fullscreenchange', showFullButton);
    document.addEventListener('webkitfullscreenchange', showFullButton);
    full.addEventListener('click', () => { if (fullNow()) exitFull(); else enterFull(); });
    close.addEventListener('click', () => api.close());

    // Keep the screen on while showing, so a projector doesn't go to sleep mid-lesson.
    let lock = null;
    async function wake() {
      try { if ('wakeLock' in navigator) lock = await navigator.wakeLock.request('screen'); } catch (_) { lock = null; }
    }
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && api.isOpen()) wake(); });

    // Hide the pointer when the mouse sits still.
    let idle = null;
    function nudge() {
      stage.classList.remove('is-idle');
      clearTimeout(idle);
      if (api.isOpen()) idle = setTimeout(() => stage.classList.add('is-idle'), 2500);
    }
    stage.addEventListener('pointermove', nudge);
    stage.addEventListener('pointerdown', nudge);

    let returnFocus = null;
    const api = {
      isOpen: () => !stage.hidden,
      open() {
        if (api.isOpen()) return;
        returnFocus = document.activeElement;
        stage.hidden = false;
        document.documentElement.classList.add('stage-open');
        wake();
        nudge();
        close.focus({ preventScroll: true });
        if (options.onOpen) options.onOpen();
      },
      close() {
        if (!api.isOpen()) return;
        stage.hidden = true;
        document.documentElement.classList.remove('stage-open');
        exitFull();
        if (lock) { lock.release().catch(() => {}); lock = null; }
        clearTimeout(idle);
        stage.classList.remove('is-idle');
        if (returnFocus && returnFocus.focus) returnFocus.focus({ preventScroll: true });
        if (options.onClose) options.onClose();
      },
      fullScreen: () => { if (fullNow()) exitFull(); else enterFull(); },
      body,
    };

    // Esc closes (the browser uses the first Esc to leave full screen, which is fine).
    document.addEventListener('keydown', (e) => {
      if (!api.isOpen()) return;
      if (e.key === 'Escape' && !fullNow()) { e.preventDefault(); e.stopImmediatePropagation(); api.close(); }
    }, true);

    return api;
  }

  return { setup, canFull };
})();
