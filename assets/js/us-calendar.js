(function () {
  var tbody = document.getElementById("meets-body");
  if (!tbody) return;

  var US_STATES = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
    CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia",
    HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky",
    LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
    MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire",
    NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
    OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
    SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
    WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming"
  };
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var allMeets = [];
  var selectedState = "";

  function esc(s) {
    return String(s || "").replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function parseIsoDate(value) {
    var bits = String(value || "").split("-");
    if (bits.length !== 3) return null;
    return new Date(Number(bits[0]), Number(bits[1]) - 1, Number(bits[2]));
  }

  function fmtLongDate(value) {
    var date = parseIsoDate(value);
    if (!date) return value || "";
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  }

  function fmtDateRange(sd, ed) {
    var startDate = parseIsoDate(sd);
    var endDate = parseIsoDate(ed || sd);
    if (!startDate) return sd || "";
    if (sd === (ed || sd)) return fmtLongDate(sd);
    if (startDate.getMonth() === endDate.getMonth() && startDate.getFullYear() === endDate.getFullYear()) {
      return startDate.getDate() + "–" + fmtLongDate(ed);
    }
    return fmtLongDate(sd) + " – " + fmtLongDate(ed);
  }

  function levelBadgeClass(lvl) {
    if (lvl.indexOf("National") !== -1) return "badge-national";
    if (lvl.indexOf("NCAA") !== -1) return "badge-ncaa";
    if (lvl.indexOf("Sectionals") !== -1) return "badge-sectionals";
    if (lvl.indexOf("LSC") !== -1) return "badge-lsc";
    if (lvl.indexOf("High School") !== -1) return "badge-hs";
    if (lvl.indexOf("Diving") !== -1) return "badge-diving";
    return "badge-masters";
  }

  function getStatusFiltered() {
    var st = document.getElementById("f-status").value;
    if (st === "all") return allMeets;
    return allMeets.filter(function (m) { return m.status === st; });
  }

  function renderStateGrid() {
    var base = getStatusFiltered();
    var counts = {};
    base.forEach(function (m) { counts[m.state] = (counts[m.state] || 0) + 1; });
    var grid = document.getElementById("state-grid");
    var parts = ['<button type="button" class="state-btn ' + (selectedState === "" ? "active" : "") + '" data-state=""><span>All States</span><span class="cnt">' + base.length + "</span></button>"];
    Object.keys(US_STATES).forEach(function (code) {
      var c = counts[code] || 0;
      var cls = "state-btn" + (selectedState === code ? " active" : "") + (c === 0 ? " empty" : "");
      parts.push('<button type="button" class="' + cls + '" data-state="' + code + '" title="' + esc(US_STATES[code]) + '"><span>' + code + '</span><span class="cnt">' + c + "</span></button>");
    });
    if (counts.TBD) {
      parts.push('<button type="button" class="state-btn ' + (selectedState === "TBD" ? "active" : "") + '" data-state="TBD" title="Multi-Site / TBD"><span>TBD</span><span class="cnt">' + counts.TBD + "</span></button>");
    }
    grid.innerHTML = parts.join("");
    grid.querySelectorAll(".state-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        selectedState = btn.dataset.state || "";
        renderStateGrid();
        renderTable();
      });
    });
  }

  function renderTable() {
    var q = document.getElementById("f-search").value.trim().toLowerCase();
    var lvl = document.getElementById("f-level").value;
    var course = document.getElementById("f-course").value;
    var month = document.getElementById("f-month").value;
    var filtered = getStatusFiltered().filter(function (m) {
      if (selectedState && m.state !== selectedState) return false;
      if (lvl && m.level !== lvl) return false;
      if (course && m.course !== course) return false;
      if (month && m.start_date.indexOf(month) !== 0) return false;
      if (q) {
        var hay = (m.name + " " + m.city + " " + m.venue + " " + m.state + " " + m.state_name + " " + m.lsc_or_org + " " + m.level + " " + m.source).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    document.getElementById("results-count").innerHTML = "Showing <strong>" + filtered.length + "</strong> meet" + (filtered.length === 1 ? "" : "s");
    document.getElementById("active-state-label").textContent = selectedState
      ? (selectedState === "TBD" ? "Filter: Multi-Site / TBD" : "Filter: " + US_STATES[selectedState] + " (" + selectedState + ")")
      : "All US States + DC";
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No meets match the current filters. Try switching Status to "All (2026–27 Season)" or resetting filters.</td></tr>';
      return;
    }
    tbody.innerHTML = filtered.map(function (m) {
      var locMain = m.city ? esc(m.city) + ", " + esc(m.state) : esc(m.state_name);
      var venueHtml = m.venue ? '<div class="loc-venue">' + esc(m.venue) + "</div>" : "";
      var statusTag = m.status === "completed" ? '<span class="badge badge-completed">Completed</span>' : "";
      var srcLink = m.url ? '<a href="' + esc(m.url) + '" target="_blank" rel="noopener noreferrer">' + esc(m.source || "Official") + " ↗</a>" : esc(m.source);
      return "<tr>" +
        '<td class="date-cell">' + esc(fmtDateRange(m.start_date, m.end_date)) + "</td>" +
        '<td><span class="meet-name">' + esc(m.name) + statusTag + "</span>" + (m.lsc_or_org ? '<span class="meet-org">' + esc(m.lsc_or_org) + "</span>" : "") + "</td>" +
        '<td><div class="loc-main">' + locMain + "</div>" + venueHtml + "</td>" +
        '<td><span class="badge badge-state" title="' + esc(m.state_name) + '">' + esc(m.state) + "</span></td>" +
        '<td><span class="badge ' + levelBadgeClass(m.level) + '">' + esc(m.level) + "</span></td>" +
        '<td><span class="badge badge-course">' + esc(m.course) + "</span></td>" +
        "<td>" + srcLink + "</td></tr>";
    }).join("");
  }

  function populateSelects(meets) {
    var levels = [], courses = [], months = [];
    meets.forEach(function (m) {
      if (levels.indexOf(m.level) === -1) levels.push(m.level);
      if (courses.indexOf(m.course) === -1) courses.push(m.course);
      var ym = m.start_date.slice(0, 7);
      if (months.indexOf(ym) === -1) months.push(ym);
    });
    levels.sort(); courses.sort(); months.sort();
    var fL = document.getElementById("f-level"), fC = document.getElementById("f-course"), fM = document.getElementById("f-month");
    levels.forEach(function (v) { var o = document.createElement("option"); o.value = v; o.textContent = v; fL.appendChild(o); });
    courses.forEach(function (v) { var o = document.createElement("option"); o.value = v; o.textContent = v; fC.appendChild(o); });
    months.forEach(function (v) {
      var p = v.split("-").map(Number);
      var o = document.createElement("option");
      o.value = v;
      o.textContent = MONTHS[p[1] - 1] + " " + p[0];
      fM.appendChild(o);
    });
  }

  fetch("/us-calendar/us-calendar.json", { credentials: "same-origin" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (data) {
      allMeets = data.meets || [];
      var upd = data.updated_at ? data.updated_at.slice(0, 10) : "";
      document.getElementById("us-calendar-count").textContent = (data.total_meets || allMeets.length) + " verified meets";
      document.getElementById("us-calendar-updated").textContent = upd ? "Last updated " + fmtLongDate(upd) : "";
      document.getElementById("stats-row").innerHTML =
        '<span class="stat-pill"><strong>' + data.total_meets + "</strong> verified meets</span>" +
        '<span class="stat-pill"><strong>' + data.upcoming_meets + "</strong> upcoming</span>" +
        '<span class="stat-pill"><strong>' + data.states_covered + " / 51</strong> states + DC covered</span>";
      populateSelects(allMeets);
      renderStateGrid();
      renderTable();
    })
    .catch(function () {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">The USA meets calendar could not be loaded.</td></tr>';
      var err = document.getElementById("us-calendar-error");
      if (err) err.hidden = false;
    });

  ["f-search", "f-level", "f-course", "f-month"].forEach(function (id) {
    document.getElementById(id).addEventListener("input", renderTable);
    document.getElementById(id).addEventListener("change", renderTable);
  });
  document.getElementById("f-status").addEventListener("change", function () {
    renderStateGrid();
    renderTable();
  });
  document.getElementById("btn-clear").addEventListener("click", function () {
    selectedState = "";
    document.getElementById("f-search").value = "";
    document.getElementById("f-level").value = "";
    document.getElementById("f-course").value = "";
    document.getElementById("f-month").value = "";
    document.getElementById("f-status").value = "upcoming";
    renderStateGrid();
    renderTable();
  });
  document.getElementById("us-calendar-filters").addEventListener("submit", function (event) {
    event.preventDefault();
    renderTable();
  });
})();
