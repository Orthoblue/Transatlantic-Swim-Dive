(function () {
  "use strict";

  var form = document.getElementById("cuts-filters");
  if (!form) return;

  var jsonUrl = form.getAttribute("data-json") || "/cuts/standards.json";
  var pillsWrap = document.getElementById("cuts-org-pills");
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

  var DATA = null;
  var MEETS_BY_ID = {};
  var activeOrg = "all";
  var expandedMeets = {};
  var INITIAL_ROW_CAP = 80;

  var COURSE_LABELS = {
    LCM: "50m LCM",
    SCM: "25m SCM",
    SCY: "25 yd SCY"
  };

  var GENDER_LABELS = {
    F: "Female",
    M: "Male / Open"
  };

  function escapeHtml(str) {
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
    if (!DATA) return [];
    return DATA.meets.filter(function (m) {
      return activeOrg === "all" || m.org === activeOrg;
    });
  }

  function populateMeetOptions() {
    var prev = meetEl.value;
    var scoped = getScopedMeets();
    var html = '<option value="all">All competitions (' + scoped.length + ')</option>';
    scoped.forEach(function (m) {
      html += '<option value="' + escapeHtml(m.id) + '">' + escapeHtml(m.short_name) + " · " + escapeHtml(m.level) + "</option>";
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
        if (!seen[a]) {
          seen[a] = true;
          ages.push(a);
        }
      });
    });
    var html = '<option value="all">All age groups</option>';
    ages.forEach(function (a) {
      html += '<option value="' + escapeHtml(a) + '">' + escapeHtml(a) + "</option>";
    });
    ageEl.innerHTML = html;
    if (ages.indexOf(prev) !== -1) {
      ageEl.value = prev;
    } else {
      ageEl.value = "all";
    }
  }

  function populateEventOptions() {
    var prev = eventEl.value;
    var selectedMeet = meetEl.value;
    var seen = {};
    var events = [];
    DATA.rows.forEach(function (r) {
      if (activeOrg !== "all" && r.org !== activeOrg) return;
      if (selectedMeet !== "all" && r.meet !== selectedMeet) return;
      if (!seen[r.event]) {
        seen[r.event] = r.event_order;
        events.push({ name: r.event, order: r.event_order });
      }
    });
    events.sort(function (a, b) { return a.order - b.order; });
    var html = '<option value="all">All events</option>';
    events.forEach(function (e) {
      html += '<option value="' + escapeHtml(e.name) + '">' + escapeHtml(e.name) + "</option>";
    });
    eventEl.innerHTML = html;
    if (events.some(function (e) { return e.name === prev; })) {
      eventEl.value = prev;
    } else {
      eventEl.value = "all";
    }
  }

  function evaluatePb(row, pbSec, pbCourse) {
    if (pbSec == null) return null;
    if (row.course !== pbCourse) {
      return {
        cls: "cuts-pb-mismatch",
        label: "Convert from " + pbCourse,
        detail: ""
      };
    }
    var qtSec = row.qt ? parseTimeSec(row.qt) : null;
    var ctSec = row.ct ? parseTimeSec(row.ct) : null;

    if (qtSec != null && pbSec <= qtSec) {
      return {
        cls: "cuts-pb-qual",
        label: "Under " + (row.qt_label || "QT"),
        detail: fmtDiff(pbSec - qtSec)
      };
    }
    if (ctSec != null && pbSec <= ctSec) {
      var detail = fmtDiff(pbSec - ctSec);
      if (qtSec != null) detail += " · " + fmtDiff(pbSec - qtSec) + " to QT";
      return {
        cls: "cuts-pb-cons",
        label: "Under " + (row.ct_label || "CT"),
        detail: detail
      };
    }
    var targetSec = ctSec != null ? ctSec : qtSec;
    if (targetSec != null) {
      return {
        cls: "cuts-pb-chase",
        label: "Chasing",
        detail: fmtDiff(pbSec - targetSec)
      };
    }
    return null;
  }

  function render() {
    if (!DATA) return;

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
      if (selectedMeet !== "all" && m.id !== selectedMeet) return false;
      if (selectedCourse !== "all" && m.courses.indexOf(selectedCourse) === -1) return false;
      return true;
    });

    var rowsByMeet = {};
    scopedMeets.forEach(function (m) { rowsByMeet[m.id] = []; });

    var totalMatchedRows = 0;
    DATA.rows.forEach(function (r) {
      if (!rowsByMeet[r.meet]) return;
      if (selectedGender !== "all" && r.gender !== selectedGender) return;
      if (selectedAge !== "all" && r.age !== selectedAge) return;
      if (selectedCourse !== "all" && r.course !== selectedCourse) return;
      if (selectedEvent !== "all" && r.event !== selectedEvent) return;
      rowsByMeet[r.meet].push(r);
      totalMatchedRows++;
    });

    var visibleMeets = scopedMeets.filter(function (m) {
      if (m.qualification_mode === "invite_only") {
        // Show invite-only card unless user explicitly narrowed to another meet
        return selectedMeet === "all" || selectedMeet === m.id;
      }
      return rowsByMeet[m.id].length > 0;
    });

    var standardsMeetCount = visibleMeets.filter(function (m) { return m.qualification_mode === "standards"; }).length;
    var inviteMeetCount = visibleMeets.filter(function (m) { return m.qualification_mode === "invite_only"; }).length;

    countEl.textContent =
      "Showing " +
      totalMatchedRows.toLocaleString() +
      " official standard" +
      (totalMatchedRows === 1 ? "" : "s") +
      " across " +
      visibleMeets.length +
      " competition" +
      (visibleMeets.length === 1 ? "" : "s");

    var metaParts = [];
    if (inviteMeetCount > 0) metaParts.push("Includes Aquatics GB / Home Nation Summer invite-only window");
    if (showPbCol && selectedEvent === "all") {
      metaParts.push("Tip: choose a specific Event above for focused PB comparisons");
    }
    metaEl.textContent = metaParts.join(" · ");

    if (visibleMeets.length === 0) {
      resultsEl.innerHTML =
        '<div class="cuts-empty"><p>No qualifying standards match the current filters.</p><p>Try broadening the age group, course, or event filter.</p></div>';
      return;
    }

    var out = [];
    visibleMeets.forEach(function (m) {
      var coursesBadges = m.courses
        .map(function (c) { return '<span class="cuts-badge cuts-badge-course">' + escapeHtml(COURSE_LABELS[c] || c) + "</span>"; })
        .join("");

      out.push('<article class="cuts-meet-card" id="meet-' + escapeHtml(m.id) + '">');
      out.push('<header class="cuts-meet-head">');
      out.push('<div class="cuts-meet-titles">');
      out.push('<p class="cuts-meet-org">' + escapeHtml(m.org_label) + " · " + escapeHtml(m.level) + "</p>");
      out.push("<h2>" + escapeHtml(m.name) + "</h2>");
      out.push("</div>");
      out.push('<div class="cuts-meet-badges">');
      out.push('<span class="cuts-badge cuts-badge-season">' + escapeHtml(m.season) + "</span>");
      out.push(coursesBadges);
      out.push("</div>");
      out.push("</header>");

      out.push('<div class="cuts-meet-meta">');
      if (m.window) {
        out.push('<p class="cuts-meet-window"><strong>Qualifying window:</strong> ' + escapeHtml(m.window) + "</p>");
      }
      if (m.notes) {
        out.push('<p class="cuts-meet-notes">' + escapeHtml(m.notes) + "</p>");
      }
      out.push(
        '<p class="cuts-meet-source"><a href="' +
          escapeHtml(m.source_url) +
          '" target="_blank" rel="noopener noreferrer">' +
          escapeHtml(m.source_label) +
          ' <span aria-hidden="true">↗</span><span class="sr-only"> (opens in a new tab)</span></a></p>'
      );
      out.push("</div>");

      if (m.qualification_mode === "invite_only") {
        out.push('<div class="cuts-invite-box">');
        out.push('<p class="cuts-invite-title">Invite-Only by National Rankings (No Fixed Qualifying Times)</p>');
        out.push(
          "<p>Swimmers qualify via the British Rankings list compiled during the official <strong>5 March – 9 May 2027</strong> window. The top ranked GB swimmers per age group and event receive invitations to the <strong>Aquatics GB Next Gen Championships</strong> (17–23 July 2027, Ponds Forge), followed by the next ranked swimmers per Home Nation for the <strong>Swim England, Scottish Swimming and Swim Wales Summer Meets</strong>.</p>"
        );
        out.push("</div>");
        out.push("</article>");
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

      out.push('<div class="cuts-table-wrap">');
      out.push('<table class="cuts-table">');
      out.push("<thead><tr>");
      out.push('<th scope="col">Event</th>');
      out.push('<th scope="col">Category</th>');
      out.push('<th scope="col">Age</th>');
      out.push('<th scope="col">Course</th>');
      if (hasQt) out.push('<th scope="col" class="num">Qualifying</th>');
      if (hasCt) out.push('<th scope="col" class="num">Consideration</th>');
      if (showPbCol) out.push('<th scope="col">vs Your PB</th>');
      out.push("</tr></thead><tbody>");

      displayRows.forEach(function (r) {
        var pbEval = showPbCol ? evaluatePb(r, pbSec, pbCourse) : null;
        var rowCls = pbEval ? ' class="row-' + pbEval.cls + '"' : "";
        out.push("<tr" + rowCls + ">");
        out.push('<td class="cuts-ev">' + escapeHtml(r.event) + "</td>");
        out.push("<td>" + escapeHtml(GENDER_LABELS[r.gender] || r.gender) + "</td>");
        out.push("<td>" + escapeHtml(r.age) + "</td>");
        out.push('<td><span class="cuts-course-tag">' + escapeHtml(r.course) + "</span></td>");
        if (hasQt) {
          out.push('<td class="num cuts-time">' + (r.qt ? escapeHtml(r.qt) : '<span class="cuts-dash">—</span>') + "</td>");
        }
        if (hasCt) {
          out.push('<td class="num cuts-time">' + (r.ct ? escapeHtml(r.ct) : '<span class="cuts-dash">—</span>') + "</td>");
        }
        if (showPbCol) {
          if (pbEval) {
            out.push(
              '<td><span class="cuts-pb-pill ' +
                pbEval.cls +
                '">' +
                escapeHtml(pbEval.label) +
                (pbEval.detail ? " <strong>" + escapeHtml(pbEval.detail) + "</strong>" : "") +
                "</span></td>"
            );
          } else {
            out.push("<td>—</td>");
          }
        }
        out.push("</tr>");
      });

      out.push("</tbody></table></div>");

      if (!isExpanded && mRows.length > INITIAL_ROW_CAP) {
        out.push(
          '<div class="cuts-more-wrap"><button class="button button-quiet cuts-more-btn" type="button" data-expand-meet="' +
            escapeHtml(m.id) +
            '">Show all ' +
            mRows.length +
            " standards for " +
            escapeHtml(m.short_name) +
            "</button></div>"
        );
      }

      out.push("</article>");
    });

    resultsEl.innerHTML = out.join("");
  }

  // Sync PB course selector when user changes the main course filter
  courseEl.addEventListener("change", function () {
    if (courseEl.value !== "all") {
      pbCourseEl.value = courseEl.value;
    }
    render();
  });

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
    populateEventOptions();
    render();
  });

  meetEl.addEventListener("change", function () {
    populateAgeOptions();
    populateEventOptions();
    var m = MEETS_BY_ID[meetEl.value];
    if (m && m.courses.length === 1) {
      pbCourseEl.value = m.courses[0];
    }
    render();
  });

  genderEl.addEventListener("change", render);
  ageEl.addEventListener("change", render);
  eventEl.addEventListener("change", render);
  pbEl.addEventListener("input", render);
  pbCourseEl.addEventListener("change", render);

  resultsEl.addEventListener("click", function (ev) {
    var btn = ev.target.closest("button[data-expand-meet]");
    if (!btn) return;
    expandedMeets[btn.getAttribute("data-expand-meet")] = true;
    render();
  });

  resetBtn.addEventListener("click", function () {
    activeOrg = "all";
    expandedMeets = {};
    Array.prototype.forEach.call(pillsWrap.querySelectorAll("button[data-org]"), function (b) {
      var on = b.getAttribute("data-org") === "all";
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    meetEl.value = "all";
    genderEl.value = "all";
    ageEl.value = "all";
    courseEl.value = "all";
    eventEl.value = "all";
    pbEl.value = "";
    pbCourseEl.value = "LCM";
    populateMeetOptions();
    populateAgeOptions();
    populateEventOptions();
    render();
  });

  fetch(jsonUrl)
    .then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then(function (data) {
      DATA = data;
      data.meets.forEach(function (m) { MEETS_BY_ID[m.id] = m; });
      populateMeetOptions();
      populateAgeOptions();
      populateEventOptions();
      render();
    })
    .catch(function (err) {
      countEl.textContent = "Could not load qualifying standards.";
      errorEl.textContent = "Failed to fetch standards data (" + err.message + ").";
    });
})();
