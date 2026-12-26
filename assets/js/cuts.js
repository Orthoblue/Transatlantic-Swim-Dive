(function () {
  "use strict";

  var form = document.getElementById("cuts-filters");
  if (!form) return;

  var indexUrl = form.getAttribute("data-index") || "/cuts/index.json";
  var baseUrl = form.getAttribute("data-base") || "/cuts/";
  var pillsWrap = document.getElementById("cuts-org-pills");
  var countryEl = document.getElementById("cuts-country");
  var levelEl = document.getElementById("cuts-level");
  var meetEl = document.getElementById("cuts-meet");
  var genderEl = document.getElementById("cuts-gender");
  var ageEl = document.getElementById("cuts-age");
  var courseEl = document.getElementById("cuts-course");
  var eventEl = document.getElementById("cuts-event");
  var pbEl = document.getElementById("cuts-pb");
  var pbCourseEl = document.getElementById("cuts-pb-course");
  var resetBtn = document.getElementById("cuts-reset");
  var pbClearBtn = document.getElementById("cuts-pb-clear");
  var pbSummaryEl = document.getElementById("cuts-pb-summary");
  var errorEl = document.getElementById("cuts-error");
  var countEl = document.getElementById("cuts-count");
  var metaEl = document.getElementById("cuts-meta");
  var resultsEl = document.getElementById("cuts-results");
  var covStatEl = document.getElementById("cuts-coverage-stat");
  var covBodyEl = document.getElementById("cuts-coverage-body");

  var MANIFEST = null;
  var MEETS_BY_ID = {};
  var CACHE = {}; // meetId -> rows[]
  var activeOrg = "all";
  // Country dropdown -> governing bodies. UK (All) = Aquatics GB + the Home Nations.
  var COUNTRY_ORGS = {
    uk: ["Aquatics GB", "Swim England", "Swim Wales", "Scottish Swimming"],
    england: ["Swim England"],
    scotland: ["Scottish Swimming"],
    wales: ["Swim Wales"],
    gb: ["Aquatics GB"],
    ireland: ["Swim Ireland"],
    usa: ["NCAA"]
  };
  var ORG_COUNTRY = {
    "all": "all",
    "Swim England": "england",
    "Aquatics GB": "gb",
    "Swim Wales": "wales",
    "Scottish Swimming": "scotland",
    "Swim Ireland": "ireland",
    "NCAA": "usa"
  };

  function countryMatches(m, country) {
    if (!country || country === "all") return true;
    var orgs = COUNTRY_ORGS[country];
    return !orgs || orgs.indexOf(m.org) !== -1;
  }

  function setActiveOrg(org) {
    activeOrg = org;
    Array.prototype.forEach.call(pillsWrap.querySelectorAll("button[data-org]"), function (b) {
      var on = b.getAttribute("data-org") === org;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
  }
  var expandedMeets = {};
  var INITIAL_ROW_CAP = 80;
  var AUTO_LOAD_LIMIT = 4;

  var COURSE_LABELS = { LCM: "50m LCM", SCM: "25m SCM", SCY: "25 yd SCY" };
  var GENDER_LABELS = { F: "Female", M: "Male / Open" };
  var CANON_EVENTS = [
    "50 Free", "100 Free", "200 Free", "400 Free", "500 Free", "800 Free", "1500 Free", "1650 Free",
    "50 Back", "100 Back", "200 Back",
    "50 Breast", "100 Breast", "200 Breast",
    "50 Fly", "100 Fly", "200 Fly",
    "100 IM", "200 IM", "400 IM",
    "200 Free Relay", "400 Free Relay", "800 Free Relay", "200 Medley Relay", "400 Medley Relay"
  ];

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function parseTimeSec(raw) {
    if (!raw) return null;
    if (window.TSDConverter && window.TSDConverter.parseTime) {
      var parsed = window.TSDConverter.parseTime(String(raw));
      return parsed.ok ? parsed.hundredths / 100 : null;
    }
    var s = String(raw).trim();
    if (!s) return null;
    var m = s.match(/^(\d{1,2}):(\d{2}(?:\.\d{1,2})?)$/);
    if (m) {
      var mins = parseInt(m[1], 10);
      var secs = parseFloat(m[2]);
      if (secs >= 60 || isNaN(secs)) return null;
      return mins * 60 + secs;
    }
    var m2 = s.match(/^(\d{1,3}(?:\.\d{1,2})?)$/);
    if (m2) {
      var v = parseFloat(m2[1]);
      if (isNaN(v) || v <= 0) return null;
      return v;
    }
    return null;
  }

  function fmtDiff(diffSec) {
    var sign = diffSec <= 0 ? "-" : "+";
    var abs = Math.abs(diffSec);
    if (abs >= 60) {
      var mins = Math.floor(abs / 60);
      var rem = (abs - mins * 60).toFixed(2);
      if (parseFloat(rem) < 10) rem = "0" + rem;
      return sign + mins + ":" + rem;
    }
    return sign + abs.toFixed(2) + "s";
  }

  function getScopedMeets() {
    if (!MANIFEST) return [];
    var country = countryEl ? countryEl.value : "all";
    var lvl = levelEl.value;
    var crs = courseEl.value;
    return MANIFEST.meets.filter(function (m) {
      if (activeOrg !== "all" && m.org !== activeOrg) return false;
      if (!countryMatches(m, country)) return false;
      if (lvl !== "all" && m.level !== lvl) return false;
      if (crs !== "all" && m.courses.indexOf(crs) === -1) return false;
      return true;
    });
  }

  function populateMeetOptions() {
    var prev = meetEl.value;
    var scoped = getScopedMeets();
    var html = '<option value="all">All matching competitions (' + scoped.length + ')</option>';
    scoped.forEach(function (m) {
      html += '<option value="' + esc(m.id) + '">' + esc(m.short_name) + " · " + esc(m.level) + "</option>";
    });
    meetEl.innerHTML = html;
    if (scoped.some(function (m) { return m.id === prev; })) {
      meetEl.value = prev;
    } else {
      meetEl.value = "all";
    }
  }

  function populateAgeOptions() {
    var prev = ageEl.value;
    var selectedMeet = meetEl.value;
    var scoped = getScopedMeets().filter(function (m) {
      return selectedMeet === "all" || m.id === selectedMeet;
    });
    var seen = {};
    var ages = [];
    scoped.forEach(function (m) {
      (m.age_groups || []).forEach(function (a) {
        if (!seen[a]) { seen[a] = true; ages.push(a); }
      });
    });
    var html = '<option value="all">All age groups</option>';
    ages.forEach(function (a) {
      html += '<option value="' + esc(a) + '">' + esc(a) + "</option>";
    });
    ageEl.innerHTML = html;
    ageEl.value = ages.indexOf(prev) !== -1 ? prev : "all";
  }

  function populateEventOptions() {
    var prev = eventEl.value;
    var html = '<option value="all">All events</option>';
    CANON_EVENTS.forEach(function (e) {
      html += '<option value="' + esc(e) + '">' + esc(e) + "</option>";
    });
    eventEl.innerHTML = html;
    eventEl.value = CANON_EVENTS.indexOf(prev) !== -1 ? prev : "all";
  }

  function loadMeetRows(m) {
    if (!m.data_file) return Promise.resolve([]);
    if (CACHE[m.id]) return Promise.resolve(CACHE[m.id]);
    return fetch(baseUrl + m.data_file)
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (payload) {
        CACHE[m.id] = payload.rows || [];
        return CACHE[m.id];
      });
  }

  // Map a cuts event name to the converter's event id (same conversion formulas as /converter/).
  var EVENT_IDS = {
    "50 Free": "50free", "100 Free": "100free", "200 Free": "200free", "400 Free": "400free",
    "500 Free": "400free", "800 Free": "800free", "1000 Free": "800free", "1500 Free": "1500free", "1650 Free": "1500free",
    "50 Back": "50back", "100 Back": "100back", "200 Back": "200back",
    "50 Breast": "50breast", "100 Breast": "100breast", "200 Breast": "200breast",
    "50 Fly": "50fly", "100 Fly": "100fly", "200 Fly": "200fly",
    "100 IM": "100im", "200 IM": "200im", "400 IM": "400im"
  };

  function fmtSec(sec) {
    var h = Math.round(sec * 100);
    if (window.TSDConverter && window.TSDConverter.formatTime) return window.TSDConverter.formatTime(h);
    return sec.toFixed(2);
  }

  function fmtGap(diffSec) {
    var abs = Math.round(Math.abs(diffSec) * 100) / 100;
    if (abs >= 60) {
      var mins = Math.floor(abs / 60);
      var rem = (abs - mins * 60).toFixed(2);
      if (parseFloat(rem) < 10) rem = "0" + rem;
      return mins + ":" + rem;
    }
    return abs.toFixed(2) + "s";
  }

  // Convert the PB (seconds) from pbCourse into rowCourse. Returns seconds or null.
  function convertPb(row, pbSec, pbCourse) {
    if (row.course === pbCourse) return pbSec;
    var conv = window.TSDConverter;
    var id = EVENT_IDS[row.event];
    if (!conv || !id) return null;
    var ev = conv.getEvent(id);
    if (!ev) return null;
    if (ev.noLcm && (row.course === "LCM" || pbCourse === "LCM")) return null;
    var h = conv.convertH(ev, pbCourse, row.course, Math.round(pbSec * 100));
    if (!(h > 0)) return null;
    return Math.round(h) / 100;
  }

  /*
   * Compare the PB with one cut row.
   * Target = qualifying time when the row has one, otherwise the consideration time.
   * Returns { cls, label, detail, converted, pbUsed, diff, hit, target, targetLabel } or null.
   */
  function evaluatePb(row, pbSec, pbCourse) {
    if (pbSec == null) return null;
    var converted = row.course !== pbCourse;
    var pbUsed = convertPb(row, pbSec, pbCourse);
    if (pbUsed == null) {
      return { cls: "cuts-pb-mismatch", label: "No conversion", detail: "", converted: false, skip: true };
    }
    var qtSec = row.qt ? parseTimeSec(row.qt) : null;
    var ctSec = row.ct ? parseTimeSec(row.ct) : null;
    var targetSec = qtSec != null ? qtSec : ctSec;
    if (targetSec == null) return null;
    var targetLabel = qtSec != null ? shortTargetLabel(row.qt_label, "QT") : shortTargetLabel(row.ct_label, "CT");
    var diff = Math.round((pbUsed - targetSec) * 100) / 100;
    var res = { converted: converted, pbUsed: pbUsed, diff: diff, target: targetSec, targetLabel: targetLabel, hit: diff <= 0 };
    if (diff <= 0) {
      res.cls = "cuts-pb-qual";
      res.label = "Hit";
      res.detail = "(−" + fmtGap(diff) + ")";
    } else if (qtSec != null && ctSec != null && pbUsed <= ctSec) {
      res.cls = "cuts-pb-cons";
      res.label = /provisional/i.test(row.ct_label || "") ? "Provisional" : "Consideration";
      res.detail = "(+" + fmtGap(diff) + " to " + targetLabel + ")";
      res.hit = false;
      res.consideration = true;
    } else {
      res.cls = "cuts-pb-chase";
      res.label = "+" + fmtGap(diff) + " off";
      res.detail = "";
    }
    return res;
  }

  // Short, scannable names for the standard a PB is measured against.
  function shortTargetLabel(label, fallback) {
    var l = String(label || "");
    if (/provisional/i.test(l)) return "Provisional";
    if (/consideration|cqt|^ct$/i.test(l)) return "CT";
    if (/auto/i.test(l)) return "Auto";
    if (/qualifying|qt/i.test(l)) return "QT";
    return l || fallback;
  }

  function pbBadgeHtml(ev, extraCls) {
    var clsAttr = extraCls ? ' class="' + extraCls + '"' : "";
    if (!ev) return "<td" + clsAttr + ">—</td>";
    var conv = ev.converted ? ' <span class="cuts-pb-conv" title="PB converted to ' + esc(ev.rowCourse || "") + '">conv.</span>' : "";
    var title = ev.converted ? ' title="Your PB converts to ' + esc(fmtSec(ev.pbUsed)) + " " + esc(ev.rowCourse || "") + '"' : "";
    return "<td" + clsAttr + '><span class="cuts-pb-pill ' + ev.cls + '"' + title + ">" + esc(ev.label) + (ev.detail ? " <strong>" + esc(ev.detail) + "</strong>" : "") + conv + "</span></td>";
  }

  function hidePbSummary() {
    if (!pbSummaryEl) return;
    pbSummaryEl.hidden = true;
    pbSummaryEl.innerHTML = "";
    pbSummaryEl.className = "cuts-pb-summary";
  }

  function describeRow(r, meetName) {
    var bits = [meetName, GENDER_LABELS[r.gender] || r.gender, r.age, r.course];
    return bits.filter(Boolean).join(" · ");
  }

  function renderMeetHeader(m) {
    var coursesBadges = m.courses
      .map(function (c) { return '<span class="cuts-badge cuts-badge-course">' + esc(COURSE_LABELS[c] || c) + "</span>"; })
      .join("");
    return (
      '<header class="cuts-meet-head">' +
      '<div class="cuts-meet-titles">' +
      '<p class="cuts-meet-org">' + esc(m.org_label) + " · " + esc(m.level) + (m.region ? " · " + esc(m.region) : "") + "</p>" +
      "<h2>" + esc(m.name) + "</h2>" +
      "</div>" +
      '<div class="cuts-meet-badges"><span class="cuts-badge cuts-badge-season">' + esc(m.season) + "</span>" + coursesBadges + "</div>" +
      "</header>" +
      '<div class="cuts-meet-meta">' +
      (m.window ? '<p class="cuts-meet-window"><strong>Qualifying window:</strong> ' + esc(m.window) + "</p>" : "") +
      (m.notes ? '<p class="cuts-meet-notes">' + esc(m.notes) + "</p>" : "") +
      '<p class="cuts-meet-source"><a href="' + esc(m.source_url) + '" target="_blank" rel="noopener noreferrer">' + esc(m.source_label) + ' <span aria-hidden="true">↗</span><span class="sr-only"> (opens in a new tab)</span></a></p>' +
      "</div>"
    );
  }

  function showPbPrompt(pbSec, pbCourse) {
    if (!pbSummaryEl) return;
    pbSummaryEl.hidden = false;
    pbSummaryEl.className = "cuts-pb-summary is-prompt";
    pbSummaryEl.innerHTML =
      '<p class="cuts-pb-summary-main"><strong>Your PB: ' + esc(fmtSec(pbSec)) + " " + esc(pbCourse) + '.</strong> ' +
      'Choose an <strong>Event</strong> in the filters above (for example 100 Free) to compare it with the matching cuts.</p>' +
      '<button type="button" class="button cuts-pb-pick" data-pb-pick-event>Choose event</button>';
  }

  function showPbStats(st, pbSec, pbCourse, eventName) {
    if (!pbSummaryEl) return;
    pbSummaryEl.hidden = false;
    if (st.total === 0) {
      pbSummaryEl.className = "cuts-pb-summary is-prompt";
      pbSummaryEl.innerHTML = '<p class="cuts-pb-summary-main">No comparable cuts for <strong>' + esc(eventName) + "</strong> with your PB of " + esc(fmtSec(pbSec)) + " " + esc(pbCourse) + ".</p>";
      return;
    }
    pbSummaryEl.className = "cuts-pb-summary " + (st.hit > 0 ? "is-hit" : "is-miss");
    var html = '<p class="cuts-pb-summary-main"><strong>Hit ' + st.hit + " of " + st.total + " matching cut" + (st.total === 1 ? "" : "s") + "</strong> · " +
      esc(eventName) + " · PB " + esc(fmtSec(pbSec)) + " " + esc(pbCourse) + "</p>";
    var bits = [];
    if (st.consideration > 0) bits.push(st.consideration + " more inside a consideration time");
    if (st.closest) bits.push("Closest miss: +" + fmtGap(st.closest.diff) + " (" + st.closest.text + ", " + st.closest.targetLabel + " " + fmtSec(st.closest.target) + ")");
    else if (st.best) bits.push("Biggest margin: −" + fmtGap(st.best.diff) + " (" + st.best.text + ")");
    if (st.converted > 0) bits.push(st.converted + " compared after converting your PB from " + pbCourse + " (marked conv.)");
    if (bits.length) html += '<p class="cuts-pb-summary-sub">' + bits.map(esc).join(" · ") + "</p>";
    pbSummaryEl.innerHTML = html;
  }

  function renderDirectoryCards(scopedMeets) {
    var totalRows = scopedMeets.reduce(function (acc, m) { return acc + (m.row_count || 0); }, 0);
    countEl.textContent =
      scopedMeets.length +
      " official competitions (" +
      totalRows.toLocaleString() +
      " verified standards) — pick a country or competition to view its standards";
    metaEl.textContent = "Data loads on demand for fast browsing";

    var out = ['<div class="cuts-meet-grid">'];
    scopedMeets.forEach(function (m) {
      var courses = m.courses.map(function (c) { return '<span class="cuts-badge cuts-badge-course">' + esc(c) + "</span>"; }).join("");
      var actionLabel = m.qualification_mode === "invite_only" ? "View invite window" : "View " + m.row_count + " standards";
      out.push('<article class="cuts-dir-card">');
      out.push('<p class="cuts-meet-org">' + esc(m.org_label) + " · " + esc(m.level) + (m.region ? " · " + esc(m.region) : "") + "</p>");
      out.push("<h3>" + esc(m.short_name) + "</h3>");
      out.push('<div class="cuts-meet-badges"><span class="cuts-badge cuts-badge-season">' + esc(m.season) + "</span>" + courses + "</div>");
      out.push('<div class="cuts-dir-actions"><button class="button button-quiet cuts-open-meet" type="button" data-open-meet="' + esc(m.id) + '">' + esc(actionLabel) + "</button></div>");
      out.push("</article>");
    });
    out.push("</div>");
    resultsEl.innerHTML = out.join("");
  }

  var renderToken = 0;

  function render() {
    if (!MANIFEST) return;
    var myToken = ++renderToken;

    var selectedMeet = meetEl.value;
    var selectedGender = genderEl.value;
    var selectedAge = ageEl.value;
    var selectedCourse = courseEl.value;
    var selectedEvent = eventEl.value;

    var pbRaw = pbEl.value.trim();
    var pbSec = null;
    errorEl.textContent = "";
    if (pbRaw) {
      pbSec = parseTimeSec(pbRaw);
      if (pbSec == null) {
        errorEl.textContent = "Enter your PB as ss.hh or mm:ss.hh (for example 25.43, 1:02.45 or 15:42.10).";
      }
    }
    var pbCourse = pbCourseEl.value;
    var showPbCol = pbSec != null;

    var scopedMeets = getScopedMeets().filter(function (m) {
      return selectedMeet === "all" || m.id === selectedMeet;
    });

    if (scopedMeets.length === 0) {
      countEl.textContent = "Showing 0 competitions";
      metaEl.textContent = "";
      resultsEl.innerHTML = '<div class="cuts-empty"><p>No competitions match the current filters.</p><p>Try clearing the search box or resetting filters.</p></div>';
      hidePbSummary();
      return;
    }

    // If > AUTO_LOAD_LIMIT meets and user hasn't picked a single meet or specific event/PB, show fast Directory Cards!
    var pbNeedsEvent = showPbCol && selectedEvent === "all";
    var shouldDirectory = selectedMeet === "all" && scopedMeets.length > AUTO_LOAD_LIMIT && selectedEvent === "all";
    if (shouldDirectory) {
      renderDirectoryCards(scopedMeets);
      if (pbNeedsEvent) showPbPrompt(pbSec, pbCourse);
      else hidePbSummary();
      return;
    }

    countEl.textContent = "Loading standards for " + scopedMeets.length + " competition" + (scopedMeets.length === 1 ? "" : "s") + "…";
    metaEl.textContent = "";

    Promise.all(scopedMeets.map(loadMeetRows))
      .then(function (allRowSets) {
        if (myToken !== renderToken) return;

        var rowsByMeet = {};
        var totalMatchedRows = 0;
        scopedMeets.forEach(function (m, idx) {
          var filtered = allRowSets[idx].filter(function (r) {
            if (selectedGender !== "all" && r.gender !== selectedGender) return false;
            if (selectedAge !== "all" && r.age !== selectedAge) return false;
            if (selectedCourse !== "all" && r.course !== selectedCourse) return false;
            if (selectedEvent !== "all" && r.event !== selectedEvent) return false;
            return true;
          });
          rowsByMeet[m.id] = filtered;
          totalMatchedRows += filtered.length;
        });

        var visibleMeets = scopedMeets.filter(function (m) {
          if (m.qualification_mode === "invite_only") return selectedMeet === "all" || selectedMeet === m.id;
          return rowsByMeet[m.id].length > 0;
        });

        countEl.textContent =
          "Showing " + totalMatchedRows.toLocaleString() + " official standard" + (totalMatchedRows === 1 ? "" : "s") +
          " across " + visibleMeets.length + " competition" + (visibleMeets.length === 1 ? "" : "s");
        metaEl.textContent = "";
        var pbActive = showPbCol && selectedEvent !== "all";
        var pbStats = { total: 0, hit: 0, consideration: 0, converted: 0, closest: null, best: null };

        if (visibleMeets.length === 0) {
          resultsEl.innerHTML = '<div class="cuts-empty"><p>No qualifying standards match the current filters.</p><p>Try broadening the age group, course, or event filter.</p></div>';
          if (pbNeedsEvent) showPbPrompt(pbSec, pbCourse); else hidePbSummary();
          return;
        }

        var out = [];
        visibleMeets.forEach(function (m) {
          out.push('<article class="cuts-meet-card" id="meet-' + esc(m.id) + '">');
          out.push(renderMeetHeader(m));

          if (m.qualification_mode === "invite_only") {
            out.push('<div class="cuts-invite-box">');
            out.push('<p class="cuts-invite-title">Invite-Only by National Rankings (No Fixed Qualifying Times)</p>');
            out.push("<p>Swimmers qualify via the British Rankings list compiled during the official <strong>5 March – 9 May 2027</strong> window. Top ranked GB swimmers per age group and event receive invitations to the <strong>Aquatics GB Next Gen Championships</strong> (17–23 July 2027, Ponds Forge), followed by Home Nation Summer Meets.</p>");
            out.push("</div></article>");
            return;
          }

          var mRows = rowsByMeet[m.id].slice();
          mRows.sort(function (a, b) {
            if (a.event_order !== b.event_order) return a.event_order - b.event_order;
            if (a.gender !== b.gender) return a.gender.localeCompare(b.gender);
            if (a.course !== b.course) return a.course.localeCompare(b.course);
            return a.age.localeCompare(b.age, undefined, { numeric: true });
          });

          var isExpanded = !!expandedMeets[m.id] || selectedMeet !== "all" || selectedEvent !== "all" || selectedAge !== "all";
          var displayRows = isExpanded ? mRows : mRows.slice(0, INITIAL_ROW_CAP);
          var hasQt = mRows.some(function (r) { return r.qt != null; });
          var hasCt = mRows.some(function (r) { return r.ct != null; });

          out.push('<div class="cuts-table-wrap"><table class="cuts-table"><thead><tr>');
          out.push('<th scope="col">Event</th>');
          if (pbActive) out.push('<th scope="col" class="cuts-pb-col-m">vs Your PB</th>');
          out.push('<th scope="col">Category</th><th scope="col">Age</th><th scope="col">Course</th>');
          if (hasQt) out.push('<th scope="col" class="num">Qualifying</th>');
          if (hasCt) out.push('<th scope="col" class="num">Consideration</th>');
          if (pbActive) out.push('<th scope="col" class="cuts-pb-col-d">vs Your PB</th>');
          out.push("</tr></thead><tbody>");

          displayRows.forEach(function (r) {
            var pbEval = pbActive ? evaluatePb(r, pbSec, pbCourse) : null;
            if (pbEval) {
              pbEval.rowCourse = r.course;
              if (!pbEval.skip) {
                pbStats.total++;
                if (pbEval.converted) pbStats.converted++;
                if (pbEval.hit) pbStats.hit++;
                else if (pbEval.consideration) pbStats.consideration++;
                if (!pbEval.hit && (!pbStats.closest || pbEval.diff < pbStats.closest.diff)) {
                  pbStats.closest = { diff: pbEval.diff, text: describeRow(r, m.short_name), target: pbEval.target, targetLabel: pbEval.targetLabel };
                }
                if (pbEval.hit && (!pbStats.best || pbEval.diff < pbStats.best.diff)) {
                  pbStats.best = { diff: pbEval.diff, text: describeRow(r, m.short_name) };
                }
              }
            }
            var rowCls = pbEval ? ' class="row-' + pbEval.cls + '"' : "";
            out.push("<tr" + rowCls + ">");
            out.push('<td class="cuts-ev">' + esc(r.event) + "</td>");
            if (pbActive) out.push(pbBadgeHtml(pbEval, "cuts-pb-col-m"));
            out.push("<td>" + esc(GENDER_LABELS[r.gender] || r.gender) + "</td>");
            out.push("<td>" + esc(r.age) + "</td>");
            out.push('<td><span class="cuts-course-tag">' + esc(r.course) + "</span></td>");
            if (hasQt) out.push('<td class="num cuts-time">' + (r.qt ? esc(r.qt) : '<span class="cuts-dash">—</span>') + "</td>");
            if (hasCt) out.push('<td class="num cuts-time">' + (r.ct ? esc(r.ct) : '<span class="cuts-dash">—</span>') + "</td>");
            if (pbActive) out.push(pbBadgeHtml(pbEval, "cuts-pb-col-d"));
            out.push("</tr>");
          });

          out.push("</tbody></table></div>");
          if (!isExpanded && mRows.length > INITIAL_ROW_CAP) {
            out.push('<div class="cuts-more-wrap"><button class="button button-quiet cuts-more-btn" type="button" data-expand-meet="' + esc(m.id) + '">Show all ' + mRows.length + " standards for " + esc(m.short_name) + "</button></div>");
          }
          out.push("</article>");
        });

        resultsEl.innerHTML = out.join("");
        if (pbNeedsEvent) showPbPrompt(pbSec, pbCourse);
        else if (pbActive) showPbStats(pbStats, pbSec, pbCourse, selectedEvent);
        else hidePbSummary();
      })
      .catch(function (err) {
        if (myToken !== renderToken) return;
        errorEl.textContent = "Could not load competition standards (" + err.message + ").";
      });
  }

  function renderCoverageDirectory() {
    if (!MANIFEST || !MANIFEST.coverage) return;
    var cov = MANIFEST.coverage;
    var liveCount = cov.filter(function (c) { return c.status === "live"; }).length;
    covStatEl.textContent = liveCount + " live in finder · " + (cov.length - liveCount) + " official links";

    var groups = [];
    var byGroup = {};
    cov.forEach(function (item) {
      if (!byGroup[item.group]) { byGroup[item.group] = []; groups.push(item.group); }
      byGroup[item.group].push(item);
    });

    var html = [];
    groups.forEach(function (gName) {
      html.push('<div class="cuts-cov-group"><h3>' + esc(gName) + '</h3><ul class="cuts-cov-list">');
      byGroup[gName].forEach(function (item) {
        if (item.status === "live") {
          html.push(
            '<li class="cuts-cov-item is-live">' +
            '<span class="cuts-cov-name">' + esc(item.name) + '</span>' +
            '<span class="cuts-cov-meta">' + esc(item.season || "") + '</span>' +
            '<button class="cuts-cov-jump" type="button" data-open-meet="' + esc(item.meet_id) + '">Live in Finder</button>' +
            "</li>"
          );
        } else {
          html.push(
            '<li class="cuts-cov-item is-link">' +
            '<span class="cuts-cov-name">' + esc(item.name) + '</span>' +
            '<span class="cuts-cov-meta">' + esc(item.note || "Official site") + '</span>' +
            '<a class="cuts-cov-ext" href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer">Official site ↗</a>' +
            "</li>"
          );
        }
      });
      html.push("</ul></div>");
    });
    covBodyEl.innerHTML = html.join("");
  }

  function openMeetById(meetId) {
    var m = MEETS_BY_ID[meetId];
    if (!m) return;
    activeOrg = "all";
    Array.prototype.forEach.call(pillsWrap.querySelectorAll("button[data-org]"), function (b) {
      var on = b.getAttribute("data-org") === "all";
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (countryEl) countryEl.value = "all";
    levelEl.value = "all";
    courseEl.value = "all";
    populateMeetOptions();
    meetEl.value = meetId;
    populateAgeOptions();
    render();
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  pillsWrap.addEventListener("click", function (ev) {
    var btn = ev.target.closest("button[data-org]");
    if (!btn) return;
    setActiveOrg(btn.getAttribute("data-org"));
    if (countryEl) countryEl.value = ORG_COUNTRY[activeOrg] || "all";
    populateMeetOptions();
    populateAgeOptions();
    render();
  });

  if (countryEl) {
    countryEl.addEventListener("change", function () {
      var c = countryEl.value;
      // Keep the organisation pills in step: a single-nation country selects its pill, UK (All) / All select All.
      var org = "all";
      for (var key in ORG_COUNTRY) {
        if (ORG_COUNTRY[key] === c && key !== "all") org = key;
      }
      setActiveOrg(org);
      populateMeetOptions();
      populateAgeOptions();
      render();
    });
  }

  levelEl.addEventListener("change", function () {
    populateMeetOptions();
    populateAgeOptions();
    render();
  });

  meetEl.addEventListener("change", function () {
    populateAgeOptions();
    render();
  });

  courseEl.addEventListener("change", function () {
    populateMeetOptions();
    populateAgeOptions();
    render();
  });

  genderEl.addEventListener("change", render);
  ageEl.addEventListener("change", render);
  eventEl.addEventListener("change", render);
  pbEl.addEventListener("input", render);
  pbCourseEl.addEventListener("change", render);

  resultsEl.addEventListener("click", function (ev) {
    var openBtn = ev.target.closest("button[data-open-meet]");
    if (openBtn) { openMeetById(openBtn.getAttribute("data-open-meet")); return; }
    var expBtn = ev.target.closest("button[data-expand-meet]");
    if (expBtn) { expandedMeets[expBtn.getAttribute("data-expand-meet")] = true; render(); }
  });

  covBodyEl.addEventListener("click", function (ev) {
    var openBtn = ev.target.closest("button[data-open-meet]");
    if (openBtn) openMeetById(openBtn.getAttribute("data-open-meet"));
  });

  if (pbClearBtn) {
    pbClearBtn.addEventListener("click", function () {
      pbEl.value = "";
      pbCourseEl.value = "LCM";
      hidePbSummary();
      render();
      pbEl.focus();
    });
  }

  if (pbSummaryEl) {
    pbSummaryEl.addEventListener("click", function (ev) {
      if (ev.target.closest("[data-pb-pick-event]")) {
        eventEl.focus();
        if (typeof eventEl.showPicker === "function") {
          try { eventEl.showPicker(); } catch (e) { /* focus is enough */ }
        }
      }
    });
  }

  resetBtn.addEventListener("click", function () {
    activeOrg = "all";
    expandedMeets = {};
    Array.prototype.forEach.call(pillsWrap.querySelectorAll("button[data-org]"), function (b) {
      var on = b.getAttribute("data-org") === "all";
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (countryEl) countryEl.value = "all";
    levelEl.value = "all";
    meetEl.value = "all";
    genderEl.value = "all";
    ageEl.value = "all";
    courseEl.value = "all";
    eventEl.value = "all";
    pbEl.value = "";
    pbCourseEl.value = "LCM";
    populateMeetOptions();
    populateAgeOptions();
    render();
  });

  fetch(indexUrl)
    .then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then(function (manifest) {
      MANIFEST = manifest;
      manifest.meets.forEach(function (m) { MEETS_BY_ID[m.id] = m; });
      populateMeetOptions();
      populateAgeOptions();
      populateEventOptions();
      renderCoverageDirectory();
      render();
    })
    .catch(function (err) {
      countEl.textContent = "Could not load qualifying standards directory.";
      errorEl.textContent = "Failed to fetch standards index (" + err.message + ").";
    });
})();
