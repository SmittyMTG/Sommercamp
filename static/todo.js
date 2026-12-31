/* "Zu erledigen" auf Home. Jede Funktion meldet ihre Aufgaben mit todos.set(gruppe, [...]),
   eine leere Liste räumt sie weg. later: true gibt der Zeile ein Kreuz, das sie eine Woche
   ausblendet. Reihenfolge: erst was andere von einem brauchen, dann das eigene Einrichten. */
const todos = (() => {
  const ORDER = ["events", "polls", "install", "notify", "photo"];
  const PAUSE = 7 * 864e5;
  const ICONS = {
    events: `<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 9.8h17M8 3v4M16 3v4"/>`,
    polls: `<path d="M5 20V11M12 20V4M19 20v-6"/>`,
    install: `<rect x="6.500" y="2.500" width="11" height="19" rx="2.800"/><path d="M12 7v7M9 11.200l3 3 3-3M10.500 18.300h3"/>`,
    notify: `<path d="M6 10a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7zM10 20.500a2.200 2.200 0 0 0 4 0"/>`,
    photo: `<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-4 3.7-6 7.5-6s6.700 2 7.500 6"/>`,
  };
  const svg = (paths) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
  const box = document.getElementById("homeTodos");
  const list = document.getElementById("homeTodoList");
  const groups = {};

  const paused = (id) => Date.now() - Number(localStorage.getItem(`todoLater:${id}`) || 0) < PAUSE;

  function render() {
    const items = ORDER.flatMap((g) => (groups[g] || []).map((item) => ({ ...item, group: g }))).filter((i) => !i.later || !paused(i.group));
    box.classList.toggle("hidden", !items.length);
    list.replaceChildren(...items.map((item) => {
      const row = document.createElement("div");
      row.className = "todo-row";
      row.innerHTML = `<button type="button" class="group-row clickable" data-todo="${item.group}">${item.picture ? `<img class="event-thumb" src="${escapeHtml(item.picture)}" alt="">` : svg(ICONS[item.group])}<span><b></b><small></small></span>${item.later ? "" : svg(`<path d="M9 5l7 7-7 7"/>`)}</button>
        ${item.later ? `<button type="button" class="icon-button" aria-label="Später">${svg(`<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>`)}</button>` : ""}`;
      row.querySelector("b").textContent = item.title;
      row.querySelector("small").textContent = item.text;
      row.firstElementChild.addEventListener("click", item.open);
      row.querySelector(".icon-button")?.addEventListener("click", () => {
        localStorage.setItem(`todoLater:${item.group}`, Date.now());
        render();
      });
      return row;
    }));
  }

  return {
    set(group, items) {
      const signature = (l) => JSON.stringify((l || []).map((i) => [i.title, i.text, i.picture]));
      const same = signature(groups[group]) === signature(items);
      groups[group] = items;
      if (!same) render();
    },
  };
})();
