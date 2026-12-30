/* Umfragen (siehe polls.py): Antippen stimmt sofort ab, noch einmal tippen nimmt die
   Stimme zurück. Karten werden beim Aktualisieren angepasst statt neu gebaut, damit
   die Balken gleiten und nichts springt. */
(() => {
  const list = document.getElementById("pollList");
  const CHECK = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.500l4 4 8-9"/></svg>`;
  const DOTS = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.900"/><circle cx="12" cy="12" r="1.900"/><circle cx="19" cy="12" r="1.900"/></g></svg>`;
  const cards = new Map();
  const search = document.getElementById("pollSearch");
  const INDEX_ROWS = 5;
  let wholeIndex = false;
  let indexShown = "";
  let polls = [];
  let busy = 0;

  const limitText = (p) => p.max_choices === 1 ? "Eine Antwort" : p.max_choices ? `Bis zu ${p.max_choices} Antworten` : "Beliebig viele Antworten";

  const dayText = (p) => new Date(p.created_at).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" });

  // "Käse" findet man auch mit "kase", die Reihenfolge der Wörter ist egal
  const plain = (text) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ß/g, "ss");
  function matches(p, words) {
    const text = plain([p.question, p.creator, ...p.options.map((o) => o.text)].join(" "));
    return words.every((w) => text.includes(w));
  }

  // Inhaltsverzeichnis: Antippen springt zur Karte darunter, die Suche filtert beides
  function renderIndex() {
    const words = plain(search.value).split(/\s+/).filter(Boolean);
    const hits = polls.filter((p) => matches(p, words));
    const visibleIds = new Set(hits.map((p) => p.id));
    for (const [id, card] of cards) card.classList.toggle("hidden", !visibleIds.has(id));
    document.getElementById("pollIndex").classList.toggle("hidden", polls.length < 2);
    document.getElementById("pollNoHit").classList.toggle("hidden", hits.length > 0);
    const rows = wholeIndex || words.length ? hits : hits.slice(0, INDEX_ROWS);
    const html = rows.map((p) => `<button type="button" class="group-row clickable" data-poll="${p.id}"><span><b>${escapeHtml(p.question)}</b>
      <small>${dayText(p)} · ${p.closed ? "Beendet" : p.voted ? "Abgestimmt" : `<em>Deine Stimme fehlt</em>`}</small></span></button>`).join("");
    if (html !== indexShown) {
      indexShown = html;
      const box = document.getElementById("pollIndexList");
      box.innerHTML = html;
      box.classList.toggle("hidden", !html);
    }
    const more = document.getElementById("pollIndexMore");
    more.classList.toggle("hidden", words.length > 0 || hits.length <= INDEX_ROWS);
    more.textContent = wholeIndex ? "Weniger anzeigen" : `Alle ${hits.length} anzeigen`;
  }
  search.addEventListener("input", renderIndex);
  document.getElementById("pollIndexMore").addEventListener("click", () => { wholeIndex = !wholeIndex; renderIndex(); });
  document.getElementById("pollIndexList").addEventListener("click", (e) => {
    const id = e.target.closest("[data-poll]")?.dataset.poll;
    if (id) cards.get(Number(id))?.scrollIntoView({ block: "center", behavior: "smooth" });
  });

  const face = (name) => USER_AVATARS[name] ? avatarCircleHtml(name, 24)
    : `<span class="poll-face" style="--tag-color:${USER_COLORS[name] || "#fff"}">${initial(name)}</span>`;

  function build(p) {
    const card = document.createElement("article");
    card.className = "card poll";
    card.innerHTML = `
      <div class="poll-head"><h3></h3>${p.can_edit ? `<button type="button" class="icon-button poll-menu" aria-label="Umfrage verwalten">${DOTS}</button>` : ""}</div>
      <p class="poll-meta">${nameTag(p.creator)}<span></span></p>
      <div class="poll-options">${p.options.map((o) => `
        <button type="button" class="poll-option" data-id="${o.id}" aria-pressed="false">
          <i class="poll-fill"></i><i class="poll-check${p.max_choices === 1 ? "" : " many"}">${CHECK}</i>
          <span>${escapeHtml(o.text)}</span><span class="poll-faces"></span><b></b>
        </button>`).join("")}</div>
      <p class="poll-note error-text hidden" role="status"></p>
      <button type="button" class="home-more poll-who">Wer hat was gewählt?</button>`;
    card.querySelector("h3").textContent = p.question;
    card.querySelector(".poll-options").addEventListener("click", (e) => {
      const button = e.target.closest(".poll-option");
      if (button) vote(p.id, Number(button.dataset.id));
    });
    card.querySelector(".poll-who").addEventListener("click", () => showVoters(p.id));
    card.querySelector(".poll-menu")?.addEventListener("click", () => manage(p.id));
    return card;
  }

  function update(card, p) {
    card.classList.toggle("closed", p.closed);
    card.querySelector(".poll-meta>span:last-child").textContent = [p.imported && `Aus WhatsApp, ${dayText(p)}`, p.closed ? "Beendet" : limitText(p)].filter(Boolean).join(" · ");
    p.options.forEach((o) => {
      const row = card.querySelector(`[data-id="${o.id}"]`);
      row.classList.toggle("mine", o.mine);
      row.setAttribute("aria-pressed", o.mine);
      row.disabled = p.closed;
      row.style.setProperty("--share", p.voters ? o.voters.length / p.voters : 0);
      row.querySelector("b").textContent = o.voters.length || "";
      const faces = o.voters.slice(-3).map(face).join("");
      const box = row.querySelector(".poll-faces");
      if (box.dataset.faces !== faces) { box.dataset.faces = faces; box.innerHTML = faces; }
    });
    const total = p.voters + p.missing.length;
    card.querySelector(".poll-who").textContent = `${p.voters} von ${total} haben abgestimmt`;
  }

  function render() {
    const seen = new Set();
    polls.forEach((p, i) => {
      seen.add(p.id);
      if (!cards.has(p.id)) cards.set(p.id, build(p));
      const card = cards.get(p.id);
      update(card, p);
      if (list.children[i] !== card) list.insertBefore(card, list.children[i] || null);
    });
    for (const [id, card] of cards) if (!seen.has(id)) { card.remove(); cards.delete(id); }
    document.getElementById("pollEmpty").classList.toggle("hidden", polls.length > 0);

    renderIndex();

    // Nach einem Schwung aus WhatsApp soll Home nicht volllaufen
    const waiting = polls.filter((p) => !p.closed && !p.voted);
    todos.set("polls", waiting.length > 3 ? [{ title: `${waiting.length} Umfragen offen`, text: "Deine Stimme fehlt noch", open: () => goToScreen("polls") }]
      : waiting.map((p) => ({
        title: p.question, text: `${p.creator} fragt`,
        open: () => { search.value = ""; renderIndex(); goToScreen("polls"); cards.get(p.id)?.scrollIntoView({ block: "center" }); },
      })));
  }

  async function load() {
    if (busy) return;
    const fresh = await api("/api/polls");
    if (busy) return; // Inzwischen getippt: die Antwort darauf ist neuer
    if (JSON.stringify(fresh) === JSON.stringify(polls)) return;
    polls = fresh;
    render();
  }

  function note(id, text) {
    const el = cards.get(id)?.querySelector(".poll-note");
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("hidden", !text);
  }

  async function vote(id, optionId) {
    const p = polls.find((x) => x.id === id);
    const me = cachedMe?.username;
    if (!p || p.closed || !me) return;
    const option = p.options.find((o) => o.id === optionId);
    const chosen = p.options.filter((o) => o.mine);
    note(id, "");
    if (!option.mine && p.max_choices === 1) chosen.forEach((o) => { o.mine = false; });
    else if (!option.mine && p.max_choices && chosen.length >= p.max_choices) return note(id, `Höchstens ${p.max_choices} ankreuzen`);
    option.mine = !option.mine;
    // Sofort anzeigen, der Server bestätigt im Hintergrund
    p.options.forEach((o) => { o.voters = o.voters.filter((n) => n !== me).concat(o.mine ? me : []); });
    p.voted = p.options.some((o) => o.mine);
    p.missing = p.missing.filter((n) => n !== me).concat(p.voted ? [] : me);
    p.voters = new Set(p.options.flatMap((o) => o.voters)).size;
    render();
    busy += 1;
    try {
      await api(`/api/polls/${id}/vote`, "PUT", { option_ids: p.options.filter((o) => o.mine).map((o) => o.id) });
    } catch (err) {
      note(id, err.message);
    }
    busy -= 1;
    load().catch(() => {});
  }

  function showVoters(id) {
    const p = polls.find((x) => x.id === id);
    const people = (names) => names.map(nameTag).join("") || `<span class="muted">Niemand</span>`;
    openModal({
      eyebrow: "Umfrage",
      title: p.question,
      submitLabel: "Fertig",
      info: true,
      onSubmit: closeModal,
      bodyHtml: p.options.map((o) => `<div class="poll-people"><h4>${escapeHtml(o.text)}</h4><div>${people(o.voters)}</div></div>`).join("")
        + (p.missing.length ? `<div class="poll-people"><h4 class="muted">Fehlt noch</h4><div>${people(p.missing)}</div></div>` : ""),
    });
  }

  function manage(id) {
    const p = polls.find((x) => x.id === id);
    openModal({
      eyebrow: "Umfrage",
      title: p.question,
      submitLabel: p.closed ? "Wieder öffnen" : "Umfrage beenden",
      bodyHtml: `<button type="button" class="secondary danger-text" id="pollDelete">Umfrage löschen</button>`,
      onSubmit: async () => {
        await api(`/api/polls/${id}/closed?closed=${!p.closed}`, "PUT");
        closeModal();
        await load();
      },
    });
    document.getElementById("pollDelete").addEventListener("click", async () => {
      if (!(await showConfirm("Die Umfrage und alle Stimmen sind dann weg.", "Löschen", "Umfrage löschen?"))) return;
      await api(`/api/polls/${id}`, "DELETE");
      closeModal();
      await load();
    });
  }

  async function create() {
    const { users } = await fetchUsersAndMe();
    openModal({
      eyebrow: "Umfrage",
      title: "Neue Umfrage",
      submitLabel: "Erstellen",
      bodyHtml: `
        <label class="stepper"><span>Aus WhatsApp nachtragen</span><input type="checkbox" class="switch" id="pollOld"></label>
        <label>Frage<input type="text" id="pollQuestion" maxlength="140" autocomplete="off"></label>
        <label id="pollDayRow" class="hidden">Gefragt am<input type="date" id="pollDay" max="${new Date().toLocaleDateString("sv-SE")}"></label>
        <div class="poll-answers"><div class="eyebrow">Antworten</div></div>
        <div class="stepper"><span>Wie viele darf man ankreuzen?</span>
          <button type="button" class="icon-button" aria-label="Weniger">−</button><b aria-live="polite">1</b><button type="button" class="icon-button" aria-label="Mehr">+</button></div>
        <p class="error-text hidden" id="pollError"></p>`,
      onSubmit: async () => {
        const error = document.getElementById("pollError");
        error.classList.add("hidden");
        modalSubmit.disabled = true;
        try {
          const question = document.getElementById("pollQuestion").value;
          if (old.checked) {
            const day = document.getElementById("pollDay").value;
            if (!day) throw new Error("Bitte das Datum eingeben");
            const options = rows().map((r) => ({ text: r.querySelector("input").value.trim(), user_ids: [...r.querySelectorAll('[aria-pressed="true"]')].map((c) => Number(c.dataset.id)) }));
            await api("/api/polls/import", "POST", { question, day, max_choices: limit(), options: options.filter((o) => o.text) });
          } else await api("/api/polls", "POST", { question, options: answers(), max_choices: limit() });
          closeModal();
          await load();
        } catch (err) {
          error.textContent = err.message;
          error.classList.remove("hidden");
        }
        modalSubmit.disabled = false;
      },
    });
    const box = modalBody.querySelector(".poll-answers");
    const value = modalBody.querySelector(".stepper b");
    const [less, more] = modalBody.querySelectorAll(".stepper button");
    const old = document.getElementById("pollOld");
    const rows = () => [...box.querySelectorAll(".poll-answer")];
    let max = 1;
    const inputs = () => [...box.querySelectorAll("input")];
    const answers = () => inputs().map((i) => i.value.trim()).filter(Boolean);
    const top = () => Math.max(2, answers().length); // ganz oben heißt "beliebig"
    const limit = () => (max >= top() ? 0 : max);
    function show() {
      max = Math.min(max, top());
      value.textContent = max >= top() ? "Beliebig" : max;
      less.disabled = max <= 1;
      more.disabled = max >= top();
    }
    function addRow() {
      const input = document.createElement("input");
      input.type = "text";
      input.maxLength = 80;
      input.autocomplete = "off";
      input.placeholder = `Antwort ${inputs().length + 1}`;
      input.setAttribute("aria-label", input.placeholder);
      const row = document.createElement("div");
      row.className = "poll-answer";
      row.innerHTML = `<div class="person-chips hidden">${users.map((u) => `<button type="button" class="person-chip" data-id="${u.id}" style="--tag-color:${u.color || "#fff"}" aria-pressed="false">${escapeHtml(u.username)}</button>`).join("")}</div>`;
      row.prepend(input);
      box.append(row);
    }
    // Wer was gewählt hat, nur beim Nachtragen und nur unter ausgefüllten Antworten
    const showPeople = () => rows().forEach((r) => r.querySelector(".person-chips").classList.toggle("hidden", !old.checked || !r.querySelector("input").value.trim()));
    old.addEventListener("change", () => {
      document.getElementById("pollDayRow").classList.toggle("hidden", !old.checked);
      showPeople();
    });
    box.addEventListener("click", (e) => {
      const chip = e.target.closest(".person-chip");
      if (!chip) return;
      const on = chip.getAttribute("aria-pressed") !== "true";
      if (on && limit() === 1) box.querySelectorAll(`[data-id="${chip.dataset.id}"]`).forEach((c) => c.setAttribute("aria-pressed", "false"));
      chip.setAttribute("aria-pressed", String(on));
    });
    addRow(); addRow();
    // Im letzten Feld getippt: gleich das nächste anbieten
    box.addEventListener("input", () => {
      if (inputs().at(-1).value.trim() && inputs().length < 12) addRow();
      showPeople();
      show();
    });
    box.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      inputs()[inputs().indexOf(e.target) + 1]?.focus();
    });
    less.addEventListener("click", () => { max -= 1; show(); });
    more.addEventListener("click", () => { max += 1; show(); });
    show();
  }

  document.getElementById("addPollButton").addEventListener("click", create);
  const visible = () => document.visibilityState === "visible";
  const refresh = () => { if (visible()) load().catch(() => {}); };
  document.addEventListener("visibilitychange", refresh);
  setInterval(refresh, 8000);
  // Farben und Profilbilder müssen vor dem ersten Zeichnen da sein
  fetchUsersAndMe().finally(refresh);
})();
