(function () {
  var list = document.getElementById("calendar-list");
  if (!list) return;

  var form = document.getElementById("calendar-filters");
  var qInput = document.getElementById("calendar-q");
  var nationSelect = document.getElementById("calendar-nation");
  var regionSelect = document.getElementById("calendar-region");
  var provinceSelect = document.getElementById("calendar-province");
  var levelSelect = document.getElementById("calendar-level");
  var courseSelect = document.getElementById("calendar-course");
  var monthSelect = document.getElementById("calendar-month");
  var showAll = document.getElementById("calendar-show-all");
  var status = document.getElementById("calendar-status");
  var clearButton = document.getElementById("calendar-clear");
  var empty = document.getElementById("calendar-empty");
  var errorBox = document.getElementById("calendar-error");
  var countEl = document.getElementById("calendar-count");
  var updatedEl = document.getElementById("calendar-updated");
  var sourcesEl = document.getElementById("calendar-sources");
  var calendarKind = (form && form.getAttribute("data-calendar")) || "gb";
  var jsonUrl = (form && form.getAttribute("data-json")) || "/calendar/meets.json";

  var meets = [];
  var payload = null;

  function ukToday() {
    try {
      var parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).formatToParts(new Date());
      var map = {};
      for (var i = 0; i < parts.length; i++) map[parts[i].type] = parts[i].value;
      return map.year + "-" + map.month + "-" + map.day;
    } catch (err) {
      return new Date().toISOString().slice(0, 10);
    }
  }

  function formatRange(start, end) {
    var startDate = parseDate(start);
    var endDate = parseDate(end || start);
    if (!startDate) return start || "";
    var same = start === (end || start);
    var opts = { day: "numeric", month: "short", year: "numeric" };
    if (same) return startDate.toLocaleDateString("en-GB", opts);
    if (startDate.getMonth() === endDate.getMonth() && startDate.getFullYear() === endDate.getFullYear()) {
      return startDate.getDate() + "–" + endDate.toLocaleDateString("en-GB", opts);
    }
    return startDate.toLocaleDateString("en-GB", opts) + " – " + endDate.toLocaleDateString("en-GB", opts);
  }

  function parseDate(value) {
    if (!value) return null;
    var bits = value.split("-");
    if (bits.length !== 3) return null;
    return new Date(Number(bits[0]), Number(bits[1]) - 1, Number(bits[2]));
  }

  function monthKey(value) {
    return (value || "").slice(0, 7);
  }

  function monthLabel(key) {
    var bits = key.split("-");
    var date = new Date(Number(bits[0]), Number(bits[1]) - 1, 1);
    return date.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  }

  function haystack(meet) {
    return [meet.name, meet.venue, meet.promoter, meet.region, meet.nation, meet.province, meet.license, meet.level]
      .join(" ")
      .toLowerCase();
  }

  function nationMatch(meet, nation) {
    if (!nation) return true;
    if (nation === "england") return meet.nation === "England";
    if (nation === "wales") return meet.nation === "Wales";
    if (nation === "scotland") return meet.nation === "Scotland";
    return true;
  }

  function regionMatch(meet, region) {
    if (!region) return true;
    return meet.region_key === region;
  }

  function englandRegionActive() {
    return calendarKind === "gb" && nationSelect && nationSelect.value === "england";
  }

  function syncRegionFilter() {
    if (calendarKind !== "gb" || !regionSelect) return;
    var field = document.getElementById("calendar-region-field");
    var show = englandRegionActive();
    if (!show) regionSelect.value = "";
    if (field) field.hidden = !show;
    regionSelect.disabled = !show;
    if (form) form.classList.toggle("has-region-filter", show);
  }

  function provinceMatch(meet, province) {
    if (!province) return true;
    return meet.province_key === province;
  }

  function fillMonths() {
    var seen = {};
    var keys = [];
    var today = ukToday();
    var includePast = showAll && showAll.checked;
    for (var i = 0; i < meets.length; i++) {
      if (!includePast && (meets[i].end || meets[i].start) < today) continue;
      var key = monthKey(meets[i].start);
      if (!key || seen[key]) continue;
      seen[key] = true;
      keys.push(key);
    }
    keys.sort();
    var current = monthSelect.value;
    monthSelect.innerHTML = "";
    var all = document.createElement("option");
    all.value = "";
    all.textContent = "All months";
    monthSelect.appendChild(all);
    for (var k = 0; k < keys.length; k++) {
      var option = document.createElement("option");
      option.value = keys[k];
      option.textContent = monthLabel(keys[k]);
      monthSelect.appendChild(option);
    }
    monthSelect.value = current;
  }

  function apply() {
    var q = qInput.value.trim().toLowerCase();
    var nation = nationSelect ? nationSelect.value : "";
    var region = "";
    if (regionSelect && (calendarKind !== "gb" || nation === "england")) {
      region = regionSelect.value;
    }
    var province = provinceSelect ? provinceSelect.value : "";
    var level = levelSelect.value;
    var course = courseSelect.value;
    var month = monthSelect.value;
    var today = ukToday();
    var includePast = showAll.checked;
    var shown = 0;
    list.innerHTML = "";

    var groups = {};
    var order = [];
    for (var i = 0; i < meets.length; i++) {
      var meet = meets[i];
      if (!includePast && (meet.end || meet.start) < today) continue;
      if (q && haystack(meet).indexOf(q) === -1) continue;
      if (!nationMatch(meet, nation)) continue;
      if (!regionMatch(meet, region)) continue;
      if (!provinceMatch(meet, province)) continue;
      if (level && (!meet.level_keys || meet.level_keys.indexOf(level) === -1)) continue;
      if (course && meet.course_key !== course) continue;
      if (month && monthKey(meet.start) !== month && monthKey(meet.end) !== month) continue;
      var key = monthKey(meet.start);
      if (!groups[key]) {
        groups[key] = [];
        order.push(key);
      }
      groups[key].push(meet);
      shown += 1;
    }

    for (var g = 0; g < order.length; g++) {
      var section = document.createElement("section");
      section.className = "calendar-month";
      var heading = document.createElement("h2");
      heading.className = "year-heading";
      heading.textContent = monthLabel(order[g]);
      section.appendChild(heading);
      var cards = document.createElement("div");
      cards.className = "calendar-cards";
      var rows = groups[order[g]];
      for (var r = 0; r < rows.length; r++) cards.appendChild(card(rows[r]));
      section.appendChild(cards);
      list.appendChild(section);
    }

    var filtering = q || nation || region || province || level || course || month || includePast;
    if (status) {
      status.textContent = shown === 1 ? "1 meet" : shown + " meets";
    }
    if (countEl) {
      countEl.textContent = shown === 1 ? "1 matching meet" : shown + " matching meets";
    }
    if (empty) empty.hidden = shown !== 0;
    if (clearButton) clearButton.hidden = !filtering;

    var next = new URLSearchParams();
    if (q) next.set("q", qInput.value.trim());
    if (nation) next.set("nation", nation);
    if (region) next.set("region", region);
    if (province) next.set("province", province);
    if (level) next.set("level", level);
    if (course) next.set("course", course);
    if (month) next.set("month", month);
    if (includePast) next.set("all", "1");
    var query = next.toString();
    var url = window.location.pathname + (query ? "?" + query : "");
    if (url !== window.location.pathname + window.location.search) {
      window.history.replaceState(null, "", url);
    }
  }

  function card(meet) {
    var article = document.createElement("article");
    article.className = "calendar-card";
    var link = document.createElement("a");
    link.className = "calendar-card-link";
    link.href = meet.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    var date = document.createElement("p");
    date.className = "calendar-card-date";
    date.textContent = formatRange(meet.start, meet.end);

    var title = document.createElement("h3");
    title.className = "calendar-card-title";
    title.textContent = meet.name;

    var meta = document.createElement("p");
    meta.className = "calendar-card-meta";
    var bits = [];
    if (meet.venue) bits.push(meet.venue);
    if (meet.promoter) bits.push(meet.promoter);
    bits.push(meet.province || meet.region || meet.nation);
    if (meet.level) bits.push(meet.level);
    if (meet.course) bits.push(meet.course);
    if (meet.license) bits.push(meet.license);
    meta.textContent = bits.join(" · ");

    var source = document.createElement("p");
    source.className = "calendar-card-source";
    source.textContent = meet.source + " · Official listing";

    var note = document.createElement("span");
    note.className = "sr-only";
    note.textContent = " (opens in a new tab)";

    link.appendChild(date);
    link.appendChild(title);
    link.appendChild(meta);
    link.appendChild(source);
    link.appendChild(note);
    article.appendChild(link);
    return article;
  }

  function restore() {
    var params = new URLSearchParams(window.location.search);
    qInput.value = params.get("q") || "";
    if (nationSelect) nationSelect.value = params.get("nation") || "";
    if (regionSelect) {
      if (calendarKind === "gb" && (!nationSelect || nationSelect.value !== "england")) {
        regionSelect.value = "";
      } else {
        regionSelect.value = params.get("region") || "";
      }
    }
    if (provinceSelect) provinceSelect.value = params.get("province") || "";
    levelSelect.value = params.get("level") || "";
    courseSelect.value = params.get("course") || "";
    monthSelect.value = params.get("month") || "";
    showAll.checked = params.get("all") === "1";
    syncRegionFilter();
  }

  function renderSummary() {
    if (!payload) return;
    if (updatedEl) updatedEl.textContent = "Last updated " + (payload.updated_label || payload.updated || "");
    if (sourcesEl) {
      var names = [];
      var sources = payload.sources || [];
      for (var i = 0; i < sources.length; i++) {
        if (sources[i].ok) names.push(sources[i].name);
      }
      sourcesEl.textContent = names.length ? "Sources covered: " + names.join(", ") : "";
    }
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    apply();
  });
  qInput.addEventListener("input", apply);
  if (nationSelect) {
    nationSelect.addEventListener("change", function () {
      syncRegionFilter();
      apply();
    });
  }
  if (regionSelect) regionSelect.addEventListener("change", apply);
  if (provinceSelect) provinceSelect.addEventListener("change", apply);
  levelSelect.addEventListener("change", apply);
  courseSelect.addEventListener("change", apply);
  monthSelect.addEventListener("change", apply);
  showAll.addEventListener("change", function () {
    fillMonths();
    apply();
  });
  clearButton.addEventListener("click", function () {
    qInput.value = "";
    if (nationSelect) nationSelect.value = "";
    if (regionSelect) regionSelect.value = "";
    if (provinceSelect) provinceSelect.value = "";
    levelSelect.value = "";
    courseSelect.value = "";
    monthSelect.value = "";
    showAll.checked = false;
    syncRegionFilter();
    apply();
  });

  fetch(jsonUrl, { credentials: "same-origin" })
    .then(function (response) {
      if (!response.ok) throw new Error("bad status");
      return response.json();
    })
    .then(function (data) {
      payload = data;
      meets = (data && data.meets) || [];
      meets.sort(function (a, b) {
        if (a.start === b.start) return a.name.localeCompare(b.name);
        return a.start < b.start ? -1 : 1;
      });
      fillMonths();
      restore();
      renderSummary();
      apply();
    })
    .catch(function () {
      if (countEl) countEl.textContent = "Calendar unavailable";
      if (errorBox) errorBox.hidden = false;
    });
})();
