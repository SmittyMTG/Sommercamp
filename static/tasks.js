/* Aufgaben (siehe tasks.py): eigene zuerst, dann was andere haben oder noch frei ist.
   Der Kreis hakt ab. Fälliges steht auch im Kalender (events.js hört auf "taskschange"). */
(() => {
  const box = document.getElementById("taskList");
  const CHECK = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.500l4 4 8-9"/></svg>`;
  const DOTS = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.900"/><circle cx="12" cy="12" r="1.900"/><circle cx="19" cy="12" r="1.900"/></g></svg>`;
  const LOCK = `<svg class="ico" viewBox="0 0 24 24" aria-label="Privat"><rect x="5" y="10.500" width="14" height="10" rx="2.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/></svg>`;
  const DONE_ROWS = 5;
  let tasks = [];
  let loaded = "";
  let allDone = false;

  const today = () => new Date().toLocaleDateString("sv-SE");
  const day = (iso) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  function dueText(t) {
    const days = Math.round((day(t.due) - day(today())) / 864e5);
    if (days === 0) return "Heute";
    if (days === 1) return "Morgen";
    return day(t.due).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short", ...(Math.abs(days) > 300 ? { year: "numeric" } : {}) });
  }

  function row(t) {
    const el = document.createElement("article");
    el.className = `task${t.done ? " mine done" : ""}`;
    el.dataset.task = t.id;
    const late = t.due && !t.done && t.due < today();
    const meta = t.done ? (t.private ? LOCK : `<span>Erledigt von ${escapeHtml(t.done_by || "?")}</span>`)
      : `${t.due ? `<span class="${late ? "late" : ""}">${dueText(t)}</span>` : ""}${t.private ? LOCK : t.people.map((p) => nameTag(p.name)).join("")}`;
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
    const chosen = new Set(t?.people.map((p) => p.id));
    openModal({
      eyebrow: "Aufgabe",
      title: t ? "Aufgabe bearbeiten" : "Neue Aufgabe",
      submitLabel: t ? "Speichern" : "Erstellen",
      bodyHtml: `
        <label>Was?<input type="text" id="taskTitle" maxlength="120" autocomplete="off"></label>
        <label>Bis wann?<input type="date" id="taskDue"></label>
        ${!t || t.creator === me.username ? `<label class="stepper"><span>Nur für mich sichtbar</span><input type="checkbox" class="switch" id="taskPrivate"></label>` : ""}
        <div id="taskPeople"><div class="eyebrow">Wer?</div><div class="person-chips">${users.map((u) => `<button type="button" class="person-chip" data-id="${u.id}" style="--tag-color:${u.color || "#fff"}" aria-pressed="${chosen.has(u.id)}">${escapeHtml(u.username)}</button>`).join("")}</div></div>
        ${t ? `<button type="button" class="secondary danger-text" id="taskDelete">Aufgabe löschen</button>` : ""}`,
      onSubmit: async () => {
        await api(t ? `/api/tasks/${t.id}` : "/api/tasks", t ? "PUT" : "POST", {
          title: title.value, due: due.value || null, private: !!hidden?.checked,
          user_ids: hidden?.checked ? [] : [...modalBody.querySelectorAll('.person-chip[aria-pressed="true"]')].map((c) => Number(c.dataset.id)),
        });
        closeModal();
        await load();
      },
    });
    const title = document.getElementById("taskTitle"), due = document.getElementById("taskDue"), hidden = document.getElementById("taskPrivate");
    title.value = t?.title || "";
    due.value = t?.due || "";
    const showPeople = () => document.getElementById("taskPeople").classList.toggle("hidden", !!hidden?.checked);
    if (hidden) { hidden.checked = !!t?.private; hidden.addEventListener("change", showPeople); }
    showPeople();
    modalBody.querySelector(".person-chips").addEventListener("click", (e) => {
      const chip = e.target.closest(".person-chip");
      if (chip) chip.setAttribute("aria-pressed", chip.getAttribute("aria-pressed") !== "true");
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
