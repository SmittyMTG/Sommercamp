/* Kalender (siehe events.py): Monatsblatt mit Punkten in den Farben der Leute, darunter
   die Termine des gewählten Tags oder, ohne Auswahl, alles Kommende. */
(() => {
  const grid = document.getElementById("calGrid");
  const title = document.getElementById("calTitle");
  const list = document.getElementById("eventList");
  const heading = document.getElementById("eventHeading");
  const home = document.getElementById("homeEvent");
  const homeImage = document.querySelector(".home-event-img");
  let broken = null;
  const hideBroken = () => { broken = homeImage.getAttribute("src"); homeImage.classList.add("hidden"); };
  homeImage.addEventListener("error", hideBroken);
  // Das Bild steht schon in der Seite und kann vor diesem Skript gescheitert sein
  if (homeImage.getAttribute("src") && homeImage.complete && !homeImage.naturalWidth) hideBroken();
  const ICON = {
    clock: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/></svg>`,
    pin: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21c4.500-4.600 7-8 7-11.300A7 7 0 0 0 5 9.700C5 13 7.500 16.400 12 21z"/><circle cx="12" cy="9.700" r="2.500"/></svg>`,
    dots: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.900"/><circle cx="12" cy="12" r="1.900"/><circle cx="19" cy="12" r="1.900"/></g></svg>`,
  };
  let events = [];
  let loaded = "";
  let month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let picked = null; // "2027-07-10" oder null
  let tasks = []; // offene mit Datum, siehe tasks.js

  const pad = (n) => String(n).padStart(2, "0");
  const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const day = (iso) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  const text = (iso, opts) => day(iso).toLocaleDateString("de-DE", opts);
  const on = (e, k) => e.start.slice(0, 10) <= k && k <= e.end.slice(0, 10);
  const upcoming = () => events.filter((e) => (e.all_day ? `${e.end.slice(0, 10)}T23:59` : e.end) >= `${key(new Date())}T${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`);

  // "Donnerstag, 19:00 bis Fr. 03:00", "Dienstag bis 27. Juli"
  function when(e, opts) {
    const begin = text(e.start, opts);
    const one = e.start.slice(0, 10) === e.end.slice(0, 10);
    if (e.all_day) return one ? `${begin}, ganztägig` : `${begin} bis ${text(e.end, { day: "numeric", month: "long" })}`;
    if (one) return `${begin}, ${e.start.slice(11)} – ${e.end.slice(11)} Uhr`;
    const near = day(e.end) - day(e.start) < 6.5 * 864e5;
    return `${begin}, ${e.start.slice(11)} bis ${text(e.end, near ? { weekday: "short" } : { day: "numeric", month: "short" })} ${e.end.slice(11)}`;
  }
  const face = (p) => `<span class="event-face ${p.answer}" title="${escapeHtml(p.name)}">${USER_AVATARS[p.name] ? avatarCircleHtml(p.name, 28)
    : `<span class="poll-face" style="--tag-color:${USER_COLORS[p.name] || "#fff"}">${initial(p.name)}</span>`}</span>`;

  function renderMonth() {
    title.textContent = month.toLocaleDateString("de-DE", { month: "long", year: "numeric" });
    const first = new Date(month);
    first.setDate(1 - ((month.getDay() + 6) % 7));
    const today = key(new Date());
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
      if (i >= 35 && d.getMonth() !== month.getMonth()) break;
      const k = key(d);
      const here = events.filter((e) => on(e, k));
      const due = tasks.filter((t) => t.due === k);
      const dots = due.slice(0, 1).map(() => `<i class="due"></i>`).join("") + here.slice(0, due.length ? 2 : 3).map((e) => `<i style="--tag-color:${USER_COLORS[e.creator] || "#fff"}"></i>`).join("");
      cells.push(`<button type="button" data-day="${k}" class="${d.getMonth() === month.getMonth() ? "" : "other "}${k === today ? "today " : ""}${k === picked ? "picked" : ""}" aria-label="${text(k, { day: "numeric", month: "long" })}${here.length ? `, ${here.length} Termine` : ""}${due.length ? `, ${due.length} Aufgaben` : ""}" aria-pressed="${k === picked}">${d.getDate()}<span>${dots}</span></button>`);
    }
    grid.innerHTML = cells.join("");
  }

  function card(e) {
    const el = document.createElement("article");
    el.className = "card event";
    el.innerHTML = `
      <div class="event-date"><b>${day(e.start).getDate()}</b><span>${text(e.start, { month: "short" }).replace(".", "")}</span></div>
      <div class="event-body">
        <h3></h3>
        <p>${ICON.clock}<span>${when(e, { weekday: "long" })}</span></p>
        ${e.place ? `<p><a target="_blank" rel="noopener">${ICON.pin}<span>${escapeHtml(e.place)}</span></a></p>` : ""}
        <button type="button" class="event-people" aria-label="Wer ist dabei?">${e.people.map(face).join("")}</button>
        <div class="event-answer"><button type="button" class="secondary compact${e.mine === "yes" ? " on" : ""}" data-answer="yes">Dabei</button><button type="button" class="secondary compact${e.mine === "no" ? " on no" : ""}" data-answer="no">Nicht dabei</button></div>
        <p class="error-text hidden" role="status"></p>
      </div>
      ${e.can_edit ? `<button type="button" class="icon-button poll-menu" aria-label="Termin bearbeiten">${ICON.dots}</button>` : ""}`;
    el.querySelector("h3").textContent = e.title;
    const link = el.querySelector("a");
    if (link) link.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.place)}`;
    el.querySelector(".event-people").addEventListener("click", () => showPeople(e));
    el.querySelector(".poll-menu")?.addEventListener("click", () => edit(e));
    el.querySelector(".event-answer").addEventListener("click", async (ev) => {
      const answer = ev.target.closest("[data-answer]")?.dataset.answer;
      if (!answer || answer === e.mine) return;
      try {
        await api(`/api/events/${e.id}/answer`, "PUT", { answer });
        await load();
      } catch (err) {
        const note = el.querySelector(".error-text");
        note.textContent = err.message;
        note.classList.remove("hidden");
      }
    });
    return el;
  }

  function renderList() {
    const shown = picked ? events.filter((e) => on(e, picked)) : upcoming();
    heading.textContent = picked ? text(picked, { weekday: "long", day: "numeric", month: "long" }) : "Nächste Termine";
    document.getElementById("eventAll").classList.toggle("hidden", !picked);
    list.replaceChildren(...shown.map(card));
    const due = tasks.filter((t) => !picked || t.due === picked);
    const box = document.getElementById("eventTasks");
    box.classList.toggle("hidden", !due.length);
    box.innerHTML = due.map((t) => `<button type="button" class="group-row clickable"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.500 6.500l1.800 1.800 3.200-3.600M3.500 16.500l1.800 1.800 3.200-3.600M12.500 7h8M12.500 17h8"/></svg><span><b>${escapeHtml(t.title)}</b><small>${escapeHtml([text(t.due, { weekday: "short", day: "numeric", month: "short" }), t.private ? "Privat" : t.people.map((p) => p.name).join(", ")].filter(Boolean).join(" · "))}</small></span></button>`).join("");
    if (!shown.length && !(picked && due.length)) list.innerHTML = `<div class="empty-state"><p>${picked ? "Nichts geplant." : "Noch keine Termine."}</p></div>`;
  }

  // Home zeigt den nächsten eigenen Termin groß, zwei weitere als Zeilen
  function renderHome() {
    const mine = upcoming().filter((e) => e.mine && e.mine !== "no");
    home.classList.toggle("hidden", !mine.length);
    document.getElementById("homeCamp").classList.toggle("hidden", mine.length > 0);
    // Bild aus dem Internet (siehe photos.py), sonst keins. Beim Laden steht es schon in der Seite.
    const image = mine[0]?.picture;
    homeImage.classList.toggle("hidden", !image || image === broken);
    if (image && homeImage.getAttribute("src") !== image) homeImage.src = image;
    if (!mine.length) return;
    const [next, ...more] = mine;
    home.innerHTML = `
      <h3 class="home-event-name"></h3>
      <p class="home-event-date">${ICON.clock}${when(next, { weekday: "short", day: "numeric", month: "short" })}</p>
      ${next.place ? `<p class="home-event-date">${ICON.pin}${escapeHtml(next.place)}</p>` : ""}
      ${more.slice(0, 2).map((e) => `<div class="home-row"><span>${text(e.start, { day: "numeric", month: "short" })}</span><b class="home-event-more">${escapeHtml(e.title)}</b></div>`).join("")}`;
    home.querySelector("h3").textContent = next.title;
  }

  function renderTodos() {
    todos.set("events", upcoming().filter((e) => e.mine === "open").map((e) => ({
      title: e.title, text: `${text(e.start, { weekday: "short", day: "numeric", month: "short" })}${e.all_day ? "" : `, ${e.start.slice(11)} Uhr`} · Bist du dabei?`,
      open: () => {
        picked = e.start.slice(0, 10);
        month = new Date(day(picked).getFullYear(), day(picked).getMonth(), 1);
        render();
        goToScreen("calendar");
        heading.scrollIntoView({ block: "start" });
      },
    })));
  }

  const render = () => { renderMonth(); renderList(); renderHome(); renderTodos(); };

  async function load() {
    const fresh = await api("/api/events");
    const signature = JSON.stringify(fresh) + key(new Date());
    if (signature === loaded) return;
    loaded = signature;
    events = fresh;
    render();
  }

  function showPeople(e) {
    const group = (label, answer) => {
      const people = e.people.filter((p) => p.answer === answer);
      return people.length ? `<div class="poll-people"><h4>${label}</h4><div>${people.map((p) => nameTag(p.name)).join("")}</div></div>` : "";
    };
    openModal({
      eyebrow: "Wer ist dabei?", title: e.title, submitLabel: "Fertig", info: true, onSubmit: closeModal,
      bodyHtml: group("Dabei", "yes") + group("Noch offen", "open") + group("Nicht dabei", "no"),
    });
  }

  async function edit(e) {
    const { users, me } = await fetchUsersAndMe();
    const base = picked && picked >= key(new Date()) ? picked : key(new Date());
    const start = e?.start || `${base}T${pad(Math.min(22, new Date().getHours() + 1))}:00`;
    const chosen = new Set(e ? e.people.map((p) => p.id) : users.map((u) => u.id));
    openModal({
      eyebrow: "Termin",
      title: e ? "Termin bearbeiten" : "Neuer Termin",
      submitLabel: e ? "Speichern" : "Erstellen",
      bodyHtml: `
        <label>Was?<input type="text" id="eventTitle" maxlength="80" autocomplete="off"></label>
        <label>Wo?<input type="text" id="eventPlace" maxlength="120" autocomplete="off"></label>
        <label class="stepper"><span>Ganztägig</span><input type="checkbox" class="switch" id="eventAllDay"></label>
        <div class="event-when"><span>Beginn</span><input type="date" id="eventStartDay" aria-label="Beginn, Tag" required><input type="time" id="eventStartTime" aria-label="Beginn, Uhrzeit"></div>
        <div class="event-when"><span>Ende</span><input type="date" id="eventEndDay" aria-label="Ende, Tag" required><input type="time" id="eventEndTime" aria-label="Ende, Uhrzeit"></div>
        <div><div class="eyebrow">Wer?</div><div class="person-chips">${users.map((u) => `<button type="button" class="person-chip" data-id="${u.id}" style="--tag-color:${u.color || "#fff"}" aria-pressed="${chosen.has(u.id) || u.id === me.id}"${u.id === (e ? users.find((x) => x.username === e.creator)?.id : me.id) ? " disabled" : ""}>${escapeHtml(u.username)}</button>`).join("")}</div></div>
        ${e ? `<button type="button" class="secondary danger-text" id="eventDelete">Termin löschen</button>` : ""}
        <p class="error-text hidden" id="eventError"></p>`,
      onSubmit: async () => {
        const error = document.getElementById("eventError");
        error.classList.add("hidden");
        modalSubmit.disabled = true;
        const allDay = f("AllDay").checked;
        const at = (which) => `${f(`${which}Day`).value}T${allDay ? "00:00" : f(`${which}Time`).value || "00:00"}`;
        const body = {
          title: f("Title").value, place: f("Place").value, all_day: allDay, start: at("Start"), end: at("End"),
          user_ids: [...modalBody.querySelectorAll('.person-chip[aria-pressed="true"]')].map((c) => Number(c.dataset.id)),
        };
        try {
          await api(e ? `/api/events/${e.id}` : "/api/events", e ? "PUT" : "POST", body);
          closeModal();
          month = new Date(day(body.start).getFullYear(), day(body.start).getMonth(), 1);
          picked = null;
          loaded = "";
          await load();
        } catch (err) {
          error.textContent = err.message;
          error.classList.remove("hidden");
        }
        modalSubmit.disabled = false;
      },
    });
    const f = (id) => document.getElementById(`event${id}`);
    const local = (which) => new Date(`${f(`${which}Day`).value}T${f(`${which}Time`).value || "00:00"}`);
    const set = (which, d) => { f(`${which}Day`).value = key(d); f(`${which}Time`).value = `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    f("Title").value = e?.title || "";
    f("Place").value = e?.place || "";
    f("AllDay").checked = !!e?.all_day;
    set("Start", new Date(start));
    set("End", new Date(e ? e.end : new Date(start).getTime() + 2 * 3600e3));
    if (e?.all_day) { f("StartTime").value = "18:00"; f("EndTime").value = "20:00"; }
    const showTimes = () => modalBody.querySelectorAll('input[type="time"]').forEach((i) => i.classList.toggle("hidden", f("AllDay").checked));
    f("AllDay").addEventListener("change", showTimes);
    showTimes();
    // Beginn verschoben: das Ende wandert um dieselbe Zeit mit
    let last = local("Start");
    ["StartDay", "StartTime"].forEach((id) => f(id).addEventListener("change", () => {
      const now = local("Start");
      if (Number.isNaN(+now)) return;
      set("End", new Date(+local("End") + (now - last)));
      last = now;
    }));
    modalBody.querySelector(".person-chips").addEventListener("click", (ev) => {
      const chip = ev.target.closest(".person-chip");
      if (chip) chip.setAttribute("aria-pressed", chip.getAttribute("aria-pressed") !== "true");
    });
    f("Delete")?.addEventListener("click", async () => {
      if (!(await showConfirm("Alle Eingeladenen bekommen Bescheid.", "Löschen", "Termin löschen?"))) return;
      await api(`/api/events/${e.id}`, "DELETE");
      closeModal();
      await load();
    });
  }

  const turn = (by) => {
    month = new Date(month.getFullYear(), month.getMonth() + by, 1);
    renderMonth();
    grid.animate({ opacity: [0, 1], transform: [`translateX(${by * 26}px)`, "none"] }, { duration: 320, easing: "cubic-bezier(.2,.9,.25,1)" });
  };
  document.getElementById("calPrev").addEventListener("click", () => turn(-1));
  document.getElementById("calNext").addEventListener("click", () => turn(1));
  title.addEventListener("click", () => { month = new Date(new Date().getFullYear(), new Date().getMonth(), 1); renderMonth(); });
  grid.addEventListener("click", (ev) => {
    const k = ev.target.closest("[data-day]")?.dataset.day;
    if (!k) return;
    picked = picked === k ? null : k;
    if (picked && day(picked).getMonth() !== month.getMonth()) month = new Date(day(picked).getFullYear(), day(picked).getMonth(), 1);
    renderMonth();
    renderList();
  });
  // Wischen blättert den Monat
  let from = null;
  grid.addEventListener("touchstart", (ev) => { from = ev.touches.length === 1 ? ev.touches[0] : null; }, { passive: true });
  grid.addEventListener("touchend", (ev) => {
    if (!from) return;
    const dx = ev.changedTouches[0].clientX - from.clientX, dy = ev.changedTouches[0].clientY - from.clientY;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.6 * Math.abs(dy)) turn(dx < 0 ? 1 : -1);
    from = null;
  }, { passive: true });
  document.getElementById("eventTasks").addEventListener("click", (ev) => { if (ev.target.closest("button")) goToScreen("tasks"); });
  document.addEventListener("taskschange", (ev) => { tasks = ev.detail; renderMonth(); renderList(); });
  document.getElementById("eventAll").addEventListener("click", () => { picked = null; renderMonth(); renderList(); });
  document.getElementById("addEventButton").addEventListener("click", () => edit(null));

  const refresh = () => { if (document.visibilityState === "visible") load().catch(() => {}); };
  document.addEventListener("visibilitychange", refresh);
  setInterval(refresh, 15000);
  renderMonth();
  fetchUsersAndMe().finally(refresh);
})();
