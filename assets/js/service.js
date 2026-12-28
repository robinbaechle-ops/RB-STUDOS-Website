// Hilfe-Seite und Widerruf: Sendungsverfolgung, Reklamation, Widerruf.
// Alles läuft über den Cloudflare Worker (cf-worker/index.js). Ist er nicht
// erreichbar oder noch nicht eingerichtet, gibt es immer einen Ausweg:
// DHL-Seite bzw. fertig ausgefüllte E-Mail.

const SERVICE_API = "https://ai.studio-rb.net";
const SERVICE_EMAIL = "bestellung@studio-rb.net";
const CLAIM_MAX_PHOTOS = 3;
const CLAIM_PHOTO_EDGE = 1600; // px, längste Kante nach dem Verkleinern

async function servicePost(path, payload) {
  const res = await fetch(SERVICE_API + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  // "success" ausdrücklich prüfen: ein alter Worker-Stand kennt die Pfade nicht.
  if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function showStatus(el, text, link, isError) {
  el.hidden = !text;
  el.classList.toggle("error", !!isError);
  el.textContent = text || "";
  if (link) {
    const a = document.createElement("a");
    a.href = link.href;
    a.textContent = link.label;
    if (/^https/.test(link.href)) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
    el.append(" ", a);
  }
}

function mailLink(subject, body) {
  return `mailto:${SERVICE_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/* ---------- Sendungsverfolgung ---------- */

const dhlLink = (number) => `https://www.dhl.de/de/privatkunden/pakete-empfangen/verfolgen.html?piececode=${encodeURIComponent(number)}`;

const TRACK_TITLES = {
  "pre-transit": "Angekündigt",
  transit: "Unterwegs",
  delivered: "Zugestellt",
  failure: "Zustellung nicht möglich",
  unknown: "Noch kein Status",
};

function trackTime(iso) {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
}

function renderTracking(box, number, data) {
  box.innerHTML = "";
  const h = document.createElement("h3");
  h.textContent = TRACK_TITLES[data.statusCode] || TRACK_TITLES.unknown;
  const p = document.createElement("p");
  p.textContent = data.description || "";
  const list = document.createElement("ul");
  list.className = "svc-events";
  (data.events || []).forEach((ev) => {
    const li = document.createElement("li");
    li.textContent = ev.description;
    const small = document.createElement("small");
    small.textContent = [trackTime(ev.timestamp), ev.location].filter(Boolean).join(" · ");
    li.append(small);
    list.append(li);
  });
  const a = document.createElement("a");
  a.href = dhlLink(number);
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = "Bei DHL öffnen";
  box.append(h, p, list, a);
  box.hidden = false;
}

function initTracking() {
  const form = document.getElementById("track-form");
  if (!form) return;
  const input = document.getElementById("track-number");
  const btn = document.getElementById("track-submit");
  const status = document.getElementById("track-status");
  const box = document.getElementById("track-result");

  async function run() {
    const number = input.value.replace(/[\s.-]/g, "").toUpperCase();
    box.hidden = true;
    if (!/^[A-Z0-9]{8,39}$/.test(number)) {
      showStatus(status, "Bitte prüfe die Sendungsnummer. Sie hat mindestens 8 Zeichen, nur Ziffern und Buchstaben.", null, true);
      return;
    }
    btn.disabled = true;
    showStatus(status, "Status wird geladen …");
    try {
      const data = await servicePost("/track", { trackingNumber: number });
      if (data.found) {
        showStatus(status, "");
        renderTracking(box, number, data);
      } else {
        showStatus(status, "DHL kennt diese Nummer noch nicht. Nach dem Versand kann das bis zum nächsten Werktag dauern.", { href: dhlLink(number), label: "Bei DHL nachsehen" });
      }
    } catch (err) {
      showStatus(status, "Den Status können wir hier gerade nicht anzeigen.", { href: dhlLink(number), label: "Sendung bei DHL verfolgen" });
    } finally {
      btn.disabled = false;
    }
  }

  form.addEventListener("submit", (evt) => {
    evt.preventDefault();
    run();
  });

  // Link aus der Versandmail: service.html?sendung=NUMMER
  const preset = new URLSearchParams(location.search).get("sendung");
  if (preset) {
    input.value = preset.slice(0, 50);
    document.getElementById("sendung").scrollIntoView();
    run();
  }
}

/* ---------- Reklamation ---------- */

// Foto im Browser verkleinern, damit auch große Handyfotos durchgehen.
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, CLAIM_PHOTO_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82).split(",")[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}

function initClaim() {
  const form = document.getElementById("claim-form");
  if (!form) return;
  const status = document.getElementById("claim-status");
  const btn = document.getElementById("claim-submit");
  const el = form.elements;

  form.addEventListener("submit", async (evt) => {
    evt.preventDefault();
    if (!form.reportValidity()) return;
    const files = [...el.photos.files];
    if (files.length > CLAIM_MAX_PHOTOS) {
      showStatus(status, `Bitte höchstens ${CLAIM_MAX_PHOTOS} Fotos auswählen.`, null, true);
      return;
    }

    btn.disabled = true;
    showStatus(status, "Reklamation wird gesendet …");

    let photos;
    try {
      photos = await Promise.all(files.map(shrinkPhoto));
    } catch (err) {
      showStatus(status, "Ein Foto lässt sich nicht öffnen. Bitte nimm ein JPG oder PNG.", null, true);
      btn.disabled = false;
      return;
    }

    const claim = {
      name: el.name.value.trim(),
      email: el.email.value.trim(),
      order: el.order.value.trim(),
      reason: el.reason.value,
      wish: el.wish.value,
      message: el.message.value.trim(),
    };
    try {
      const data = await servicePost("/claim", { ...claim, photos });
      form.reset();
      showStatus(status, data.confirmed
        ? "Danke, deine Reklamation ist bei uns. Eine Bestätigung ist per E-Mail unterwegs. Wir melden uns mit einer Lösung."
        : "Danke, deine Reklamation ist bei uns. Wir melden uns per E-Mail mit einer Lösung.");
    } catch (err) {
      const body = [
        `Bestellung: ${claim.order}`, `Grund: ${claim.reason}`, `Wunsch: ${claim.wish}`, "",
        claim.message, "", claim.name, claim.email,
      ].join("\n");
      showStatus(status,
        `Das Absenden hat gerade nicht geklappt. Schick uns die Reklamation bitte per E-Mail${files.length ? " und häng deine Fotos an" : ""}.`,
        { href: mailLink(`Reklamation: ${claim.order}`, body), label: "Fertige E-Mail öffnen" }, true);
    } finally {
      btn.disabled = false;
    }
  });
}

/* ---------- Widerruf (zweistufig, § 356a BGB) ---------- */

function initWithdraw() {
  const form = document.getElementById("wd-form");
  if (!form) return;
  const step1 = document.getElementById("wd-step1");
  const step2 = document.getElementById("wd-step2");
  const status = document.getElementById("wd-status");
  const confirmBtn = document.getElementById("wd-confirm");
  const el = form.elements;
  const values = () => ({ name: el.name.value.trim(), order: el.order.value.trim(), email: el.email.value.trim() });

  form.addEventListener("submit", (evt) => {
    evt.preventDefault();
    if (step1.hidden || !form.reportValidity()) return;
    const v = values();
    document.getElementById("wd-summary").textContent =
      `Hiermit widerrufe ich den Vertrag über: ${v.order}\nName: ${v.name}\nEingangsbestätigung an: ${v.email}`;
    showStatus(status, "");
    step1.hidden = true;
    step2.hidden = false;
    step2.focus();
  });

  document.getElementById("wd-back").addEventListener("click", () => {
    step2.hidden = true;
    step1.hidden = false;
    showStatus(status, "");
    el.name.focus();
  });

  confirmBtn.addEventListener("click", async () => {
    const v = values();
    confirmBtn.disabled = true;
    showStatus(status, "Widerruf wird gesendet …");
    try {
      const data = await servicePost("/withdraw", v);
      step2.hidden = true;
      form.reset();
      const when = trackTime(data.receivedAt);
      showStatus(status, data.confirmed
        ? `Dein Widerruf ist am ${when} Uhr bei uns eingegangen. Die Eingangsbestätigung ist per E-Mail unterwegs.`
        : `Dein Widerruf ist am ${when} Uhr bei uns eingegangen. Die automatische Bestätigung an ${v.email} hat nicht geklappt. Wir bestätigen dir den Eingang von Hand.`);
    } catch (err) {
      const body = `Hiermit widerrufe ich den Vertrag über: ${v.order}\n\nName: ${v.name}\nE-Mail: ${v.email}`;
      showStatus(status, "Das Absenden hat gerade nicht geklappt, dein Widerruf ist noch nicht bei uns. Schick ihn bitte per E-Mail.",
        { href: mailLink(`Widerruf: ${v.order}`, body), label: "Fertige E-Mail öffnen" }, true);
    } finally {
      confirmBtn.disabled = false;
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initTracking();
  initClaim();
  initWithdraw();
});
