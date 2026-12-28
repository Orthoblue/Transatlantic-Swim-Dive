(function () {
  "use strict";

  var STORAGE_KEY = "tsd-club-snow";
  var script = document.currentScript;
  var logosUrl = (script && script.getAttribute("data-logos")) || "/assets/club-logos/logos.json";
  var logosBase = (script && script.getAttribute("data-base")) || "/assets/club-logos/";
  var motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  var mobileQuery = window.matchMedia ? window.matchMedia("(max-width: 760px)") : null;

  var overlay = null;
  var toggle = null;
  var logoFiles = null;
  var started = false;
  var paused = false;

  function prefersReducedMotion() {
    return !!(motionQuery && motionQuery.matches);
  }

  function previewForced() {
    try {
      return new URLSearchParams(window.location.search).get("snow") === "1";
    } catch (error) {
      return /(?:\?|&)snow=1(?:&|$)/.test(window.location.search);
    }
  }

  function inSeason(date) {
    var month = date.getMonth();
    var day = date.getDate();
    if (month === 11 && day >= 1) return true;
    if (month === 0 && day <= 6) return true;
    return false;
  }

  function readPaused() {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === "off";
    } catch (error) {
      return false;
    }
  }

  function writePaused(nextPaused) {
    try {
      window.localStorage.setItem(STORAGE_KEY, nextPaused ? "off" : "on");
    } catch (error) {}
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function randInt(min, max) {
    return Math.floor(rand(min, max + 1));
  }

  function shuffle(list) {
    var copy = list.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function isMobile() {
    return !!(mobileQuery && mobileQuery.matches);
  }

  function flakeCount() {
    return isMobile() ? randInt(6, 8) : randInt(10, 14);
  }

  function flakeLeft() {
    if (isMobile()) {
      return Math.random() < 0.5 ? rand(-1, 6) : rand(93, 99);
    }
    var gutter = Math.max(4, ((window.innerWidth - Math.min(window.innerWidth, 70 * 16)) / 2) / window.innerWidth * 100);
    var band = Math.min(10, Math.max(4, gutter - 1));
    return Math.random() < 0.5 ? rand(-1, band) : rand(100 - band, 99);
  }

  function setToggleState() {
    if (!toggle) return;
    toggle.setAttribute("aria-pressed", paused ? "false" : "true");
    toggle.setAttribute("aria-label", paused ? "Resume falling club logos" : "Pause falling club logos");
    toggle.classList.toggle("is-paused", paused);
    var label = toggle.querySelector(".club-snow-toggle-label");
    if (label) label.textContent = paused ? "Snow off" : "Snow on";
  }

  function clearOverlay() {
    if (!overlay) return;
    overlay.innerHTML = "";
    overlay.hidden = true;
    overlay.classList.add("is-paused");
  }

  function spawnFlakes() {
    if (!overlay || !logoFiles || !logoFiles.length) return;
    overlay.innerHTML = "";
    var mobile = isMobile();
    var count = Math.min(flakeCount(), logoFiles.length);
    var picked = shuffle(logoFiles).slice(0, count);
    var sizeMin = mobile ? 14 : 18;
    var sizeMax = mobile ? 22 : 30;

    for (var i = 0; i < picked.length; i++) {
      var flake = document.createElement("img");
      var size = rand(sizeMin, sizeMax);
      var duration = rand(16, 28);
      var sway = rand(10, 34) * (Math.random() < 0.5 ? -1 : 1);
      var rot = rand(-22, 22);
      flake.className = "club-snow-flake";
      flake.src = logosBase + picked[i];
      flake.alt = "";
      flake.decoding = "async";
      flake.draggable = false;
      flake.width = Math.round(size);
      flake.height = Math.round(size);
      flake.style.width = size.toFixed(1) + "px";
      flake.style.height = "auto";
      flake.style.left = flakeLeft().toFixed(2) + "%";
      flake.style.opacity = rand(0.10, 0.16).toFixed(2);
      flake.style.animationDuration = duration.toFixed(2) + "s";
      flake.style.animationDelay = (-rand(0, duration)).toFixed(2) + "s";
      flake.style.setProperty("--snow-sway", sway.toFixed(1) + "px");
      flake.style.setProperty("--snow-rot", rot.toFixed(1) + "deg");
      overlay.appendChild(flake);
    }

    overlay.hidden = false;
    overlay.classList.remove("is-paused");
  }

  function applyPaused() {
    setToggleState();
    if (paused) {
      clearOverlay();
      return;
    }
    if (logoFiles) {
      spawnFlakes();
      return;
    }
    loadLogos();
  }

  function loadLogos() {
    fetch(logosUrl, { credentials: "same-origin" })
      .then(function (response) {
        if (!response.ok) throw new Error("logo list unavailable");
        return response.json();
      })
      .then(function (data) {
        var files = Array.isArray(data) ? data : data && data.logos;
        if (!files || !files.length) return;
        logoFiles = files.filter(function (name) {
          return typeof name === "string" && /^[a-z0-9][a-z0-9._-]*\.png$/i.test(name);
        });
        if (!paused && !prefersReducedMotion()) spawnFlakes();
      })
      .catch(function () {});
  }

  function teardown() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    if (toggle && toggle.parentNode) toggle.parentNode.removeChild(toggle);
    document.body.classList.remove("has-club-snow");
    overlay = null;
    toggle = null;
    started = false;
  }

  function buildUi() {
    overlay = document.createElement("div");
    overlay.className = "club-snow";
    overlay.setAttribute("aria-hidden", "true");
    overlay.hidden = true;

    toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "club-snow-toggle";
    toggle.innerHTML =
      '<svg class="club-snow-toggle-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">' +
      '<path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" d="M12 3v18M5.2 7.1l13.6 9.8M5.2 16.9l13.6-9.8"/>' +
      "</svg>" +
      '<span class="club-snow-toggle-label sr-only">Snow on</span>';
    toggle.addEventListener("click", function () {
      paused = !paused;
      writePaused(paused);
      applyPaused();
    });

    document.body.appendChild(overlay);
    placeToggle(toggle);
    document.body.classList.add("has-club-snow");
    if (mobileQuery) {
      var onViewportChange = function () { placeToggle(toggle); };
      if (mobileQuery.addEventListener) mobileQuery.addEventListener("change", onViewportChange);
      else if (mobileQuery.addListener) mobileQuery.addListener(onViewportChange);
    }
  }

  function placeToggle(button) {
    if (!button) return;
    var header = document.querySelector(".site-header");
    var headerInner = document.querySelector(".header-inner");
    var navButton = headerInner && headerInner.querySelector(".nav-button");
    if (isMobile() && headerInner && navButton) headerInner.insertBefore(button, navButton);
    else if (header) header.appendChild(button);
    else document.body.appendChild(button);
  }

  function start() {
    if (started) return;
    if (prefersReducedMotion()) return;
    if (!previewForced() && !inSeason(new Date())) return;
    started = true;
    paused = readPaused();
    buildUi();
    applyPaused();
  }

  if (motionQuery) {
    var onMotionChange = function () {
      if (prefersReducedMotion()) teardown();
      else start();
    };
    if (motionQuery.addEventListener) motionQuery.addEventListener("change", onMotionChange);
    else if (motionQuery.addListener) motionQuery.addListener(onMotionChange);
  }

  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start);
})();
