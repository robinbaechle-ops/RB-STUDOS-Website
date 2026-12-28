/*
 * Großansicht für Bilder. Bilder mit data-zoom (oder per makeZoomable())
 * bekommen ein Lupen-Symbol und öffnen sich per Klick in einem Pop-up.
 * data-zoom="ID" blättert durch alle Bilder im Element mit dieser ID.
 * Im Katalog öffnet nur die Lupe (.zoom-btn mit data-zoom-src), die Kachel
 * selbst führt weiter zum Produkt. Das Pop-up entsteht erst beim ersten Öffnen.
 */
const ZOOM_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21M10.5 7.8v5.4M7.8 10.5h5.4"/></svg>';
const ZOOM_FACTOR = 2.2;

let lightbox = null;

function createLightbox() {
  const dialog = document.createElement("dialog");
  dialog.className = "lightbox";
  dialog.setAttribute("aria-label", "Bild in Großansicht");
  dialog.innerHTML = `
    <div class="lightbox-stage"><img alt="" draggable="false"></div>
    <button type="button" class="lightbox-btn lightbox-close" aria-label="Schließen">✕</button>
    <button type="button" class="lightbox-btn lightbox-prev" aria-label="Vorheriges Bild">‹</button>
    <button type="button" class="lightbox-btn lightbox-next" aria-label="Nächstes Bild">›</button>
    <p class="lightbox-info" aria-live="polite"></p>`;
  document.body.appendChild(dialog);

  const stage = dialog.querySelector(".lightbox-stage");
  const img = stage.querySelector("img");
  const prev = dialog.querySelector(".lightbox-prev");
  const next = dialog.querySelector(".lightbox-next");
  const info = dialog.querySelector(".lightbox-info");
  let sources = [];
  let index = 0;
  let zoomed = false;

  // Bild einpassen; kleine Bilder höchstens doppelt so groß wie das Original.
  function layout() {
    if (!img.naturalWidth) return;
    const fit = Math.min(stage.clientWidth / img.naturalWidth, stage.clientHeight / img.naturalHeight, 2);
    img.style.width = `${Math.floor(img.naturalWidth * fit * (zoomed ? ZOOM_FACTOR : 1))}px`;
  }

  // Vergrößert um die angeklickte Stelle herum.
  function setZoom(value, x, y) {
    const before = img.getBoundingClientRect();
    const fx = (x - before.left) / before.width;
    const fy = (y - before.top) / before.height;
    zoomed = value;
    stage.classList.toggle("zoomed", zoomed);
    layout();
    if (!zoomed) return;
    const box = stage.getBoundingClientRect();
    stage.scrollLeft = fx * img.offsetWidth - (x - box.left);
    stage.scrollTop = fy * img.offsetHeight - (y - box.top);
  }

  function show(i) {
    index = (i + sources.length) % sources.length;
    zoomed = false;
    stage.classList.remove("zoomed");
    img.src = sources[index];
    layout();
    const many = sources.length > 1;
    prev.hidden = next.hidden = !many;
    info.textContent = (many ? `${index + 1} von ${sources.length} · ` : "") + "Zum Zoomen ins Bild tippen";
  }

  img.addEventListener("load", layout);
  window.addEventListener("resize", () => { if (dialog.open) layout(); });
  prev.addEventListener("click", () => show(index - 1));
  next.addEventListener("click", () => show(index + 1));
  dialog.querySelector(".lightbox-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("keydown", (e) => {
    if (sources.length < 2) return;
    if (e.key === "ArrowLeft") show(index - 1);
    else if (e.key === "ArrowRight") show(index + 1);
  });

  // Mit der Maus lässt sich das gezoomte Bild ziehen, am Handy scrollt es
  // von selbst. Nach dem Ziehen zählt der Klick nicht als Klick.
  let drag = null;
  let dragged = false;
  stage.addEventListener("pointerdown", (e) => {
    dragged = false;
    if (zoomed && e.pointerType === "mouse" && e.button === 0 && e.target === img) {
      drag = { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop };
    }
  });
  window.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) dragged = true;
    stage.scrollLeft = drag.left - (e.clientX - drag.x);
    stage.scrollTop = drag.top - (e.clientY - drag.y);
  });
  window.addEventListener("pointerup", () => { drag = null; });

  stage.addEventListener("click", (e) => {
    if (dragged) { dragged = false; return; }
    if (e.target === img) setZoom(!zoomed, e.clientX, e.clientY);
    else dialog.close();
  });

  // Wischen blättert, solange nicht gezoomt ist und nur ein Finger aufliegt.
  let touch = null;
  stage.addEventListener("touchstart", (e) => {
    touch = !zoomed && e.touches.length === 1 ? e.touches[0] : null;
  }, { passive: true });
  stage.addEventListener("touchend", (e) => {
    if (!touch || sources.length < 2) return;
    const dx = e.changedTouches[0].clientX - touch.clientX;
    const dy = e.changedTouches[0].clientY - touch.clientY;
    touch = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) show(index + (dx < 0 ? 1 : -1));
  }, { passive: true });

  return {
    open(list, start, alt) {
      sources = list;
      img.alt = alt || "Bild in Großansicht";
      dialog.showModal();
      show(start);
    }
  };
}

function openLightbox(sources, start, alt) {
  if (!lightbox) lightbox = createLightbox();
  lightbox.open(sources, start, alt);
}

function makeZoomable(img) {
  const wrap = document.createElement("span");
  wrap.className = "zoom-wrap";
  img.replaceWith(wrap);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "zoom-btn";
  btn.setAttribute("aria-label", "Bild vergrößern");
  btn.innerHTML = ZOOM_ICON;
  wrap.append(img, btn);

  wrap.addEventListener("click", () => {
    const src = img.getAttribute("src");
    if (!src) return;
    const group = img.dataset.zoom && document.getElementById(img.dataset.zoom);
    const list = group ? Array.from(group.querySelectorAll("img"), (el) => el.getAttribute("src")) : [];
    const pos = list.indexOf(src);
    openLightbox(pos < 0 ? [src] : list, Math.max(pos, 0), img.alt);
  });
  return wrap;
}

document.querySelectorAll("img[data-zoom]").forEach(makeZoomable);

document.addEventListener("click", (e) => {
  const btn = e.target.closest(".zoom-btn[data-zoom-src]");
  if (btn) openLightbox([btn.dataset.zoomSrc], 0, btn.dataset.zoomAlt);
});
