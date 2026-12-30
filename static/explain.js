/* Beispiel hinter "Wie kommt das zustande?": drei Leute aus der Gruppe, zwei erfundene
   Schulden, eine Überweisung. Läuft von selbst durch, die Striche oben springen zu einem Schritt.
   Das Aussehen je Schritt steht im CSS unter [data-step]. */
function startExplainExample(root) {
  // Man selbst zahlt am Ende, die anderen beiden wechseln bei jedem Öffnen
  const others = (cachedUsers || []).filter((u) => u.id !== cachedMe?.id).sort(() => Math.random() - 0.5);
  const cast = cachedMe && others.length > 1 ? [cachedMe, others[0], others[1]] : [{ username: "Anna" }, { username: "Ben" }, { username: "Caro" }];
  const [A, B, C] = cast.map((u) => (u.username.length > 12 ? `${u.username.slice(0, 11)}…` : u.username));
  const STEPS = [
    [`${B} bezahlt die Pizza für ${A}.`, `${A} schuldet ${B} 20 €.`, ["−20 €", "+20 €", "0 €"]],
    [`${C} bezahlt das Kino für ${B}.`, `${B} schuldet ${C} 20 €.`, ["−20 €", "0 €", "+20 €"]],
    [`${B} bekommt 20 € und gibt 20 € weiter.`, "Das Geld wird nur durchgereicht."],
    [`Also zahlt ${A} direkt an ${C}.`, "Obwohl die beiden nichts miteinander hatten."],
    ["Eine Überweisung statt zwei.", "Für jeden kommt genau dasselbe heraus."],
  ];
  const TIME = 3600;
  const PEOPLE = [[A, 48, 150, "#ff9f5a"], [B, 160, 50, "#6ea8ff"], [C, 272, 150, "#4fd88f"]].map((p, i) => [p[0], p[1], p[2], cast[i].color || p[3], cast[i].avatar_path]);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let step = 0;
  let timer = 0;

  const arrow = (name, x1, y1, x2, y2, tx, ty, what) => `
    <g class="ex-debt ${name}"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" pathLength="1" marker-end="url(#exHead)"/>
      <text x="${tx}" y="${ty}">${what ? `<tspan class="what" x="${tx}" dy="-15">${what}</tspan><tspan x="${tx}" dy="15">20 €</tspan>` : "20 €"}</text></g>`;
  root.innerHTML = `
    <div class="ex-steps">${STEPS.map((_, i) => `<button type="button" aria-label="Schritt ${i + 1}"><i></i></button>`).join("")}</div>
    <svg class="ex-stage" viewBox="0 0 320 218" role="img" aria-label="${escapeHtml(`${A} schuldet ${B} 20 Euro, ${B} schuldet ${C} 20 Euro, also zahlt ${A} direkt an ${C}`)}">
      <defs><marker id="exHead" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M1 1l7 4-7 4" fill="none" stroke="#fff" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"/></marker>
        <clipPath id="exFace" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath></defs>
      ${arrow("one", 73, 128, 133, 74, 76, 92, "Pizza")}${arrow("two", 187, 74, 247, 128, 244, 92, "Kino")}${arrow("direct", 84, 150, 235, 150, 160, 141)}
      ${PEOPLE.map(([name, x, y, color, photo], i) => `<g class="ex-person p${i}" style="--c:${escapeHtml(color)}">
        <circle cx="${x}" cy="${y}" r="26"/><path transform="translate(${x - 14} ${y - 15}) scale(1.170)" d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500c.8-4 3.700-6 7.500-6s6.700 2 7.500 6"/>
        ${photo ? `<image href="${escapeHtml(photo)}" x="${x - 24}" y="${y - 24}" width="48" height="48" preserveAspectRatio="xMidYMid slice" clip-path="url(#exFace)"/>` : ""}
        <text x="${x}" y="${y + 43}">${escapeHtml(name)}</text><text class="sum" x="${x}" y="${y + 60}"></text></g>`).join("")}
      <g class="ex-coin"><circle r="11"/><text y="4.500">€</text></g>
    </svg>
    <p class="ex-text" aria-live="polite"><b></b><span></span></p>
    <button type="button" class="link-button ex-again">Nochmal ansehen</button>`;
  const sums = [...root.querySelectorAll(".sum")];
  const bars = [...root.querySelectorAll(".ex-steps button")];
  const coin = root.querySelector(".ex-coin");

  // Die Münze läuft über die Mitten der Personen und bleibt bei jeder kurz liegen
  function travel(ids) {
    coin.getAnimations().forEach((a) => a.cancel());
    if (calm || !ids.length) return;
    const at = (i, scale) => ({ transform: `translate(${PEOPLE[i][1]}px, ${PEOPLE[i][2]}px) scale(${scale})` });
    const frames = ids.length === 3
      ? [{ ...at(ids[0], 0), offset: 0 }, { ...at(ids[0], 1), offset: .1 }, { ...at(ids[1], 1), offset: .42 }, { ...at(ids[1], 1.25), offset: .55 }, { ...at(ids[2], 1), offset: .9 }, { ...at(ids[2], 0), offset: 1 }]
      : [{ ...at(ids[0], 0), offset: 0 }, { ...at(ids[0], 1), offset: .15 }, { ...at(ids[1], 1), offset: .85 }, { ...at(ids[1], 0), offset: 1 }];
    coin.animate(frames, { duration: ids.length === 3 ? 2700 : 1700, delay: 500, easing: "ease-in-out" });
  }

  function show(i) {
    step = i;
    clearTimeout(timer);
    const [head, line] = STEPS[i];
    root.dataset.step = i + 1;
    root.querySelector(".ex-text b").textContent = head;
    root.querySelector(".ex-text span").textContent = line;
    (STEPS[Math.min(i, 1)][2]).forEach((t, k) => { sums[k].textContent = t; sums[k].dataset.sign = t[0]; });
    bars.forEach((b, k) => { b.className = k < i ? "done" : k === i ? "now" : ""; });
    if (i === 2) travel([0, 1, 2]); else if (i === 3) travel([0, 2]); else travel([]);
    if (i < STEPS.length - 1) timer = setTimeout(() => { if (root.isConnected && root.closest("dialog")?.open !== false) show(i + 1); }, TIME);
  }
  root.style.setProperty("--ex-time", `${TIME}ms`);
  bars.forEach((b, i) => b.addEventListener("click", () => show(i)));
  root.querySelector(".ex-stage").addEventListener("click", () => show((step + 1) % STEPS.length));
  root.querySelector(".ex-again").addEventListener("click", () => show(0));
  show(0);
}
