/* Liquid Glass: ziehbare Linse in der Tab-Leiste und ein knappes Nachgeben beim Drücken.
   Rein optisch und unabhängig von app.js — fällt die Datei aus, läuft alles weiter. */
(() => {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  // iOS wendet :active nur an, wenn irgendwo ein Touch-Listener hängt.
  document.addEventListener("touchstart", () => {}, { passive: true });

  const spring = getComputedStyle(document.documentElement).getPropertyValue("--spring").trim();

  // Karten steigen beim Wechsel der Ansicht nacheinander auf. Jede Karte einzeln,
  // nicht die Ansicht als Ganzes: opacity auf einem Elternelement schaltet den
  // Weichzeichner der Karten darin ab.
  document.addEventListener("screenchange", () => {
    if (calm.matches) return;
    const seen = [...document.querySelectorAll(".screen.active :is(.home-hello,.home-section,.card,.list-card,.view-heading-row)")]
      .filter((el) => el.offsetParent && el.getBoundingClientRect().top < innerHeight)
      .slice(0, 12);
    seen.forEach((el, i) => {
      const timing = { duration: 620, delay: i * 32, fill: "backwards" };
      let easing = spring;
      try { new KeyframeEffect(null, null, { easing }); } catch { easing = "cubic-bezier(.22,1,.36,1)"; }
      el.animate({ transform: ["translateY(26px) scale(.965)", "none"] }, { ...timing, easing });
      el.animate({ opacity: [0, 1] }, { ...timing, duration: 260, easing: "ease-out" });
    });
  });

  // Untere Leiste macht sich beim Runterscrollen klein und kommt beim Hochscrollen zurück.
  const shell = document.querySelector(".app-shell");
  const bar = document.querySelector(".tabbar");
  if (shell && bar) {
    let last = 0;
    shell.addEventListener("scroll", () => {
      const y = shell.scrollTop;
      if (Math.abs(y - last) < 8) return;
      bar.classList.toggle("small", y > last && y > 40);
      last = y;
    }, { passive: true });
    document.addEventListener("screenchange", () => bar.classList.remove("small"));
  }

  document.querySelectorAll(".filter-row").forEach((row) => {
    const tabs = [...row.querySelectorAll(".filter")];
    if (!tabs.length) return;

    const lens = document.createElement("div");
    lens.className = "lens";
    lens.setAttribute("aria-hidden", "true");
    const copy = `<div class="lens-copy">${tabs.map(() => "<span></span>").join("")}</div>`;
    lens.innerHTML = `${copy}<div class="lens-rim cool">${copy}</div><div class="lens-rim warm">${copy}</div>`;
    const copies = [...lens.querySelectorAll(".lens-copy")];
    copies.forEach((c) => [...c.children].forEach((s, i) => { s.innerHTML = tabs[i].innerHTML; }));
    row.append(lens);
    row.classList.add("has-lens");

    // x = Mitte, w = Breite, g = wie weit die Linse angehoben ist (0..1); v* = Tempo.
    const s = { x: 0, w: 0, g: 0, vx: 0, vw: 0, vg: 0 };
    let boxes = [];
    let drag = null;
    let frame = 0;
    let before = 0;

    const activeBox = () => boxes[Math.max(0, tabs.findIndex((t) => t.classList.contains("active")))];
    const nearest = (x) => boxes.reduce((a, b) => (Math.abs(b.c - x) < Math.abs(a.c - x) ? b : a));

    function draw() {
      const g = Math.max(0, Math.min(1, s.g));
      const w = s.w + 14 * g;
      const left = s.x - w / 2;
      lens.style.setProperty("--g", g.toFixed(3));
      lens.style.width = `${w}px`;
      lens.style.transform = `translateX(${left}px) scaleY(${1 + 0.16 * g})`;
      // Kopie deckungsgleich über die echten Tabs legen, dann um die Linsenmitte
      // vergrößern; am Rand gestaucht und je Farbe leicht versetzt.
      const zoom = [1 + 0.13 * g, 1 - 0.16 * g, 1 - 0.24 * g];
      const shift = [0, -2.5 * g, 2.5 * g];
      copies.forEach((c, i) => {
        const z = zoom[i];
        c.style.transform = `translateX(${w / 2 - (s.x - boxes[0].l) * z + shift[i]}px) scale(${z},${z / (1 + 0.16 * g)})`;
      });
    }

    function tick(now) {
      const dt = Math.min(0.032, (now - before) / 1000 || 0.016);
      before = now;
      const goal = drag?.moved ? { c: drag.x, w: nearest(drag.x).w } : activeBox();
      const far = Math.abs(goal.c - s.x) > 3;
      const lift = drag || far ? 1 : 0;
      const step = (p, v, to, k, d) => { s[v] += (k * (to - s[p]) - d * s[v]) * dt; s[p] += s[v] * dt; };
      step("x", "vx", goal.c, drag?.moved ? 900 : 260, drag?.moved ? 52 : 25);
      step("w", "vw", goal.w, 260, 27);
      step("g", "vg", lift, 340, 34);
      const still = !drag && Math.abs(goal.c - s.x) < 0.1 && Math.abs(goal.w - s.w) < 0.1 && s.g < 0.004 && Math.abs(s.vx) < 1;
      if (still) Object.assign(s, { x: goal.c, w: goal.w, g: 0, vx: 0, vw: 0, vg: 0 });
      draw();
      frame = still ? 0 : requestAnimationFrame(tick);
    }
    function run() {
      if (!boxes.length) return;
      if (calm.matches) { const b = activeBox(); Object.assign(s, { x: b.c, w: b.w, g: 0 }); draw(); return; }
      if (!frame) { before = performance.now(); frame = requestAnimationFrame(tick); }
    }

    function measure() {
      if (!tabs[0].offsetWidth) return;
      boxes = tabs.map((t) => ({ t, l: t.offsetLeft, w: t.offsetWidth, c: t.offsetLeft + t.offsetWidth / 2 }));
      copies.forEach((c) => [...c.children].forEach((el, i) => { el.style.width = `${boxes[i].w}px`; }));
      const b = activeBox();
      if (!drag && !frame) { Object.assign(s, { x: b.c, w: b.w }); draw(); }
    }

    const local = (e) => {
      const first = boxes[0], last = boxes[boxes.length - 1];
      return Math.max(first.c, Math.min(last.c, e.clientX - row.getBoundingClientRect().left - row.clientLeft));
    };
    row.addEventListener("pointerdown", (e) => {
      if (e.button || !boxes.length) return;
      drag = { id: e.pointerId, from: e.clientX, x: s.x, moved: false };
      run();
    });
    row.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved && Math.abs(e.clientX - drag.from) < 6) return;
      // Erst beim echten Ziehen einfangen, sonst käme ein normaler Tipp nicht beim Tab an.
      if (!drag.moved) { drag.moved = true; row.setPointerCapture(e.pointerId); }
      drag.x = local(e);
      run();
    });
    let swallow = false;
    function release(e) {
      if (!drag || e.pointerId !== drag.id) return;
      const { moved, x } = drag;
      drag = null;
      if (moved && e.type === "pointerup") {
        const tab = nearest(x).t;
        if (!tab.classList.contains("active")) tab.click();
        swallow = true;
        setTimeout(() => { swallow = false; }, 0);
      }
      run();
    }
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    row.addEventListener("click", (e) => { if (swallow) { e.stopPropagation(); e.preventDefault(); } }, true);

    measure();
    new MutationObserver(run).observe(row, { subtree: true, attributes: true, attributeFilter: ["class"] });
    // Schrift lädt nach oder das Fenster ändert sich: neu ausmessen.
    new ResizeObserver(measure).observe(row);
    document.fonts?.ready.then(measure);
  });
})();
