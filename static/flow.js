/* Wer zahlt wem: links die Zahlenden, rechts die Empfänger als Glaskacheln, dazwischen
   Stränge aus flüssigem Glas, so dick wie der Betrag. Die Stränge werden einmal Pixel für
   Pixel beleuchtet und gespeichert, danach wandern nur noch Lichter darüber. */
(() => {
  const TILE_H = 54, TILE_GAP = 12, STRAND_GAP = 7, INSET = 13, SCALE_TO = 150, PHOTO_FROM = 88;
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
  function arrange(settlements) {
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
    const thick = Math.min(SCALE_TO, 48 * settlements.length);
    const all = settlements.reduce((sum, s) => sum + s.amount, 0) || 1;
    const strands = new Map(settlements.map((s) => [s, { s, h: Math.max(5, (s.amount / all) * thick) }]));
    const stack = (nodes, order, key, roomy) => {
      let y = 0;
      nodes.forEach((n) => {
        n.links.sort((a, b) => order(a) - order(b));
        // Mehrere Beträge auf einer Kachel brauchen Platz für ihre Beschriftung
        const slot = (s) => (roomy && n.links.length > 1 ? Math.max(18, strands.get(s).h) : strands.get(s).h);
        const inner = n.links.reduce((sum, s) => sum + slot(s), 0) + STRAND_GAP * (n.links.length - 1);
        n.h = Math.max(TILE_H, inner + 2 * INSET);
        n.y = y;
        let at = y + (n.h - inner) / 2;
        n.links.forEach((s) => { strands.get(s)[key] = at + slot(s) / 2; at += slot(s) + STRAND_GAP; });
        y += n.h + TILE_GAP;
      });
      return y - TILE_GAP;
    };
    const hl = stack(left, (s) => column.get(s.to_id), "y0", true);
    const hr = stack(right, (s) => row.get(s.from_id), "y1", false);
    const height = Math.max(hl, hr);
    left.forEach((n) => { n.y += (height - hl) / 2; });
    right.forEach((n) => { n.y += (height - hr) / 2; });
    strands.forEach((f) => { f.y0 += (height - hl) / 2; f.y1 += (height - hr) / 2; f.label = left[row.get(f.s.from_id)].links.length > 1; });
    return { left, right, strands: [...strands.values()], height };
  }

  /* ---- Ein Strang: Mitte, Steigung und halbe Dicke an der Stelle x ---- */
  function shape(f, width) {
    const flat = 7, run = width - 2 * flat, half = f.h / 2;
    const flare = clamp(6 - half * 0.5, 0, 4.5);
    return (x) => {
      const t = clamp((x - flat) / run);
      const mid = f.y0 + (f.y1 - f.y0) * smooth(t);
      const slope = ((f.y1 - f.y0) * 6 * t * (1 - t)) / run;
      // Dünne Stränge laufen an den Kacheln breiter aus, wie ein Tropfen, der haftet
      const end = Math.min(x, width - x);
      return [mid, slope, half + flare * Math.exp(-end / 5.5)];
    };
  }

  function light(f, width, height, dpr) {
    const at = shape(f, width);
    const w = Math.ceil(width * dpr);
    const top = Math.max(0, Math.floor(Math.min(f.y0, f.y1) - f.h / 2 - 10)), bottom = Math.min(height, Math.ceil(Math.max(f.y0, f.y1) + f.h / 2 + 10));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = Math.ceil((bottom - top) * dpr);
    const pen = canvas.getContext("2d");
    const image = pen.createImageData(w, canvas.height), px = image.data;
    const from = toLch(USER_COLORS[f.s.from]), to = toLch(USER_COLORS[f.s.to]);
    const bump = (v, c, s) => Math.exp(-(((v - c) / s) ** 2));
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5) / dpr, u = x / width;
      const [mid, slope, half] = at(x);
      const lean = 1 / Math.sqrt(1 + slope * slope), reach = half / lean + 1;
      const base = mixColor(from, to, smooth(u));
      const rim = Math.min(half, 17), fine = clamp(half / 9, 0.32, 1);
      // Der Glanz liegt nicht gleichmäßig, sondern läuft an den Enden aus
      const gleam = 0.42 + 0.58 * Math.sin(Math.PI * clamp(u * 1.08 - 0.02)) ** 1.4;
      for (let j = Math.max(0, Math.floor((mid - reach - top) * dpr)); j < Math.min(canvas.height, (mid + reach - top) * dpr + 1); j++) {
        const d = (top + (j + 0.5) / dpr - mid) * lean, e = half - Math.abs(d);
        const cover = clamp(e * dpr + 0.5);
        if (!cover) continue;
        const v = d / half, bevel = (1 - clamp(e / rim)) ** 2;
        // Klares Inneres, zum Rand hin wird das Glas dicker und leuchtet
        let a = 0.23 + 0.58 * bevel;
        let glow = 1;
        // Unten sammelt sich das Licht, das oben hineinfällt
        if (d > 0) {
          const pool = bump(e, rim * 0.26, rim * 0.42);
          glow += 0.1 * pool;
          a += 0.42 * pool;
        }
        const rgb = base.map((c) => c * glow);
        // Regenbogen im Schliff: jede Farbe bricht ein Stück weiter innen
        if (half > 5) {
          const fan = (d < 0 ? 0.3 : 0.1) * gleam;
          [0.24, 0.38, 0.52].forEach((c, k) => { rgb[d < 0 ? 2 - k : k] += fan * bump(e / rim, c, 0.12); });
          if (d < 0) a += 0.22 * gleam * bump(e / rim, 0.38, 0.2);
        }
        // Weicher Widerschein oben, darüber die scharfe Lichtkante
        const sheen = d < 0 ? 0.13 * smooth(clamp(-v)) * smooth(clamp(e / (rim * 0.4))) : 0;
        const edge = d < 0 ? 0.95 * bump(e, 1.7 * fine, 0.8 * fine + 0.15) * gleam : 0.5 * bump(e, 1.1 * fine, 0.55 * fine + 0.1) * gleam;
        const white = clamp(sheen + edge);
        const out = a + white * (1 - a), k = (j * w + i) * 4;
        for (let c = 0; c < 3; c++) px[k + c] = 255 * clamp((rgb[c] * a * (1 - white) + white) / out);
        px[k + 3] = 255 * clamp(out) * cover;
      }
    }
    pen.putImageData(image, 0, 0);
    return { canvas, top, at, f, half: f.h / 2, tint: mixColor(from, to, 0.5).map((c) => Math.round(255 * (0.45 + 0.55 * c))) };
  }

  /* ---- Bild für Bild ---- */
  function draw(now) {
    const { pen, canvas, strands, width, height, dpr, start } = scene;
    const t = still.matches ? 1e6 : now - start;
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.clearRect(0, 0, width, height);
    strands.forEach((g, i) => {
      const grown = clamp((t - 220 - i * 110) / 1050);
      if (!grown) return;
      const tip = width * (1 - (1 - grown) ** 3);
      pen.save();
      if (grown < 1) {
        // Runder Kopf, solange das Glas noch fließt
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
      const layer = scene.layer, brush = layer.getContext("2d");
      brush.setTransform(1, 0, 0, 1, 0, 0);
      brush.globalCompositeOperation = "copy";
      brush.drawImage(g.canvas, 0, Math.round(g.top * dpr));
      if (!still.matches) {
        // Lichter wandern zum Empfänger, sichtbar nur im Glas selbst
        brush.globalCompositeOperation = "source-atop";
        const pace = 2900 + i * 330;
        for (let n = 0; n < 2; n++) {
          const u = (((t / pace + n / 2 + i * 0.37) % 1) + 1) % 1;
          const x = -0.2 * width + 1.4 * width * u;
          const [y, slope, r] = g.at(clamp(x, 0, width));
          const size = Math.max(7, r * 0.95), long = 24 + r * 0.55;
          brush.setTransform(dpr, 0, 0, dpr, x * dpr, y * dpr);
          brush.rotate(Math.atan(slope));
          brush.scale(long, size);
          const shine = brush.createRadialGradient(0.25, 0, 0, 0, 0, 1);
          shine.addColorStop(0, "rgba(255,255,255,.62)");
          shine.addColorStop(0.35, `rgba(${g.tint},.36)`);
          shine.addColorStop(1, `rgba(${g.tint},0)`);
          brush.fillStyle = shine;
          brush.fillRect(-1, -1, 2, 2);
        }
      }
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.drawImage(layer, 0, 0);
      pen.restore();
    });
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
      scene.box.querySelectorAll(".flow-tile").forEach((el) => {
        const right = el.classList.contains("right"), i = Number(el.dataset.i);
        el.animate({ opacity: [0, 1], transform: [`translateX(${right ? 18 : -18}px) scale(.94)`, "none"] },
          { duration: 700, delay: (right ? 620 : 0) + i * 90, easing: "cubic-bezier(.2,1.15,.3,1)", fill: "backwards" });
      });
      scene.box.querySelectorAll(".flow-label").forEach((el, i) => el.animate({ opacity: [0, 1] }, { duration: 500, delay: 900 + i * 70, fill: "backwards" }));
    }
    wake();
  }

  function build() {
    const box = document.getElementById("moneyFlowDiagram");
    if (!data || !box) return;
    const plan = arrange(data);
    const tile = (n, i, side) => `<div class="flow-tile ${side}" data-i="${i}" style="--hue:${USER_COLORS[n.name] || "#ffd400"};top:${n.y}px;height:${n.h}px">
      ${USER_AVATARS[n.name] && n.h >= PHOTO_FROM ? avatarCircleHtml(n.name, 28) : ""}<b>${escapeHtml(n.name)}</b><span>${formatEuro(n.total)}</span></div>`;
    box.style.height = `${plan.height}px`;
    box.innerHTML = `<canvas aria-hidden="true"></canvas>${plan.left.map((n, i) => tile(n, i, "left")).join("")}${plan.right.map((n, i) => tile(n, i, "right")).join("")}
      ${plan.strands.filter((f) => f.label).map((f) => `<span class="flow-label" style="top:${f.y0}px">${formatEuro(f.s.amount)}</span>`).join("")}`;
    const canvas = box.querySelector("canvas");
    const width = canvas.offsetWidth;
    scene = null;
    if (!width) return; // Ansicht ist gerade nicht offen, play() holt es nach
    const dpr = Math.min(3, devicePixelRatio || 1);
    canvas.width = Math.ceil(width * dpr);
    canvas.height = Math.ceil(plan.height * dpr);
    const layer = document.createElement("canvas");
    layer.width = canvas.width;
    layer.height = canvas.height;
    scene = { box, canvas, layer, pen: canvas.getContext("2d"), width, height: plan.height, dpr, start: 0, near: true, strands: plan.strands.map((f) => light(f, width, plan.height, dpr)) };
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
