/*
 * World Aquatics (FINA) Points Calculator (/converter/).
 * P = 1000 * (B / T)^3, truncated to an integer.
 * Base times: official "World Aquatics Points - Base Times", SCM (25m) 2026
 * (valid 01.09.2026 - 31.08.2027) and LCM (50m) 2026 (valid 01.01.2026 - 31.12.2026),
 * as published on https://www.worldaquatics.com/swimming/points and held in converter.js.
 *
 * Reverse lookup follows the World Aquatics note: start from the exact inverse
 * T = B / (P / 1000) ^ (1/3), then step by one hundredth until the forward
 * calculation gives the requested points. The result is the slowest time that
 * still scores at least the requested points.
 */
(function () {
  "use strict";
  var api = window.TSDConverter;
  var form = document.getElementById("points-form");
  if (!api || !form) return;

  var courseSel = document.getElementById("points-course");
  var eventSel = document.getElementById("points-event");
  var timeInput = document.getElementById("points-time");
  var targetInput = document.getElementById("points-target");
  var timeField = document.getElementById("points-time-field");
  var pointsField = document.getElementById("points-points-field");
  var errorEl = document.getElementById("points-error");
  var resultEl = document.getElementById("points-result");
  var labelEl = document.getElementById("points-result-label");
  var valueEl = document.getElementById("points-result-value");
  var detailEl = document.getElementById("points-result-detail");
  var baseEventEl = document.getElementById("points-base-event");
  var baseTimeEl = document.getElementById("points-base-time");
  var baseTableEl = document.getElementById("points-base-table");

  var TABLE_LABEL = {
    LCM: "LCM 2026 (valid 1 Jan – 31 Dec 2026)",
    SCM: "SCM 2026 (valid 1 Sep 2026 – 31 Aug 2027)"
  };
  var STROKE_FULL = { free: "Freestyle", back: "Backstroke", breast: "Breaststroke", fly: "Butterfly", im: "Individual Medley" };

  function mode() {
    var checked = form.querySelector('input[name="points-mode"]:checked');
    return checked ? checked.value : "time";
  }

  function gender() {
    var checked = form.querySelector('input[name="points-gender"]:checked');
    return checked && checked.value === "women" ? "women" : "men";
  }

  function fillEvents() {
    var course = courseSel.value;
    var prev = eventSel.value;
    eventSel.innerHTML = "";
    api.EVENTS.forEach(function (ev) {
      if (ev.noLcm && course === "LCM") return;
      var o = document.createElement("option");
      o.value = ev.id;
      o.textContent = ev.metres + " m " + STROKE_FULL[ev.stroke];
      eventSel.appendChild(o);
    });
    if (prev && eventSel.querySelector('option[value="' + prev + '"]')) eventSel.value = prev;
    else eventSel.value = "100free";
  }

  function baseTime(course, g, eventId) {
    var table = api.BASE_TIMES[course];
    return table && table[g] ? table[g][eventId] : null;
  }

  function pointsFor(base, hundredths) {
    return Math.floor(1000 * Math.pow(base / (hundredths / 100), 3) + 1e-9);
  }

  // Slowest time (hundredths) that scores at least target points.
  function targetTime(base, target) {
    var est = base / Math.pow(target / 1000, 1 / 3);
    var h = Math.round(est * 100);
    if (h < 1) h = 1;
    var guard = 0;
    while (h > 1 && pointsFor(base, h) < target && guard++ < 100000) h--;
    while (pointsFor(base, h + 1) >= target && guard++ < 100000) h++;
    return h;
  }

  function idle(message) {
    resultEl.classList.add("is-idle");
    valueEl.textContent = "—";
    detailEl.textContent = message;
  }

  function update() {
    errorEl.textContent = "";
    timeInput.removeAttribute("aria-invalid");
    targetInput.removeAttribute("aria-invalid");
    var m = mode();
    timeField.hidden = m !== "time";
    pointsField.hidden = m !== "points";

    var course = courseSel.value;
    var g = gender();
    var ev = api.getEvent(eventSel.value);
    var base = ev ? baseTime(course, g, ev.id) : null;
    baseEventEl.textContent = ev ? ev.metres + " m " + STROKE_FULL[ev.stroke] + " · " + course + " · " + (g === "women" ? "Women" : "Men") : "—";
    baseTimeEl.textContent = base ? api.formatTime(Math.round(base * 100)) + " (" + base.toFixed(2) + " s)" : "Not published";
    baseTableEl.textContent = TABLE_LABEL[course] || course;

    if (!base) {
      idle("No official base time is published for this event in this course.");
      return;
    }

    if (m === "time") {
      labelEl.textContent = "World Aquatics points";
      var raw = timeInput.value.trim();
      if (!raw) { idle("Enter a time to see its points."); return; }
      var parsed = api.parseTime(raw);
      if (!parsed.ok) {
        errorEl.textContent = parsed.error;
        timeInput.setAttribute("aria-invalid", "true");
        idle("Enter a valid time to see its points.");
        return;
      }
      var pts = pointsFor(base, parsed.hundredths);
      resultEl.classList.remove("is-idle");
      valueEl.textContent = pts.toLocaleString("en-GB");
      detailEl.textContent = api.formatTime(parsed.hundredths) + " · " + ev.metres + " m " + STROKE_FULL[ev.stroke] + " · " + course + " · " + (g === "women" ? "Women" : "Men");
      return;
    }

    labelEl.textContent = "Target time";
    var praw = targetInput.value.trim().replace(/,/g, "");
    if (!praw) { idle("Enter a points target to see the time needed."); return; }
    if (!/^\d{1,4}$/.test(praw) || parseInt(praw, 10) <= 0) {
      errorEl.textContent = "Enter target points as a whole number, for example 700.";
      targetInput.setAttribute("aria-invalid", "true");
      idle("Enter a valid points target.");
      return;
    }
    var target = parseInt(praw, 10);
    if (target > 1500) {
      errorEl.textContent = "Enter a points target of 1500 or less.";
      targetInput.setAttribute("aria-invalid", "true");
      idle("Enter a valid points target.");
      return;
    }
    var h = targetTime(base, target);
    resultEl.classList.remove("is-idle");
    valueEl.textContent = api.formatTime(h);
    detailEl.textContent = "Slowest time that scores " + target.toLocaleString("en-GB") + " points (" + pointsFor(base, h) + " pts; " + api.formatTime(h + 1) + " scores " + pointsFor(base, h + 1) + ") · " + course + " · " + (g === "women" ? "Women" : "Men");
  }

  fillEvents();
  courseSel.addEventListener("change", function () { fillEvents(); update(); });
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  form.addEventListener("submit", function (e) { e.preventDefault(); update(); });
  update();
})();
