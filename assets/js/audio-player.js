// Latest audio report on the News page.
// Browsers block autoplay with sound until the visitor has interacted with the
// site, so try to play, and if that is refused show a "Play latest report"
// button and also start on the visitor's first click, tap or key press.
(function () {
  var box = document.querySelector("[data-audio-latest]");
  if (!box) return;
  var audio = box.querySelector("[data-audio-player]");
  var button = box.querySelector("[data-audio-play]");
  var status = box.querySelector("[data-audio-status]");
  if (!audio) return;

  var interacted = false;

  function setStatus(text) {
    if (status) status.textContent = text || "";
  }

  function showButton(show) {
    if (button) button.hidden = !show;
  }

  function removeFirstInteraction() {
    document.removeEventListener("click", onFirstInteraction, true);
    document.removeEventListener("keydown", onFirstInteraction, true);
    document.removeEventListener("touchend", onFirstInteraction, true);
  }

  function started() {
    showButton(false);
    setStatus("");
    removeFirstInteraction();
  }

  function blocked() {
    showButton(true);
    setStatus("Your browser blocked automatic playback. Press “Play latest report” to listen.");
  }

  function tryPlay(fromUser) {
    var p;
    try {
      p = audio.play();
    } catch (e) {
      if (!fromUser) blocked();
      return;
    }
    if (p && typeof p.then === "function") {
      p.then(started, function () {
        if (!fromUser) blocked();
      });
    } else if (!audio.paused) {
      started();
    }
  }

  function onFirstInteraction(event) {
    if (interacted) return;
    // Let the native controls and the play button handle their own clicks.
    if (event.target && (event.target === audio || (button && button.contains(event.target)))) {
      interacted = true;
      removeFirstInteraction();
      return;
    }
    interacted = true;
    removeFirstInteraction();
    if (audio.paused && audio.currentTime === 0) tryPlay(true);
  }

  if (button) {
    button.addEventListener("click", function () {
      interacted = true;
      tryPlay(true);
    });
  }

  audio.addEventListener("play", started);

  document.addEventListener("click", onFirstInteraction, true);
  document.addEventListener("keydown", onFirstInteraction, true);
  document.addEventListener("touchend", onFirstInteraction, true);

  if (audio.paused) {
    tryPlay(false);
  } else {
    started();
  }
})();
