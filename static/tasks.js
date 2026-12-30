/* Aufgaben (siehe tasks.py): eigene zuerst, dann was andere haben oder noch frei ist.
   Der Kreis hakt ab. Fälliges steht auch im Kalender (events.js hört auf "taskschange"). */
(() => {
  const box = document.getElementById("taskList");
  const CHECK = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.500l4 4 8-9"/></svg>`;
  const DOTS = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.900"/><circle cx="12" cy="12" r="1.900"/><circle cx="19" cy="12" r="1.900"/></g></svg>`;
  const LOCK = `<svg class="ico" viewBox="0 0 24 24" aria-label="Privat"><rect x="5" y="10.500" width="14" height="10" rx="2.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/></svg>`;
  const CALENDAR = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.500" width="16" height="15" rx="3.500"/><path d="M4 10.500h16M8.500 3.500v4M15.500 3.500v4"/></svg>`;
  const BELL = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15zM10 20.500a2.200 2.200 0 0 0 4 0"/></svg>`;
  const PERSON = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.500 20.500a7.500 7.500 0 0 1 15 0"/></svg>`;
  const DONE_ROWS = 5;
  let tasks = [];
  let loaded = "";
  let allDone = false;

  const today = () => new Date().toLocaleDateString("sv-SE");
  const day = (iso) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  function dayText(iso) {
    const days = Math.round((day(iso) - day(today())) / 864e5);
    if (days === 0) return "Heute";
    if (days === 1) return "Morgen";
    return day(iso).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short", ...(Math.abs(days) > 300 ? { year: "numeric" } : {}) });
  }
  const timeText = (iso) => `${dayText(iso)}, ${iso.slice(11, 16)}`;

  function row(t) {
    const el = document.createElement("article");
    el.className = `task${t.done ? " mine done" : ""}`;
    el.dataset.task = t.id;
    const late = t.due && !t.done && t.due < today();
    const meta = t.done ? (t.private ? LOCK : `<span>Erledigt von ${escapeHtml(t.done_by || "?")}</span>`)
      : `${t.due ? `<span class="${late ? "late" : ""}">${dayText(t.due)}</span>` : ""}${t.remind_at ? `<span class="task-bell">${BELL}${timeText(t.remind_at)}</span>` : ""}${t.private ? LOCK : t.people.map((p) => nameTag(p.name)).join("")}`;
    el.innerHTML = `
      <button type="button" class="task-check" role="checkbox" aria-checked="${t.done}" aria-label="Erledigt"><span class="poll-check">${CHECK}</span></button>
      <div class="task-text"><b></b>${meta ? `<div class="task-meta">${meta}</div>` : ""}<p class="error-text hidden" role="status"></p></div>
      ${!t.done && !t.private && !t.mine && !t.people.length ? `<button type="button" class="secondary compact" data-mine="true">Übernehmen</button>` : ""}
      ${!t.done && !t.private && t.mine && !t.can_edit ? `<button type="button" class="secondary compact" data-mine="false">Abgeben</button>` : ""}
      ${t.can_edit ? `<button type="button" class="icon-button poll-menu" aria-label="Aufgabe bearbeiten">${DOTS}</button>` : ""}`;
    el.querySelector("b").textContent = t.title;
    const act = async (path) => {
      try {
        await api(path, "PUT");
        await load();
      } catch (err) {
        const note = el.querySelector(".error-text");
        note.textContent = err.message;
        note.classList.remove("hidden");
      }
    };
    el.querySelector(".task-check").addEventListener("click", () => {
      el.classList.toggle("mine", !t.done); // Haken sofort zeigen, nicht erst nach der Antwort
      act(`/api/tasks/${t.id}/done?done=${!t.done}`).finally(() => { if (el.isConnected) el.classList.toggle("mine", t.done); });
    });
    el.querySelector("[data-mine]")?.addEventListener("click", (e) => act(`/api/tasks/${t.id}/mine?mine=${e.currentTarget.dataset.mine}`));
    el.querySelector(".poll-menu")?.addEventListener("click", () => edit(t));
    return el;
  }

  function group(title, rows) {
    if (!rows.length) return [];
    const heading = document.createElement("h3");
    heading.className = "home-section";
    heading.textContent = title;
    const card = document.createElement("div");
    card.className = "card group";
    card.append(...rows.map(row));
    return [heading, card];
  }

  function render() {
    const still = tasks.filter((t) => !t.done), done = tasks.filter((t) => t.done);
    const parts = [
      ...group("Für dich", still.filter((t) => t.mine)),
      ...group("Noch frei", still.filter((t) => !t.mine && !t.people.length)),
      ...group("Bei anderen", still.filter((t) => !t.mine && t.people.length)),
      ...group("Erledigt", allDone ? done : done.slice(0, DONE_ROWS)),
    ];
    if (done.length > DONE_ROWS) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "link-button";
      more.textContent = allDone ? "Weniger anzeigen" : `Alle ${done.length} anzeigen`;
      more.addEventListener("click", () => { allDone = !allDone; render(); });
      parts.push(more);
    }
    box.replaceChildren(...parts);
    if (!parts.length) box.innerHTML = `<div class="empty-state"><p>Noch keine Aufgaben.</p></div>`;
  }

  async function load() {
    const fresh = await api("/api/tasks");
    const signature = JSON.stringify(fresh) + today();
    if (signature === loaded) return;
    loaded = signature;
    tasks = fresh;
    render();
    document.dispatchEvent(new CustomEvent("taskschange", { detail: tasks.filter((t) => t.due && !t.done) }));
  }

  async function edit(t) {
    const { users, me } = await fetchUsersAndMe();
    // Neu ist eine Aufgabe erst einmal nur für einen selbst
    const chosen = new Set(!t || t.private ? [me.id] : t.people.map((p) => p.id));
    const own = !t || t.creator === me.username;
    let regrouped = !t;
    const option = (key, icon) => `<button type="button" class="secondary compact" data-panel="${key}" aria-expanded="false" aria-controls="task${key}">${icon}<span></span></button>`;
    openModal({
      eyebrow: "Aufgabe",
      title: t ? "Aufgabe bearbeiten" : "Neue Aufgabe",
      submitLabel: t ? "Speichern" : "Erstellen",
      bodyHtml: `
        <label>Was?<input type="text" id="taskTitle" maxlength="120" autocomplete="off"></label>
        <div class="task-options">${option("Deadline", CALENDAR)}${option("Reminder", BELL)}${option("People", PERSON)}</div>
        <div id="taskDeadline" class="task-panel hidden"><input type="date" id="taskDue" aria-label="Deadline"></div>
        <div id="taskReminder" class="task-panel event-when hidden"><input type="date" id="taskRemindDay" aria-label="Reminder, Tag"><input type="time" id="taskRemindTime" aria-label="Reminder, Uhrzeit"></div>
        <div id="taskPeople" class="task-panel person-chips hidden">${users.map((u) => `<button type="button" class="person-chip" data-id="${u.id}" style="--tag-color:${u.color || "#fff"}" aria-pressed="${chosen.has(u.id)}">${escapeHtml(u.username)}</button>`).join("")}</div>
        ${t ? `<button type="button" class="secondary danger-text" id="taskDelete">Aufgabe löschen</button>` : ""}`,
      onSubmit: async () => {
        const people = picked();
        // Nur man selbst heißt privat. Eine gemeinsame, die man bloß übernommen hat, bleibt beim
        // Speichern gemeinsam, solange niemand die Auswahl anfasst.
        const hidden = own && (regrouped ? people.length === 1 && people[0] === me.id : t.private);
        await api(t ? `/api/tasks/${t.id}` : "/api/tasks", t ? "PUT" : "POST", {
          title: title.value, due: due.value || null, remind_at: remindAt(), private: hidden, user_ids: hidden ? [] : people,
        });
        closeModal();
        await load();
      },
    });
    const [title, due, remindDay, remindTime] = ["taskTitle", "taskDue", "taskRemindDay", "taskRemindTime"].map((id) => document.getElementById(id));
    const buttons = [...modalBody.querySelectorAll("[data-panel]")];
    const picked = () => [...modalBody.querySelectorAll('.person-chip[aria-pressed="true"]')].map((c) => Number(c.dataset.id));
    const remindAt = () => (remindDay.value ? `${remindDay.value}T${remindTime.value || "09:00"}` : null);
    function who() {
      const names = users.filter((u) => picked().includes(u.id)).map((u) => (u.id === me.id ? "ich" : u.username));
      if (!names.length) return "frei";
      if (names.length === users.length && names.length > 1) return "alle";
      return names[0] + (names.length > 1 ? ` +${names.length - 1}` : "");
    }
    // Zugeklappt zeigt der Knopf, was dahinter eingestellt ist
    function label() {
      const texts = { Deadline: due.value && dayText(due.value), Reminder: remindAt() && timeText(remindAt()), People: `Wer: ${who()}` };
      for (const b of buttons) {
        const key = b.dataset.panel;
        b.querySelector("span").textContent = texts[key] || key;
        b.classList.toggle("set", key !== "People" && !!texts[key]);
        if (key !== "People") b.setAttribute("aria-label", texts[key] ? `${key}: ${texts[key]}` : key);
      }
    }
    title.value = t?.title || "";
    due.value = t?.due || "";
    [remindDay.value, remindTime.value] = t?.remind_at?.split("T") || ["", ""];
    label();
    buttons.forEach((b) => b.addEventListener("click", () => {
      const open = b.getAttribute("aria-expanded") !== "true";
      for (const other of buttons) {
        const show = other === b && open;
        other.setAttribute("aria-expanded", show);
        const panel = document.getElementById(other.getAttribute("aria-controls"));
        panel.classList.toggle("hidden", !show);
        // Ein halb getipptes Datum blockiert sonst zugeklappt das Speichern, ohne dass man sieht warum
        if (!show) panel.querySelectorAll("input").forEach((i) => { if (i.validity.badInput) i.value = ""; });
      }
    }));
    due.addEventListener("change", label);
    remindDay.addEventListener("change", () => {
      remindTime.value = remindDay.value ? remindTime.value || "09:00" : "";
      label();
    });
    remindTime.addEventListener("change", () => {
      // Nur eine Uhrzeit gewählt: die nächste, die kommt
      if (remindTime.value && !remindDay.value) {
        const next = new Date();
        if (remindTime.value <= next.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })) next.setDate(next.getDate() + 1);
        remindDay.value = next.toLocaleDateString("sv-SE");
      }
      label();
    });
    document.getElementById("taskPeople").addEventListener("click", (e) => {
      const chip = e.target.closest(".person-chip");
      if (!chip) return;
      chip.setAttribute("aria-pressed", chip.getAttribute("aria-pressed") !== "true");
      regrouped = true;
      label();
    });
    document.getElementById("taskDelete")?.addEventListener("click", async () => {
      if (!(await showConfirm("Sie ist dann für alle weg.", "Löschen", "Aufgabe löschen?"))) return;
      await api(`/api/tasks/${t.id}`, "DELETE");
      closeModal();
      await load();
    });
  }

  document.getElementById("addTaskButton").addEventListener("click", () => edit(null));
  const refresh = () => { if (document.visibilityState === "visible") load().catch(() => {}); };
  document.addEventListener("visibilitychange", refresh);
  setInterval(refresh, 15000);
  fetchUsersAndMe().finally(refresh);
})();
