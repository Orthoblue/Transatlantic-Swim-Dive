(function () {
  "use strict";

  var form = document.getElementById("cuts-filters");
  if (!form) return;

  var indexUrl = form.getAttribute("data-index") || "/cuts/index.json";
  var baseUrl = form.getAttribute("data-base") || "/cuts/";
  var pillsWrap = document.getElementById("cuts-org-pills");
  var searchEl = document.getElementById("cuts-search");
  var levelEl = document.getElementById("cuts-level");
  var meetEl = document.getElementById("cuts-meet");
  var genderEl = document.getElementById("cuts-gender");
  var ageEl = document.getElementById("cuts-age");
  var courseEl = document.getElementById("cuts-course");
  var eventEl = document.getElementById("cuts-event");
  var pbEl = document.getElementById("cuts-pb");
  var pbCourseEl = document.getElementById("cuts-pb-course");
  var resetBtn = document.getElementById("cuts-reset");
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
    var q = searchEl.value.trim().toLowerCase();
    var lvl = levelEl.value;
    var crs = courseEl.value;
    return MANIFEST.meets.filter(function (m) {
      if (activeOrg !== "all" && m.org !== activeOrg) return false;
      if (lvl !== "all" && m.level !== lvl) return false;
      if (crs !== "all" && m.courses.indexOf(crs) === -1) return false;
      if (q) {
        var hay = (m.name + " " + m.short_name + " " + m.org + " " + (m.region || "") + " " + m.level + " " + m.season).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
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

  function evaluatePb(row, pbSec, pbCourse) {
    if (pbSec == null) return null;
    if (row.course !== pbCourse) {
      return { cls: "cuts-pb-mismatch", label: "Convert from " + pbCourse, detail: "" };
    }
    var qtSec = row.qt ? parseTimeSec(row.qt) : null;
    var ctSec = row.ct ? parseTimeSec(row.ct) : null;
    if (qtSec != null && pbSec <= qtSec) {
      return { cls: "cuts-pb-qual", label: "Under " + (row.qt_label || "QT"), detail: fmtDiff(pbSec - qtSec) };
    }
    if (ctSec != null && pbSec <= ctSec) {
      var detail = fmtDiff(pbSec - ctSec);
      if (qtSec != null) detail += " · " + fmtDiff(pbSec - qtSec) + " to QT";
      return { cls: "cuts-pb-cons", label: "Under " + (row.ct_label || "CT"), detail: detail };
    }
    var targetSec = ctSec != null ? ctSec : qtSec;
    if (targetSec != null) {
      return { cls: "cuts-pb-chase", label: "Chasing", detail: fmtDiff(pbSec - targetSec) };
    }
    return null;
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

  function renderDirectoryCards(scopedMeets) {
    var totalRows = scopedMeets.reduce(function (acc, m) { return acc + (m.row_count || 0); }, 0);
    countEl.textContent =
      scopedMeets.length +
      " official competitions (" +
      totalRows.toLocaleString() +
      " verified standards) — pick a competition or search by county/region";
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
        errorEl.textContent = "Enter PB as mm:ss.hh or ss.hh (for example 54.20 or 2:08.45).";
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
      return;
    }

    // If > AUTO_LOAD_LIMIT meets and user hasn't picked a single meet or specific event/PB, show fast Directory Cards!
    var shouldDirectory = selectedMeet === "all" && scopedMeets.length > AUTO_LOAD_LIMIT && selectedEvent === "all" && !showPbCol;
    if (shouldDirectory) {
      renderDirectoryCards(scopedMeets);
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
        metaEl.textContent = showPbCol && selectedEvent === "all" ? "Tip: choose a specific Event for focused PB comparisons" : "";

        if (visibleMeets.length === 0) {
          resultsEl.innerHTML = '<div class="cuts-empty"><p>No qualifying standards match the current filters.</p><p>Try broadening the age group, course, or event filter.</p></div>';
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
          out.push('<th scope="col">Event</th><th scope="col">Category</th><th scope="col">Age</th><th scope="col">Course</th>');
          if (hasQt) out.push('<th scope="col" class="num">Qualifying</th>');
          if (hasCt) out.push('<th scope="col" class="num">Consideration</th>');
          if (showPbCol) out.push('<th scope="col">vs Your PB</th>');
          out.push("</tr></thead><tbody>");

          displayRows.forEach(function (r) {
            var pbEval = showPbCol ? evaluatePb(r, pbSec, pbCourse) : null;
            var rowCls = pbEval ? ' class="row-' + pbEval.cls + '"' : "";
            out.push("<tr" + rowCls + ">");
            out.push('<td class="cuts-ev">' + esc(r.event) + "</td>");
            out.push("<td>" + esc(GENDER_LABELS[r.gender] || r.gender) + "</td>");
            out.push("<td>" + esc(r.age) + "</td>");
            out.push('<td><span class="cuts-course-tag">' + esc(r.course) + "</span></td>");
            if (hasQt) out.push('<td class="num cuts-time">' + (r.qt ? esc(r.qt) : '<span class="cuts-dash">—</span>') + "</td>");
            if (hasCt) out.push('<td class="num cuts-time">' + (r.ct ? esc(r.ct) : '<span class="cuts-dash">—</span>') + "</td>");
            if (showPbCol) {
              out.push(pbEval
                ? '<td><span class="cuts-pb-pill ' + pbEval.cls + '">' + esc(pbEval.label) + (pbEval.detail ? " <strong>" + esc(pbEval.detail) + "</strong>" : "") + "</span></td>"
                : "<td>—</td>");
            }
            out.push("</tr>");
          });

          out.push("</tbody></table></div>");
          if (!isExpanded && mRows.length > INITIAL_ROW_CAP) {
            out.push('<div class="cuts-more-wrap"><button class="button button-quiet cuts-more-btn" type="button" data-expand-meet="' + esc(m.id) + '">Show all ' + mRows.length + " standards for " + esc(m.short_name) + "</button></div>");
          }
          out.push("</article>");
        });

        resultsEl.innerHTML = out.join("");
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
    searchEl.value = "";
    levelEl.value = "all";
    courseEl.value = "all";
    populateMeetOptions();
    meetEl.value = meetId;
    populateAgeOptions();
    if (m.courses.length === 1) pbCourseEl.value = m.courses[0];
    render();
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  pillsWrap.addEventListener("click", function (ev) {
    var btn = ev.target.closest("button[data-org]");
    if (!btn) return;
    activeOrg = btn.getAttribute("data-org");
    Array.prototype.forEach.call(pillsWrap.querySelectorAll("button[data-org]"), function (b) {
      var on = b === btn;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    populateMeetOptions();
    populateAgeOptions();
    render();
  });

  searchEl.addEventListener("input", function () {
    populateMeetOptions();
    populateAgeOptions();
    render();
  });

  levelEl.addEventListener("change", function () {
    populateMeetOptions();
    populateAgeOptions();
    render();
  });

  meetEl.addEventListener("change", function () {
    populateAgeOptions();
    var m = MEETS_BY_ID[meetEl.value];
    if (m && m.courses.length === 1) pbCourseEl.value = m.courses[0];
    render();
  });

  courseEl.addEventListener("change", function () {
    if (courseEl.value !== "all") pbCourseEl.value = courseEl.value;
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

  resetBtn.addEventListener("click", function () {
    activeOrg = "all";
    expandedMeets = {};
    Array.prototype.forEach.call(pillsWrap.querySelectorAll("button[data-org]"), function (b) {
      var on = b.getAttribute("data-org") === "all";
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    searchEl.value = "";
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
