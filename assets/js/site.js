(function () {
  var body = document.querySelector(".article-body");
  if (!body) return;

  var tables = body.querySelectorAll("table");
  for (var i = 0; i < tables.length; i++) {
    var table = tables[i];
    if (table.parentNode && table.parentNode.classList && table.parentNode.classList.contains("table-scroll")) {
      continue;
    }
    var wrap = document.createElement("div");
    wrap.className = "table-scroll";
    wrap.tabIndex = 0;
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", labelFor(table, i));
    table.parentNode.insertBefore(wrap, table);
    wrap.appendChild(table);
  }

  var links = body.querySelectorAll('a[href^="http"]');
  for (var j = 0; j < links.length; j++) {
    var link = links[j];
    var host = link.hostname;
    if (!host || host === window.location.hostname) continue;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    if (!link.querySelector(".sr-only")) {
      var note = document.createElement("span");
      note.className = "sr-only";
      note.textContent = " (opens in a new tab)";
      link.appendChild(note);
    }
  }

  var toc = document.getElementById("toc");
  var list = document.getElementById("toc-list");
  if (!toc || !list) return;
  var heads = body.querySelectorAll("h2");
  if (!heads.length) return;
  for (var h = 0; h < heads.length; h++) {
    var heading = heads[h];
    if (!heading.id) heading.id = "section-" + (h + 1);
    var item = document.createElement("li");
    var anchor = document.createElement("a");
    anchor.href = "#" + heading.id;
    anchor.textContent = heading.textContent.replace(/\s+/g, " ").trim();
    item.appendChild(anchor);
    list.appendChild(item);
  }
  toc.hidden = false;

  function labelFor(table, index) {
    var node = table.previousElementSibling;
    while (node) {
      if (/^H[2-4]$/.test(node.tagName) && node.textContent.trim()) {
        return node.textContent.replace(/\s+/g, " ").trim();
      }
      node = node.previousElementSibling;
    }
    return "Results table " + (index + 1);
  }
})();

(function () {
  var form = document.getElementById("article-filters");
  var dataNode = document.getElementById("article-index");
  if (!form || !dataNode) return;

  var index = [];
  try {
    index = JSON.parse(dataNode.textContent);
  } catch (error) {
    return;
  }

  var bySlug = {};
  for (var i = 0; i < index.length; i++) bySlug[index[i].slug] = index[i];

  var qInput = document.getElementById("filter-q");
  var regionSelect = document.getElementById("filter-region");
  var clubSelect = document.getElementById("filter-club");
  var swimmerSelect = document.getElementById("filter-swimmer");
  var meetSelect = document.getElementById("filter-meet");
  var categorySelect = document.getElementById("filter-category");
  var monthSelect = document.getElementById("filter-month");
  var status = document.getElementById("filter-status");
  var clearButton = document.getElementById("filter-clear");
  var empty = document.getElementById("filter-empty");
  var cards = document.querySelectorAll("#article-list .story");
  var listEl = document.getElementById("article-list");
  var articleCount = listEl && listEl.getAttribute("data-count") === "articles";
  var legacySwimmer = "";
  var legacyMeet = "";
  var categoryOrder = ["Championships", "International", "NCAA", "Weekly", "Meet recap", "Diving"];

  var officialRegions = ["UK", "USA", "Ireland", "Northern Ireland", "England", "Scotland", "Wales"];
  var regionAliases = {};
  var configNode = document.getElementById("region-config");
  if (configNode) {
    try {
      var config = JSON.parse(configNode.textContent);
      if (config && config.official && config.official.length) officialRegions = config.official;
      if (config && config.aliases) regionAliases = config.aliases;
    } catch (error) {}
  }

  var clubHomes = {};
  var clubIncludes = {
    "UK": ["UK", "England", "Scotland", "Wales", "Northern Ireland"],
    "USA": ["USA"],
    "Ireland": ["Ireland", "Northern Ireland"],
    "Northern Ireland": ["Northern Ireland"],
    "England": ["England"],
    "Scotland": ["Scotland"],
    "Wales": ["Wales"]
  };
  var clubConfigNode = document.getElementById("club-config");
  if (clubConfigNode) {
    try {
      var clubConfig = JSON.parse(clubConfigNode.textContent);
      if (clubConfig && clubConfig.homes) clubHomes = lowerKeyMap(clubConfig.homes);
      if (clubConfig && clubConfig.includes) clubIncludes = clubConfig.includes;
    } catch (error) {}
  }
  var inferredClubHomes = inferClubHomes(index, clubHomes);

  if (regionSelect) fillSelect(regionSelect, regionOptions(index));
  if (clubSelect) fillSelect(clubSelect, uniqueList(index, "clubs"));
  if (swimmerSelect) fillSelect(swimmerSelect, uniqueList(index, "swimmers"));
  if (meetSelect) fillSelect(meetSelect, unique(index, "meet"));
  if (categorySelect) fillSelect(categorySelect, categoryOptions(index));
  if (monthSelect) fillMonths(monthSelect, index);

  var params = new URLSearchParams(window.location.search);
  if (qInput) qInput.value = params.get("q") || "";
  setSelect(regionSelect, canonicalRegion(params.get("region") || ""));
  setSelect(clubSelect, params.get("club") || "");
  setSelect(swimmerSelect, params.get("swimmer") || "");
  setSelect(meetSelect, params.get("meet") || "");
  setSelect(categorySelect, params.get("category") || "");
  setSelect(monthSelect, params.get("month") || "");
  if (!swimmerSelect) legacySwimmer = params.get("swimmer") || "";
  if (!meetSelect) legacyMeet = params.get("meet") || "";

  form.addEventListener("submit", function (event) { event.preventDefault(); apply(); });
  if (qInput) qInput.addEventListener("input", apply);
  if (regionSelect) regionSelect.addEventListener("change", apply);
  if (clubSelect) clubSelect.addEventListener("change", apply);
  if (swimmerSelect) swimmerSelect.addEventListener("change", apply);
  if (meetSelect) meetSelect.addEventListener("change", apply);
  if (categorySelect) categorySelect.addEventListener("change", apply);
  if (monthSelect) monthSelect.addEventListener("change", apply);
  if (clearButton) clearButton.addEventListener("click", function () {
    if (qInput) qInput.value = "";
    if (regionSelect) regionSelect.value = "";
    if (clubSelect) clubSelect.value = "";
    if (swimmerSelect) swimmerSelect.value = "";
    if (meetSelect) meetSelect.value = "";
    if (categorySelect) categorySelect.value = "";
    if (monthSelect) monthSelect.value = "";
    legacySwimmer = "";
    legacyMeet = "";
    apply();
  });

  apply();

  function apply() {
    cascade();
    var q = qInput ? qInput.value.trim().toLowerCase() : "";
    var region = regionSelect ? regionSelect.value : "";
    var club = clubSelect ? clubSelect.value : "";
    var swimmer = swimmerSelect ? swimmerSelect.value : legacySwimmer;
    var meet = meetSelect ? meetSelect.value : legacyMeet;
    var category = categorySelect ? categorySelect.value : "";
    var month = monthSelect ? monthSelect.value : "";
    var shown = 0;

    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var item = bySlug[card.getAttribute("data-slug")];
      var match = !item || matches(item, q, region, club, swimmer, meet, category, month);
      card.hidden = !match;
      if (match) shown += 1;
    }

    var groups = document.querySelectorAll("#article-list .year-group");
    for (var g = 0; g < groups.length; g++) {
      groups[g].hidden = !groups[g].querySelector(".story:not([hidden])");
    }

    var filtering = q || region || club || swimmer || meet || category || month;
    if (status) {
      if (articleCount) {
        status.textContent = "Showing " + shown + " of " + cards.length + " articles";
      } else {
        var nounBase = (listEl && listEl.getAttribute("data-noun")) || "recap";
        var noun = nounBase === "story" ? (shown === 1 ? "story" : "stories") : (shown === 1 ? "recap" : "recaps");
        status.textContent = filtering ? shown + " " + noun + (shown === 1 ? " matches" : " match") : shown + " " + noun;
      }
    }
    if (empty) empty.hidden = shown !== 0;
    if (clearButton) clearButton.hidden = !filtering;

    var next = new URLSearchParams();
    if (q && qInput) next.set("q", qInput.value.trim());
    if (region) next.set("region", region);
    if (club) next.set("club", club);
    if (swimmer) next.set("swimmer", swimmer);
    if (meet) next.set("meet", meet);
    if (category) next.set("category", category);
    if (month) next.set("month", month);
    var query = next.toString();
    var url = window.location.pathname + (query ? "?" + query : "") + window.location.hash;
    if (url !== window.location.pathname + window.location.search + window.location.hash) {
      window.history.replaceState(null, "", url);
    }
  }

  function cascade() {
    var guard = 0;
    while (guard++ < 8) {
      var clubVals = optionValues(pool("club"), "clubs");
      var swimmerVals = optionValues(pool("swimmer"), "swimmers");
      var meetVals = optionValues(pool("meet"), "meet");
      var categoryVals = categoryOptions(pool("category"));
      var monthVals = monthKeys(pool("month"));
      var cleared = false;
      if (clubSelect && selected(clubSelect) && !valueIn(clubVals, selected(clubSelect))) {
        clubSelect.value = "";
        cleared = true;
      }
      if (swimmerSelect && selected(swimmerSelect) && !valueIn(swimmerVals, selected(swimmerSelect))) {
        swimmerSelect.value = "";
        cleared = true;
      }
      if (meetSelect && selected(meetSelect) && !valueIn(meetVals, selected(meetSelect))) {
        meetSelect.value = "";
        cleared = true;
      }
      if (categorySelect && selected(categorySelect) && !valueIn(categoryVals, selected(categorySelect))) {
        categorySelect.value = "";
        cleared = true;
      }
      if (monthSelect && selected(monthSelect) && !valueIn(monthVals, selected(monthSelect))) {
        monthSelect.value = "";
        cleared = true;
      }
      if (cleared) continue;
      var regionVals = regionOptions(regionPool());
      if (regionSelect && selected(regionSelect) && !valueIn(regionVals, selected(regionSelect))) {
        regionSelect.value = "";
        continue;
      }
      refill(regionSelect, regionVals);
      refill(clubSelect, clubVals);
      refill(swimmerSelect, swimmerVals);
      refill(meetSelect, meetVals);
      refill(categorySelect, categoryVals);
      refillMonths(monthSelect, monthVals);
      return;
    }
  }

  function selected(select) {
    return select ? select.value : "";
  }

  function regionPool() {
    var q = qInput ? qInput.value.trim().toLowerCase() : "";
    var out = [];
    for (var i = 0; i < index.length; i++) {
      if (matches(index[i], q, "", "", "", "", "", "")) out.push(index[i]);
    }
    return out;
  }

  function pool(except) {
    var q = except === "q" ? "" : (qInput ? qInput.value.trim().toLowerCase() : "");
    var region = except === "region" ? "" : selected(regionSelect);
    var club = except === "club" ? "" : selected(clubSelect);
    var swimmer = except === "swimmer" ? "" : (swimmerSelect ? selected(swimmerSelect) : legacySwimmer);
    var meet = except === "meet" ? "" : (meetSelect ? selected(meetSelect) : legacyMeet);
    var category = except === "category" ? "" : selected(categorySelect);
    var month = except === "month" ? "" : selected(monthSelect);
    var out = [];
    for (var i = 0; i < index.length; i++) {
      if (matches(index[i], q, region, club, swimmer, meet, category, month)) out.push(index[i]);
    }
    return out;
  }

  function optionValues(items, kind) {
    if (kind === "clubs") return clubsForRegion(uniqueList(items, kind), selected(regionSelect));
    if (kind === "swimmers") return uniqueList(items, kind);
    return unique(items, kind);
  }

  function clubsForRegion(clubs, region) {
    var wanted = canonicalRegion(region);
    if (!wanted) return clubs;
    var allowed = includesFor(wanted);
    var out = [];
    for (var i = 0; i < clubs.length; i++) {
      var home = homeForClub(clubs[i]);
      if (home && valueIn(allowed, home)) out.push(clubs[i]);
    }
    return out;
  }

  function includesFor(region) {
    var key;
    for (key in clubIncludes) {
      if (!Object.prototype.hasOwnProperty.call(clubIncludes, key)) continue;
      if (same(key, region) && clubIncludes[key] && clubIncludes[key].length) return clubIncludes[key];
    }
    return [region];
  }

  function homeForClub(club) {
    var key = String(club || "").trim().toLowerCase();
    if (!key) return "";
    if (clubHomes[key]) return canonicalRegion(clubHomes[key]);
    if (inferredClubHomes[key]) return inferredClubHomes[key];
    return "";
  }

  function inferClubHomes(items, mapped) {
    var seen = {};
    var i;
    var j;
    for (i = 0; i < items.length; i++) {
      var regions = officialRegionList(items[i]);
      if (regions.length !== 1) continue;
      var clubs = items[i].clubs || [];
      for (j = 0; j < clubs.length; j++) {
        var clubKey = String(clubs[j] || "").trim().toLowerCase();
        if (!clubKey || mapped[clubKey]) continue;
        if (!seen[clubKey]) seen[clubKey] = {};
        seen[clubKey][regions[0]] = true;
      }
    }
    var inferred = {};
    for (var club in seen) {
      if (!Object.prototype.hasOwnProperty.call(seen, club)) continue;
      var labels = [];
      for (var label in seen[club]) {
        if (Object.prototype.hasOwnProperty.call(seen[club], label)) labels.push(label);
      }
      if (labels.length === 1) inferred[club] = labels[0];
    }
    return inferred;
  }

  function officialRegionList(item) {
    var list = regionList(item);
    var out = [];
    var seen = {};
    for (var i = 0; i < list.length; i++) {
      var name = canonicalRegion(list[i]);
      if (!name || !isOfficialRegion(name) || seen[name.toLowerCase()]) continue;
      seen[name.toLowerCase()] = true;
      out.push(name);
    }
    return out;
  }

  function lowerKeyMap(source) {
    var out = {};
    if (!source) return out;
    for (var key in source) {
      if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
      var value = source[key];
      if (!key || value == null || value === "") continue;
      out[String(key).trim().toLowerCase()] = String(value).trim();
    }
    return out;
  }

  function valueIn(values, value) {
    for (var i = 0; i < values.length; i++) if (same(values[i], value)) return true;
    return false;
  }

  function refill(select, values) {
    if (!select) return;
    var current = select.value;
    var placeholder = select.options[0];
    var label = placeholder ? placeholder.textContent : "All";
    select.innerHTML = "";
    var all = document.createElement("option");
    all.value = "";
    all.textContent = label;
    select.appendChild(all);
    for (var i = 0; i < values.length; i++) {
      var option = document.createElement("option");
      option.value = values[i];
      option.textContent = values[i];
      select.appendChild(option);
    }
    select.value = "";
    if (current) {
      for (var j = 0; j < select.options.length; j++) {
        if (same(select.options[j].value, current)) {
          select.value = select.options[j].value;
          break;
        }
      }
    }
  }

  function matches(item, q, region, club, swimmer, meet, category, month) {
    if (region && !has(regionList(item), canonicalRegion(region))) return false;
    if (meet && !same(item.meet, meet)) return false;
    if (club && !has(item.clubs, club)) return false;
    if (swimmer && !has(item.swimmers, swimmer)) return false;
    if (category && !same(item.category, category)) return false;
    if (month && monthKey(item) !== month) return false;
    if (q && haystack(item).indexOf(q) === -1) return false;
    return true;
  }

  function haystack(item) {
    return [item.title, item.summary, item.meet, item.location, item.category, item.kicker]
      .concat(regionList(item))
      .concat(item.clubs || [])
      .concat(item.swimmers || [])
      .join(" ")
      .toLowerCase();
  }

  function monthKey(item) {
    return item.month || String(item.date || "").slice(0, 7);
  }

  function monthLabel(key) {
    var bits = String(key || "").split("-");
    if (bits.length < 2) return key;
    var date = new Date(Number(bits[0]), Number(bits[1]) - 1, 1);
    return date.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  }

  function monthKeys(items) {
    var seen = {};
    var keys = [];
    for (var i = 0; i < items.length; i++) {
      var key = monthKey(items[i]);
      if (!key || seen[key]) continue;
      seen[key] = true;
      keys.push(key);
    }
    keys.sort();
    keys.reverse();
    return keys;
  }

  function categoryOptions(items) {
    var present = {};
    for (var i = 0; i < items.length; i++) {
      if (items[i].category) present[items[i].category] = true;
    }
    var values = [];
    for (var c = 0; c < categoryOrder.length; c++) {
      if (present[categoryOrder[c]]) values.push(categoryOrder[c]);
    }
    var extras = [];
    for (var key in present) {
      if (!Object.prototype.hasOwnProperty.call(present, key)) continue;
      if (categoryOrder.indexOf(key) === -1) extras.push(key);
    }
    extras.sort(function (a, b) { return a.localeCompare(b); });
    return values.concat(extras);
  }

  function fillMonths(select, items) {
    refillMonths(select, monthKeys(items));
  }

  function refillMonths(select, keys) {
    if (!select) return;
    var current = select.value;
    var placeholder = select.options[0];
    var label = placeholder ? placeholder.textContent : "All months";
    select.innerHTML = "";
    var all = document.createElement("option");
    all.value = "";
    all.textContent = label;
    select.appendChild(all);
    for (var i = 0; i < keys.length; i++) {
      var option = document.createElement("option");
      option.value = keys[i];
      option.textContent = monthLabel(keys[i]);
      select.appendChild(option);
    }
    select.value = "";
    if (current) {
      for (var j = 0; j < select.options.length; j++) {
        if (select.options[j].value === current) {
          select.value = current;
          break;
        }
      }
    }
  }

  function canonicalRegion(value) {
    var raw = String(value || "").trim();
    if (!raw) return "";
    var mapped = regionAliases[raw.toLowerCase()];
    return mapped || raw;
  }

  function regionList(item) {
    var r = item && item.region;
    var parts = [];
    if (Object.prototype.toString.call(r) === "[object Array]") {
      parts = r;
    } else if (r) {
      parts = String(r).split(",");
    }
    var out = [];
    var seen = {};
    for (var i = 0; i < parts.length; i++) {
      var name = canonicalRegion(parts[i]);
      if (!name || seen[name.toLowerCase()]) continue;
      seen[name.toLowerCase()] = true;
      out.push(name);
    }
    return out;
  }

  function isOfficialRegion(value) {
    var needle = String(value || "").toLowerCase();
    for (var i = 0; i < officialRegions.length; i++) {
      if (officialRegions[i].toLowerCase() === needle) return true;
    }
    return false;
  }

  function regionOptions(items) {
    var present = {};
    for (var i = 0; i < items.length; i++) {
      var list = regionList(items[i]);
      for (var j = 0; j < list.length; j++) present[list[j]] = true;
    }
    var values = [];
    for (var r = 0; r < officialRegions.length; r++) {
      if (present[officialRegions[r]]) values.push(officialRegions[r]);
    }
    var extras = [];
    for (var key in present) {
      if (!Object.prototype.hasOwnProperty.call(present, key)) continue;
      if (!isOfficialRegion(key)) extras.push(key);
    }
    extras.sort(function (a, b) { return a.localeCompare(b); });
    return values.concat(extras);
  }

  function has(list, value) {
    if (!list) return false;
    for (var i = 0; i < list.length; i++) if (same(list[i], value)) return true;
    return false;
  }

  function same(a, b) {
    return String(a || "").toLowerCase() === String(b || "").toLowerCase();
  }

  function unique(items, key) {
    var seen = {};
    var values = [];
    for (var i = 0; i < items.length; i++) {
      var value = items[i][key];
      if (!value || seen[value]) continue;
      seen[value] = true;
      values.push(value);
    }
    values.sort(function (a, b) { return a.localeCompare(b); });
    return values;
  }

  function uniqueList(items, key) {
    var seen = {};
    var values = [];
    for (var i = 0; i < items.length; i++) {
      var list = items[i][key] || [];
      for (var j = 0; j < list.length; j++) {
        if (!list[j] || seen[list[j]]) continue;
        seen[list[j]] = true;
        values.push(list[j]);
      }
    }
    values.sort(function (a, b) { return a.localeCompare(b); });
    return values;
  }

  function fillSelect(select, values) {
    for (var i = 0; i < values.length; i++) {
      var option = document.createElement("option");
      option.value = values[i];
      option.textContent = values[i];
      select.appendChild(option);
    }
  }

  function setSelect(select, value) {
    if (!select || !value) return;
    var found = false;
    for (var i = 0; i < select.options.length; i++) {
      if (same(select.options[i].value, value)) {
        select.value = select.options[i].value;
        found = true;
        break;
      }
    }
    if (!found) {
      var option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      select.appendChild(option);
      select.value = value;
    }
  }
})();

(function () {
  // Temporary home-page podcast promo (see _includes/podcast-promo.html).
  var root = document.getElementById("podcast-promo");
  if (!root) return;

  var key = root.getAttribute("data-storage-key") || "tsd-podcast-promo-dismissed";
  var until = root.getAttribute("data-until") || "2026-12-31";
  var card = root.querySelector(".podcast-promo-card");
  var previousFocus = null;
  var timer = null;

  function dismissed() {
    try { return window.localStorage.getItem(key) === "1"; } catch (e) { return false; }
  }

  function remember() {
    try { window.localStorage.setItem(key, "1"); } catch (e) { /* storage unavailable */ }
  }

  // UK date and time now, as "YYYY-MM-DD HH:MM".
  function ukNow() {
    try {
      var parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23"
      }).formatToParts(new Date());
      var p = {};
      for (var i = 0; i < parts.length; i++) p[parts[i].type] = parts[i].value;
      return p.year + "-" + p.month + "-" + p.day + " " + (p.hour === "24" ? "00" : p.hour) + ":" + p.minute;
    } catch (e) {
      // Fallback: UK is on GMT from late October to late March, so UTC equals UK time in late December.
      return new Date().toISOString().slice(0, 16).replace("T", " ");
    }
  }

  function expired() {
    return ukNow() > until + " 23:59";
  }

  function focusables() {
    return card.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
  }

  function close() {
    if (root.hidden) return;
    root.hidden = true;
    root.classList.remove("is-open");
    document.removeEventListener("keydown", onKeydown, true);
    remember();
    var target = previousFocus;
    if (!target || target === document.body || target === document.documentElement || !document.contains(target) || root.contains(target)) {
      target = document.getElementById("content");
      if (target && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    }
    if (target && typeof target.focus === "function") target.focus();
    if (root.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
  }

  function onKeydown(event) {
    if (root.hidden) return;
    if (event.key === "Escape" || event.key === "Esc") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    var items = focusables();
    if (!items.length) { event.preventDefault(); card.focus(); return; }
    var first = items[0];
    var last = items[items.length - 1];
    var active = document.activeElement;
    if (!card.contains(active)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && (active === first || active === card)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function open() {
    if (dismissed() || expired()) return;
    previousFocus = document.activeElement;
    root.hidden = false;
    root.classList.add("is-open");
    document.addEventListener("keydown", onKeydown, true);
    card.focus();
  }

  root.addEventListener("click", function (event) {
    var target = event.target;
    while (target && target !== root) {
      if (target.hasAttribute && target.hasAttribute("data-promo-dismiss")) { close(); return; }
      target = target.parentNode;
    }
  });

  // Following a link counts as having seen the promo.
  var links = card.querySelectorAll("a[href]");
  for (var j = 0; j < links.length; j++) links[j].addEventListener("click", remember);

  if (dismissed() || expired()) return;
  timer = window.setTimeout(open, 1200);
})();


// Header navigation dropdowns (News, Swimming, Links).
(function () {
  var nav = document.querySelector(".site-nav");
  if (!nav) return;
  var items = Array.prototype.slice.call(nav.querySelectorAll(".has-dropdown"));
  if (!items.length) return;

  document.documentElement.classList.add("nav-js");

  var desktop = window.matchMedia("(min-width: 761px)");
  var canHover = window.matchMedia("(hover: hover) and (pointer: fine)");
  var closeTimers = [];

  function triggerOf(item) {
    return item.querySelector(".nav-trigger");
  }

  function isOpen(item) {
    return item.classList.contains("is-open");
  }

  function setOpen(item, open) {
    item.classList.toggle("is-open", open);
    if (open) item.classList.remove("is-dismissed");
    var trigger = triggerOf(item);
    if (trigger) trigger.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function closeAll(except) {
    items.forEach(function (item) {
      if (item !== except && isOpen(item)) setOpen(item, false);
    });
  }

  function clearTimer(item) {
    if (item._navTimer) {
      window.clearTimeout(item._navTimer);
      item._navTimer = null;
    }
  }

  items.forEach(function (item) {
    var trigger = triggerOf(item);
    if (!trigger) return;
    var openedByHover = false;
    var suppressFocusOpen = false;

    trigger.addEventListener("click", function () {
      clearTimer(item);
      if (!desktop.matches) {
        var willOpen = !isOpen(item);
        closeAll(item);
        setOpen(item, willOpen);
        return;
      }
      if (isOpen(item) && openedByHover && !item.classList.contains("is-dismissed")) {
        // The pointer already opened it by hovering; the click keeps it open.
        openedByHover = false;
        return;
      }
      if (isOpen(item) && !item.classList.contains("is-dismissed")) {
        setOpen(item, false);
        item.classList.add("is-dismissed");
      } else {
        closeAll(item);
        item.classList.remove("is-dismissed");
        setOpen(item, true);
        openedByHover = false;
      }
    });

    item.addEventListener("mouseenter", function () {
      if (!desktop.matches || !canHover.matches) return;
      clearTimer(item);
      closeAll(item);
      item.classList.remove("is-dismissed");
      if (!isOpen(item)) {
        setOpen(item, true);
        openedByHover = true;
      }
    });

    item.addEventListener("mouseleave", function () {
      if (!desktop.matches || !canHover.matches) return;
      clearTimer(item);
      item._navTimer = window.setTimeout(function () {
        item._navTimer = null;
        if (item.contains(document.activeElement) && !openedByHover) return;
        setOpen(item, false);
        item.classList.remove("is-dismissed");
        openedByHover = false;
      }, 180);
      closeTimers.push(item);
    });


    item.addEventListener("focusout", function (event) {
      if (!desktop.matches) return;
      var next = event.relatedTarget;
      if (next && item.contains(next)) return;
      setOpen(item, false);
      item.classList.remove("is-dismissed");
      openedByHover = false;
    });

    item.addEventListener("keydown", function (event) {
      var key = event.key;
      if (key === "Escape" || key === "Esc") {
        if (!isOpen(item) && !item.matches(":hover") && !item.contains(document.activeElement)) return;
        event.preventDefault();
        clearTimer(item);
        setOpen(item, false);
        item.classList.add("is-dismissed");
        openedByHover = false;
        suppressFocusOpen = true;
        trigger.focus();
        suppressFocusOpen = false;
        return;
      }
      if (key === "ArrowDown" || key === "ArrowUp") {
        var links = Array.prototype.slice.call(item.querySelectorAll(".nav-dropdown a"));
        if (!links.length) return;
        event.preventDefault();
        closeAll(item);
        item.classList.remove("is-dismissed");
        setOpen(item, true);
        var index = links.indexOf(document.activeElement);
        if (event.target === trigger || index === -1) {
          (key === "ArrowDown" ? links[0] : links[links.length - 1]).focus();
        } else if (key === "ArrowDown") {
          links[(index + 1) % links.length].focus();
        } else {
          links[(index - 1 + links.length) % links.length].focus();
        }
      }
    });

    // Leaving the trigger with the keyboard clears a dismissal.
    trigger.addEventListener("blur", function () {
      window.setTimeout(function () {
        if (!item.contains(document.activeElement)) item.classList.remove("is-dismissed");
      }, 0);
    });
  });

  document.addEventListener("click", function (event) {
    if (nav.contains(event.target)) {
      var insideItem = items.some(function (item) { return item.contains(event.target); });
      if (insideItem) return;
    }
    closeAll(null);
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape" && event.key !== "Esc") return;
    var open = items.filter(isOpen);
    if (!open.length) return;
    open.forEach(function (item) {
      setOpen(item, false);
      if (desktop.matches) item.classList.add("is-dismissed");
    });
  });

  function onBreakpointChange() {
    items.forEach(function (item) {
      clearTimer(item);
      setOpen(item, false);
      item.classList.remove("is-dismissed");
    });
  }
  if (desktop.addEventListener) desktop.addEventListener("change", onBreakpointChange);
  else if (desktop.addListener) desktop.addListener(onBreakpointChange);

  // Closing the mobile drawer resets any expanded groups.
  var toggle = document.getElementById("nav-toggle");
  if (toggle) {
    toggle.addEventListener("change", function () {
      if (!toggle.checked && !desktop.matches) {
        items.forEach(function (item) { setOpen(item, false); });
      }
    });
  }
})();

