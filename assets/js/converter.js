/*
 * Transatlantic Swim Dive — SCY / SCM / LCM swim time converter.
 *
 * Conversion method: the course-conversion formula SportsEngine Motion publishes
 * for USA Swimming teams ("How to Perform Course Conversion/Factoring of Times",
 * updated 6 August 2026). Times are handled in hundredths of a second.
 *
 *   SCY -> SCM or LCM : hsecs * fFactor + fIncre
 *   LCM -> SCY or SCM : (hsecs - fIncre) / fFactor
 *   SCM -> SCY        : hsecs / fFactor
 *   SCM -> LCM        : hsecs + fIncre
 *
 *   fFactor: 0.8925 for 500/1000 yd <-> 400/800 m (SCY <-> LCM)
 *            1.02   for 1650 yd <-> 1500 m (SCY <-> LCM)
 *            1.0    for LCM <-> SCM
 *            1.11   otherwise
 *   Increments (hundredths) per 50: Fly 70, Back 60, Breast 100, Free 80, IM 80,
 *   multiplied by 1 / 2 / 4 / 8 for 50 / 100 / 200 / 400. SCY <-> SCM: 0.
 *
 * The published table gives no direct SCY <-> SCM factor for the 500/400,
 * 1000/800 and 1650/1500 freestyle pairs, so those two short-course times are
 * linked through long course (SCY -> LCM -> SCM and back), which keeps every
 * direction consistent and round-trip safe.
 *
 * World Aquatics points: P = 1000 * (B / T)^3, truncated to an integer, using the
 * official World Aquatics 2026 base times (SCM valid 01.09.2026-31.08.2027,
 * LCM valid 01.01.2026-31.12.2026). World Aquatics publishes no yard base times.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.TSDConverter = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  var api;

  var COURSES = ["SCY", "SCM", "LCM"];

  var INCRE = { free: 80, back: 60, breast: 100, fly: 70, im: 80 };
  var STROKE_NAME = { free: "Free", back: "Back", breast: "Breast", fly: "Fly", im: "IM" };

  // metres: distance swum in SCM/LCM. yards: distance swum in SCY.
  var EVENTS = [
    { id: "50free", stroke: "free", metres: 50, yards: 50 },
    { id: "100free", stroke: "free", metres: 100, yards: 100 },
    { id: "200free", stroke: "free", metres: 200, yards: 200 },
    { id: "400free", stroke: "free", metres: 400, yards: 500, distance: true },
    { id: "800free", stroke: "free", metres: 800, yards: 1000, distance: true },
    { id: "1500free", stroke: "free", metres: 1500, yards: 1650, distance: true },
    { id: "50back", stroke: "back", metres: 50, yards: 50 },
    { id: "100back", stroke: "back", metres: 100, yards: 100 },
    { id: "200back", stroke: "back", metres: 200, yards: 200 },
    { id: "50breast", stroke: "breast", metres: 50, yards: 50 },
    { id: "100breast", stroke: "breast", metres: 100, yards: 100 },
    { id: "200breast", stroke: "breast", metres: 200, yards: 200 },
    { id: "50fly", stroke: "fly", metres: 50, yards: 50 },
    { id: "100fly", stroke: "fly", metres: 100, yards: 100 },
    { id: "200fly", stroke: "fly", metres: 200, yards: 200 },
    { id: "100im", stroke: "im", metres: 100, yards: 100, noLcm: true },
    { id: "200im", stroke: "im", metres: 200, yards: 200 },
    { id: "400im", stroke: "im", metres: 400, yards: 400 }
  ];

  // Official World Aquatics 2026 base times, in seconds.
  var BASE_TIMES = {
    SCM: {
      men: { "50free": 19.90, "100free": 44.84, "200free": 98.61, "400free": 212.25, "800free": 440.46, "1500free": 846.88,
        "50back": 22.11, "100back": 48.16, "200back": 105.12, "50breast": 24.95, "100breast": 55.28, "200breast": 119.52,
        "50fly": 21.32, "100fly": 47.68, "200fly": 106.85, "100im": 49.28, "200im": 108.88, "400im": 234.81 },
      women: { "50free": 22.83, "100free": 49.93, "200free": 109.36, "400free": 230.25, "800free": 474.00, "1500free": 908.24,
        "50back": 25.23, "100back": 54.02, "200back": 117.33, "50breast": 28.37, "100breast": 62.36, "200breast": 132.50,
        "50fly": 23.72, "100fly": 52.71, "200fly": 119.32, "100im": 55.11, "200im": 121.63, "400im": 255.48 }
    },
    LCM: {
      men: { "50free": 20.91, "100free": 46.40, "200free": 102.00, "400free": 219.96, "800free": 452.12, "1500free": 870.67,
        "50back": 23.55, "100back": 51.60, "200back": 111.92, "50breast": 25.95, "100breast": 56.88, "200breast": 125.48,
        "50fly": 22.27, "100fly": 49.45, "200fly": 110.34, "200im": 112.69, "400im": 242.50 },
      women: { "50free": 23.61, "100free": 51.71, "200free": 112.23, "400free": 234.18, "800free": 484.12, "1500free": 920.48,
        "50back": 26.86, "100back": 57.13, "200back": 123.14, "50breast": 29.16, "100breast": 64.13, "200breast": 137.55,
        "50fly": 24.43, "100fly": 54.60, "200fly": 121.81, "200im": 125.70, "400im": 263.65 }
    }
  };

  function getEvent(id) {
    for (var i = 0; i < EVENTS.length; i++) if (EVENTS[i].id === id) return EVENTS[i];
    return null;
  }

  function eventLabel(ev, course) {
    var d = course === "SCY" ? ev.yards : ev.metres;
    var unit = course === "SCY" ? "yd" : "m";
    return d + " " + unit + " " + STROKE_NAME[ev.stroke];
  }

  function optionLabel(ev) {
    if (ev.distance) return ev.yards + " yd / " + ev.metres + " m Free";
    if (ev.stroke === "im" && ev.metres === 400) return "400 yd / 400 m IM";
    return ev.metres + " " + STROKE_NAME[ev.stroke] + (ev.noLcm ? " (short course only)" : "");
  }

  // Turn increment in hundredths for short course <-> long course.
  function turnIncrement(ev) {
    if (ev.distance) {
      if (ev.metres === 400) return 640;
      if (ev.metres === 800) return 1280;
      return 2400;
    }
    return INCRE[ev.stroke] * (ev.metres / 50);
  }

  // SCY <-> LCM factor for the distance freestyle pairs (otherwise 1.11).
  function yardLongFactor(ev) {
    if (!ev.distance) return 1.11;
    return ev.metres === 1500 ? 1.02 : 0.8925;
  }

  function roundH(x) {
    return Math.round(x + 1e-9);
  }

  // Convert hundredths from one course to another. Returns hundredths (unrounded float).
  function convertH(ev, from, to, h) {
    if (from === to) return h;
    var inc = turnIncrement(ev);
    var f = yardLongFactor(ev);
    if (ev.distance) {
      // Link the courses through LCM.
      var lcm;
      if (from === "LCM") lcm = h;
      else if (from === "SCM") lcm = h + inc;
      else lcm = h * f; // SCY -> LCM
      if (to === "LCM") return lcm;
      if (to === "SCM") return lcm - inc;
      return lcm / f; // -> SCY
    }
    if (from === "SCY" && to === "SCM") return h * 1.11;
    if (from === "SCM" && to === "SCY") return h / 1.11;
    if (from === "SCM" && to === "LCM") return h + inc;
    if (from === "LCM" && to === "SCM") return h - inc;
    if (from === "SCY" && to === "LCM") return h * 1.11 + inc;
    if (from === "LCM" && to === "SCY") return (h - inc) / 1.11;
    return h;
  }

  /*
   * Parse "mm:ss.hh", "m:ss.hh", "ss.hh", "ss", with "." or "," decimals.
   * Also accepts bare digits as timing-pad entry: "5040" -> 50.40, "14850" -> 1:48.50.
   * Returns { ok: true, hundredths } or { ok: false, error }.
   */
  function parseTime(raw) {
    var s = String(raw == null ? "" : raw).trim().replace(",", ".");
    if (!s) return { ok: false, error: "Enter a time, for example 50.40 or 1:48.50." };
    if (/^\d{3,6}$/.test(s)) {
      var frac = s.slice(-2);
      var rest = s.slice(0, -2);
      var secs = rest.slice(-2);
      var mins = rest.slice(0, -2);
      s = (mins ? mins + ":" : "") + secs + "." + frac;
    }
    var m = /^(?:(\d{1,3}):)?(\d{1,2})(?:\.(\d{1,2}))?$/.exec(s);
    if (!m && /^\d{1,3}:\d{1,2}(?:\.\d{1,2})?$/.test(s) === false && /^\d{1,3}\.\d{1,2}$/.test(s)) {
      // seconds of 100 or more without minutes, e.g. 102.35
      m = null;
      var m2 = /^(\d{3})\.(\d{1,2})$/.exec(s);
      if (m2) {
        var total = parseInt(m2[1], 10) * 100 + parseInt((m2[2] + "0").slice(0, 2), 10);
        return total > 0 ? { ok: true, hundredths: total } : { ok: false, error: "Enter a time greater than zero." };
      }
    }
    if (!m) {
      if (/\.\d{3,}/.test(s)) return { ok: false, error: "Use hundredths of a second, for example 50.40." };
      return { ok: false, error: "That time isn't recognised. Use mm:ss.hh (1:48.50) or ss.hh (50.40)." };
    }
    var mins2 = m[1] ? parseInt(m[1], 10) : 0;
    var secs2 = parseInt(m[2], 10);
    var hundredths = m[3] ? parseInt((m[3] + "0").slice(0, 2), 10) : 0;
    if (m[1] && secs2 > 59) return { ok: false, error: "Seconds must be below 60 when minutes are given." };
    if (!m[1] && secs2 > 59 && m[2].length > 2) return { ok: false, error: "That time isn't recognised." };
    var total2 = (mins2 * 60 + secs2) * 100 + hundredths;
    if (total2 <= 0) return { ok: false, error: "Enter a time greater than zero." };
    if (total2 > 3 * 60 * 60 * 100) return { ok: false, error: "That time is too long to convert." };
    return { ok: true, hundredths: total2 };
  }

  function formatTime(h) {
    h = Math.round(h);
    var mins = Math.floor(h / 6000);
    var secs = Math.floor((h % 6000) / 100);
    var hh = h % 100;
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    if (mins > 0) return mins + ":" + pad(secs) + "." + pad(hh);
    return secs + "." + pad(hh);
  }

  function worldAquaticsPoints(eventId, course, gender, hundredths) {
    var table = BASE_TIMES[course];
    if (!table) return null;
    var g = gender === "women" ? "women" : "men";
    var base = table[g][eventId];
    if (!base || !(hundredths > 0)) return null;
    var t = hundredths / 100;
    return Math.floor(1000 * Math.pow(base / t, 3) + 1e-9);
  }

  /*
   * Convert one performance to all three courses.
   * Returns { ok, error, event, source, results: { SCY:{hundredths,time,label,points}, ... } }
   */
  function convertAll(opts) {
    var ev = getEvent(opts.event);
    if (!ev) return { ok: false, error: "Choose an event." };
    var from = opts.course;
    if (COURSES.indexOf(from) === -1) return { ok: false, error: "Choose the course the time was swum in." };
    if (ev.noLcm && from === "LCM") return { ok: false, error: "The 100 IM is only swum in short course (SCY or SCM)." };
    var parsed = typeof opts.hundredths === "number" ? { ok: true, hundredths: opts.hundredths } : parseTime(opts.time);
    if (!parsed.ok) return parsed;
    var gender = opts.gender === "women" ? "women" : "men";
    var results = {};
    for (var i = 0; i < COURSES.length; i++) {
      var c = COURSES[i];
      if (c === "LCM" && ev.noLcm) {
        results[c] = { available: false, label: "100 m IM", note: "Not swum in long course" };
        continue;
      }
      var h = roundH(convertH(ev, from, c, parsed.hundredths));
      if (h <= 0) return { ok: false, error: "That time is too short to convert for this event." };
      results[c] = {
        available: true,
        hundredths: h,
        time: formatTime(h),
        label: eventLabel(ev, c),
        points: worldAquaticsPoints(ev.id, c, gender, h),
        source: c === from
      };
    }
    return { ok: true, event: ev, source: from, gender: gender, hundredths: parsed.hundredths, results: results };
  }


  api = {
    EVENTS: EVENTS,
    COURSES: COURSES,
    BASE_TIMES: BASE_TIMES,
    getEvent: getEvent,
    eventLabel: eventLabel,
    optionLabel: optionLabel,
    parseTime: parseTime,
    formatTime: formatTime,
    convertH: convertH,
    convertAll: convertAll,
    worldAquaticsPoints: worldAquaticsPoints
  };

  // ---------- Page UI (browser only) ----------
  if (typeof document === "undefined") return api;
  var form = document.getElementById("converter-form");
  if (!form) return api;

  var genderInputs = form.querySelectorAll('input[name="gender"]');
  var eventSel = document.getElementById("conv-event");
  var courseSel = document.getElementById("conv-course");
  var timeInput = document.getElementById("conv-time");
  var errorEl = document.getElementById("conv-error");
  var resultsEl = document.getElementById("conv-results");
  var copyBtn = document.getElementById("conv-copy");
  var copyStatus = document.getElementById("conv-copy-status");
  var exampleBtn = document.getElementById("conv-example");
  var lastResult = null;

  api.EVENTS.forEach(function (ev) {
    var o = document.createElement("option");
    o.value = ev.id;
    o.textContent = api.optionLabel(ev);
    eventSel.appendChild(o);
  });
  eventSel.value = "100free";

  function gender() {
    for (var i = 0; i < genderInputs.length; i++) if (genderInputs[i].checked) return genderInputs[i].value;
    return "men";
  }

  var COURSE_NAME = { SCY: "Short course yards", SCM: "Short course metres", LCM: "Long course metres" };
  var COURSE_POOL = { SCY: "25 yd pool", SCM: "25 m pool", LCM: "50 m pool" };

  function setCard(course, data, genderLabel) {
    var card = document.getElementById("conv-card-" + course);
    var evEl = card.querySelector(".conv-card-event");
    var timeEl = card.querySelector(".conv-card-time");
    var ptsEl = card.querySelector(".conv-card-points");
    var badge = card.querySelector(".conv-card-badge");
    card.classList.toggle("is-source", !!(data && data.source));
    card.classList.toggle("is-empty", !data || !data.available);
    badge.hidden = !(data && data.source);
    if (!data) {
      evEl.textContent = course === "SCY" ? "Yards" : "Metres";
      timeEl.textContent = "—";
      ptsEl.textContent = "";
      return;
    }
    evEl.textContent = data.label;
    if (!data.available) {
      timeEl.textContent = "—";
      ptsEl.textContent = data.note || "";
      return;
    }
    timeEl.textContent = data.time;
    if (course === "SCY") {
      ptsEl.textContent = "World Aquatics points: not issued for yards";
    } else if (data.points != null) {
      ptsEl.textContent = "World Aquatics points: " + data.points + " (" + genderLabel + ")";
    } else {
      ptsEl.textContent = "";
    }
  }

  function clearResults() {
    ["SCY", "SCM", "LCM"].forEach(function (c) { setCard(c, null); });
    resultsEl.classList.add("is-idle");
    copyBtn.disabled = true;
    lastResult = null;
  }

  function update(showErrorWhenEmpty) {
    var raw = timeInput.value.trim();
    copyStatus.textContent = "";
    if (!raw) {
      errorEl.textContent = showErrorWhenEmpty ? "Enter a time, for example 50.40 or 1:48.50." : "";
      timeInput.removeAttribute("aria-invalid");
      clearResults();
      return;
    }
    var g = gender();
    var res = api.convertAll({ event: eventSel.value, course: courseSel.value, time: raw, gender: g });
    if (!res.ok) {
      errorEl.textContent = res.error;
      timeInput.setAttribute("aria-invalid", "true");
      clearResults();
      return;
    }
    errorEl.textContent = "";
    timeInput.removeAttribute("aria-invalid");
    var gl = g === "women" ? "women" : "men";
    ["SCY", "SCM", "LCM"].forEach(function (c) { setCard(c, res.results[c], gl); });
    resultsEl.classList.remove("is-idle");
    copyBtn.disabled = false;
    lastResult = res;
  }

  function summaryText() {
    if (!lastResult) return "";
    var r = lastResult;
    var g = r.gender === "women" ? "Women" : "Men";
    var lines = [api.eventLabel(r.event, r.source) + " · " + g + " · swum in " + r.source + ": " + api.formatTime(r.hundredths)];
    ["SCY", "SCM", "LCM"].forEach(function (c) {
      var d = r.results[c];
      if (!d.available) { lines.push(c + ": not swum in long course"); return; }
      var line = c + " (" + d.label + "): " + d.time + (d.source ? " (entered)" : "");
      if (c !== "SCY" && d.points != null) line += " · " + d.points + " WA pts";
      lines.push(line);
    });
    lines.push("Estimate for comparison only. Transatlantic Swim Dive converter.");
    return lines.join("\n");
  }

  function copyResults() {
    var text = summaryText();
    if (!text) return;
    function done(ok) { copyStatus.textContent = ok ? "Results copied." : "Copy failed. Select the results and copy them manually."; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { fallback(text, done); });
    } else fallback(text, done);
  }

  function fallback(text, done) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      done(ok);
    } catch (e) { done(false); }
  }

  form.addEventListener("submit", function (e) { e.preventDefault(); update(true); });
  form.addEventListener("input", function () { update(false); });
  form.addEventListener("change", function () { update(false); });
  copyBtn.addEventListener("click", copyResults);
  exampleBtn.addEventListener("click", function () {
    eventSel.value = "100fly";
    courseSel.value = "SCM";
    timeInput.value = "50.40";
    update(false);
    timeInput.focus();
  });

  // Optional shareable state: /converter/?event=100fly&course=SCM&time=50.40&gender=women
  try {
    var q = new URLSearchParams(location.search);
    if (q.get("event") && api.getEvent(q.get("event"))) eventSel.value = q.get("event");
    if (q.get("course") && api.COURSES.indexOf(q.get("course")) !== -1) courseSel.value = q.get("course");
    if (q.get("gender") === "women" || q.get("gender") === "men") {
      for (var i = 0; i < genderInputs.length; i++) genderInputs[i].checked = genderInputs[i].value === q.get("gender");
    }
    if (q.get("time")) timeInput.value = q.get("time");
  } catch (e) { /* ignore */ }

  clearResults();
  if (timeInput.value.trim()) update(false);
  return api;
});
