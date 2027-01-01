/* Aufgaben (siehe tasks.py): eigene zuerst, dann was jeder übernehmen kann oder andere haben.
   Listen klappen auf der Seite auf, darin sieht jede Person der Liste alles. Was einem darin
   zugewiesen ist, steht zusätzlich oben. Der Kreis hakt ab, Antippen öffnet. Fälliges steht auch im Kalender (events.js hört auf "taskschange"). */
(() => {
  const box = document.getElementById("taskList");
  const CHECK = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.500l4 4 8-9"/></svg>`;
  const CALENDAR = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.500" width="16" height="15" rx="3.500"/><path d="M4 10.500h16M8.500 3.500v4M15.500 3.500v4"/></svg>`;
  const BELL = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15zM10 20.500a2.200 2.200 0 0 0 4 0"/></svg>`;
  const PERSON = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.500 20.500a7.500 7.500 0 0 1 15 0"/></svg>`;
  const FOLDER = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.500 8a2.500 2.500 0 0 1 2.500-2.500h3.200l2.300 2.500H18a2.500 2.500 0 0 1 2.500 2.500v6A2.500 2.500 0 0 1 18 19H6a2.500 2.500 0 0 1-2.500-2.500z"/></svg>`;
  const CHEVRON = `<svg class="ico fold-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5.500 6.500 6.500L9 18.500"/></svg>`;
  const DONE_ROWS = 5;
  const FACES = 5; // mehr passen nicht in den Knopf
  let tasks = [];
  let lists = [];
  let loaded = "";
  const allDone = new Set(); // IDs der Listen, 0 für alles ohne Liste
  let openLists = new Set();
  try { openLists = new Set(JSON.parse(localStorage.getItem("openTaskLists")) || []); } catch (err) { /* privater Modus */ }

  const today = () => new Date().toLocaleDateString("sv-SE");
  const day = (iso) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  function dayText(iso) {
    const days = Math.round((day(iso) - day(today())) / 864e5);
    if (days === 0) return "Heute";
    if (days === 1) return "Morgen";
    return day(iso).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short", ...(Math.abs(days) > 300 ? { year: "numeric" } : {}) });
  }
  const timeText = (iso) => `${dayText(iso)}, ${iso.slice(11, 16)}`;

  // within: Die Zeile steht schon in ihrer Liste, dann braucht es den Namen nicht
  function row(t, within) {
    const el = document.createElement("article");
    el.className = `task${t.done ? " mine done" : ""}`;
    el.dataset.task = t.id;
    const late = t.due && !t.done && t.due < today();
    const meta = t.done ? (t.private ? "" : `<span>Erledigt von ${escapeHtml(t.done_by || "?")}</span>`)
      : `${t.due ? `<span class="${late ? "late" : ""}">${dayText(t.due)}</span>` : ""}${t.remind_at ? `<span class="task-bell">${BELL}${timeText(t.remind_at)}</span>` : ""}${t.list && !within ? `<span class="task-bell">${FOLDER}${escapeHtml(t.list)}</span>` : ""}${t.private || within?.people.length === 1 ? "" : t.people.map((p) => nameTag(p.name)).join("")}`;
    el.innerHTML = `
      <button type="button" class="task-check" role="checkbox" aria-checked="${t.done}" aria-label="Erledigt"><span class="poll-check">${CHECK}</span></button>
      <div class="task-text"><b>${t.can_edit ? `<button type="button" class="task-open" aria-haspopup="dialog"></button>` : ""}</b>${meta ? `<div class="task-meta">${meta}</div>` : ""}<p class="error-text hidden" role="status"></p></div>
      ${!t.done && !t.private && !t.mine && !t.people.length && !(within?.people.length === 1) ? `<button type="button" class="secondary compact" data-mine="true">Übernehmen</button>` : ""}
      ${!t.done && !t.private && t.mine && !t.can_edit ? `<button type="button" class="secondary compact" data-mine="false">Abgeben</button>` : ""}`;
    (el.querySelector(".task-open") || el.querySelector("b")).textContent = t.title;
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
    el.querySelector(".task-open")?.addEventListener("click", () => edit(t));
    return el;
  }

  function group(title, rows) {
    if (!rows.length) return [];
    const heading = document.createElement("h3");
    heading.className = "home-section";
    heading.textContent = title;
    const card = document.createElement("div");
    card.className = "card group";
    card.append(...rows.map((t) => row(t)));
    return [heading, card];
  }

  // Von Erledigtem nur das Neueste, der Rest auf Wunsch
  function doneRows(done, id) {
    if (done.length <= DONE_ROWS) return [done, []];
    const more = document.createElement("button");
    more.type = "button";
    more.className = "link-button";
    more.textContent = allDone.has(id) ? "Weniger anzeigen" : `Alle ${done.length} anzeigen`;
    more.addEventListener("click", () => { if (!allDone.delete(id)) allDone.add(id); render(); });
    return [allDone.has(id) ? done : done.slice(0, DONE_ROWS), [more]];
  }

  function listCard(l) {
    const inside = tasks.filter((t) => t.list_id === l.id);
    const still = inside.filter((t) => !t.done);
    const others = l.people.filter((p) => p.name !== cachedMe?.username).map((p) => p.name);
    const el = document.createElement("div");
    el.className = "card group fold task-list";
    el.dataset.list = l.id;
    el.innerHTML = `
      <button type="button" class="group-row clickable fold-toggle" aria-controls="taskList${l.id}">${FOLDER}<span><b></b><small></small></span>${CHEVRON}</button>
      <div class="fold-body" id="taskList${l.id}"><div class="task-list-rows">
        <div class="task-list-foot"><button type="button" class="secondary compact" data-add>＋ Aufgabe</button>${l.can_edit ? `<button type="button" class="secondary compact" data-edit>Liste bearbeiten</button>` : ""}</div></div></div>`;
    el.querySelector("b").textContent = l.name;
    el.querySelector("small").textContent = `${still.length ? `${still.length} offen` : inside.length ? "Alles erledigt" : "Leer"} · ${others.length ? others.join(", ") : "Privat"}`;
    const [done, more] = doneRows(inside.filter((t) => t.done), l.id);
    el.querySelector(".task-list-rows").prepend(...[...still, ...done].map((t) => row(t, l)), ...more);
    const show = () => {
      const open = openLists.has(l.id);
      el.classList.toggle("open", open);
      el.querySelector(".fold-toggle").setAttribute("aria-expanded", open);
      el.querySelector(".fold-body").inert = !open;
    };
    show();
    el.querySelector(".fold-toggle").addEventListener("click", () => { rememberOpen(l.id, !openLists.has(l.id)); show(); });
    el.querySelector("[data-add]").addEventListener("click", () => edit(null, l.id));
    el.querySelector("[data-edit]")?.addEventListener("click", () => editList(l));
    return el;
  }

  function rememberOpen(id, open) {
    if (open) openLists.add(id); else openLists.delete(id);
    try { localStorage.setItem("openTaskLists", JSON.stringify([...openLists])); } catch (err) { /* privater Modus */ }
  }

  function listSection() {
    const heading = document.createElement("div");
    heading.className = "view-heading-row";
    heading.innerHTML = `<h3 class="home-section">Listen</h3><button type="button" class="secondary compact" id="addTaskList">＋ Liste</button>`;
    heading.querySelector("button").addEventListener("click", () => editList(null));
    return [heading, ...lists.map(listCard)];
  }

  function render() {
    const loose = tasks.filter((t) => !t.list_id);
    const still = loose.filter((t) => !t.done);
    const [done, more] = doneRows(loose.filter((t) => t.done), 0);
    // Was in einer Liste nur für mich liegt, ist ohnehin alles meins und stünde sonst doppelt da
    const alone = new Set(lists.filter((l) => l.people.length === 1).map((l) => l.id));
    const parts = [
      ...group("Für dich", tasks.filter((t) => !t.done && t.mine && !alone.has(t.list_id))),
      ...listSection(),
      ...group("Wer will?", still.filter((t) => !t.mine && !t.people.length)),
      ...group("Bei anderen", still.filter((t) => !t.mine && t.people.length)),
      ...group("Erledigt", done),
      ...more,
    ];
    box.replaceChildren(...parts);
    if (!tasks.length && !lists.length) box.insertAdjacentHTML("beforeend", `<div class="empty-state"><p>Noch keine Aufgaben.</p></div>`);
  }

  async function load() {
    const [fresh, freshLists] = await Promise.all([api("/api/tasks"), api("/api/tasks/lists")]);
    const signature = JSON.stringify([fresh, freshLists]) + today();
    if (signature === loaded) return;
    loaded = signature;
    tasks = fresh;
    lists = freshLists;
    render();
    document.dispatchEvent(new CustomEvent("taskschange", { detail: tasks.filter((t) => t.due && !t.done) }));
  }

  async function edit(t, intoList = null) {
    const { users, me } = await fetchUsersAndMe();
    let listId = t ? t.list_id : intoList;
    // Neu ist immer nur man selbst eingetragen, auch in einer Liste
    const chosen = new Set(t && !t.private ? t.people.map((p) => p.id) : [me.id]);
    const available = () => { const l = lists.find((x) => x.id === listId); return l ? users.filter((u) => l.people.some((p) => p.id === u.id)) : users; };
    const own = !t || t.creator === me.username;
    let regrouped = !t;
    const option = (key, icon) => `<button type="button" class="secondary compact" data-panel="${key}" aria-expanded="false" aria-controls="task${key}">${icon}<span></span></button>`;
    openModal({
      eyebrow: "Aufgabe",
      title: t ? "Aufgabe bearbeiten" : "Neue Aufgabe",
      submitLabel: t ? "Speichern" : "Erstellen",
      bodyHtml: `
        <label>Was?<input type="text" id="taskTitle" maxlength="120" autocomplete="off"></label>
        <div class="task-options">${option("Deadline", CALENDAR)}${option("Reminder", BELL)}${option("People", "")}${own && lists.length ? option("Lists", FOLDER) : ""}</div>
        <div id="taskDeadline" class="task-panel hidden"><input type="date" id="taskDue" aria-label="Deadline"></div>
        <div id="taskReminder" class="task-panel event-when hidden"><input type="date" id="taskRemindDay" aria-label="Reminder, Tag"><input type="time" id="taskRemindTime" aria-label="Reminder, Uhrzeit"></div>
        <div id="taskPeople" class="task-panel person-chips hidden"></div>
        <div id="taskLists" class="task-panel person-chips hidden"></div>
        ${t ? `<button type="button" class="secondary danger-text" id="taskDelete">Aufgabe löschen</button>` : ""}`,
      onSubmit: async () => {
        const people = picked();
        // Nur man selbst heißt privat. Eine gemeinsame, die man bloß übernommen hat, bleibt beim
        // Speichern gemeinsam, solange niemand die Auswahl anfasst.
        const hidden = own && !listId && (regrouped ? people.length === 1 && people[0] === me.id : t.private);
        await api(t ? `/api/tasks/${t.id}` : "/api/tasks", t ? "PUT" : "POST", {
          title: title.value, due: due.value || null, remind_at: remindAt(), private: hidden, list_id: listId, user_ids: hidden ? [] : people,
        });
        closeModal();
        if (listId) rememberOpen(listId, true);
        await load();
      },
    });
    const [title, due, remindDay, remindTime] = ["taskTitle", "taskDue", "taskRemindDay", "taskRemindTime"].map((id) => document.getElementById(id));
    const buttons = [...modalBody.querySelectorAll("[data-panel]")];
    const picked = () => available().map((u) => u.id).filter((id) => chosen.has(id));
    function showChips() {
      const chip = (attr, text, color, on) => `<button type="button" class="person-chip" ${attr} style="--tag-color:${color}" aria-pressed="${on}">${escapeHtml(text)}</button>`;
      document.getElementById("taskPeople").innerHTML = available().map((u) => chip(`data-id="${u.id}"`, u.username, u.color || "#fff", chosen.has(u.id))).join("");
      document.getElementById("taskLists").innerHTML = [{ id: "", name: "Keine" }, ...lists].map((l) => chip(`data-list="${l.id}"`, l.name, "#fff", (listId || "") === l.id)).join("");
    }
    const remindAt = () => (remindDay.value ? `${remindDay.value}T${remindTime.value || "09:00"}` : null);
    // Die Gesichter stehen im Knopf selbst. Ohne Auswahl sehen sie alle, das muss man dem Knopf ansehen.
    function showWho() {
      const names = users.filter((u) => picked().includes(u.id)).map((u) => u.username);
      const b = buttons.find((x) => x.dataset.panel === "People");
      const faces = names.length > FACES ? names.slice(0, FACES - 1) : names;
      b.innerHTML = names.length ? `<span>Wer</span><span class="poll-faces">${faces.map((n) => avatarCircleHtml(n, 24)).join("")}</span>${names.length > faces.length ? `<span>+${names.length - faces.length}</span>` : ""}` : `${PERSON}<span>Wer will</span>`;
      b.setAttribute("aria-label", names.length ? `Wer: ${names.join(", ")}` : "Wer will");
    }
    // Zugeklappt zeigt der Knopf, was dahinter eingestellt ist
    function label() {
      const texts = { Deadline: due.value && dayText(due.value), Reminder: remindAt() && timeText(remindAt()), Lists: lists.find((l) => l.id === listId)?.name };
      showWho();
      for (const b of buttons) {
        const key = b.dataset.panel;
        if (key === "People") continue;
        const name = key === "Lists" ? "Liste" : key;
        b.querySelector("span").textContent = texts[key] || name;
        b.classList.toggle("set", !!texts[key]);
        b.setAttribute("aria-label", texts[key] ? `${name}: ${texts[key]}` : name);
      }
    }
    title.value = t?.title || "";
    due.value = t?.due || "";
    [remindDay.value, remindTime.value] = t?.remind_at?.split("T") || ["", ""];
    showChips();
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
      const id = Number(chip.dataset.id);
      if (!chosen.delete(id)) chosen.add(id);
      chip.setAttribute("aria-pressed", chosen.has(id));
      regrouped = true;
      label();
    });
    document.getElementById("taskLists").addEventListener("click", (e) => {
      const chip = e.target.closest(".person-chip");
      if (!chip) return;
      const before = listId;
      listId = Number(chip.dataset.list) || null;
      // Aus der Liste heraus erst einmal privat, sonst sähe sie plötzlich die ganze Gruppe
      if (before && !listId) { chosen.clear(); chosen.add(me.id); regrouped = true; }
      showChips();
      label();
    });
    document.getElementById("taskDelete")?.addEventListener("click", async () => {
      if (!(await showConfirm("Sie ist dann für alle weg.", "Löschen", "Aufgabe löschen?"))) return;
      await api(`/api/tasks/${t.id}`, "DELETE");
      closeModal();
      await load();
    });
  }

  async function editList(l) {
    const { users, me } = await fetchUsersAndMe();
    const chosen = new Set(l ? l.people.map((p) => p.id) : [me.id]);
    const owner = l ? users.find((u) => u.username === l.creator)?.id : me.id;
    openModal({
      eyebrow: "Liste",
      title: l ? "Liste bearbeiten" : "Neue Liste",
      submitLabel: l ? "Speichern" : "Erstellen",
      bodyHtml: `
        <label>Name<input type="text" id="taskListName" maxlength="40" autocomplete="off"></label>
        <div><div class="eyebrow">Wer?</div><div class="person-chips" id="taskListPeople"><button type="button" class="person-chip" data-everyone style="--tag-color:#fff">Alle</button>${users.map((u) => `<button type="button" class="person-chip" data-id="${u.id}" style="--tag-color:${u.color || "#fff"}" aria-pressed="${chosen.has(u.id)}"${u.id === owner ? " disabled" : ""}>${escapeHtml(u.username)}</button>`).join("")}</div></div>
        ${l ? `<button type="button" class="secondary danger-text" id="taskListDelete">Liste löschen</button>` : ""}`,
      onSubmit: async () => {
        const saved = await api(l ? `/api/tasks/lists/${l.id}` : "/api/tasks/lists", l ? "PUT" : "POST", { name: document.getElementById("taskListName").value, user_ids: chips().filter(isOn).map((c) => Number(c.dataset.id)) });
        if (!l) rememberOpen(saved.id, true);
        closeModal();
        await load();
      },
    });
    const box = document.getElementById("taskListPeople"), everyone = box.querySelector("[data-everyone]");
    const chips = () => [...box.querySelectorAll("[data-id]")];
    const isOn = (chip) => chip.getAttribute("aria-pressed") === "true";
    document.getElementById("taskListName").value = l?.name || "";
    everyone.setAttribute("aria-pressed", chips().every(isOn));
    box.addEventListener("click", (e) => {
      const chip = e.target.closest(".person-chip");
      if (!chip) return;
      const on = !isOn(chip);
      (chip === everyone ? chips().filter((c) => !c.disabled) : [chip]).forEach((c) => c.setAttribute("aria-pressed", on));
      everyone.setAttribute("aria-pressed", chips().every(isOn));
    });
    document.getElementById("taskListDelete")?.addEventListener("click", async () => {
      if (!(await showConfirm("Die Aufgaben darin sind dann auch weg.", "Löschen", "Liste löschen?"))) return;
      await api(`/api/tasks/lists/${l.id}`, "DELETE");
      rememberOpen(l.id, false);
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
