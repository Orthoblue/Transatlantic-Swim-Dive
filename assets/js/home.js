
/* Home page: All / UK / Ireland / USA headline filter pills. */
(function () {
  "use strict";
  var bar = document.getElementById("home-region-filter");
  var list = document.getElementById("home-headline-list");
  if (!bar || !list) return;
  var empty = document.getElementById("home-region-empty");
  var cards = Array.prototype.slice.call(list.querySelectorAll(".story-headline"));
  var buttons = Array.prototype.slice.call(bar.querySelectorAll("button[data-region]"));
  bar.hidden = false;

  function hasRegion(card, region) {
    var groups = (card.getAttribute("data-regions") || "").split(/\s+/);
    return groups.indexOf(region) !== -1;
  }

  function apply(region, updateHash) {
    var visible = [];
    cards.forEach(function (card) {
      var show = region === "all" || hasRegion(card, region);
      card.hidden = !show;
      card.classList.remove("story-featured");
      var label = card.querySelector(".featured-label");
      if (label) label.hidden = true;
      var more = card.querySelector(".featured-more");
      if (more) more.hidden = true;
      if (show) visible.push(card);
    });
    if (visible.length) {
      var lead = visible[0];
      lead.classList.add("story-featured");
      var leadLabel = lead.querySelector(".featured-label");
      if (!leadLabel) {
        leadLabel = document.createElement("span");
        leadLabel.className = "featured-label";
        leadLabel.textContent = "Featured story";
        var kicker = lead.querySelector(".headline-kicker");
        if (kicker) kicker.insertBefore(leadLabel, kicker.firstChild);
      }
      leadLabel.hidden = false;
      var leadMore = lead.querySelector(".featured-more");
      if (!leadMore) {
        var link = lead.querySelector(".story-title a");
        if (link) {
          leadMore = document.createElement("p");
          leadMore.className = "featured-more";
          var a = document.createElement("a");
          a.href = link.getAttribute("href");
          a.innerHTML = 'Read the full story <span aria-hidden="true">\u2192</span>';
          leadMore.appendChild(a);
          lead.appendChild(leadMore);
        }
      }
      if (leadMore) leadMore.hidden = false;
    }
    if (empty) empty.hidden = visible.length > 0;
    buttons.forEach(function (b) {
      var on = b.getAttribute("data-region") === region;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    if (updateHash && window.history && history.replaceState) {
      var url = region === "all" ? location.pathname + location.search : location.pathname + location.search + "#region-" + region;
      history.replaceState(null, "", url);
    }
  }

  buttons.forEach(function (b) {
    b.addEventListener("click", function () { apply(b.getAttribute("data-region"), true); });
  });
  if (empty) {
    var reset = empty.querySelector("[data-region-reset]");
    if (reset) reset.addEventListener("click", function () { apply("all", true); });
  }
  var m = /^#region-(uk|ireland|usa)$/.exec(location.hash || "");
  apply(m ? m[1] : "all", false);
})();
