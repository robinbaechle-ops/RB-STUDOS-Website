// Hell/Dunkel: Wahl liegt im localStorage ("rbstudio-theme").
// Wird im <head> geladen, damit die Seite nicht kurz im falschen Modus aufblitzt.
(function () {
  var KEY = "rbstudio-theme";
  var root = document.documentElement;
  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function apply(t) { root.setAttribute("data-theme", t === "light" ? "light" : "dark"); }
  function save(t) { try { localStorage.setItem(KEY, t); } catch (e) {} apply(t); syncToggle(); }
  apply(stored());

  var SUN = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';

  function isLight() { return root.getAttribute("data-theme") === "light"; }
  function syncToggle() {
    var btn = document.getElementById("theme-toggle");
    if (!btn) return;
    btn.innerHTML = isLight() ? MOON : SUN;
    btn.setAttribute("aria-label", isLight() ? "Dunklen Modus einschalten" : "Hellen Modus einschalten");
  }

  function showChooser() {
    var box = document.createElement("div");
    box.className = "theme-chooser";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-labelledby", "theme-chooser-title");
    box.innerHTML =
      '<p class="theme-chooser-title" id="theme-chooser-title">Wie soll die Seite aussehen?</p>' +
      '<div class="theme-chooser-options">' +
      '<button type="button" class="theme-opt theme-opt-light" data-t="light"><span class="theme-swatch"></span>Hell</button>' +
      '<button type="button" class="theme-opt theme-opt-dark" data-t="dark"><span class="theme-swatch"></span>Dunkel</button>' +
      '</div><p class="theme-chooser-note">Später jederzeit oben über das Symbol änderbar.</p>';
    box.addEventListener("click", function (evt) {
      var b = evt.target.closest("[data-t]");
      if (!b) return;
      save(b.getAttribute("data-t"));
      box.remove();
    });
    document.body.appendChild(box);
    box.querySelector(".theme-opt-dark").focus({ preventScroll: true });
  }

  document.addEventListener("DOMContentLoaded", function () {
    var header = document.querySelector(".site-header");
    if (header) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.id = "theme-toggle";
      btn.className = "theme-toggle";
      btn.addEventListener("click", function () {
        save(isLight() ? "dark" : "light");
        var c = document.querySelector(".theme-chooser");
        if (c) c.remove();
      });
      header.appendChild(btn);
      syncToggle();
    }
    if (!stored() && document.getElementById("hero")) showChooser();
  });
})();
