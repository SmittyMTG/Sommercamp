// ===========================================================
// Sommercamp 2026 — Kosten & Schulden
// ===========================================================

// Zentrale 401-Behandlung für ALLE fetch()-Aufrufe in dieser Datei: sobald die
// Session ungültig ist (abgelaufenes Cookie, Logout auf einem anderen Gerät),
// sofort zum Login weiterleiten — statt dass Listen im Hintergrund still
// fehlschlagen und man erst durch manuelles Neuladen merkt, dass man raus ist.
const nativeFetch = window.fetch.bind(window);
let openRequests = 0;
window.fetch = async (...args) => {
  openRequests++;
  try {
    const res = await nativeFetch(...args);
    if (res.status === 401 && !window.location.pathname.startsWith("/login")) {
      window.location.href = "/login";
    }
    return res;
  } finally {
    openRequests--;
  }
};

// Beim Laden liegt der Hintergrund als Vorhang über allem, bis nichts mehr nachlädt.
// So springt nichts um, sondern alles ist auf einmal da. Bei schlechtem Netz geht
// er nach 2,5 Sekunden trotzdem auf.
(async () => {
  const curtain = document.getElementById("curtain");
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const latest = performance.now() + 2500;
  // Ein Abruf löst oft den nächsten aus, deshalb kurz Ruhe abwarten
  for (let quiet = 0; quiet < 5 && performance.now() < latest; quiet = openRequests ? 0 : quiet + 1) await pause(40);
  const pictures = [...document.images].filter((img) => img.offsetParent && img.getBoundingClientRect().top < innerHeight);
  await Promise.race([Promise.allSettled([document.fonts?.ready, ...pictures.map((img) => img.decode())]), pause(Math.max(0, latest - performance.now()))]);
  curtain.style.cssText = "animation:none;pointer-events:none";
  await curtain.animate({ opacity: [1, 0] }, { duration: 450, easing: "ease-out", fill: "forwards" }).finished;
  curtain.remove();
})();

// Ganz oben deklariert (nicht erst im Kosten-Abschnitt), damit fetchUsersAndMe()
// von JEDER Stelle im Skript aus sicher aufgerufen werden kann, auch von Code,
// der weiter oben in der Datei steht — sonst greift die "temporal dead zone"
// von let/const und ein zu früher Aufruf wirft einen ReferenceError.
let cachedUsers = null;
let cachedMe = null;

// Wird von fetchUsersAndMe() bei jedem erfolgreichen Abruf aktualisiert —
// einziger Ort, an dem Farbe/Profilbild pro User zwischengespeichert werden,
// damit nameTag() sie überall synchron (ohne eigenen Fetch) nutzen kann.
let USER_COLORS = {};
let USER_AVATARS = {};
function updateUserLookupMaps(users) {
  (users || []).forEach((u) => {
    if (u.color) USER_COLORS[u.username] = u.color;
    if (u.avatar_path) USER_AVATARS[u.username] = u.avatar_path;
    else delete USER_AVATARS[u.username];
  });
}

// Fehlt eine Bilddatei auf dem Server, den üblichen Platzhalter zeigen statt des
// kaputten Bildsymbols. "error" steigt nicht auf, daher in der Capture-Phase.
document.addEventListener("error", (e) => {
  const img = e.target;
  if (img instanceof SVGImageElement) { img.remove(); return; }
  if (!(img instanceof HTMLImageElement)) return;
  if (img.id === "profileAvatarImg" || img.closest(".profile-photo")) {
    img.classList.add("hidden");
    img.nextElementSibling.classList.remove("hidden");
  } else if (img.matches(".name-avatar")) {
    // In Namenskarten steht der Name schon daneben, da braucht es keinen Ersatz
    const tag = img.closest(".name-with-avatar");
    if (tag) { tag.classList.remove("has-photo"); img.remove(); return; }
    const fallback = document.createElement("span");
    fallback.className = "poll-face";
    fallback.style.cssText = img.style.cssText;
    fallback.style.setProperty("--tag-color", img.dataset.color || "#fff");
    fallback.textContent = img.dataset.initial || "?";
    img.replaceWith(fallback);
  }
}, true);

/* ---------- Screen switching ---------- */
/* Jede Ansicht ist ein Eintrag im Verlauf des Browsers, damit Zurück (Knopf, Wischen, Pfeil)
   zur vorigen Ansicht führt. i zählt mit, wie viele davon hinter uns liegen. */
let historyIndex = history.state?.i || 0;

function rememberScreen(name) {
  const now = history.state;
  if (now?.screen === name) return;
  if (!now?.screen) { history.replaceState({ screen: name, i: historyIndex }, ""); return; }
  history.replaceState({ ...now, scroll: document.querySelector(".app-shell").scrollTop }, "");
  historyIndex += 1;
  history.pushState({ screen: name, i: historyIndex }, "");
}

window.addEventListener("popstate", ({ state }) => {
  if (!state?.screen || state.i === historyIndex) return;
  const dialog = [...document.querySelectorAll("dialog[open]")].at(-1);
  if (dialog) {
    // Erst das Fenster schließen wie mit Escape, die Ansicht dahinter bleibt
    history.go(historyIndex - state.i);
    if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
    return;
  }
  historyIndex = state.i;
  goToScreen(state.screen, { preserveScroll: true });
  document.querySelector(".app-shell").scrollTop = state.scroll || 0;
});

function goBack(fallback) {
  if (historyIndex > 0) history.back();
  else goToScreen(fallback);
}

function goToScreen(name, opts = {}) {
  rememberScreen(name);
  document.querySelectorAll(".screen").forEach((el) => {
    el.classList.toggle("active", el.id === `screen-${name}`);
  });
  // Schwebende "+"-Buttons liegen außerhalb von .app-shell (siehe
  // index.html) und werden deshalb hier statt über CSS-Verschachtelung
  // pro Screen ein-/ausgeblendet.
  document.querySelectorAll("[data-fab-for]").forEach((btn) => {
    btn.classList.toggle("hidden", btn.dataset.fabFor !== name);
  });
  // Nicht mehr window.scrollTo: body scrollt bewusst nicht mehr (siehe CSS),
  // .app-shell ist jetzt der eigentliche Scroll-Container. preserveScroll
  // wird nur beim Wiederherstellen der letzten Position beim Login gesetzt
  // (siehe restoreUiState) — ein normaler Tab-Wechsel scrollt wie gewohnt
  // nach oben.
  if (!opts.preserveScroll) {
    const shell = document.querySelector(".app-shell");
    if (shell) shell.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  }
  const isSubpage = ["profile", "display", "notify", "assistant"].includes(name);
  document.querySelectorAll("#mainNav .filter").forEach((b) => {
    b.classList.toggle("active", b.dataset.screen === name);
  });
  // "Mehr" und seine Unterseiten haben unten keinen Reiter, dort ruht die Linse nirgends
  document.getElementById("mainNav").classList.toggle("no-tab", isSubpage || name === "more");
  document.getElementById("moreButton").classList.toggle("active", name === "more");
  // Nur für diese Sitzung gemerkt: ein Reload (z. B. nach einem Update) bleibt,
  // wo man war — frisch geöffnet startet die App dagegen immer auf Home.
  sessionStorage.setItem("screen", name);
  announceScreen();
  document.querySelector(".topbar").classList.toggle("hidden", isSubpage);
  if (name === "home") loadHomeNews();
  if (name === "profile") renderProfile();
}

// glass.js blendet daraufhin die sichtbaren Karten gestaffelt ein.
function announceScreen() {
  document.dispatchEvent(new Event("screenchange"));
}

/* ---------- Zustand pro User merken: Scrollposition,
   aktive Filter/Sortierung bei den Kosten, … — liegt serverseitig
   (GET/PATCH /api/me/ui-state), damit es auch geräteübergreifend erhalten
   bleibt, "bis man es aktiv rausmacht". localStorage dient nur als
   Sofort-Cache: schreibt ohne Netzwerk-Latenz, synct debounced zum Server. */
function uiStateKey(username) {
  return `sommercamp_ui_state_${username}`;
}
let uiStateCache = {};
let pendingUiStatePatch = {};
let uiStateSaveTimeout = null;

function saveUiState(patch) {
  if (!cachedMe) return;
  Object.assign(uiStateCache, patch);
  Object.assign(pendingUiStatePatch, patch);
  try {
    localStorage.setItem(uiStateKey(cachedMe.username), JSON.stringify(uiStateCache));
  } catch (err) {
    // Privater Modus / Speicher voll — Server-Sync unten läuft trotzdem weiter.
  }
  clearTimeout(uiStateSaveTimeout);
  uiStateSaveTimeout = setTimeout(() => {
    const toSend = pendingUiStatePatch;
    pendingUiStatePatch = {};
    if (Object.keys(toSend).length === 0) return;
    fetch("/api/me/ui-state", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(toSend),
    }).catch(() => {
      // Netzwerkhänger — Zustand bleibt zumindest lokal erhalten (siehe oben).
    });
  }, 500);
}

// Server ist die führende Quelle (geräteübergreifend), localStorage nur der
// Fallback, falls der Request mal fehlschlägt (z. B. offline).
async function loadUiState(username) {
  try {
    const res = await fetch("/api/me/ui-state");
    if (res.ok) {
      const state = await res.json();
      if (state && Object.keys(state).length > 0) {
        uiStateCache = state;
        return state;
      }
    }
  } catch (err) {
    // fällt unten auf localStorage zurück
  }
  try {
    const local = JSON.parse(localStorage.getItem(uiStateKey(username)) || "null");
    if (local) uiStateCache = local;
    return local;
  } catch (err) {
    return null;
  }
}

// Mehrere unabhängige Init-Blöcke (Kosten, Screen-Restore) brauchen
// alle den geladenen Zustand — ein geteiltes Promise sorgt dafür, dass
// /api/me/ui-state trotzdem nur EINMAL abgerufen wird, egal wer zuerst dran ist.
let uiStateReadyPromise = null;
function ensureUiStateLoaded(username) {
  if (!uiStateReadyPromise) uiStateReadyPromise = loadUiState(username);
  return uiStateReadyPromise;
}

/* ---------- Helpers ---------- */
// Ersetzt den Mülleimer-Emoji auf Löschen-Buttons: Emoji ignorieren CSS
// color (fixe bunte Glyphe, kein Hover-Feedback), dieses Icon nutzt
// currentColor und folgt damit .delete-btn's grau→rot-Übergang beim Hover.
const TRASH_ICON_SVG = `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4h11"/><path d="M5.5 4V2.6c0-.4.3-.7.7-.7h3.6c.4 0 .7.3.7.7V4"/><path d="M3.4 4l.6 8.8c0 .6.5 1.1 1.1 1.1h5.8c.6 0 1.1-.5 1.1-1.1L12.6 4"/><path d="M6.4 7v4"/><path d="M9.6 7v4"/></svg>`;

// Anfrage an den Server, bei Fehlern mit dessen Text als Error
async function api(path, method = "GET", body) {
  const res = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Das hat nicht geklappt.");
  return data;
}

const UI_ICONS = {
  down: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>`,
  close: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/></svg>`,
  check: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.500 12.500l4.300 4.300L18.500 7.500"/></svg>`,
  edit: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19l.9-3.800L15.800 5.300a1.900 1.900 0 0 1 2.700 0l.2.2a1.900 1.900 0 0 1 0 2.700L8.800 18.100z"/></svg>`,
};

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function isAdminRole(role) {
  return typeof role === "string" && role.trim().toLowerCase() === "admin";
}

// Blasse Variante einer Hex-Nutzerfarbe (für unausgewählte Chips, siehe
// beneficiaryOptions unten) — rgba() statt CSS color-mix(), damit es auch in
// älteren Browsern funktioniert.
function hexToRgba(hex, alpha) {
  const clean = (hex || "").replace("#", "");
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// Kleines Profilbild (oder "?"-Platzhalter) vor dem Namen — Admin-verwaltbare
// Farbe (USER_COLORS, aus /api/users) sorgt zusätzlich für Wiedererkennung auf
// einen Blick, unabhängig vom Kontext (Ausgaben, Zahlungen,
// Geldfluss-Diagramm). Namen ohne Farbeintrag bleiben schlicht (kein Tag).
// Ohne Profilbild steht der Anfangsbuchstabe im Kreis
function initial(username) {
  return escapeHtml((username || "?").trim().charAt(0).toUpperCase());
}

function avatarCircleHtml(username, size) {
  size = size || 18;
  const avatarPath = USER_AVATARS[username];
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.55)}px`;
  return avatarPath
    ? `<img class="name-avatar" src="${avatarPath}" alt="" data-initial="${initial(username)}" data-color="${USER_COLORS[username] || ""}" style="${style}">`
    : `<span class="poll-face" style="${style};--tag-color:${USER_COLORS[username] || "#fff"}">${initial(username)}</span>`;
}

function nameTag(username) {
  const safe = escapeHtml(username);
  const color = USER_COLORS[username];
  // Nur ein echtes Foto davor, der Anfangsbuchstabe steht ja schon im Namen
  const avatar = USER_AVATARS[username] ? avatarCircleHtml(username, 18) : "";
  // Avatar + Name als EIN geschlossenes Element: die Farbe umschließt beides
  // (siehe .name-pill in style.css), statt nur als separate Pille neben dem
  // Avatar zu schweben.
  if (!color) return `<span class="name-with-avatar">${avatar}${safe}</span>`;
  return `<span class="name-with-avatar name-pill${avatar ? " has-photo" : ""}" style="--tag-color:${color}">${avatar}<span>${safe}</span></span>`;
}

/* ---------- Generic modal ---------- */
const modal = document.getElementById("modal");
const modalForm = document.getElementById("modalForm");
const modalTitle = document.getElementById("modalTitle");
const modalEyebrow = document.getElementById("modalEyebrow");
const modalBody = document.getElementById("modalBody");
const modalSubmit = document.getElementById("modalSubmit");

let modalSubmitHandler = null;

// Ersatz für das native, unstylbare confirm() — gleicher Look wie der Rest
// der App (roter Akzent, siehe .delete-dialog), auch während bereits das
// Haupt-Modal offen ist (verschachtelte <dialog>-Elemente stapeln sich
// zuverlässig, jede mit eigenem Backdrop).
const confirmDialogEl = document.getElementById("confirmDialog");
const confirmDialogMessageEl = document.getElementById("confirmDialogMessage");
const confirmDialogOkBtn = document.getElementById("confirmDialogOk");
const confirmDialogCancelBtn = document.getElementById("confirmDialogCancel");
let confirmDialogResolve = null;

function showConfirm(message, okLabel, title) {
  return new Promise((resolve) => {
    confirmDialogResolve = resolve;
    confirmDialogMessageEl.textContent = message;
    document.getElementById("confirmDialogTitle").textContent = title || "Eingaben verwerfen?";
    confirmDialogOkBtn.textContent = okLabel || "Verwerfen";
    confirmDialogEl.showModal();
  });
}
function resolveConfirm(result) {
  if (confirmDialogEl.open) confirmDialogEl.close();
  if (confirmDialogResolve) {
    confirmDialogResolve(result);
    confirmDialogResolve = null;
  }
}
if (confirmDialogOkBtn) confirmDialogOkBtn.addEventListener("click", () => resolveConfirm(true));
if (confirmDialogCancelBtn) confirmDialogCancelBtn.addEventListener("click", () => resolveConfirm(false));
if (confirmDialogEl) {
  confirmDialogEl.addEventListener("cancel", (e) => {
    e.preventDefault();
    resolveConfirm(false);
  });
}

// Schnappschuss aller Feldwerte im Modal, um beim Schließen zu erkennen, ob
// sich seit dem Öffnen etwas geändert hat (siehe hasUnsavedModalChanges).
function snapshotModalFormState() {
  return Array.from(modalBody.querySelectorAll("input, textarea, select"))
    .filter((el) => {
      // [data-live-save] Felder (z. B. Profilbild, Nutzer anlegen) speichern sofort
      // eigenständig beim Ändern — sollen daher nicht als "ungespeicherte
      // Eingabe" des Hauptformulars zählen und keinen unnötigen Verwerfen-
      // Dialog auslösen. Deaktivierte Felder (reine Ansehen-Ansicht, siehe
      // z. B. openEditExpenseModal) kann die Person ohnehin nicht ändern —
      // raus aus dem Vergleich, sonst könnte irgendein unabhängiger DOM-
      // Nebeneffekt fälschlich "geändert" auslösen, obwohl gar nichts
      // editierbar war.
      if (el.closest("[data-live-save]")) return false;
      if (el.disabled) return false;
      return true;
    })
    .map((el) => {
      if (el.type === "checkbox" || el.type === "radio") return el.checked ? "1" : "0";
      // Numerisch statt als Rohstring vergleichen — verhindert einen
      // Falsch-Positiv-Verwerfen-Dialog nur wegen Formatierungs-Drift
      // (z. B. Browser-Autofill normalisiert "80" zu "80.00").
      if (el.type === "number") {
        const n = parseFloat(el.value);
        return Number.isNaN(n) ? "" : n;
      }
      return el.value;
    })
    .join("|");
}

let initialModalSnapshot = null;
let modalOpenToken = 0;

function openModal({ eyebrow, title, bodyHtml, onSubmit, submitLabel, danger, info }) {
  modalEyebrow.textContent = eyebrow || "";
  modalTitle.textContent = title || "";
  modalBody.innerHTML = bodyHtml || "";
  modalSubmitHandler = onSubmit;
  showModalError("");
  modalSubmit.textContent = submitLabel || "Speichern";

  modal.classList.toggle("delete-dialog", !!danger);
  modalSubmit.classList.toggle("danger", !!danger);
  // Reine Anzeige: ein Knopf genügt
  document.getElementById("modalCancel").classList.toggle("hidden", !!info);
  // Standardmäßig sichtbar — openEditExpenseModal blendet ihn für die reine
  // Ansehen-Ansicht (fremde Ausgabe) danach gezielt wieder aus.
  modalSubmit.classList.remove("hidden");

  modal.showModal();
  // Nur mit Maus/Tastatur gleich ins erste Feld. Am Handy klappt sonst mitten im
  // Hereinfahren die Bildschirmtastatur auf, und iOS schiebt die Seite zu einem Feld,
  // das noch unterhalb des Bildschirms liegt — das Fenster landet versetzt.
  if (matchMedia("(hover:hover) and (pointer:fine)").matches) {
    modalBody.querySelector("input, textarea, select")?.focus({ preventScroll: true });
  }

  // Erst NACH eventuellem Nach-Wiring (z. B. wireExpenseForm(), das nach
  // openModal() noch synchron weitere Felder befüllt) den Ausgangszustand
  // festhalten — per Timeout, damit der ganze aufrufende Code vorher durchläuft.
  initialModalSnapshot = null;
  modalOpenToken += 1;
  const token = modalOpenToken;
  setTimeout(() => {
    if (token === modalOpenToken) initialModalSnapshot = snapshotModalFormState();
  }, 0);
}

// Bildschirmtastatur: Sie verdeckt den unteren Teil, ohne dass die Seite kleiner
// wird. Offene Fenster setzen sich deshalb in den Bereich, der noch zu sehen ist.
if (window.visualViewport) {
  const view = window.visualViewport;
  const root = document.documentElement;
  const fitDialogs = () => {
    const open = view.scale < 1.05 && root.clientHeight - view.height > 120;
    root.classList.toggle("keyboard", open);
    if (!open) return;
    root.style.setProperty("--view-top", `${Math.max(0, view.offsetTop)}px`);
    root.style.setProperty("--view-bottom", `${Math.max(0, root.clientHeight - view.offsetTop - view.height)}px`);
    root.style.setProperty("--view-height", `${view.height}px`);
    const field = document.activeElement;
    const card = field?.closest?.("dialog[open] .modal-card");
    if (!card) return;
    const f = field.getBoundingClientRect(), c = card.getBoundingClientRect();
    if (f.bottom > c.bottom - 16) card.scrollTop += f.bottom - c.bottom + 60;
    else if (f.top < c.top + 16) card.scrollTop -= c.top - f.top + 60;
  };
  view.addEventListener("resize", fitDialogs);
  view.addEventListener("scroll", fitDialogs);
}

function hasUnsavedModalChanges() {
  return initialModalSnapshot !== null && snapshotModalFormState() !== initialModalSnapshot;
}

function closeModal() {
  modal.close();
  modal.classList.remove("delete-dialog");
  modalForm.reset();
  modalSubmitHandler = null;
  initialModalSnapshot = null;
  modalSubmit.classList.remove("danger");
}

// Fragt bei ungespeicherten Eingaben nach, bevor wirklich geschlossen wird —
// verhindert versehentlichen Datenverlust durch Wegklicken/Zurück/ESC.
async function requestCloseModal() {
  if (hasUnsavedModalChanges() && !(await showConfirm("Was du eingegeben hast, geht sonst verloren."))) {
    return;
  }
  closeModal();
}

document.getElementById("modalClose").addEventListener("click", requestCloseModal);
document.getElementById("modalCancel").addEventListener("click", requestCloseModal);
modal.addEventListener("click", (e) => {
  if (e.target === modal) requestCloseModal();
});
// "cancel" feuert, wenn der Dialog nativ per ESC geschlossen werden soll —
// preventDefault() stoppt das native Schließen, damit auch dieser Weg über
// requestCloseModal läuft statt die Bestätigung zu umgehen.
modal.addEventListener("cancel", async (e) => {
  if (hasUnsavedModalChanges()) {
    e.preventDefault();
    if (await showConfirm("Was du eingegeben hast, geht sonst verloren.")) {
      closeModal();
    }
  }
});

// Wirft der Handler einen Fehler, steht er unten im Fenster und nichts geht verloren.
// Ein zweiter Tipp, während noch gespeichert wird, legt nichts doppelt an.
modalForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!modalSubmitHandler || modalSubmit.disabled) return;
  modalSubmit.disabled = true;
  showModalError("");
  try {
    await modalSubmitHandler();
  } catch (err) {
    showModalError(errorText(err));
  } finally {
    modalSubmit.disabled = false;
  }
});

const errorText = (err) => (err instanceof TypeError ? "Keine Verbindung. Bitte noch einmal versuchen." : err.message);

// Auch andere Knöpfe im Fenster, etwa „Löschen“: Sonst passiert ohne Netz scheinbar einfach nichts
window.addEventListener("unhandledrejection", (e) => {
  if (!modal.open || !(e.reason instanceof Error)) return;
  e.preventDefault();
  showModalError(errorText(e.reason));
});

function showModalError(text) {
  const el = document.getElementById("modalError");
  el.textContent = text;
  el.classList.toggle("hidden", !text);
  if (text) el.scrollIntoView({ block: "nearest" });
}

// Scrollposition debounced mitschreiben (nicht bei jedem Pixel), damit beim
// nächsten Login/Reload exakt wieder dort weitergemacht werden kann.
const appShellEl = document.querySelector(".app-shell");
let scrollSaveTimeout = null;
if (appShellEl) {
  appShellEl.addEventListener("scroll", () => {
    clearTimeout(scrollSaveTimeout);
    scrollSaveTimeout = setTimeout(() => saveUiState({ scroll: appShellEl.scrollTop }), 400);
  });
}

/* ---------- Profil (IBAN, Passwort ändern, Profilbild) ---------- */

function applyAvatarToButton(avatarPath, color) {
  const img = document.getElementById("profileAvatarImg");
  const fallback = document.getElementById("profileAvatarFallback");
  if (!img || !fallback) return;
  if (avatarPath) {
    img.src = avatarPath;
    img.classList.remove("hidden");
    fallback.classList.add("hidden");
  } else {
    img.classList.add("hidden");
    fallback.classList.remove("hidden");
  }
  // Global (statt nur am Profil-Button) gesetzt, damit auch andere Elemente
  // (z. B. die schwebenden "+"-Buttons) in der eigenen Nutzerfarbe erscheinen.
  if (color) document.documentElement.style.setProperty("--me-color", color);
}

// Quadratisch zuschneiden und verkleinern, bevor es zum Server geht: Handyfotos
// liegen sonst schnell über dessen 3-MB-Grenze. Kann der Browser das Bild nicht
// lesen, geht das Original raus und der Server entscheidet.
async function shrinkAvatar(file) {
  try {
    const img = await createImageBitmap(file);
    const side = Math.min(img.width, img.height);
    const size = Math.min(side, 640);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    canvas.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    return blob || file;
  } catch (err) {
    return file;
  }
}

const profileEl = (id) => document.getElementById(id);
const profilePhotoEl = profileEl("profilePhoto");
const passwordFormEl = profileEl("passwordFields");
const ibanFormEl = profileEl("ibanFields");

function showProfileNote(text, ok) {
  const el = profileEl("profileNote");
  el.textContent = text;
  el.classList.toggle("hidden", !text);
  el.classList.toggle("success", !!ok);
  el.classList.toggle("danger", !ok);
}

function setFold(name, open) {
  const fold = profileEl(`${name}Fold`);
  const form = profileEl(`${name}Fields`);
  fold.classList.toggle("open", open);
  fold.querySelector(".fold-toggle").setAttribute("aria-expanded", String(open));
  form.inert = !open;
  form.reset();
  profileEl(`${name}Error`).classList.add("hidden");
}

const formatIban = (iban) => iban.replace(/\s/g, "").replace(/(.{4})(?=.)/g, "$1 ");

function showOwnIban(me) {
  // defaultValue statt value: So stellt reset() beim Zuklappen den gespeicherten Stand her.
  ibanFormEl.elements.iban.defaultValue = me.iban ? formatIban(me.iban) : "";
  ibanFormEl.elements.holder.defaultValue = me.iban_name || "";
  profileEl("ibanState").textContent = me.iban ? `… ${me.iban.slice(-4)}` : "";
}

function showProfilePhoto(path, username) {
  const img = profilePhotoEl.querySelector("img");
  const letter = profilePhotoEl.querySelector("span");
  if (path) img.src = path;
  img.classList.toggle("hidden", !path);
  letter.classList.toggle("hidden", !!path);
  letter.textContent = username.slice(0, 1).toUpperCase();
}

async function renderProfile() {
  showProfileNote("");
  setFold("password", false);
  setFold("iban", false);
  const { me } = await fetchUsersAndMe();
  if (!me) return;
  showOwnIban(me);
  profileEl("profileName").textContent = me.username;
  profileEl("profileUsername").textContent = me.username;
  if (me.color) profileEl("profileColor").value = me.color;
  showProfilePhoto(me.avatar_path, me.username);
}

async function uploadProfilePhoto(file) {
  showProfileNote("");
  profilePhotoEl.classList.add("busy");
  try {
    const formData = new FormData();
    formData.append("file", await shrinkAvatar(file), "profilbild");
    const res = await fetch("/api/me/avatar", { method: "POST", body: formData });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Foto konnte nicht gespeichert werden.");
    applyAvatarToButton(data.avatar_path);
    const { me } = await fetchUsersAndMe(true);
    showProfilePhoto(data.avatar_path, me.username);
    askForPhoto(data.avatar_path);
    showProfileNote("Foto gespeichert.", true);
  } catch (err) {
    showProfileNote(err instanceof TypeError ? "Keine Verbindung. Foto wurde nicht gespeichert." : err.message);
  } finally {
    profilePhotoEl.classList.remove("busy");
  }
}

[profilePhotoEl, profileEl("profilePhotoButton")].forEach((b) => {
  b.addEventListener("click", () => profileEl("profileAvatarFileInput").click());
});
profileEl("profileAvatarFileInput").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (file) uploadProfilePhoto(file).finally(() => { e.target.value = ""; });
});

profileEl("profileColor").addEventListener("change", async (e) => {
  const { me } = await fetchUsersAndMe();
  if (!me) return;
  const res = await fetch(`/api/users/${me.id}/color`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ color: e.target.value }),
  }).catch(() => null);
  if (!res?.ok) {
    e.target.value = me.color || "#ffd400";
    showProfileNote("Farbe konnte nicht gespeichert werden.");
    return;
  }
  document.documentElement.style.setProperty("--me-color", e.target.value);
  await fetchUsersAndMe(true);
  refreshAllCostsData();
});

["iban", "password"].forEach((name) => {
  profileEl(`${name}Fold`).querySelector(".fold-toggle").addEventListener("click", () => {
    showProfileNote("");
    setFold(name, profileEl(`${name}Fields`).inert);
  });
});
ibanFormEl.addEventListener("submit", async (e) => {
  e.preventDefault();
  const { iban, holder } = Object.fromEntries(new FormData(ibanFormEl));
  try {
    const saved = await api("/api/me/iban", "PATCH", { iban, name: holder });
    showOwnIban(saved);
    // Sonst stünde beim nächsten Öffnen des Profils wieder der alte Stand da
    if (cachedMe) Object.assign(cachedMe, saved);
    setFold("iban", false);
    showProfileNote(saved.iban ? "IBAN gespeichert." : "IBAN entfernt.", true);
    appShellEl.scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) {
    profileEl("ibanError").textContent = err instanceof TypeError ? "Keine Verbindung. IBAN wurde nicht gespeichert." : err.message;
    profileEl("ibanError").classList.remove("hidden");
  }
});
passwordFormEl.addEventListener("submit", async (e) => {
  e.preventDefault();
  const { current, next, repeat } = Object.fromEntries(new FormData(passwordFormEl));
  const fail = (text) => {
    profileEl("passwordError").textContent = text;
    profileEl("passwordError").classList.remove("hidden");
  };
  if (next !== repeat) return fail("Die neuen Passwörter stimmen nicht überein.");
  const res = await fetch("/api/me/password", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ current_password: current, new_password: next }),
  }).catch(() => null);
  if (!res?.ok) {
    const data = res ? await res.json().catch(() => ({})) : {};
    return fail(data.error || "Passwort konnte nicht geändert werden.");
  }
  setFold("password", false);
  showProfileNote("Passwort geändert.", true);
  appShellEl.scrollTo({ top: 0, behavior: "smooth" });
});

/* Darstellung: Milchigkeit 0–100 = Weichzeichner 0–24 px, Transparenz 0–100 =
   wie wenig Tönung im Glas ist. Gilt nur auf diesem Gerät. Die Standardwerte
   entsprechen --blur und --tint in style.css, gelesen wird die Einstellung
   schon im <head>, damit beim Laden nichts umspringt. */
const GLASS_DEFAULT = { milk: 29, clear: 80 };
function applyGlass({ milk, clear }) {
  const style = document.documentElement.style;
  style.setProperty("--blur", `${milk * 0.24}px`);
  style.setProperty("--tint", 1 - clear / 100);
  [["glassMilk", milk], ["glassClear", clear]].forEach(([id, value]) => {
    profileEl(id).value = value;
    profileEl(id).style.setProperty("--fill", `${value}%`);
    profileEl(`${id}Out`).textContent = `${value} %`;
  });
}
function savedGlass() {
  try {
    return { ...GLASS_DEFAULT, ...JSON.parse(localStorage.getItem("glass")) };
  } catch (err) {
    return GLASS_DEFAULT;
  }
}
applyGlass(savedGlass());
["glassMilk", "glassClear"].forEach((id) => {
  profileEl(id).addEventListener("input", () => {
    const glass = { milk: Number(profileEl("glassMilk").value), clear: Number(profileEl("glassClear").value) };
    applyGlass(glass);
    try { localStorage.setItem("glass", JSON.stringify(glass)); } catch (err) { /* privater Modus */ }
  });
});
profileEl("glassReset").addEventListener("click", () => {
  localStorage.removeItem("glass");
  applyGlass(GLASS_DEFAULT);
});

function askForPhoto(path) {
  todos.set("photo", path ? [] : [{ title: "Profilbild einrichten", text: "Damit dich alle erkennen", later: true, open: openProfile }]);
}

function openProfile() {
  goToScreen("profile");
}
profileEl("profileBack").addEventListener("click", () => goBack("home"));

const profileButton = document.getElementById("profileButton");
if (profileButton) profileButton.addEventListener("click", openProfile);

fetchUsersAndMe().then(({ me }) => {
  if (me) applyAvatarToButton(me.avatar_path, me.color);
});

/* ---------- Admin: Nutzer verwalten ---------- */

function adminUsersModalBodyHtml(users) {
  const rows = users
    .map(
      (u) => `
        <div class="list-card" data-user-row="${u.id}">
          <div class="list-card-content">
            ${avatarCircleHtml(u.username, 32)}
            <div class="list-card-text">
              <p class="list-card-title user-name-title" data-user-id="${u.id}">${escapeHtml(u.username)}</p>
              ${isAdminRole(u.role) ? `<p class="list-card-meta">Admin</p>` : ""}
              <p class="error-text hidden rename-user-error"></p>
            </div>
          </div>
          <div class="list-card-actions">
            <span class="user-rename-controls">
              <button type="button" class="icon-button rename-user-btn" aria-label="Umbenennen">${UI_ICONS.edit}</button>
            </span>
            <input type="color" class="user-color-input" data-user-id="${u.id}" value="${u.color || "#ffd400"}" aria-label="Farbe von ${escapeHtml(u.username)}">
          </div>
        </div>
      `
    )
    .join("");

  return `
    <div class="form-stack">
      <div class="checkbox-group" data-live-save>
        <div class="eyebrow">Bestehende Nutzer</div>
        <div class="stack">${rows || '<div class="empty-state"><p>Noch keine Nutzer.</p></div>'}</div>
      </div>
      <div class="checkbox-group" data-live-save>
        <div class="eyebrow">Neuen Nutzer anlegen</div>
        <input type="text" id="newUserUsernameInput" maxlength="40" placeholder="Name" aria-label="Name" autocomplete="off">
        <button type="button" id="createUserBtn" class="secondary compact">Nutzer anlegen</button>
        <p class="error-text hidden new-user-error"></p>
        <div id="newUserPasswordResult" class="hidden">
          <div class="eyebrow">Generiertes Passwort (nur jetzt sichtbar)</div>
          <div class="action-row">
            <input type="text" id="newUserGeneratedPassword" readonly>
            <button type="button" id="copyNewUserPasswordBtn" class="secondary compact">Kopieren</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

// Umbenennen passiert inline in der Kachel statt in einem eigenen Dialog
// (nur ein <dialog> gleichzeitig sinnvoll nutzbar) — Stift-Button wird durch
// Speichern/Abbrechen ersetzt, der Namens-Text durch ein Eingabefeld. Das
// Farbfeld daneben bleibt dabei unangetastet, muss also nicht neu aufgebaut
// werden. Nach Abbrechen/Speichern wird die Funktion erneut aufgerufen, damit
// der Stift-Button wieder funktioniert.
function wireAdminUserRenameButton(userId) {
  const row = document.querySelector(`.list-card[data-user-row="${userId}"]`);
  if (!row) return;
  const controls = row.querySelector(".user-rename-controls");
  const renameBtn = controls.querySelector(".rename-user-btn");

  renameBtn.addEventListener("click", () => {
    const titleEl = row.querySelector(".user-name-title");
    const errEl = row.querySelector(".rename-user-error");
    const currentName = titleEl.textContent;

    titleEl.outerHTML = `<input type="text" class="list-card-title user-name-input" maxlength="40" value="${escapeHtml(currentName)}">`;
    const input = row.querySelector(".user-name-input");
    input.focus();
    input.select();

    controls.innerHTML = `
      <button type="button" class="icon-button rename-user-save" aria-label="Speichern">${UI_ICONS.check}</button>
      <button type="button" class="icon-button rename-user-cancel" aria-label="Abbrechen">${UI_ICONS.close}</button>
    `;

    const restoreViewMode = (name) => {
      input.outerHTML = `<p class="list-card-title user-name-title" data-user-id="${userId}">${escapeHtml(name)}</p>`;
      controls.innerHTML = `<button type="button" class="icon-button rename-user-btn" aria-label="Umbenennen">${UI_ICONS.edit}</button>`;
      errEl.classList.add("hidden");
      errEl.textContent = "";
      wireAdminUserRenameButton(userId);
    };

    controls.querySelector(".rename-user-cancel").addEventListener("click", () => restoreViewMode(currentName));

    const save = async () => {
      const newName = input.value.trim();
      if (!newName || newName === currentName) {
        restoreViewMode(currentName);
        return;
      }
      const saveRes = await fetch(`/api/users/${userId}/username`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: newName }),
      });
      if (saveRes.ok) {
        await fetchUsersAndMe(true);
        restoreViewMode(newName);
      } else {
        const data = await saveRes.json().catch(() => ({}));
        errEl.textContent = data.error || "Konnte nicht umbenannt werden.";
        errEl.classList.remove("hidden");
      }
    };
    controls.querySelector(".rename-user-save").addEventListener("click", save);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        save();
      } else if (e.key === "Escape") {
        restoreViewMode(currentName);
      }
    });
  });
}

async function openAdminUsersModal() {
  const res = await fetch("/api/users");
  const users = res.ok ? await res.json() : [];

  openModal({
    eyebrow: "Admin",
    title: "Nutzer verwalten",
    submitLabel: "Fertig",
    info: true,
    bodyHtml: adminUsersModalBodyHtml(users),
    onSubmit: async () => {
      closeModal();
    },
  });

  users.forEach((u) => wireAdminUserRenameButton(u.id));

  document.querySelectorAll(".user-color-input").forEach((input) => {
    input.addEventListener("change", async () => {
      const res = await fetch(`/api/users/${input.dataset.userId}/color`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ color: input.value }),
      });
      if (res.ok) {
        await fetchUsersAndMe(true);
      }
    });
  });

  document.getElementById("createUserBtn").addEventListener("click", async () => {
    const usernameInput = document.getElementById("newUserUsernameInput");
    const errEl = document.querySelector(".new-user-error");
    const resultEl = document.getElementById("newUserPasswordResult");
    errEl.classList.add("hidden");

    const username = usernameInput.value.trim();
    if (!username) {
      errEl.textContent = "Bitte einen Nutzernamen eingeben.";
      errEl.classList.remove("hidden");
      return;
    }

    const createRes = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    });

    if (!createRes.ok) {
      const data = await createRes.json().catch(() => ({}));
      errEl.textContent = data.error || "Nutzer konnte nicht angelegt werden.";
      errEl.classList.remove("hidden");
      return;
    }

    const created = await createRes.json();
    document.getElementById("newUserGeneratedPassword").value = created.generated_password;
    resultEl.classList.remove("hidden");
    cachedUsers = null;
  });

  document.getElementById("copyNewUserPasswordBtn").addEventListener("click", async () => {
    const input = document.getElementById("newUserGeneratedPassword");
    try {
      await navigator.clipboard.writeText(input.value);
      document.getElementById("copyNewUserPasswordBtn").textContent = "Kopiert";
    } catch (err) {
      input.select();
    }
  });
}

const adminUsersButton = document.getElementById("adminUsersButton");
if (adminUsersButton) {
  adminUsersButton.addEventListener("click", openAdminUsersModal);
  fetchUsersAndMe().then(({ me }) => {
    if (me && isAdminRole(me.role)) adminUsersButton.classList.remove("hidden");
  });
}

/* ---------- Kosten & Schulden ---------- */
const balanceHeroEl = document.getElementById("balanceHero");
const expenseListEl = document.getElementById("expenseList");

// fresh: neu vom Server holen, etwa nach einer eigenen Änderung
async function fetchUsersAndMe(fresh = false) {
  if (!fresh && cachedUsers && cachedMe) return { users: cachedUsers, me: cachedMe };
  const [usersRes, meRes] = await Promise.all([fetch("/api/users"), fetch("/api/me")]);
  if (usersRes.ok) cachedUsers = await usersRes.json();
  if (meRes.ok) cachedMe = await meRes.json();
  updateUserLookupMaps(cachedUsers);
  return { users: cachedUsers || [], me: cachedMe };
}

function formatEuro(value) {
  return value.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
}

function formatDate(isoDate) {
  const [, m, d] = isoDate.split("-");
  return `${d}.${m}.`;
}

/* ---------- Kosten: einfache Seitennummerierung (Ausgaben & Log) ---------- */
// Welche Seitenzahlen tatsächlich als Button gezeigt werden: immer erste,
// letzte und die direkte Umgebung der aktuellen Seite — dazwischenliegende
// Lücken werden im Rendering durch "…" ersetzt, statt jede einzelne Seite
// aufzulisten (bei vielen Seiten sonst unübersichtlich).
function pagerPageNumbers(current, total) {
  const pages = new Set([1, total, current - 1, current, current + 1]);
  return Array.from(pages)
    .filter((p) => p >= 1 && p <= total)
    .sort((a, b) => a - b);
}

// Rendert nur, wenn mehr als eine Seite existiert — sonst bleibt der
// Container leer (keine Pager-Leiste bei kurzen Listen). scrollAnchor steuert,
// wohin nach einem Klick gescrollt wird: "end" für den Pager unter der Liste
// (bleibt unten sichtbar, sonst müsste man nach jedem Seitenwechsel wieder
// nach unten scrollen), "start" für die gleichwertige Kopie über der Liste
// (bleibt logischerweise oben, wo man gerade interagiert hat).
function renderPager(container, { total, page, pageSize, onChange, scrollAnchor }) {
  if (!container) return;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(page, 1), totalPages);

  if (totalPages <= 1) {
    container.innerHTML = "";
    return;
  }

  let html = `<button type="button" class="pager-nav" data-page="${current - 1}"${current === 1 ? " disabled" : ""} aria-label="Vorherige Seite">‹</button>`;
  let prevPage = 0;
  pagerPageNumbers(current, totalPages).forEach((p) => {
    if (p - prevPage > 1) html += `<span class="pager-ellipsis">…</span>`;
    html += `<button type="button" class="pager-page${p === current ? " active" : ""}" data-page="${p}">${p}</button>`;
    prevPage = p;
  });
  html += `<button type="button" class="pager-nav" data-page="${current + 1}"${current === totalPages ? " disabled" : ""} aria-label="Nächste Seite">›</button>`;

  container.innerHTML = html;
  container.querySelectorAll("button[data-page]:not([disabled])").forEach((btn) => {
    btn.addEventListener("click", () => {
      onChange(parseInt(btn.dataset.page, 10));
      // scrollIntoView richtet sich nur nach dem Pager-Element selbst — durch
      // das große padding-bottom von .app-shell (Platz für die Bottom-Nav)
      // landet man damit nur "fast" unten, nicht am tatsächlichen Scroll-Ende.
      // appShellEl.scrollTop direkt auf scrollHeight setzen erreicht garantiert
      // die echte Grenze (der Browser klemmt von selbst auf das Maximum).
      if (appShellEl) appShellEl.scrollTop = scrollAnchor === "start" ? 0 : appShellEl.scrollHeight;
    });
  });
}

// Gruppiert die granularen DB-Zeilen (ein Eintrag pro Schuldner) rein für die
// Darstellung nach batch_id zu einer Kachel pro Ausgabe-Vorgang. Die DB selbst
// bleibt granular, hier wird nur zusammengefasst, was zusammengehört. batch_id
// (statt Datum+Betreff) verhindert, dass zwei verschiedene Personen mit
// zufällig gleichem Datum+Betreff fälschlich zusammengruppiert werden.
function groupExpenses(expenses) {
  const groups = new Map();
  for (const e of expenses) {
    const key = e.batch_id || `row-${e.id}`;
    if (!groups.has(key)) {
      groups.set(key, {
        batchId: e.batch_id,
        datum: e.datum,
        betreff: e.betreff,
        glaeubiger: new Set(),
        glaubigerId: e.glaubiger_id,
        beneficiaryIds: new Set(),
        createdBy: e.created_by,
        status: e.status,
        total: 0,
        entries: [],
      });
    }
    const g = groups.get(key);
    g.glaeubiger.add(e.glaubiger);
    g.beneficiaryIds.add(e.schuldner_id);
    g.total += e.cash;
    g.entries.push(e);
  }
  return Array.from(groups.values());
}

function renderExpenseGroup(group, isAdmin, myUsername) {
  const card = document.createElement("div");
  // Überweisungen (status="getilgt") lassen sich nicht bearbeiten, nur zurücknehmen
  const isTilgung = group.status === "getilgt";
  card.className = "list-card" + (isTilgung ? "" : " clickable");
  // Ansehen darf jede:r, bearbeiten/löschen nur Admins oder wer die Ausgabe
  // selbst angelegt hat (siehe openEditExpenseModal für den Read-only-Modus).
  const canEdit = !!group.batchId && (isAdmin || (!!myUsername && group.createdBy === myUsername));
  // Namen bleiben hier bewusst unhighlighted — die Randfarbe des Zahlers an
  // der ganzen Kachel reicht als visuelle Zuordnung.
  const payerNames = Array.from(group.glaeubiger);
  const borderColor = USER_COLORS[payerNames[0]];
  if (borderColor) card.style.borderLeft = `4px solid ${borderColor}`;
  // Profilbild des Zahlers dezent transparent im Hintergrund (siehe
  // .list-card.avatar-bg in style.css) — nur bei genau einem Zahler und wenn
  // diese Person überhaupt ein Profilbild hochgeladen hat.
  const payerAvatar = payerNames.length === 1 ? USER_AVATARS[payerNames[0]] : null;
  if (payerAvatar) {
    card.classList.add("avatar-bg");
    card.style.setProperty("--avatar-url", `url('${payerAvatar}')`);
  }
  const payer = payerNames.map((n) => escapeHtml(n)).join(", ");

  if (isTilgung) {
    card.innerHTML = `
      <div class="list-card-text no-wrap">
        <p class="list-card-title">${escapeHtml(group.betreff)}</p>
        <p class="list-card-meta">${formatDate(group.datum)} · ${payer} · beglichen</p>
      </div>
      <b class="list-card-sum">${formatEuro(group.total)}</b>
      <div class="list-card-actions"><button type="button" class="delete-btn" aria-label="Zurücknehmen">${TRASH_ICON_SVG}</button></div>
    `;
    // Den Mülleimer sehen alle. Wem die Überweisung nicht gehört, erfährt, wen man fragen muss.
    card.querySelector(".delete-btn").addEventListener("click", () => {
      const mine = payerNames[0] === myUsername;
      openModal({
        eyebrow: "Finanzen",
        title: mine ? "Überweisung zurücknehmen?" : `Bitte sag ${payerNames[0]} Bescheid`,
        bodyHtml: `<p class="muted warning-text">${mine ? `Die ${formatEuro(group.total)} sind dann wieder offen.` : `Nur ${payer} kann diese Überweisung zurücknehmen.`}</p>`,
        submitLabel: mine ? "Zurücknehmen" : "Verstanden",
        danger: mine,
        info: !mine,
        onSubmit: async () => {
          if (mine) await api(`/api/expenses/payment/${group.entries[0].id}`, "DELETE");
          closeModal();
          refreshAllCostsData();
        },
      });
    });
    return card;
  }

  // Statt aller Beteiligten mit Anteil nur EINE Person + Durchschnitt: im
  // "Für X"-Filter die gefilterte Person (das ist ja gerade der Fokus der
  // Ansicht), sonst der eigene Anteil — ergibt bei "Für dich" ohnehin
  // dasselbe, da die gefilterte Person dann man selbst ist. Ist man an der
  // Ausgabe gar nicht beteiligt (z. B. "Alle" ohne Filter), bleibt nur der
  // Durchschnitt übrig.
  const focusEntry =
    expenseFilterMode === "fuer" && expenseFilterUserId !== null
      ? group.entries.find((e) => e.schuldner_id === expenseFilterUserId)
      : group.entries.find((e) => e.schuldner === myUsername);
  const share = focusEntry
    ? `${focusEntry.schuldner === myUsername ? "Dein Anteil" : `Anteil ${escapeHtml(focusEntry.schuldner)}`} ${formatEuro(focusEntry.cash)}`
    : "";

  card.innerHTML = `
    <div class="list-card-text no-wrap">
      <p class="list-card-title">${escapeHtml(group.betreff)}</p>
      <p class="list-card-meta">${formatDate(group.datum)} · ${payer} hat bezahlt</p>
      ${share ? `<p class="list-card-meta">${share}</p>` : ""}
    </div>
    <b class="list-card-sum">${formatEuro(group.total)}</b>
    <div class="list-card-actions"><button type="button" class="delete-btn" aria-label="Löschen">${TRASH_ICON_SVG}</button></div>
  `;

  // Ganze Kachel öffnet die Detailansicht — jede:r darf ansehen, nur Admins
  // oder der:die ursprüngliche Ersteller:in bekommen darin bearbeitbare
  // Felder (siehe openEditExpenseModal). Löschen stoppt die Propagation,
  // damit ein Klick darauf nicht zusätzlich den Dialog öffnet.
  card.addEventListener("click", () => openEditExpenseModal(group, canEdit));
  // Auch den Mülleimer sehen alle, wie bei Überweisungen: So stehen alle Beträge untereinander.
  card.querySelector(".delete-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    const owner = group.createdBy || "einem Admin";
    openModal({
      eyebrow: "Finanzen",
      title: canEdit ? `„${group.betreff}“ löschen?` : `Bitte sag ${owner} Bescheid`,
      bodyHtml: `<p class="muted warning-text">${canEdit ? "Die Ausgabe wird für alle Beteiligten entfernt. Das lässt sich nicht rückgängig machen." : `Nur ${group.createdBy ? `${escapeHtml(owner)} oder ein Admin` : "ein Admin"} kann diese Ausgabe ändern oder löschen.`}</p>`,
      submitLabel: canEdit ? "Löschen" : "Verstanden",
      danger: canEdit,
      info: !canEdit,
      onSubmit: async () => {
        if (canEdit) await api(`/api/expenses/batch/${group.batchId}`, "DELETE");
        closeModal();
        if (canEdit) refreshAllCostsData();
      },
    });
  });

  return card;
}

/* ---------- Kosten: Ausgaben nach Person filtern ---------- */
const expenseFilterSelect = document.getElementById("expenseFilterSelect");
let lastExpenses = [];
let lastExpensesIsAdmin = false;
let lastExpensesMeUsername = null;
let expenseFilterMode = null; // "von" | "fuer" | null (= alle)
let expenseFilterUserId = null;
let expenseFilterOptionsPopulated = false;
const EXPENSE_PAGE_SIZE = 25;
let expensePage = 1;
const expensePagerEl = document.getElementById("expensePager");
const expenseJumpTopBtn = document.getElementById("expenseJumpTopBtn");
if (expenseJumpTopBtn) {
  expenseJumpTopBtn.addEventListener("click", () => {
    expensePage = 1;
    renderExpenseList();
    if (appShellEl) appShellEl.scrollTop = 0;
  });
}

async function populateExpenseFilterOptions() {
  if (expenseFilterOptionsPopulated || !expenseFilterSelect) return;
  const { users, me } = await fetchUsersAndMe();
  users
    .slice()
    .sort((a, b) => a.username.localeCompare(b.username, "de"))
    .forEach((u) => {
      const isMe = !!me && u.id === me.id;

      const vonOpt = document.createElement("option");
      vonOpt.value = `von:${u.id}`;
      vonOpt.textContent = isMe ? "Von dir" : `Von ${u.username}`;
      expenseFilterSelect.appendChild(vonOpt);

      const fuerOpt = document.createElement("option");
      fuerOpt.value = `fuer:${u.id}`;
      fuerOpt.textContent = isMe ? "Für dich" : `Für ${u.username}`;
      expenseFilterSelect.appendChild(fuerOpt);
    });
  expenseFilterOptionsPopulated = true;
}

if (expenseFilterSelect) {
  populateExpenseFilterOptions();
  expenseFilterSelect.addEventListener("change", () => {
    const val = expenseFilterSelect.value;
    if (!val) {
      expenseFilterMode = null;
      expenseFilterUserId = null;
    } else {
      const [mode, id] = val.split(":");
      expenseFilterMode = mode;
      expenseFilterUserId = parseInt(id, 10);
    }
    expensePage = 1;
    renderExpenseList();
    saveUiState({ costsExpenseFilter: val });
  });
}

// "Von X": X hat bezahlt (Zahler). "Für X": X war Beteiligter/Nutznießer
// (auch bei sich selbst) — unabhängig davon, wer bezahlt hat.
function renderExpenseList() {
  if (!expenseListEl) return;
  const groups = groupExpenses(lastExpenses).filter((g) => {
    if (expenseFilterUserId === null) return true;
    if (expenseFilterMode === "von") return g.glaubigerId === expenseFilterUserId;
    return g.beneficiaryIds.has(expenseFilterUserId);
  });

  // Nur die 25 aktuellsten Einträge (Liste ist bereits nach Datum absteigend
  // sortiert) auf einmal anzeigen, Rest über die Seitennummerierung darunter.
  const totalPages = Math.max(1, Math.ceil(groups.length / EXPENSE_PAGE_SIZE));
  if (expensePage > totalPages) expensePage = totalPages;
  const pageGroups = groups.slice((expensePage - 1) * EXPENSE_PAGE_SIZE, expensePage * EXPENSE_PAGE_SIZE);

  expenseListEl.innerHTML = "";
  if (groups.length === 0) {
    expenseListEl.innerHTML = `<div class="empty"><p>${
      lastExpenses.length === 0 ? "Noch keine Einträge." : "Keine Ausgaben für diese Auswahl."
    }</p></div>`;
  } else {
    pageGroups.forEach((g) => expenseListEl.appendChild(renderExpenseGroup(g, lastExpensesIsAdmin, lastExpensesMeUsername)));
  }
  if (expenseJumpTopBtn) expenseJumpTopBtn.classList.toggle("hidden", expensePage <= 1);
  renderPager(expensePagerEl, {
    total: groups.length,
    page: expensePage,
    pageSize: EXPENSE_PAGE_SIZE,
    onChange: (p) => {
      expensePage = p;
      renderExpenseList();
    },
    scrollAnchor: "end",
  });
}

let lastExpensesSignature = null;

async function loadExpenses() {
  if (!expenseListEl) return;
  try {
    const res = await fetch("/api/expenses");
    if (!res.ok) throw new Error("Fehler beim Laden");
    const expenses = await res.json();

    // Nur bei echter Änderung neu rendern — sonst würde jedes Poll-Tick
    // z. B. offene Eingaben in dieser Ansicht unnötig zerstören.
    const signature = JSON.stringify(expenses);
    if (signature === lastExpensesSignature) return;

    const { me } = await fetchUsersAndMe();
    lastExpensesSignature = signature;
    lastExpenses = expenses;
    lastExpensesIsAdmin = !!me && isAdminRole(me.role);
    lastExpensesMeUsername = me ? me.username : null;

    renderExpenseList();
  } catch (err) {
    // Kurzer Netzaussetzer (z. B. Wechsel WLAN/5G): schon geladene Daten stehen lassen.
    if (lastExpensesSignature !== null) return;
    expenseListEl.innerHTML = `<div class="empty"><p>Ausgaben konnten nicht geladen werden.</p></div>`;
  }
}

let lastBalanceSignature = null;

async function loadBalance() {
  if (!balanceHeroEl) return;
  try {
    const res = await fetch("/api/expenses/balance");
    if (!res.ok) throw new Error("Fehler beim Laden");
    const balance = await res.json();

    const signature = JSON.stringify(balance);
    if (signature === lastBalanceSignature) return;
    lastBalanceSignature = signature;

    // Dezenter Chip statt großer Karte — sitzt neben der "Offene Zahlungen"-Überschrift.
    if (balance.net > 0.005) {
      balanceHeroEl.innerHTML = `
        <span class="balance-chip-label">Dein Saldo</span>
        <span class="balance-chip-value success">+${formatEuro(balance.net)}</span>
      `;
    } else if (balance.net < -0.005) {
      balanceHeroEl.innerHTML = `
        <span class="balance-chip-label">Dein Saldo</span>
        <span class="balance-chip-value danger">${formatEuro(balance.net)}</span>
      `;
    } else {
      balanceHeroEl.innerHTML = `
        <span class="balance-chip-label">Dein Saldo</span>
        <span class="balance-chip-value muted">ausgeglichen</span>
      `;
    }
  } catch (err) {
    if (lastBalanceSignature !== null) return;
    balanceHeroEl.innerHTML = `<div class="muted">Saldo konnte nicht geladen werden.</div>`;
  }
}

function expenseModalBodyHtml(users, me, prefill = {}, readOnly = false) {
  const today = new Date().toLocaleDateString("sv-SE"); // Ortszeit, toISOString wäre nachts noch gestern
  const payerId = prefill.glaubigerId != null ? prefill.glaubigerId : me.id;
  const beneficiaryIds = prefill.beneficiaryIds || null;
  const entryAmounts = prefill.entryAmounts || {};
  // Ansehen fremder Ausgaben: alle Felder deaktivieren statt ein eigenes,
  // separates Nur-Lesen-Markup zu bauen — sieht identisch aus, lässt sich
  // aber nicht abschicken (siehe openEditExpenseModal, blendet zusätzlich
  // den Speichern-Button aus).
  const ro = readOnly ? " disabled" : "";

  // Echtes Dropdown statt <select> (kann weder Farbe noch Profilbild zeigen)
  // und statt dauerhaft sichtbarer Chips: eingeklappt zeigt der Trigger nur
  // die aktuelle Auswahl, aufgeklappt kommen alle User — jeweils als
  // Avatar+Name-Pille (nameTag()), damit's überall gleich aussieht.
  const payerUser = users.find((u) => u.id === payerId) || users[0];
  const payerOptions = users
    .map(
      (u) =>
        `<button type="button" class="payer-dropdown-option${u.id === payerId ? " selected" : ""}" data-id="${u.id}">${nameTag(u.username)}</button>`
    )
    .join("");

  // Chip statt Checkbox+Text: die ganze Kachel ist der Button, blass in der
  // Nutzerfarbe solange nicht ausgewählt, volle Farbe sobald ausgewählt —
  // dadurch auch kompakter, es passen mehr Personen pro Zeile. Ohne Prefill
  // (neue Ausgabe) ist standardmäßig niemand ausgewählt. Das Betragsfeld
  // steht IMMER (für alle User, nicht nur ausgewählte) direkt unter dem
  // jeweiligen Namen im DOM, nur unsichtbar (visibility, nicht display) bis
  // die Person ausgewählt ist — dadurch ändert sich beim Auswählen weder die
  // Höhe des Erfassungsfensters noch die Zuordnung Name↔Betragsfeld.
  const beneficiaryOptions = users
    .map((u) => {
      const checked = beneficiaryIds ? beneficiaryIds.has(u.id) : false;
      const color = USER_COLORS[u.username] || "#ffd400";
      const pale = hexToRgba(color, 0.16);
      const prefillAmount = entryAmounts[u.id] != null ? entryAmounts[u.id].toFixed(2) : "";
      return `
        <div class="beneficiary-slot${checked ? " checked" : ""}" style="--chip-color:${color};--chip-pale:${pale}">
          <label class="beneficiary-chip${checked ? " checked" : ""}">
            <input type="checkbox" class="beneficiary-checkbox" value="${u.id}"${checked ? " checked" : ""}${ro}>
            <span>${escapeHtml(u.username)}</span>
          </label>
          <input type="number" step="0.01" min="0.01" inputmode="decimal" class="expense-fixed-input" data-uid="${u.id}" placeholder="auto" value="${prefillAmount}"${ro}>
        </div>
      `;
    })
    .join("");

  return `
    <div class="form-stack">
      <div class="form-row-2col">
        <label>Betreff
          <input type="text" id="expenseBetreffInput" maxlength="40" value="${escapeHtml(prefill.betreff || "")}" required${ro}>
        </label>
        <label>Betrag gesamt (€)
          <input type="number" id="expenseCashInput" step="0.01" min="0.01" inputmode="decimal" value="${prefill.total != null ? prefill.total.toFixed(2) : ""}" required${ro}>
        </label>
      </div>
      <div class="checkbox-group">
        <div class="eyebrow">Bezahlt von</div>
        <div class="payer-dropdown-wrap">
          <button type="button" id="expensePayerTrigger" class="payer-dropdown-trigger"${ro}>
            ${nameTag(payerUser.username)}
            <span class="chevron">${UI_ICONS.down}</span>
          </button>
          <div id="expensePayerDropdown" class="payer-dropdown-list hidden">${payerOptions}</div>
        </div>
        <input type="hidden" id="expensePayerValue" value="${payerUser.id}">
      </div>
      <div class="checkbox-group">
        <div class="eyebrow">Für wen?</div>
        <div id="expenseBeneficiaries" class="beneficiary-grid">${beneficiaryOptions}</div>
        <p id="expenseSplitHint" class="muted"></p>
      </div>
      <label>Datum
        <input type="date" id="expenseDatumInput" value="${prefill.datum || today}" required${ro}>
      </label>
    </div>
  `;
}

// Das Betragsfeld existiert für JEDEN User im DOM (siehe expenseModalBodyHtml),
// aber nur die Felder ausgewählter Personen zählen für Summe/Aufteilung —
// unausgewählte sind nur unsichtbar, nicht entfernt.
function checkedExpenseFixedInputs() {
  return Array.from(document.querySelectorAll("#expenseBeneficiaries .expense-fixed-input")).filter((el) => {
    const slot = el.closest(".beneficiary-slot");
    const cb = slot && slot.querySelector(".beneficiary-checkbox");
    return !!(cb && cb.checked);
  });
}

function updateExpenseSplitHint() {
  const hintEl = document.getElementById("expenseSplitHint");
  if (!hintEl) return;

  const fixedInputs = checkedExpenseFixedInputs();
  hintEl.classList.remove("error-text");

  const cash = parseFloat(document.getElementById("expenseCashInput").value) || 0;
  const fixedTotal = fixedInputs.reduce((sum, el) => sum + (parseFloat(el.value) || 0), 0);
  const remaining = Math.round((cash - fixedTotal) * 100) / 100;

  // Niemand ausgewählt: nur der Gesamtbetrag, ohne "auf X Person à Y" — eine
  // Aufteilung ergibt erst Sinn, sobald mindestens eine Person feststeht. Der
  // Satz steht trotzdem von Anfang an da (statt eines leeren Absatzes), damit
  // die Fensterhöhe beim ersten Auswählen nicht durch neu erscheinenden Text
  // springt.
  if (fixedInputs.length === 0) {
    hintEl.textContent = cash ? `Rest: ${formatEuro(remaining)}` : "\u00a0";
    return;
  }

  const openCount = fixedInputs.filter((el) => !el.value).length;

  if (remaining < -0.005) {
    hintEl.textContent = `Fixierte Beträge übersteigen den Gesamtbetrag um ${formatEuro(-remaining)}.`;
    hintEl.classList.add("error-text");
  } else if (openCount === 0) {
    hintEl.textContent =
      remaining > 0.005
        ? `Rest von ${formatEuro(remaining)} ist niemandem zugewiesen.`
        : "Alle Beträge sind fest zugewiesen.";
  } else {
    hintEl.textContent = `Rest: ${formatEuro(remaining)} auf ${openCount} Person${openCount === 1 ? "" : "en"} à ${formatEuro(remaining / openCount)}.`;
  }
}

// Muss NACH openModal() aufgerufen werden (braucht die frisch eingefügten Felder im DOM).
// .beneficiary-chip/-slot zeigen die volle/blasse Farbe bzw. das Betragsfeld
// primär über :has(:checked) (siehe style.css) — die .checked-Klasse ist nur
// ein Fallback für Browser ohne :has()-Unterstützung, deshalb hier nach jeder
// Änderung mitgezogen. Beim Abwählen wird der eingetragene Betrag geleert,
// damit kein unsichtbarer Alt-Wert für eine nicht mehr ausgewählte Person
// beim Speichern mitgeschickt wird (Backend lehnt das sonst ab).
function syncBeneficiaryChipClasses() {
  document.querySelectorAll("#expenseBeneficiaries .beneficiary-slot").forEach((slot) => {
    const cb = slot.querySelector(".beneficiary-checkbox");
    const isChecked = !!cb && cb.checked;
    slot.classList.toggle("checked", isChecked);
    slot.querySelector(".beneficiary-chip").classList.toggle("checked", isChecked);
    if (!isChecked) {
      const amountInput = slot.querySelector(".expense-fixed-input");
      if (amountInput) amountInput.value = "";
    }
  });
}

// Eingeklappt (Standard) zeigt der Trigger nur die aktuelle Auswahl als
// Avatar+Name-Pille; Klick öffnet die Liste aller User (ebenfalls als
// Pillen), Klick auf eine Person übernimmt sie und klappt wieder zu.
function wirePayerDropdown(users) {
  const trigger = document.getElementById("expensePayerTrigger");
  const dropdown = document.getElementById("expensePayerDropdown");
  const valueInput = document.getElementById("expensePayerValue");
  if (!trigger || !dropdown || !valueInput) return;

  trigger.addEventListener("click", () => {
    dropdown.classList.toggle("hidden");
    trigger.classList.toggle("open", !dropdown.classList.contains("hidden"));
  });

  dropdown.querySelectorAll(".payer-dropdown-option").forEach((btn) => {
    btn.addEventListener("click", () => {
      const user = users.find((u) => String(u.id) === btn.dataset.id);
      if (!user) return;
      valueInput.value = user.id;
      trigger.innerHTML = `${nameTag(user.username)}<span class="chevron">${UI_ICONS.down}</span>`;
      dropdown.querySelectorAll(".payer-dropdown-option").forEach((o) => {
        o.classList.toggle("selected", o === btn);
      });
      dropdown.classList.add("hidden");
      trigger.classList.remove("open");
    });
  });
}

function wireExpenseForm(users) {
  wirePayerDropdown(users);

  document.querySelectorAll("#expenseBeneficiaries .beneficiary-checkbox").forEach((cb) => {
    cb.addEventListener("change", () => {
      syncBeneficiaryChipClasses();
      updateExpenseSplitHint();
    });
  });
  document.querySelectorAll("#expenseBeneficiaries .expense-fixed-input").forEach((el) => {
    el.addEventListener("input", updateExpenseSplitHint);
  });

  document.getElementById("expenseCashInput").addEventListener("input", updateExpenseSplitHint);
  updateExpenseSplitHint();
}

function readExpenseForm() {
  const payerValueInput = document.getElementById("expensePayerValue");
  const glaubiger_id = payerValueInput ? parseInt(payerValueInput.value, 10) : NaN;
  const schuldner_ids = Array.from(
    document.querySelectorAll("#expenseBeneficiaries .beneficiary-checkbox:checked")
  ).map((el) => parseInt(el.value, 10));
  const cash = parseFloat(document.getElementById("expenseCashInput").value);
  const betreff = document.getElementById("expenseBetreffInput").value.trim();
  const datum = document.getElementById("expenseDatumInput").value;

  const fixed_amounts = {};
  checkedExpenseFixedInputs().forEach((el) => {
    const val = parseFloat(el.value);
    if (el.value && val > 0) fixed_amounts[el.dataset.uid] = val;
  });

  if (!betreff) throw new Error("Wofür war das?");
  if (!cash || cash <= 0) throw new Error("Bitte einen Betrag eingeben.");
  if (!schuldner_ids.length) throw new Error("Für wen war das? Bitte mindestens eine Person antippen.");
  return { glaubiger_id, schuldner_ids, cash, betreff, datum, fixed_amounts };
}

async function openAddExpenseModal() {
  const { users, me } = await fetchUsersAndMe();
  if (!me || users.length === 0) return;

  openModal({
    eyebrow: "Finanzen",
    title: "Ausgabe hinzufügen",
    submitLabel: "Speichern",
    bodyHtml: expenseModalBodyHtml(users, me),
    onSubmit: async () => {
      await api("/api/expenses", "POST", readExpenseForm());
      closeModal();
      refreshAllCostsData();
    },
  });

  wireExpenseForm(users);
}

async function openEditExpenseModal(group, canEdit = true) {
  const { users, me } = await fetchUsersAndMe();
  if (!me || users.length === 0) return;

  // Nur vormals fest eingetragene Beträge vorausfüllen, damit ein unveränderter
  // Save die individuelle Aufteilung nicht stillschweigend verwirft. Personen, die
  // vorher "auto" waren (Rest gleichmäßig verteilt), bleiben leer, damit sie beim
  // Speichern automatisch neu aufgeteilt werden (z. B. wenn sich Betrag oder
  // Beteiligte geändert haben).
  const entryAmounts = {};
  group.entries.forEach((e) => {
    if (e.fixed) entryAmounts[e.schuldner_id] = e.cash;
  });

  openModal({
    eyebrow: "Finanzen",
    title: canEdit ? "Ausgabe bearbeiten" : "Ausgabe ansehen",
    submitLabel: "Speichern",
    bodyHtml: expenseModalBodyHtml(
      users,
      me,
      {
        glaubigerId: group.glaubigerId,
        beneficiaryIds: group.beneficiaryIds,
        total: group.total,
        betreff: group.betreff,
        datum: group.datum,
        entryAmounts,
      },
      !canEdit
    ),
    onSubmit: async () => {
      if (!canEdit) {
        closeModal();
        return;
      }
      await api(`/api/expenses/batch/${group.batchId}`, "PATCH", readExpenseForm());
      closeModal();
      refreshAllCostsData();
    },
  });

  // Nur zum Ansehen (fremde Ausgabe): keine Speichern-Aktion anbieten — die
  // Felder selbst sind schon über expenseModalBodyHtml(..., readOnly) deaktiviert.
  // wireExpenseForm bleibt trotzdem sinnvoll (befüllt z. B. den Rest-Hinweis
  // einmalig) — die angehängten Interaktions-Listener greifen an deaktivierten
  // Feldern ohnehin nicht.
  modalSubmit.classList.toggle("hidden", !canEdit);
  wireExpenseForm(users);
}

const addExpenseButton = document.getElementById("addExpenseButton");
if (addExpenseButton) addExpenseButton.addEventListener("click", openAddExpenseModal);

/* ---------- Kosten: Ansicht wechseln ---------- */
const costsViewRow = document.getElementById("costsViewRow");
const costsViews = {
  entry: document.getElementById("costsViewEntry"),
  open: document.getElementById("costsViewOpen"),
  log: document.getElementById("costsViewLog"),
};

function switchCostsView(view, opts = {}) {
  Object.entries(costsViews).forEach(([key, el]) => {
    if (el) el.classList.toggle("hidden", key !== view);
  });
  if (costsViewRow) {
    costsViewRow.querySelectorAll(".filter").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === view);
    });
  }
  if (view === "open") loadOpenSettlements();
  // Nur einblenden, wenn die Finanzen gerade zu sehen sind — beim Start stellt
  // dieser Aufruf nur im Hintergrund die letzte Unteransicht wieder her.
  const announce = () => {
    if (document.getElementById("screen-costs").classList.contains("active")) announceScreen();
  };
  if (view === "log") loadExpenseLog().then(announce);
  else announce();
  if (!opts.skipSave) saveUiState({ costsView: view });
}

if (costsViewRow) {
  costsViewRow.querySelectorAll(".filter").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchCostsView(btn.dataset.view);
    });
  });
}

/* ---------- Kosten: Offene Zahlungen ---------- */
const openSettlementsListEl = document.getElementById("openSettlementsList");

function openConfirmSettleModal(s) {
  openModal({
    eyebrow: "Offene Zahlung",
    title: "Als überwiesen markieren?",
    submitLabel: "Überwiesen",
    bodyHtml: `
      <p class="muted">
        An ${nameTag(s.to)}, offen sind ${formatEuro(s.amount)}. Ein Teilbetrag geht auch.
      </p>
      <label>Überwiesener Betrag
        <input type="number" step="0.01" min="0.01" max="${s.amount}" inputmode="decimal" id="settleAmountInput" value="${s.amount.toFixed(2)}" required>
      </label>
      <p id="settleModalError" class="error-text hidden"></p>
    `,
    onSubmit: async () => {
      const errEl = document.getElementById("settleModalError");
      const input = document.getElementById("settleAmountInput");
      const amount = parseFloat(input.value);
      errEl.classList.add("hidden");

      if (!amount || amount <= 0) {
        errEl.textContent = "Bitte einen Betrag eingeben.";
        errEl.classList.remove("hidden");
        return;
      }

      const res = await fetch("/api/expenses/settle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to_id: s.to_id, amount }),
      });
      if (res.ok) {
        closeModal();
        refreshAllCostsData();
      } else {
        const data = await res.json().catch(() => ({}));
        errEl.textContent = data.error || "Konnte nicht bestätigt werden.";
        errEl.classList.remove("hidden");
      }
    },
  });
}

function accountHtml(user, title = "") {
  return `<div class="account"><div>${title}${user.iban_name ? `<span>${escapeHtml(user.iban_name)}</span>` : ""}<span class="account-iban">${escapeHtml(formatIban(user.iban))}</span></div>
    <button type="button" class="secondary compact" data-copy-iban>Kopieren</button></div>`;
}

document.getElementById("costsViewOpen").addEventListener("click", async (e) => {
  const button = e.target.closest("[data-copy-iban]");
  if (!button) return;
  const text = button.parentElement.querySelector(".account-iban");
  try {
    await navigator.clipboard.writeText(text.textContent.replace(/\s/g, ""));
    button.textContent = "Kopiert";
    setTimeout(() => { button.textContent = "Kopieren"; }, 1600);
  } catch (err) {
    // Zwischenablage gesperrt: markieren, damit man selbst kopieren kann
    getSelection().selectAllChildren(text);
  }
});

function renderSettlementItem(s, isMine, creditor) {
  const card = document.createElement("div");
  card.className = "list-card settlement";
  let actionHtml = "";
  if (isMine) {
    actionHtml = `${creditor?.iban ? accountHtml(creditor) : ""}<button type="button" class="secondary compact settle-btn">Als bezahlt markieren</button>`;
  }
  card.innerHTML = `
    <div class="list-card-text">
      <p class="list-card-title">${nameTag(s.from)} → ${nameTag(s.to)}</p>
    </div>
    <b class="list-card-sum">${formatEuro(s.amount)}</b>
    ${actionHtml}
  `;
  if (isMine) {
    card.querySelector(".settle-btn").addEventListener("click", () => openConfirmSettleModal(s));
  }
  return card;
}

let lastOpenSettlementsSignature = null;

// Für die Liste (nicht das Schaubild!) eigene Reihenfolge pro Betrachter: erst
// was man selbst zahlen muss, dann was man bekommt, dann der Rest — jeweils in
// der ursprünglichen Reihenfolge der Gruppe. Das Schaubild bekommt bewusst das
// unsortierte Original, damit es für alle User gleich aussieht.
function sortSettlementsForViewer(settlements, meId) {
  if (!meId) return settlements;
  const mine = [];
  const toMine = [];
  const rest = [];
  settlements.forEach((s) => {
    if (s.from_id === meId) mine.push(s);
    else if (s.to_id === meId) toMine.push(s);
    else rest.push(s);
  });
  return [...mine, ...toMine, ...rest];
}

async function loadOpenSettlements() {
  if (!openSettlementsListEl) return;
  try {
    // Unter Finanzen immer frisch: Ändert jemand die IBAN, darf niemand mehr die alte kopieren
    const { users, me } = await fetchUsersAndMe(document.getElementById("screen-costs").classList.contains("active"));
    const res = await fetch("/api/expenses/open");
    if (!res.ok) throw new Error("Fehler beim Laden");
    const settlements = await res.json();

    const accounts = (users || []).filter((u) => u.iban && u.id !== me?.id);
    const signature = JSON.stringify([settlements, accounts]);
    if (signature === lastOpenSettlementsSignature) return;
    lastOpenSettlementsSignature = signature;
    renderHomeMoney(settlements, me);

    renderMoneyFlowDiagram(settlements);

    openSettlementsListEl.innerHTML = "";
    if (settlements.length === 0) {
      openSettlementsListEl.innerHTML = `<div class="empty"><p>Keine offenen Zahlungen — alles ausgeglichen.</p></div>`;
    } else {
      sortSettlementsForViewer(settlements, me ? me.id : null).forEach((s) =>
        openSettlementsListEl.appendChild(renderSettlementItem(s, !!me && s.from_id === me.id, accounts.find((u) => u.id === s.to_id)))
      );
    }
    document.getElementById("accounts").classList.toggle("hidden", !accounts.length);
    document.getElementById("accountList").innerHTML = accounts.map((u) => accountHtml(u, nameTag(u.username))).join("");
  } catch (err) {
    if (lastOpenSettlementsSignature !== null) return;
    openSettlementsListEl.innerHTML = `<div class="empty"><p>Konnte nicht geladen werden.</p></div>`;
  }
}

/* ---------- Offene Zahlungen: animierter Rechenweg ---------- */
const explainSettlementsBtn = document.getElementById("explainSettlementsBtn");
const settlementExplainDialog = document.getElementById("settlementExplainDialog");
const settlementExplainCloseBtn = document.getElementById("settlementExplainClose");
const settlementExplainBodyEl = document.getElementById("settlementExplainBody");
const settlementExplainDotsEl = document.getElementById("settlementExplainDots");
const settlementExplainPrevBtn = document.getElementById("settlementExplainPrev");
const settlementExplainNextBtn = document.getElementById("settlementExplainNext");

let explainSlides = [];
let explainSlideIndex = 0;

function explainPairNetRow(p) {
  const netAbs = Math.abs(p.net);
  const settled = netAbs <= 0.005;
  const fromName = p.net >= 0 ? p.a_username : p.b_username;
  const toName = p.net >= 0 ? p.b_username : p.a_username;
  return `
    <div class="explain-pair-net-row">
      <span class="explain-pair-net-names">${nameTag(p.a_username)} ⇄ ${nameTag(p.b_username)}</span>
      <span class="explain-pair-net-calc">
        ${formatEuro(p.a_to_b)} − ${formatEuro(p.b_to_a)} =
        ${settled ? `<em>ausgeglichen</em>` : `<strong>${escapeHtml(fromName)} → ${escapeHtml(toName)}: ${formatEuro(netAbs)}</strong>`}
      </span>
    </div>
  `;
}

function explainChainHop(amount) {
  return `
    <div class="explain-chain-arrow">
      <span class="explain-chain-amount">${formatEuro(amount)}</span>
      <div class="explain-arrow-line"><span class="explain-arrow-head">→</span></div>
    </div>
  `;
}

function explainMergeChain(m, idx, total) {
  const inAfter = Math.max(0, m.amt_in - m.amount);
  const outAfter = Math.max(0, m.amt_out - m.amount);
  return `
    <div class="explain-merge-chain">
      <p class="explain-merge-chain-label">Kette ${idx + 1} von ${total}</p>
      <div class="explain-chain">
        <div class="explain-chain-node">${nameTag(m.u)}</div>
        ${explainChainHop(m.amt_in)}
        <div class="explain-chain-node">${nameTag(m.m)}</div>
        ${explainChainHop(m.amt_out)}
        <div class="explain-chain-node">${nameTag(m.v)}</div>
      </div>
      <div class="explain-example-block">
        <p class="explain-example-direction-title">${escapeHtml(m.m)} reicht ${formatEuro(m.amount)} nur durch, also zahlt ${escapeHtml(m.u)} sie direkt an ${escapeHtml(m.v)}:</p>
        <div class="explain-example-item"><span>${escapeHtml(m.u)} → ${escapeHtml(m.m)}</span><span>${formatEuro(m.amt_in)} → ${formatEuro(inAfter)}</span></div>
        <div class="explain-example-item"><span>${escapeHtml(m.m)} → ${escapeHtml(m.v)}</span><span>${formatEuro(m.amt_out)} → ${formatEuro(outAfter)}</span></div>
        <div class="explain-example-item"><span>${escapeHtml(m.u)} → ${escapeHtml(m.v)}</span><span>+${formatEuro(m.amount)}</span></div>
      </div>
    </div>
  `;
}

function explainLedgerEntry(e, fromName, toName) {
  if (e.type === "direct") {
    return `
      <div class="explain-ledger-row">
        <span>${escapeHtml(fromName)} schuldete ${escapeHtml(toName)} schon direkt aus eigenen Ausgaben (Schritt 1)</span>
        <span class="explain-ledger-plus">+${formatEuro(e.amount)}</span>
      </div>
    `;
  }
  const isAdd = e.type === "chain_add";
  const label = isAdd
    ? `Kette ${escapeHtml(e.u)} → ${escapeHtml(e.m)} → ${escapeHtml(e.v)} verschoben hierher (Kette ${e.step} in Schritt 2)`
    : `Diese Verbindung als Zwischenstation für Kette ${escapeHtml(e.u)} → ${escapeHtml(e.m)} → ${escapeHtml(e.v)} verbraucht (Kette ${e.step} in Schritt 2)`;
  return `
    <div class="explain-ledger-row">
      <span>${label}</span>
      <span class="${isAdd ? "explain-ledger-plus" : "explain-ledger-minus"}">${isAdd ? "+" : ""}${formatEuro(e.amount)}</span>
    </div>
  `;
}

function explainLedgerBlock(l) {
  const hasDirect = l.entries.some((e) => e.type === "direct");
  return `
    <div class="explain-merge-chain">
      <p class="explain-merge-chain-label">${nameTag(l.from)} → ${nameTag(l.to)}</p>
      <div class="explain-example-block">
        ${l.entries.map((e) => explainLedgerEntry(e, l.from, l.to)).join("")}
        <div class="explain-example-sum">= ${formatEuro(l.amount)}</div>
      </div>
      ${
        hasDirect
          ? `<p class="muted">Der Startwert ist das, was ${escapeHtml(l.from)} und ${escapeHtml(l.to)} schon aus ihren eigenen gemeinsamen Ausgaben direkt geschuldet haben — unabhängig von jeder Kette. Ketten verändern diesen Wert danach nur noch.</p>`
          : ""
      }
    </div>
  `;
}

// Baut die einzelnen "Folien" der Animation aus denselben Daten, die auch die
// tatsächlichen Zahlungsvorschläge liefern (/api/expenses/open/explain nutzt
// intern exakt dieselbe Berechnung wie /api/expenses/open) — so kann die
// Erklärung nie von der echten Liste abweichen.
function explainExampleDirection(fromName, toName, dir) {
  const itemsHtml = dir.items
    .map(
      (it) => `
    <div class="explain-example-item">
      <span>${escapeHtml(it.betreff)}${it.tilgung ? ` <span class="explain-example-tag">Rückzahlung</span>` : ""}</span>
      <span>${formatEuro(it.cash)}</span>
    </div>
  `
    )
    .join("");
  const moreHtml = dir.more > 0 ? `<div class="explain-example-more">+ ${dir.more} weitere Ausgabe${dir.more === 1 ? "" : "n"}</div>` : "";
  return `
    <div class="explain-example-block">
      <p class="explain-example-direction-title">${nameTag(fromName)} schuldet ${nameTag(toName)}:</p>
      ${dir.items.length ? itemsHtml + moreHtml : `<p class="muted">–</p>`}
      <div class="explain-example-sum">= ${formatEuro(dir.total)}</div>
    </div>
  `;
}

function explainExampleBlock(ex) {
  // Kein Paar-Titel mehr — die Namen stehen schon in explainExampleDirection()
  // ("X schuldet Y:"), die Trennlinie von .explain-merge-chain reicht als
  // optische Abgrenzung zwischen den Paaren.
  return `
    <div class="explain-merge-chain">
      ${explainExampleDirection(ex.a, ex.b, ex.a_to_b)}
      ${explainExampleDirection(ex.b, ex.a, ex.b_to_a)}
    </div>
  `;
}

const EXPLAIN_EXAMPLE = () => `<div class="explain-slide" data-example></div>`;

function buildExplainSlides(data) {
  const { pairs, netted_pairs, merges, steps, examples } = data;

  const slides = [];

  slides.push(EXPLAIN_EXAMPLE);

  if (examples && examples.length) {
    slides.push(() => `
      <div class="explain-slide">
        <p class="explain-slide-label">Eure Ausgaben, Paar für Paar</p>
        <div class="explain-merge-list">
          ${examples.map((ex) => explainExampleBlock(ex)).join("")}
        </div>
      </div>
    `);
  }

  slides.push(() => `
    <div class="explain-slide">
      <p class="explain-slide-label">Schritt 1 — Pro Paar verrechnet</p>
      ${pairs.length ? pairs.map((p) => explainPairNetRow(p)).join("") : `<p class="muted">–</p>`}
      <p class="muted">Beide Richtungen werden gegeneinander aufgerechnet — übrig bleibt eine Zahlung pro Paar (oder gar keine, wenn es sich deckt).</p>
    </div>
  `);

  if (merges.length) {
    slides.push(() => `
      <div class="explain-slide">
        <p class="explain-slide-label">Schritt 2 — Ketten auflösen</p>
        <p>Wo eine Person nur "durchreicht" (schuldet UND bekommt was), wird sie so weit wie möglich übersprungen — das spart Überweisungen, führt aber dazu, dass am Ende auch an Personen gezahlt wird, mit denen man nichts direkt hatte.</p>
        <div class="explain-merge-list">
          ${merges.map((m, idx) => explainMergeChain(m, idx, merges.length)).join("")}
        </div>
      </div>
    `);
  }

  const ledgers = data.ledgers || [];
  if (ledgers.length) {
    slides.push(() => `
      <div class="explain-slide">
        <p class="explain-slide-label">Schritt 3 — Wie sich die Ergebnisse aufsummieren</p>
        <p>Jede finale Zahlung ist die Summe aus dem direkten Betrag (Schritt 1) plus allen Kettenschritten, die genau diese Verbindung erhöht haben — abzüglich der Schritte, in denen sie selbst wieder als Zwischenstation für eine andere Kette verbraucht wurde.</p>
        <p class="muted">Die Herleitung für jede der ${ledgers.length} finalen Zahlung${ledgers.length === 1 ? "" : "en"} im Detail:</p>
        <div class="explain-merge-list">
          ${ledgers.map((l) => explainLedgerBlock(l)).join("")}
        </div>
      </div>
    `);
  }

  slides.push(() => `
    <div class="explain-slide">
      <p class="explain-slide-label">Ergebnis</p>
      <div class="stack">
        ${
          steps.length
            ? steps
                .map(
                  (s) => `
          <div class="explain-result-row">${nameTag(s.from)} schuldet ${nameTag(s.to)}: <strong>${formatEuro(s.amount)}</strong></div>
        `
                )
                .join("")
            : `<p class="muted">Alles ausgeglichen.</p>`
        }
      </div>
      <p class="muted">Genau diese ${steps.length} Überweisung${steps.length === 1 ? "" : "en"} siehst du unter "Offen" — von ursprünglich ${netted_pairs.length} Paar-Zahlung${netted_pairs.length === 1 ? "" : "en"} über Ketten auf ${steps.length} reduziert.</p>
    </div>
  `);

  return slides;
}

function renderExplainSlide() {
  if (!settlementExplainBodyEl) return;
  settlementExplainBodyEl.innerHTML = explainSlides[explainSlideIndex]();
  // Ohne das bleibt beim Weiterklicken die Scroll-Position der vorherigen
  // (evtl. heruntergescrollten) Folie stehen — jede Folie soll aber immer
  // oben beginnen.
  settlementExplainBodyEl.scrollTop = 0;
  const example = settlementExplainBodyEl.querySelector("[data-example]");
  if (example) startExplainExample(example);
  requestAnimationFrame(() => {
    const slideEl = settlementExplainBodyEl.querySelector(".explain-slide");
    if (slideEl) requestAnimationFrame(() => slideEl.classList.add("in"));
  });

  if (settlementExplainDotsEl) {
    settlementExplainDotsEl.innerHTML = explainSlides
      .map((_, i) => `<span class="explain-dot${i === explainSlideIndex ? " active" : ""}"></span>`)
      .join("");
  }
  if (settlementExplainPrevBtn) settlementExplainPrevBtn.disabled = explainSlideIndex === 0;
  if (settlementExplainNextBtn) {
    settlementExplainNextBtn.textContent = explainSlideIndex === explainSlides.length - 1 ? "Fertig" : "Weiter ›";
  }
}

async function openSettlementExplain() {
  if (!settlementExplainDialog || !settlementExplainBodyEl) return;
  settlementExplainBodyEl.innerHTML = `<p class="muted">Lädt …</p>`;
  if (settlementExplainDotsEl) settlementExplainDotsEl.innerHTML = "";
  if (settlementExplainPrevBtn) settlementExplainPrevBtn.disabled = true;
  if (settlementExplainNextBtn) settlementExplainNextBtn.textContent = "Fertig";
  settlementExplainDialog.showModal();

  try {
    const res = await fetch("/api/expenses/open/explain");
    if (!res.ok) throw new Error("Fehler beim Laden");
    const data = await res.json();

    if (!data.steps || data.steps.length === 0) {
      explainSlides = [EXPLAIN_EXAMPLE];
      explainSlideIndex = 0;
      renderExplainSlide();
      return;
    }

    explainSlides = buildExplainSlides(data);
    explainSlideIndex = 0;
    renderExplainSlide();
  } catch (err) {
    settlementExplainBodyEl.innerHTML = `<p class="muted">Konnte nicht geladen werden.</p>`;
  }
}

if (explainSettlementsBtn) explainSettlementsBtn.addEventListener("click", openSettlementExplain);
if (settlementExplainCloseBtn) {
  settlementExplainCloseBtn.addEventListener("click", () => settlementExplainDialog.close());
}
if (settlementExplainNextBtn) {
  settlementExplainNextBtn.addEventListener("click", () => {
    if (explainSlideIndex >= explainSlides.length - 1) {
      settlementExplainDialog.close();
      return;
    }
    explainSlideIndex += 1;
    renderExplainSlide();
  });
}
if (settlementExplainPrevBtn) {
  settlementExplainPrevBtn.addEventListener("click", () => {
    if (explainSlideIndex > 0) {
      explainSlideIndex -= 1;
      renderExplainSlide();
    }
  });
}

/* ---------- Kosten: Log (wer hat Ausgaben erstellt/bearbeitet/gelöscht) ---------- */
const expenseLogListEl = document.getElementById("expenseLogList");
const expenseLogFilterSelect = document.getElementById("expenseLogFilterSelect");
const expenseLogPagerEl = document.getElementById("expenseLogPager");
const expenseLogJumpTopBtn = document.getElementById("expenseLogJumpTopBtn");
let lastExpenseLog = [];
let expenseLogFilterAction = "";
const EXPENSE_LOG_PAGE_SIZE = 25;
let expenseLogPage = 1;
if (expenseLogJumpTopBtn) {
  expenseLogJumpTopBtn.addEventListener("click", () => {
    expenseLogPage = 1;
    renderExpenseLog();
    if (appShellEl) appShellEl.scrollTop = 0;
  });
}

function formatExpenseLogTime(iso) {
  const d = new Date(iso);
  return d.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

const EXPENSE_LOG_ICONS = {
  expense_created: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  expense_edited: UI_ICONS.edit,
  expense_deleted: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 4h4M7 7l.8 12.500h8.400L17 7M10.300 11v5M13.700 11v5"/></svg>`,
  payment_reported: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>`,
  payment_confirmed: UI_ICONS.check,
  payment_deleted: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5L4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11H9"/></svg>`,
};

function renderExpenseLogItem(entry) {
  const card = document.createElement("div");
  card.className = "list-card";
  const messageHtml = escapeHtml(entry.message).replace(escapeHtml(entry.actor), nameTag(entry.actor));
  card.innerHTML = `
    <div class="list-card-text">
      <p class="list-card-title log-line">${EXPENSE_LOG_ICONS[entry.action] || ""}<span>${messageHtml}</span></p>
      <p class="list-card-meta">${formatExpenseLogTime(entry.created_at)}</p>
    </div>
  `;
  return card;
}

function renderExpenseLog() {
  if (!expenseLogListEl) return;
  const filtered = expenseLogFilterAction
    ? lastExpenseLog.filter((e) => e.action === expenseLogFilterAction)
    : lastExpenseLog;

  // Nur die 25 aktuellsten Einträge auf einmal (Liste kommt bereits absteigend
  // sortiert vom Server), Rest über die Seitennummerierung darunter.
  const totalPages = Math.max(1, Math.ceil(filtered.length / EXPENSE_LOG_PAGE_SIZE));
  if (expenseLogPage > totalPages) expenseLogPage = totalPages;
  const pageEntries = filtered.slice(
    (expenseLogPage - 1) * EXPENSE_LOG_PAGE_SIZE,
    expenseLogPage * EXPENSE_LOG_PAGE_SIZE
  );

  expenseLogListEl.innerHTML = "";
  if (filtered.length === 0) {
    expenseLogListEl.innerHTML = `<div class="empty-state"><p>Noch keine Einträge.</p></div>`;
  } else {
    pageEntries.forEach((e) => expenseLogListEl.appendChild(renderExpenseLogItem(e)));
  }
  if (expenseLogJumpTopBtn) expenseLogJumpTopBtn.classList.toggle("hidden", expenseLogPage <= 1);
  renderPager(expenseLogPagerEl, {
    total: filtered.length,
    page: expenseLogPage,
    pageSize: EXPENSE_LOG_PAGE_SIZE,
    onChange: (p) => {
      expenseLogPage = p;
      renderExpenseLog();
    },
    scrollAnchor: "end",
  });
}

async function loadExpenseLog() {
  if (!expenseLogListEl) return;
  try {
    const res = await fetch("/api/expenses/log");
    if (!res.ok) throw new Error("Fehler beim Laden");
    lastExpenseLog = await res.json();
    renderExpenseLog();
  } catch (err) {
    if (lastExpenseLog?.length) return;
    expenseLogListEl.innerHTML = `<div class="empty-state"><p>Verlauf konnte nicht geladen werden.</p></div>`;
  }
}

if (expenseLogFilterSelect) {
  expenseLogFilterSelect.addEventListener("change", () => {
    expenseLogFilterAction = expenseLogFilterSelect.value;
    expenseLogPage = 1;
    renderExpenseLog();
    saveUiState({ costsLogFilter: expenseLogFilterAction });
  });
}

/* ---------- Kosten: alles alle 3 Sekunden aktualisieren ---------- */
// Läuft unabhängig davon, welche Unteransicht gerade sichtbar ist (gleiches
// Prinzip wie beim Einkaufslisten-Polling) — so ist z. B. sofort sichtbar,
// wenn jemand anderes eine Zahlung bestätigt, ohne dass neu eingeloggt werden muss.
function pollCostsViews() {
  if (document.hidden) return;
  loadBalance();
  loadExpenses();
  loadOpenSettlements();
}

// Nach JEDER Änderung an Ausgaben (anlegen/bearbeiten/löschen/Zahlung
// melden) müssen alle davon abhängigen Ansichten neu gerechnet werden —
// nicht nur Liste + Saldo, sondern auch offene Zahlungen und das
// Geldfluss-Diagramm. Die Signaturen werden dafür bewusst zurückgesetzt,
// damit der "nur bei echter Änderung neu rendern"-Vergleich nicht fälschlich
// glaubt, es habe sich nichts geändert (z. B. wenn ein Poll-Tick
// zwischendurch schon denselben Endzustand gesehen hat).
function refreshAllCostsData() {
  lastExpensesSignature = null;
  lastBalanceSignature = null;
  lastOpenSettlementsSignature = null;
  loadExpenses();
  loadBalance();
  loadOpenSettlements();
}

/* ---------- Auto-Update: neuen Deploy selbstständig erkennen und neu laden ---------- */
// Kein manuelles Aktualisieren mehr nötig: erkennt eine neue Version (Backend-
// Neustart ODER geänderte app.js/style.css/index.html) und lädt automatisch
// neu — aber nur, wenn gerade kein Formular offen ist, damit nichts Eingegebenes
// verloren geht. Ist ein Modal offen, wird beim nächsten Tick erneut geprüft.
async function checkAppVersion() {
  if (!window.APP_VERSION) return;
  try {
    const res = await fetch("/api/version");
    if (!res.ok) return;
    const data = await res.json();
    if (data.version && data.version !== window.APP_VERSION && !document.querySelector("dialog[open], .fold.open") && !document.activeElement?.matches("input, textarea")) {
      location.reload();
    }
  } catch (err) {
    // Netzwerkhänger ignorieren, nächster Tick versucht es erneut
  }
}

/* ---------- Home ---------- */
// Dieselben verrechneten Zahlungen wie unter "Offen". Der Server löst Ketten
// vollständig auf (_resolve_debt_chains), man bekommt also entweder nur Geld
// oder schuldet nur welches — nie beides. Deshalb eine Aussage statt zwei Zeilen.
function renderHomeMoney(settlements, me) {
  if (!me) return;
  const incoming = settlements.filter((s) => s.to_id === me.id);
  const outgoing = settlements.filter((s) => s.from_id === me.id);
  const owes = outgoing.length > 0;
  const mine = owes ? outgoing : incoming;
  const total = mine.reduce((sum, s) => sum + s.amount, 0);

  document.getElementById("homeMoneyLabel").textContent = !mine.length ? "Alles ausgeglichen" : owes ? "Du schuldest" : "Du bekommst";
  const balance = document.getElementById("homeBalance");
  balance.textContent = formatEuro(total);
  balance.classList.toggle("success", mine.length > 0 && !owes);
  balance.classList.toggle("danger", owes);
  document.getElementById("homeMoneyRows").innerHTML = mine
    .map((s) => `<div class="home-row"><span>${owes ? "an" : "von"}</span>${nameTag(owes ? s.to : s.from)}<b>${formatEuro(s.amount)}</b></div>`)
    .join("");
  document.getElementById("homeTodo").textContent = !owes ? "alles erledigt" : outgoing.length === 1 ? "1 Zahlung offen" : `${outgoing.length} Zahlungen offen`;
}

async function loadHomeNews() {
  try {
    const res = await fetch("/api/activity");
    if (!res.ok) return;
    const entries = await res.json();
    document.getElementById("homeNews").classList.toggle("hidden", entries.length === 0);
    document.getElementById("homeNewsList").replaceChildren(...entries.map(renderExpenseLogItem));
  } catch (err) {
    // Netzaussetzer: vorhandene Einträge stehen lassen.
  }
}

fetchUsersAndMe().then(({ me }) => {
  if (!me) return;
  document.getElementById("homeGreeting").textContent = `Hallo, ${me.username}!`;
  document.getElementById("moreUsers").classList.toggle("hidden", !isAdminRole(me.role));
  askForPhoto(me.avatar_path);
});
document.getElementById("homeDate").textContent = new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
document.getElementById("homeAddExpense").addEventListener("click", openAddExpenseModal);
document.getElementById("moreProfile").addEventListener("click", openProfile);
document.getElementById("moreUsers").addEventListener("click", openAdminUsersModal);
document.querySelectorAll("#mainNav .filter").forEach((b) => {
  b.addEventListener("click", () => goToScreen(b.dataset.screen));
});
document.querySelectorAll("[data-goto]").forEach((el) => {
  el.addEventListener("click", () => {
    if (el.dataset.gotoView) switchCostsView(el.dataset.gotoView);
    if (el.classList.contains("back-button")) goBack(el.dataset.goto);
    else goToScreen(el.dataset.goto);
  });
});

/* ---------- Als App installieren ---------- */
// Nur am Handy, am PC reicht der Browser. Wo er es erlaubt (Android), installiert ein Tipp
// direkt. iOS erlaubt das keiner Webseite, dort geht es nur über "Teilen": dann
// erscheint eine Zeile mit genau den zwei Symbolen, die man antippen muss.
const installButton = document.getElementById("installApp");
const installDialog = document.getElementById("installDialog");
// iPads geben sich als Mac aus, haben aber einen Touchscreen.
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isMobile = isIos || /Android/.test(navigator.userAgent);
const isInstalled = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const HINT_ICONS = {
  share: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.500M8 7l4-4 4 4M8 10.500H6.500A1.500 1.500 0 0 0 5 12v7a1.500 1.500 0 0 0 1.500 1.500h11A1.500 1.500 0 0 0 19 19v-7a1.500 1.500 0 0 0-1.500-1.500H16"/></svg>`,
  add: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.500" y="3.500" width="17" height="17" rx="4.500"/><path d="M12 8v8M8 12h8"/></svg>`,
  menu: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor" stroke="none"><circle cx="12" cy="5" r="1.900"/><circle cx="12" cy="12" r="1.900"/><circle cx="12" cy="19" r="1.900"/></g></svg>`,
};
let installPrompt = null;
function offerInstall(possible) {
  installButton.classList.toggle("hidden", !possible);
  todos.set("install", possible ? [{
    title: "App installieren", text: isIos ? "Nötig für Meldungen" : "Vollbild, ohne Browser", later: true, open: () => installButton.click(),
  }] : []);
}
offerInstall(isMobile && !isInstalled);
window.addEventListener("beforeinstallprompt", (e) => {
  if (!isMobile) return;
  e.preventDefault();
  installPrompt = e;
  offerInstall(true);
});
window.addEventListener("appinstalled", () => offerInstall(false));

installButton.addEventListener("click", () => {
  if (installPrompt) {
    installPrompt.prompt();
    installPrompt = null;
    return;
  }
  document.getElementById("installHint").innerHTML = isIos
    ? `${HINT_ICONS.share}<b>Teilen</b><i>→</i>${HINT_ICONS.add}<b>Zum Home-Bildschirm</b><small>„Teilen“ steckt oft im Menü ⋮ oder •••</small>`
    : `${HINT_ICONS.menu}<b>Menü</b><i>→</i>${HINT_ICONS.add}<b>App installieren</b>`;
  installDialog.showModal();
});
installDialog.addEventListener("click", () => installDialog.close());

const savedScreen = sessionStorage.getItem("screen");
goToScreen(document.getElementById(`screen-${savedScreen}`) ? savedScreen : "home");
if (savedScreen) {
  // Verzögert, weil die Listen ihr DOM erst nach dem Laden aufbauen.
  fetchUsersAndMe().then(async ({ me }) => {
    const state = me && (await ensureUiStateLoaded(me.username));
    if (typeof state?.scroll === "number") setTimeout(() => { appShellEl.scrollTop = state.scroll; }, 150);
  });
}

/* ---------- Kosten: zuletzt gewählte Unteransicht + Filter wiederherstellen
   (siehe ensureUiStateLoaded) ---------- */
fetchUsersAndMe().then(async ({ me }) => {
  if (!me) return;
  const state = await ensureUiStateLoaded(me.username);
  if (!state) return;

  if (state.costsView && costsViews[state.costsView]) {
    switchCostsView(state.costsView, { skipSave: true });
  }
  if (typeof state.costsExpenseFilter === "string" && expenseFilterSelect) {
    await populateExpenseFilterOptions();
    expenseFilterSelect.value = state.costsExpenseFilter;
    if (!state.costsExpenseFilter) {
      expenseFilterMode = null;
      expenseFilterUserId = null;
    } else {
      const [mode, id] = state.costsExpenseFilter.split(":");
      expenseFilterMode = mode;
      expenseFilterUserId = parseInt(id, 10);
    }
    renderExpenseList();
  }
  if (typeof state.costsLogFilter === "string" && expenseLogFilterSelect) {
    expenseLogFilterSelect.value = state.costsLogFilter;
    expenseLogFilterAction = state.costsLogFilter;
    renderExpenseLog();
  }
});

/* ---------- Init ---------- */
document.addEventListener("DOMContentLoaded", () => {
  // So früh wie möglich, damit USER_COLORS/USER_AVATARS (nameTag()) beim
  // allerersten Render schon befüllt sind statt erst nach dem ersten Poll.
  fetchUsersAndMe();
  pollCostsViews();
  setInterval(pollCostsViews, 3000);
  document.addEventListener("visibilitychange", pollCostsViews);
  setInterval(checkAppVersion, 60000);
});
