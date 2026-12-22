// KI-Bildvorschau: Foto-Upload oder Textangaben -> Cloudflare Worker ->
// Google Gemini -> generiertes Vorschaubild. Der API-Key steckt nur im
// Worker, nie hier im Browser-Code.
//
// Für ein realistisches Ergebnis wird zusätzlich immer das echte,
// unbedruckte Produktfoto (product.image, aus dem Bildname-Ordner) als
// Referenzbild mitgeschickt, sofern vorhanden.

const AI_WORKER_URL = "https://ai.studio-rb.net/";
const AI_SESSION_LIMIT = 5;
const AI_SESSION_KEY = "rbstudio-ai-count";

// Liefert das Bild der angezeigten Vorschau, sofern es noch zu den Eingaben
// passt, sonst null. Wird in initAiPreview() gesetzt und von collectOrder()
// in customizer.js gelesen.
let getConfirmedAiPreview = () => null;

// ---------- Zwischenspeicher für fertige Vorschauen ----------
// Pro Produkt und Motiv bleibt die letzte Vorschau im sessionStorage, also
// bis der Browser-Tab geschlossen wird. Aufbau:
// { [Produkt-ID]: { last: Motiv, previews: { [Motiv]: Vorschau } } }
// Vorschau = { image, values, uploadName, createdAt }, Motiv = Foto-Adresse.
const AI_STORE_KEY = "rbstudio-ai-previews";
const AI_IMAGE_MAX_SIDE = 1200;
let aiStoreCache = null;

function aiStore() {
  if (!aiStoreCache) {
    try {
      aiStoreCache = JSON.parse(sessionStorage.getItem(AI_STORE_KEY) || "{}") || {};
    } catch (e) {
      aiStoreCache = {};
    }
  }
  return aiStoreCache;
}

function aiSavedForProduct(productId) {
  return aiStore()[productId] || { last: null, previews: {} };
}

// Ist der Speicher voll, fallen die ältesten Vorschauen aus der gespeicherten
// Fassung heraus. Auf der offenen Seite bleiben sie trotzdem verfügbar.
function aiWriteStore() {
  const copy = JSON.parse(JSON.stringify(aiStore()));
  for (;;) {
    try {
      sessionStorage.setItem(AI_STORE_KEY, JSON.stringify(copy));
      return;
    } catch (e) {
      const all = Object.values(copy).flatMap((p) =>
        Object.entries(p.previews).map(([motif, entry]) => ({ p, motif, at: entry.createdAt })));
      if (!all.length) return;
      const oldest = all.reduce((a, b) => (b.at < a.at ? b : a));
      delete oldest.p.previews[oldest.motif];
    }
  }
}

function aiSavePreview(productId, motif, entry) {
  const saved = aiSavedForProduct(productId);
  saved.previews[motif] = entry;
  saved.last = motif;
  aiStore()[productId] = saved;
  aiWriteStore();
}

function aiRememberLastMotif(productId, motif) {
  const saved = aiSavedForProduct(productId);
  if (saved.last === motif) return;
  saved.last = motif;
  aiWriteStore();
}

// Das KI-Bild kommt als großes PNG. Als JPEG passt es in Zwischenspeicher,
// Warenkorb und später in die Bestätigungs-E-Mail.
function aiCompressImage(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, AI_IMAGE_MAX_SIDE / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function aiGenerationsUsed() {
  return parseInt(sessionStorage.getItem(AI_SESSION_KEY) || "0", 10);
}

function aiRegisterGeneration() {
  sessionStorage.setItem(AI_SESSION_KEY, String(aiGenerationsUsed() + 1));
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const match = /^data:(.+);base64,(.+)$/.exec(reader.result || "");
      resolve(match ? { mimeType: match[1], base64: match[2] } : null);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function urlToBase64(url) {
  return fetch(url)
    .then((res) => res.blob())
    .then(
      (blob) =>
        new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const match = /^data:(.+);base64,(.+)$/.exec(reader.result || "");
            resolve(match ? { mimeType: match[1], base64: match[2] } : null);
          };
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        })
    )
    .catch(() => null);
}

// Vorgaben für 3D-Druck-Produkte: Der Snapmaker U1 hat 4 Druckköpfe, also
// höchstens so viele Filamentfarben. Die Logoseite wird nach unten auf das
// Druckbett gedruckt und muss deshalb ganz flach sein (kein Relief).
const AI_MAX_COLORS_3D = 4;

function colorLimitInstruction(product) {
  if (product.category !== "3D") return "";
  return `Wichtig für den 3D-Druck: Das Produkt besteht aus höchstens ${AI_MAX_COLORS_3D} unterschiedlichen, einfarbigen Filamentfarben (Weiß, Grau und Schwarz zählen mit). Jede Fläche hat genau eine dieser Farben, ohne Farbverläufe, Schattierungen, Fotodruck oder feine Farbdetails. Hat die Vorlage des Kunden mehr Farben, fasse ähnliche Farben zusammen, bis höchstens ${AI_MAX_COLORS_3D} übrig sind. Der Hintergrund des Fotos zählt nicht dazu. Die Vorderseite mit Logo bzw. Motiv ist eine vollkommen flache, glatte Ebene, weil sie beim Druck nach unten auf das Druckbett kommt: kein Relief, keine erhabenen oder vertieften Bereiche, keine Wölbung, keine Fasen und kein 3D- oder Schatteneffekt im Logo. Alle Farbflächen liegen bündig nebeneinander in derselben Ebene. Das Teil darf eine gleichmäßige Materialstärke haben, wie ein flach ausgeschnittenes Schild.`;
}

function buildAiPrompt(product, values, hasReference, hasUpload) {
  const parts = [
    product.aiPrompt ||
      `Erzeuge ein fotorealistisches Produktfoto von "${product.name}" (${product.desc || "personalisiertes Unikat"}), wie es nach der Fertigung aussehen würde.`
  ];

  const texts = Object.values(values).filter((v) => v && typeof v === "string");

  if (hasReference && hasUpload) {
    parts.push("Das erste beigefügte Bild zeigt das echte, unbedruckte Produkt (Material, Form, Farbe) — nutze es als exakte Grundlage für das Ergebnis. Das zweite beigefügte Bild ist die Vorlage des Kunden: das kann entweder eine komplette Vorstellung des gewünschten Endprodukts sein oder nur ein einzelnes Motiv/Logo/Schriftzug, der auf das Produkt aus dem ersten Bild übertragen werden soll — erkenne selbst, welcher Fall vorliegt, und setze es entsprechend sinnvoll um.");
  } else if (hasReference) {
    parts.push("Das beigefügte Bild zeigt das echte Produkt — es kann bereits einen Beispieltext oder ein Beispielmotiv zeigen. Übernimm Material, Form, Farbe, Hintergrund, Layout, Schriftart, Schriftgröße und alle sonstigen Gestaltungselemente exakt unverändert. Ändere ausschließlich den unten angegebenen Personalisierungstext bzw. das Motiv — an derselben Position, in derselben Schriftart und Größe wie im Referenzbild. Sonst darf sich nichts am Bild ändern.");
  } else if (hasUpload) {
    parts.push("Das beigefügte Bild ist die Vorlage des Kunden: das kann entweder eine komplette Vorstellung des gewünschten Endprodukts sein oder nur ein einzelnes Motiv/Logo/Schriftzug, der auf dem Produkt angebracht werden soll — erkenne selbst, welcher Fall vorliegt, und setze es entsprechend sinnvoll um.");
  }

  if (texts.length) {
    parts.push("Der vom Kunden gewünschte Personalisierungstext lautet: " + texts.map((v) => `"${v}"`).join(", ") + ". Bringe genau diesen Text an — keinen anderen, keine zusätzlichen oder abweichenden Textzeilen.");
  }
  const colorRule = colorLimitInstruction(product);
  if (colorRule) parts.push(colorRule);
  return parts.join(" ");
}

// ---------- Prüfdialog vor der KI-Vorschau ----------
// Fragen kommen aus der CSV-Spalte "KI Prüffragen" (siehe products.js).

const DEFAULT_CHECK_QUESTIONS = [
  "Richtiges Produkt und Motiv gewählt?",
  "Text genau so eingegeben, wie er graviert werden soll, mit Groß- und Kleinschreibung?",
  "Falls ein eigenes Logo oder Foto drauf soll: Bild hochgeladen?"
];

// Nummer des gewählten Galerie-Fotos aus dem Dateinamen ("…/3.jpg" -> 3).
function motifNumberFromUrl(url) {
  const m = /\/(\d+)\.[a-z]+$/i.exec(url || "");
  return m ? parseInt(m[1], 10) : null;
}

function parseCheckQuestions(raw, motif) {
  const result = { questions: [], uploadRequired: false };
  if (!raw) {
    result.questions = DEFAULT_CHECK_QUESTIONS.slice();
    return result;
  }
  raw.split("|").map((s) => s.trim()).filter(Boolean).forEach((entry) => {
    let text = entry;
    const m = /^(\d+(?:\s*,\s*\d+)*)\s*:\s*(.+)$/.exec(entry);
    if (m) {
      const nums = m[1].split(",").map((n) => parseInt(n, 10));
      if (motif === null || !nums.includes(motif)) return;
      text = m[2].trim();
    }
    if (/^upload nötig$/i.test(text)) {
      result.uploadRequired = true;
    } else {
      result.questions.push(text);
    }
  });
  if (!result.questions.length) result.questions = DEFAULT_CHECK_QUESTIONS.slice();
  return result;
}

// Öffnet das Pop-up und liefert true, wenn die KI gestartet werden soll.
function openAiCheckDialog(product, info) {
  const dialog = document.getElementById("ai-check");
  if (!dialog || typeof dialog.showModal !== "function") return Promise.resolve(true);

  const img = document.getElementById("ai-check-img");
  const sub = document.getElementById("ai-check-sub");
  const textEl = document.getElementById("ai-check-text");
  const uploadEl = document.getElementById("ai-check-upload");
  const warn = document.getElementById("ai-check-warn");
  const list = document.getElementById("ai-check-questions");
  const note = document.getElementById("ai-check-note");
  const go = document.getElementById("ai-check-go");

  const { questions, uploadRequired } = parseCheckQuestions(product.checkQuestionsRaw, info.motif);
  const missingUpload = uploadRequired && !info.uploadName;

  img.hidden = !info.referenceUrl;
  if (info.referenceUrl) img.src = info.referenceUrl;
  sub.textContent = product.name + (info.motif && info.galleryCount > 1 ? ` · Motiv ${info.motif}` : "");
  textEl.textContent = info.texts.length ? info.texts.join(", ") : "Kein Text eingegeben";
  uploadEl.textContent = info.uploadName || "Kein Bild hochgeladen";
  warn.hidden = !missingUpload;
  warn.textContent = missingUpload
    ? "Für dieses Motiv fehlt noch dein Bild (z. B. Logo oder Wappen). Bitte lade es zuerst hoch, sonst kann die KI nur raten."
    : "";

  list.innerHTML = "";
  const boxes = questions.map((q, i) => {
    const label = document.createElement("label");
    label.className = "ai-check-item";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = `ai-check-q${i}`;
    const span = document.createElement("span");
    span.textContent = q;
    label.append(box, span);
    list.appendChild(label);
    return box;
  });

  const left = AI_SESSION_LIMIT - aiGenerationsUsed();
  note.textContent = `Noch ${left} von ${AI_SESSION_LIMIT} Vorschauen in dieser Sitzung.`;

  function update() {
    const allChecked = boxes.every((b) => b.checked);
    go.disabled = missingUpload || !allChecked;
    go.textContent = missingUpload ? "Erst Bild hochladen" : (allChecked ? "Ja, Vorschau erzeugen" : "Bitte alles abhaken");
  }
  boxes.forEach((b) => b.addEventListener("change", update));
  update();

  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true });
    dialog.returnValue = "";
    dialog.showModal();
    // Klick auf den abgedunkelten Hintergrund schließt wie "Zurück".
    dialog.onclick = (e) => { if (e.target === dialog) dialog.close("cancel"); };
  });
}

// ---------- Fortschrittsbalken während der Generierung ----------
// Die KI meldet keinen echten Fortschritt. Der Balken läuft deshalb über die
// geschätzte Dauer; die Schätzung lernt aus den letzten Läufen in diesem
// Browser (localStorage) und startet mit AI_DEFAULT_SECONDS.
const AI_DEFAULT_SECONDS = 25;
const AI_DURATION_KEY = "rbstudio-ai-durations";

function aiEstimatedSeconds() {
  try {
    const list = JSON.parse(localStorage.getItem(AI_DURATION_KEY) || "[]");
    if (list.length) return Math.min(90, Math.max(8, list.reduce((a, b) => a + b, 0) / list.length));
  } catch (e) { /* localStorage nicht verfügbar */ }
  return AI_DEFAULT_SECONDS;
}

function aiRememberDuration(seconds) {
  try {
    const list = JSON.parse(localStorage.getItem(AI_DURATION_KEY) || "[]");
    list.push(Math.round(seconds));
    localStorage.setItem(AI_DURATION_KEY, JSON.stringify(list.slice(-5)));
  } catch (e) { /* egal */ }
}

function startAiProgress(referenceUrl) {
  const box = document.getElementById("ai-progress");
  if (!box) return { done() {}, fail() {} };
  const img = document.getElementById("ai-progress-img");
  const bar = document.getElementById("ai-progress-bar");
  const fill = document.getElementById("ai-progress-fill");
  const time = document.getElementById("ai-progress-time");
  const panel = document.getElementById("preview-panel");

  const estimate = aiEstimatedSeconds();
  const started = performance.now();

  img.hidden = !referenceUrl;
  if (referenceUrl) img.src = referenceUrl;
  document.getElementById("ai-result-img").hidden = true;
  document.getElementById("preview-caption").hidden = true;
  box.hidden = false;
  panel.hidden = false;

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rect = panel.getBoundingClientRect();
  if (rect.top < 0 || rect.bottom > window.innerHeight) {
    panel.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  }

  function render(pct, label) {
    fill.style.width = pct + "%";
    bar.setAttribute("aria-valuenow", String(Math.round(pct)));
    if (label !== undefined) time.textContent = label;
  }

  let lastLabel = "";
  function tick() {
    const t = (performance.now() - started) / 1000;
    // bis zur geschätzten Dauer linear auf 90 %, danach langsam Richtung 98 %
    const pct = t < estimate ? (t / estimate) * 90 : 98 - 8 * Math.exp(-(t - estimate) / 10);
    const left = Math.ceil(estimate - t);
    const label = left > 1 ? `Noch etwa ${left} Sekunden` : "Gleich fertig …";
    render(pct, label !== lastLabel ? label : undefined);
    lastLabel = label;
  }
  render(0, `Dauert etwa ${Math.round(estimate)} Sekunden`);
  lastLabel = time.textContent;
  const timer = setInterval(tick, 250);

  return {
    done() {
      clearInterval(timer);
      aiRememberDuration((performance.now() - started) / 1000);
      render(100, "Fertig");
      box.hidden = true;
    },
    fail() {
      clearInterval(timer);
      box.hidden = true;
    }
  };
}

async function callAiWorker(payload) {
  const res = await fetch(AI_WORKER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(data.error || "Unbekannter Fehler bei der KI-Vorschau.");
  }
  return data;
}

function initAiPreview(product) {
  const section = document.getElementById("ai-preview");
  if (!section) return;

  const photoInput = document.getElementById("ai-photo-input");
  const generateBtn = document.getElementById("ai-generate-btn");
  const statusEl = document.getElementById("ai-status");
  const resultBox = document.getElementById("ai-result");
  const resultImg = document.getElementById("ai-result-img");
  const goodBtn = document.getElementById("ai-good-btn");
  const refineBtn = document.getElementById("ai-refine-btn");
  const refineBox = document.getElementById("ai-refine");
  const refineText = document.getElementById("ai-refine-text");
  const refineSubmit = document.getElementById("ai-refine-submit");

  let lastImage = null; // { base64, mimeType } — angezeigtes Bild, Basis für "Nochmals anpassen"
  let current = null; // gespeicherte Vorschau, die gerade angezeigt wird
  let busy = false;
  let staleNoteShown = false;
  let uploadChanged = false; // neues Bild gewählt, während diese Vorschau angezeigt wird

  // Referenzfoto für die KI: das in der Galerie ausgewählte Motiv (falls der
  // Kunde eines gewählt hat), sonst das Standard-Produktfoto. Wird bei jeder
  // Generierung neu ermittelt, damit ein Wechsel der Galerie-Auswahl greift.
  function getReferenceImageUrl() {
    if (typeof getSelectedGalleryImage === "function") {
      const selected = getSelectedGalleryImage();
      if (selected) return selected;
    }
    return product.image || null;
  }

  function setStatus(text, isError) {
    statusEl.hidden = !text;
    statusEl.textContent = text || "";
    statusEl.classList.toggle("error", !!isError);
  }

  function setBusy(value) {
    busy = value;
    generateBtn.disabled = busy;
    refineSubmit.disabled = busy;
  }

  // Solange die KI arbeitet, gibt es noch nichts zu speichern: Beim Verlassen
  // der Seite fragt der Browser deshalb nach.
  window.addEventListener("beforeunload", (evt) => {
    if (busy) evt.preventDefault();
  });

  function textInputs() {
    return product.fields.filter((f) => f.type === "text")
      .map((f) => document.getElementById(f.id)).filter(Boolean);
  }

  function currentTexts() {
    const texts = {};
    textInputs().forEach((el) => { texts[el.id] = el.value.trim(); });
    return texts;
  }

  function sameTexts(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  // Passt die Vorschau nicht mehr zu Text oder hochgeladenem Bild, darf sie
  // nicht mit in den Warenkorb.
  function isStale(entry) {
    const file = photoInput.files[0];
    return !sameTexts(entry.values, currentTexts()) || (uploadChanged && !!file && file.name !== entry.uploadName);
  }

  function updateStaleNote() {
    const stale = !busy && !!current && isStale(current);
    if (stale) {
      setStatus("Du hast Text oder Bild geändert. Diese Vorschau zeigt noch die alte Fassung und kommt so nicht in den Warenkorb. Erzeuge dafür bitte eine neue Vorschau.");
    } else if (staleNoteShown) {
      setStatus("");
    }
    staleNoteShown = stale;
  }

  // Zeigt die gespeicherte Vorschau zum gewählten Motiv oder blendet den
  // Vorschau-Rahmen aus, wenn es dafür noch keine gibt.
  function showSavedPreview() {
    if (busy) return;
    const motif = getReferenceImageUrl() || "";
    const saved = aiSavedForProduct(product.id);
    current = saved.previews[motif] || null;
    uploadChanged = false;
    const match = current ? /^data:(.+);base64,(.+)$/.exec(current.image) : null;
    lastImage = match ? { mimeType: match[1], base64: match[2] } : null;

    document.getElementById("preview-panel").hidden = !current;
    document.getElementById("preview-caption").hidden = !current;
    resultImg.hidden = !current;
    resultBox.hidden = !current;
    refineBox.hidden = true;
    setStatus("");
    staleNoteShown = false;
    if (!current) return;

    resultImg.src = current.image;
    aiRememberLastMotif(product.id, motif);
    // Text der Vorschau zurückholen, ohne etwas neu Getipptes zu überschreiben.
    const typed = currentTexts();
    const replaceable = Object.values(typed).every((v) => !v) ||
      Object.values(saved.previews).some((p) => sameTexts(p.values, typed));
    if (replaceable) textInputs().forEach((el) => { el.value = current.values[el.id] || ""; });
    updateStaleNote();
  }

  getConfirmedAiPreview = () => (!busy && current && !isStale(current) ? current.image : null);

  textInputs().forEach((el) => el.addEventListener("input", updateStaleNote));
  photoInput.addEventListener("change", () => {
    uploadChanged = true;
    updateStaleNote();
  });

  // Beim ersten Mal (Galerie fertig geladen) das Motiv der zuletzt gezeigten
  // Vorschau wieder auswählen, danach dem Motivwechsel folgen.
  let restored = false;
  function onMotifChange() {
    if (!restored) {
      restored = true;
      const { last, previews } = aiSavedForProduct(product.id);
      const thumb = last && previews[last] && Array.from(document.querySelectorAll("#gallery-thumbs .gallery-thumb"))
        .find((t) => t.querySelector("img").getAttribute("src") === last);
      if (thumb) {
        thumb.click(); // löst das Ereignis erneut aus
        return;
      }
    }
    showSavedPreview();
  }
  document.addEventListener("motifchange", onMotifChange);
  if (!product.folder) onMotifChange();

  async function generate(prompt, images, referenceUrl) {
    if (aiGenerationsUsed() >= AI_SESSION_LIMIT) {
      setStatus(`Du hast das Limit von ${AI_SESSION_LIMIT} KI-Vorschauen für diese Sitzung erreicht. Lade die Seite neu oder bestelle direkt mit deinen Angaben.`, true);
      return;
    }

    const refining = !!lastImage && images[0] === lastImage;
    if (refining && isStale(current)) {
      updateStaleNote();
      return;
    }
    const motif = getReferenceImageUrl() || "";
    const values = currentTexts();
    const file = photoInput.files[0];
    const uploadName = refining ? current.uploadName : (file ? file.name : "");

    setBusy(true);
    setStatus("");
    resultBox.hidden = true;
    refineBox.hidden = true;
    const progress = startAiProgress(referenceUrl);

    try {
      const data = await callAiWorker({ prompt, images: images.filter(Boolean) });
      const image = await aiCompressImage(`data:${data.mimeType || "image/png"};base64,${data.imageBase64}`);
      progress.done();
      aiRegisterGeneration();
      aiSavePreview(product.id, motif, { image, values, uploadName, createdAt: Date.now() });
      setBusy(false);
      showSavedPreview();
      if ((getReferenceImageUrl() || "") !== motif) {
        setStatus("Deine Vorschau ist fertig. Wähle oben wieder das Motiv, für das du sie gestartet hast, dann siehst du sie.");
      }
    } catch (err) {
      console.error(err);
      progress.fail();
      setBusy(false);
      showSavedPreview();
      staleNoteShown = false;
      setStatus("Die KI-Vorschau konnte gerade nicht erzeugt werden. Bitte versuch es später erneut oder bestelle direkt mit deinen Angaben.", true);
    } finally {
      setBusy(false);
    }
  }

  generateBtn.addEventListener("click", async () => {
    const file = photoInput.files[0];
    const referenceUrl = getReferenceImageUrl();

    const values = {};
    product.fields.forEach((field) => {
      if (field.type === "text") {
        const el = document.getElementById(field.id);
        if (el) values[field.id] = el.value.trim();
      }
    });

    // Erst kurz prüfen lassen, dann die KI starten (spart Fehlversuche).
    if (aiGenerationsUsed() < AI_SESSION_LIMIT) {
      const thumbs = document.querySelectorAll("#gallery-thumbs .gallery-thumb");
      const confirmed = await openAiCheckDialog(product, {
        referenceUrl,
        motif: motifNumberFromUrl(referenceUrl),
        galleryCount: thumbs.length,
        texts: Object.values(values).filter(Boolean),
        uploadName: file ? file.name : ""
      });
      if (!confirmed) return;
    }

    const [referenceImage, uploaded] = await Promise.all([
      referenceUrl ? urlToBase64(referenceUrl) : Promise.resolve(null),
      file ? fileToBase64(file) : Promise.resolve(null)
    ]);

    const prompt = buildAiPrompt(product, values, !!referenceImage, !!uploaded);
    generate(prompt, [referenceImage, uploaded], referenceUrl);
  });

  goodBtn.addEventListener("click", () => {
    refineBox.hidden = true;
    if (current && isStale(current)) {
      updateStaleNote();
      return;
    }
    setStatus("Vorschau übernommen. Sie kommt mit in den Warenkorb.");
  });

  refineBtn.addEventListener("click", () => {
    refineBox.hidden = false;
    refineText.value = "";
    refineText.focus();
  });

  refineSubmit.addEventListener("click", () => {
    const instruction = refineText.value.trim();
    if (!instruction) {
      refineText.focus();
      return;
    }
    generate(`Bearbeite das vorherige Bild wie folgt: ${instruction} ${colorLimitInstruction(product)}`.trim(), [lastImage], lastImage ? `data:${lastImage.mimeType};base64,${lastImage.base64}` : null);
  });
}
