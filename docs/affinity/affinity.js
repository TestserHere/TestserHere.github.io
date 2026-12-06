// Affinity page: the preview window's little conversation, the colour
// picker under it, and the invite request form.

(function () {
  "use strict";

  // Paste your Google Form's link here (Send > link icon in Google Forms,
  // or the address bar while viewing the form). Leave it empty and the page
  // says requests open soon instead.
  var REQUEST_FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLSdQkkUs9G8VmiuKb_hydtPkzKXBzgTRKcKmQJp05DlPx1PjXw/viewform?usp=header";

  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var demo = document.getElementById("demoWindow");
  var timers = [];

  // --- the scripted conversation -------------------------------------------

  // [step, delay in ms]. Step 5 is the typing dots, left running at the end.
  var SCRIPT = [[1, 500], [2, 1500], [3, 2700], [4, 3400], [5, 4200]];

  function steps(n) {
    return demo.querySelectorAll('[data-step="' + n + '"]');
  }

  function play() {
    timers.forEach(clearTimeout);
    timers = [];
    demo.querySelectorAll("[data-step]").forEach(function (el) {
      el.classList.remove("is-shown");
    });
    if (reducedMotion) {
      demo.classList.remove("is-playing"); // everything simply shows
      return;
    }
    demo.classList.add("is-playing");
    SCRIPT.forEach(function (entry) {
      timers.push(setTimeout(function () {
        steps(entry[0]).forEach(function (el) { el.classList.add("is-shown"); });
      }, entry[1]));
    });
  }

  // Start once the window is actually on screen, so it isn't over before
  // anyone looks at it.
  if ("IntersectionObserver" in window && !reducedMotion) {
    demo.classList.add("is-playing");
    var seen = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) {
        seen.disconnect();
        play();
      }
    }, { threshold: 0.25 });
    seen.observe(demo);
  } else {
    play();
  }

  document.getElementById("replay").addEventListener("click", play);

  // --- accent colour, like Settings > Appearance in the app -----------------

  function lighter(hex, amount) {
    var n = parseInt(hex.slice(1), 16);
    var mix = function (c) { return Math.round(c + (255 - c) * amount); };
    var r = mix(n >> 16), g = mix((n >> 8) & 255), b = mix(n & 255);
    return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }

  var swatches = document.querySelectorAll(".af-swatch");
  swatches.forEach(function (swatch) {
    swatch.addEventListener("click", function () {
      var colour = swatch.getAttribute("data-accent");
      demo.style.setProperty("--accent", colour);
      demo.style.setProperty("--accent-top", lighter(colour, 0.22));
      swatches.forEach(function (s) {
        var on = s === swatch;
        s.classList.toggle("is-on", on);
        s.setAttribute("aria-pressed", on ? "true" : "false");
      });
    });
  });

  // --- invite requests --------------------------------------------------------

  function embedUrl(url) {
    var clean = url.split("#")[0];
    if (/[?&]embedded=true/.test(clean)) return clean;
    clean = clean.replace(/\/(edit|viewform)?(\?.*)?$/, "/viewform$2");
    return clean + (clean.indexOf("?") === -1 ? "?" : "&") + "embedded=true";
  }

  if (REQUEST_FORM_URL) {
    var holder = document.getElementById("requestForm");
    var frame = document.createElement("iframe");
    frame.src = embedUrl(REQUEST_FORM_URL);
    frame.title = "Ask for an Affinity invite";
    frame.loading = "lazy";
    frame.textContent = "Loadingâ€¦";
    holder.innerHTML = "";
    holder.classList.remove("is-empty");
    holder.appendChild(frame);
  }

  document.getElementById("year").textContent = new Date().getFullYear();
})();
