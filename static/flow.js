/* Wer zahlt wem: links die Zahlenden, rechts die Empfänger mit Bild, Name und Betrag,
   dazwischen ruhige Farbbänder, so dick wie der Betrag. Die Bänder werden einmal
   gerechnet und gespeichert, danach wandert nur noch ein sanftes Licht darüber. */
(() => {
  const TEXT_H = 40, NODE_GAP = 16, STRAND_GAP = 5, THICKEST = 118;
  const still = matchMedia("(prefers-reduced-motion:reduce)");
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const smooth = (t) => t * t * (3 - 2 * t);
  let scene = null, frame = 0, data = null;

  /* ---- Farben: im OKLCH-Raum gemischt, sonst wird die Mitte grau und matschig ---- */
  const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const toGamma = (c) => clamp(c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  function toLch(hex) {
    const n = parseInt(/^#[0-9a-f]{6}$/i.test(hex || "") ? hex.slice(1) : "ffd400", 16);
    const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((c) => toLinear(c / 255));
    const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
    const a = 1.978 * l - 2.4286 * m + 0.4506 * s, k = 0.0259 * l + 0.7828 * m - 0.8087 * s;
    return [0.2105 * l + 0.7936 * m - 0.0041 * s, Math.hypot(a, k), Math.atan2(k, a)];
  }
  function toRgb([L, C, h]) {
    const a = C * Math.cos(h), k = C * Math.sin(h);
    const l = (L + 0.3963 * a + 0.2158 * k) ** 3, m = (L - 0.1056 * a - 0.0639 * k) ** 3, s = (L - 0.0895 * a - 1.2915 * k) ** 3;
    return [4.0767 * l - 3.3077 * m + 0.231 * s, -1.2685 * l + 2.6098 * m - 0.3413 * s, -0.0042 * l - 0.7034 * m + 1.7076 * s].map((c) => toGamma(Math.max(0, c)));
  }
  function mixColor(a, b, t) {
    let turn = b[2] - a[2];
    if (turn > Math.PI) turn -= 2 * Math.PI;
    if (turn < -Math.PI) turn += 2 * Math.PI;
    return toRgb([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + turn * t]);
  }

  /* ---- Anordnung ---- */
  function arrange(settlements, narrow) {
    const side = (id, name) => {
      const found = new Map();
      settlements.forEach((s) => {
        if (!found.has(s[id])) found.set(s[id], { id: s[id], name: s[name], total: 0, links: [] });
        const node = found.get(s[id]);
        node.total += s.amount;
        node.links.push(s);
      });
      return [...found.values()];
    };
    const left = side("from_id", "from").sort((a, b) => b.total - a.total || a.id - b.id);
    const right = side("to_id", "to");
    let row = new Map(left.map((n, i) => [n.id, i]));
    // Empfänger dorthin, wo ihr Geld herkommt, so kreuzen sich die Stränge kaum
    right.forEach((n) => { n.pull = n.links.reduce((sum, s) => sum + row.get(s.from_id) * s.amount, 0) / n.total; });
    right.sort((a, b) => a.pull - b.pull || a.id - b.id);
    const column = new Map(right.map((n, i) => [n.id, i]));
    left.forEach((n) => { n.pull = n.links.reduce((sum, s) => sum + column.get(s.to_id) * s.amount, 0) / n.total; });
    left.sort((a, b) => a.pull - b.pull || b.total - a.total || a.id - b.id);
    row = new Map(left.map((n, i) => [n.id, i]));
    // Bei wenigen Zahlungen schmaler, sonst füllt eine einzelne kleine Schuld alles aus
    const thick = Math.min(THICKEST, 44 * settlements.length);
    const face = Math.max(left.length, right.length) > 5 ? 48 : narrow ? 52 : 60;
    const all = settlements.reduce((sum, s) => sum + s.amount, 0) || 1;
    const strands = new Map(settlements.map((s) => [s, { s, h: Math.max(4, (s.amount / all) * thick) }]));
    const stack = (nodes, order, key, roomy) => {
      let y = 0;
      nodes.forEach((n) => {
        n.links.sort((a, b) => order(a) - order(b));
        // Links steht an jedem Band sein Betrag, dafür braucht es etwas Höhe
        const slot = (s) => (roomy ? Math.max(24, strands.get(s).h) : strands.get(s).h);
        const inner = n.links.reduce((sum, s) => sum + slot(s), 0) + STRAND_GAP * (n.links.length - 1);
        // Das Band dockt auf Höhe des Bildes an, der Text hängt darunter
        const middle = y + Math.max(face / 2 + 4, inner / 2);
        n.h = middle - y + Math.max(face / 2 + TEXT_H, inner / 2);
        n.middle = middle;
        n.bar = Math.max(16, inner);
        let at = middle - inner / 2;
        n.links.forEach((s) => { strands.get(s)[key] = at + slot(s) / 2; at += slot(s) + STRAND_GAP; });
        y += n.h + NODE_GAP;
      });
      return y - NODE_GAP;
    };
    const hl = stack(left, (s) => column.get(s.to_id), "y0", true);
    const hr = stack(right, (s) => row.get(s.from_id), "y1", false);
    const height = Math.max(hl, hr);
    left.forEach((n) => { n.middle += (height - hl) / 2; });
    right.forEach((n) => { n.middle += (height - hr) / 2; });
    strands.forEach((f) => { f.y0 += (height - hl) / 2; f.y1 += (height - hr) / 2; });
    return { left, right, strands: [...strands.values()], height, face };
  }

  /* ---- Ein Band: Mitte, Steigung und halbe Dicke an der Stelle x ---- */
  function shape(f, width) {
    const half = f.h / 2;
    return (x) => {
      const t = clamp(x / width);
      const slope = ((f.y1 - f.y0) * 6 * t * (1 - t)) / width;
      // Steile Stellen etwas schmaler, sonst beult ein dickes Band über den Rand hinaus
      return [f.y0 + (f.y1 - f.y0) * smooth(t), slope, half * (1 + slope * slope) ** -0.325];
    };
  }

  function light(f, width, height, dpr) {
    const at = shape(f, width);
    const w = Math.ceil(width * dpr);
    const edges = Array.from({ length: 41 }, (_, i) => at((i / 40) * width)).map(([mid, slope, half]) => [mid, half * Math.sqrt(1 + slope * slope)]);
    const top = Math.max(0, Math.floor(Math.min(...edges.map(([mid, reach]) => mid - reach)) - 3)), bottom = Math.min(height, Math.ceil(Math.max(...edges.map(([mid, reach]) => mid + reach)) + 3));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = Math.ceil((bottom - top) * dpr);
    const pen = canvas.getContext("2d");
    const image = pen.createImageData(w, canvas.height), px = image.data;
    const from = toLch(USER_COLORS[f.s.from]), to = toLch(USER_COLORS[f.s.to]);
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5) / dpr, u = x / width;
      const [mid, slope, half] = at(x);
      const lean = 1 / Math.sqrt(1 + slope * slope), reach = half / lean + 1;
      const base = mixColor(from, to, smooth(u));
      for (let j = Math.max(0, Math.floor((mid - reach - top) * dpr)); j < Math.min(canvas.height, (mid + reach - top) * dpr + 1); j++) {
        const d = (top + (j + 0.5) / dpr - mid) * lean, e = half - Math.abs(d);
        const cover = clamp(e * dpr + 0.5);
        if (!cover) continue;
        // Glas in Ruhe: oben eine feine Lichtkante, darunter weicher Glanz, unten satte Farbe
        const rise = -d / half, u1 = Math.min(1, half / 5);
        const line = d < 0 ? 0.5 * u1 * Math.exp(-(((e - 1) / 0.75) ** 2)) * (0.35 + 0.65 * Math.sin(Math.PI * u)) : 0;
        const white = clamp(0.16 * smooth(clamp(rise * 0.5 + 0.5)) ** 2 + line);
        const deep = 1 - 0.13 * smooth(clamp(-rise)), a = 0.86 + 0.06 * Math.abs(rise), k = (j * w + i) * 4;
        for (let c = 0; c < 3; c++) px[k + c] = 255 * clamp(base[c] * deep + (1 - base[c]) * white);
        px[k + 3] = 255 * a * cover;
      }
    }
    pen.putImageData(image, 0, 0);
    // Dieselbe Form voll deckend, zum Ausstanzen des Scheins
    const solid = document.createElement("canvas");
    solid.width = w;
    solid.height = canvas.height;
    for (let k = 3; k < px.length; k += 4) px[k] = Math.min(255, px[k] * 1.17);
    solid.getContext("2d").putImageData(image, 0, 0);
    return { canvas, solid, top, at, f, half: f.h / 2 };
  }

  // Alle fertigen Bänder in einem Bild, darunter ein weicher Schein in ihrer Farbe
  function merge(strands, width, height, dpr) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(width * dpr);
    canvas.height = Math.ceil(height * dpr);
    const pen = canvas.getContext("2d");
    strands.forEach((g) => {
      pen.shadowColor = `rgba(${mixColor(toLch(USER_COLORS[g.f.s.from]), toLch(USER_COLORS[g.f.s.to]), 0.5).map((c) => Math.round(c * 255))},.42)`;
      pen.shadowBlur = 16 * dpr;
      pen.shadowOffsetY = 5 * dpr;
      pen.drawImage(g.canvas, 0, Math.round(g.top * dpr));
    });
    pen.shadowColor = "transparent";
    // Der Schein läuft zu den Seiten hin aus, statt am Bildrand abzureißen
    const fade = pen.createLinearGradient(0, 0, canvas.width, 0);
    [[0, 0], [0.14, 1], [0.86, 1], [1, 0]].forEach(([at, a]) => fade.addColorStop(at, `rgba(0,0,0,${a})`));
    pen.globalCompositeOperation = "destination-in";
    pen.fillStyle = fade;
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.globalCompositeOperation = "destination-out";
    strands.forEach((g) => pen.drawImage(g.solid, 0, Math.round(g.top * dpr)));
    pen.globalCompositeOperation = "source-over";
    strands.forEach((g) => pen.drawImage(g.canvas, 0, Math.round(g.top * dpr)));
    return canvas;
  }

  // Ein Lichtfleck, einmal gemalt und dann nur noch verschoben
  const spark = document.createElement("canvas");
  spark.width = spark.height = 128;
  {
    const pen = spark.getContext("2d"), glow = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
    [[0, 0.5], [0.25, 0.36], [0.55, 0.12], [1, 0]].forEach(([at, a]) => glow.addColorStop(at, `rgba(255,255,255,${a})`));
    pen.fillStyle = glow;
    pen.fillRect(0, 0, 128, 128);
  }

  /* ---- Bild für Bild ---- */
  const LONG = 58, GROW = 1050, WAIT = 110;
  function grow({ pen, strands, width, dpr }, t) {
    strands.forEach((g, i) => {
      const grown = clamp((t - 220 - i * WAIT) / GROW);
      if (!grown) return;
      const tip = width * (1 - (1 - grown) ** 3);
      pen.save();
      pen.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (grown < 1) {
        // Runder Kopf, solange das Band noch fließt
        const head = Math.min(g.half, 26, tip);
        const [mid, slope, half] = g.at(tip - head);
        const lean = Math.atan(slope), cos = Math.cos(lean), sin = Math.sin(lean);
        const spot = (x, y) => [tip - head + x * cos - y * sin, mid + x * sin + y * cos];
        pen.beginPath();
        pen.moveTo(...spot(0, -half - 1));
        pen.ellipse(tip - head, mid, head, half + 1, lean, -Math.PI / 2, Math.PI / 2);
        [[0, 999], [-999, 999], [-999, -999], [0, -999]].forEach((p) => pen.lineTo(...spot(...p)));
        pen.closePath();
        pen.clip();
      }
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.drawImage(g.canvas, 0, Math.round(g.top * dpr));
      pen.restore();
    });
  }

  // Lichter wandern zum Empfänger, sichtbar nur im Band selbst. Gerechnet wird dafür nur
  // der kleine Ausschnitt um jedes Licht. Kommt es an, leuchtet der Ring kurz auf.
  function lights({ pen, strands, width, dpr, patch, rings }, t) {
    const brush = patch.getContext("2d");
    const hits = new Map();
    strands.forEach((g, i) => {
      const time = t - 220 - i * WAIT - GROW;
      if (time < 0) return;
      const x = -LONG + (width + 2 * LONG) * ((time / (3400 + i * 430)) % 1);
      const [y, slope, half] = g.at(clamp(x, 0, width));
      const reach = half + 6 + Math.abs(slope) * LONG;
      const px = Math.max(0, Math.floor((x - LONG) * dpr)), py = Math.max(0, Math.floor((y - reach) * dpr));
      const pw = Math.min(patch.width, Math.ceil((x + LONG) * dpr) - px), ph = Math.min(patch.height, Math.ceil((y + reach) * dpr) - py);
      const id = g.f.s.to_id;
      hits.set(id, Math.max(hits.get(id) || 0, Math.exp(-(((x - width - 8) / 26) ** 2))));
      if (pw <= 0 || ph <= 0) return;
      brush.setTransform(1, 0, 0, 1, 0, 0);
      brush.globalCompositeOperation = "source-over";
      brush.clearRect(0, 0, pw, ph);
      brush.drawImage(g.canvas, -px, Math.round(g.top * dpr) - py);
      brush.globalCompositeOperation = "source-in";
      brush.setTransform(dpr, 0, 0, dpr, x * dpr - px, y * dpr - py);
      brush.rotate(Math.atan(slope));
      const tall = half * 1.8 + 8;
      brush.drawImage(spark, -LONG, -tall, 2 * LONG, 2 * tall);
      // "source-in" löscht nur, wo der Fleck hinkommt: den Rest nicht mitnehmen
      pen.drawImage(patch, 0, 0, pw, ph, px, py, pw, ph);
    });
    rings.forEach((el, id) => { el.style.opacity = (hits.get(id) || 0).toFixed(2); });
  }

  function draw(now) {
    const { pen, canvas, strands, start, whole } = scene;
    const t = still.matches ? 1e6 : now - start, done = 220 + (strands.length - 1) * WAIT + GROW;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    if (t < done) grow(scene, t);
    // Zum Schluss blendet das fertige Bild mit dem Schein darüber
    const settled = clamp((t - done + 260) / 260);
    if (settled) {
      pen.globalAlpha = settled;
      pen.drawImage(whole, 0, 0);
      pen.globalAlpha = 1;
    }
    if (!still.matches && t > done) lights(scene, t);
    canvas.style.opacity = 1;
  }

  const visible = () => scene && document.visibilityState === "visible" && scene.canvas.isConnected && scene.canvas.offsetWidth > 0;
  let last = 0;
  function tick(now) {
    frame = 0;
    if (!visible() || !scene.near) return;
    // Beim Auftritt volle Bildrate, danach reichen 30 Bilder pro Sekunde
    if (now - scene.start < 2200 || now - last > 30) { last = now; draw(now); }
    if (!still.matches) frame = requestAnimationFrame(tick);
  }
  const wake = () => { if (!frame && visible()) frame = requestAnimationFrame(tick); };

  function play() {
    if (!visible()) return;
    if (scene.canvas.offsetWidth !== scene.width) { build(); return; }
    scene.start = performance.now();
    if (!still.matches) {
      scene.box.querySelectorAll(".flow-person").forEach((el) => {
        const right = el.classList.contains("right"), i = Number(el.dataset.i);
        el.animate({ opacity: [0, 1], transform: ["scale(.7)", "none"] },
          { duration: 700, delay: (right ? 620 : 0) + i * 90, easing: "cubic-bezier(.2,1.15,.3,1)", fill: "backwards" });
      });
      scene.box.querySelectorAll(".flow-bar").forEach((el) => el.animate({ transform: ["scaleY(0)", "none"] },
        { duration: 600, delay: el.classList.contains("right") ? 760 : 140, easing: "cubic-bezier(.2,.9,.25,1)", fill: "backwards" }));
      scene.box.querySelectorAll(".flow-label").forEach((el, i) => el.animate({ opacity: [0, 1] }, { duration: 500, delay: 900 + i * 70, fill: "backwards" }));
    }
    wake();
  }

  function build() {
    const box = document.getElementById("moneyFlowDiagram");
    if (!data || !box) return;
    const plan = arrange(data, box.offsetWidth < 290);
    const person = (n, i, side) => `<div class="flow-person ${side}" data-i="${i}" style="--hue:${USER_COLORS[n.name] || "#ffd400"};top:${n.middle - plan.face / 2 - 3}px">
        <div class="flow-face">${side === "right" ? `<i class="flow-glow" data-id="${n.id}"></i>` : ""}${avatarCircleHtml(n.name, plan.face)}</div><b>${escapeHtml(n.name)}</b><span>${formatEuro(n.total)}</span></div>
      <i class="flow-bar ${side}" style="--hue:${USER_COLORS[n.name] || "#ffd400"};top:${n.middle - n.bar / 2}px;height:${n.bar}px"></i>`;
    box.style.height = `${plan.height}px`;
    box.innerHTML = `<canvas aria-hidden="true"></canvas>${plan.left.map((n, i) => person(n, i, "left")).join("")}${plan.right.map((n, i) => person(n, i, "right")).join("")}
      ${plan.strands.map((f) => `<span class="flow-label" style="top:${f.y0}px">${formatEuro(f.s.amount)}</span>`).join("")}`;
    const canvas = box.querySelector("canvas");
    const width = canvas.offsetWidth;
    scene = null;
    if (!width) return; // Ansicht ist gerade nicht offen, play() holt es nach
    const dpr = Math.min(3, devicePixelRatio || 1);
    canvas.width = Math.ceil(width * dpr);
    canvas.height = Math.ceil(plan.height * dpr);
    const strands = plan.strands.map((f) => light(f, width, plan.height, dpr));
    const patch = document.createElement("canvas");
    patch.width = Math.ceil(2 * LONG * dpr);
    patch.height = canvas.height;
    const rings = new Map([...box.querySelectorAll(".flow-glow")].map((el) => [Number(el.dataset.id), el]));
    scene = { box, canvas, patch, rings, pen: canvas.getContext("2d"), width, height: plan.height, dpr, start: 0, near: true, strands, whole: merge(strands, width, plan.height, dpr) };
    watcher.disconnect();
    watcher.observe(canvas);
    play();
  }
  const watcher = new IntersectionObserver(([entry]) => { if (scene) { scene.near = entry.isIntersecting; wake(); } });

  window.renderMoneyFlowDiagram = (settlements) => {
    data = settlements.length ? settlements : null;
    document.getElementById("moneyFlowCard")?.classList.toggle("hidden", !data);
    build();
  };
  document.addEventListener("screenchange", () => (scene ? play() : build()));
  document.addEventListener("visibilitychange", wake);
  addEventListener("resize", () => { if (scene && scene.canvas.offsetWidth && scene.canvas.offsetWidth !== scene.width) build(); });
})();
