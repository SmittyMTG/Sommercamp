/* Liquid Glass: ziehbare Linse in der Tab-Leiste und ein knappes Nachgeben beim Drücken.
   Rein optisch und unabhängig von app.js — fällt die Datei aus, läuft alles weiter. */
(() => {
  /* Lichtbrechung der Linse. Zeichnet, solange sie angehoben ist, die ganze Leiste:
     außerhalb der Linse die normale Beschriftung, innerhalb die gebrochene. Zum Rand
     hin wird immer weiter innen abgetastet (bend), dadurch dehnt sich die Schrift
     erst und klappt dann gespiegelt um. Jede Wellenlänge bricht etwas anders stark,
     das ergibt die Regenbogensäume. WebGL statt SVG-Filter, weil Safari Filter auf
     den Hintergrund nicht kann. Ohne WebGL bleibt die einfache Lupe aus DOM-Kopien. */
  const PAD = 16;
  const VERTEX = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
  const FRAGMENT = `
    precision highp float;
    uniform sampler2D tex;
    uniform vec2 size, center, halfSize;
    uniform float dpr, g, speed;
    uniform vec3 accent, base;
    // Quadrat statt pow(): pow() mit negativer Basis ist in GLSL undefiniert (iPhone!)
    float bell(float x) { return exp(-x * x); }
    float ink(vec2 p) { return texture2D(tex, p / size).a; }
    void main() {
      vec2 p = vec2(gl_FragCoord.x, size.y * dpr - gl_FragCoord.y) / dpr;
      vec2 v = p - center;
      float r = min(halfSize.x, halfSize.y);
      vec2 q = abs(v) - halfSize + r;
      float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
      vec2 n = normalize(max(q, vec2(1e-4))) * vec2(v.x < 0. ? -1. : 1., v.y < 0. ? -1. : 1.);
      float inside = smoothstep(.6, -.6, d);
      float depth = max(-d, 0.);

      // An den runden Enden bricht es breit, an den geraden Kanten nur als schmaler
      // Saum — sonst wäre die Beschriftung in der Linsenmitte nicht mehr lesbar.
      float vertical = n.y * n.y;
      float band = r * mix(.78, .2, vertical * vertical * vertical);
      float edge = 1. - clamp(depth / band, 0., 1.);
      float bend = edge * edge * band * 1.75 * g;
      float spread = .42 + .5 * speed;
      vec2 mid = center + v / (1. + .14 * g);
      vec3 light = vec3(0.), direct = vec3(0.), total = vec3(0.);
      float slight = edge * edge * band * .2 * g;
      for (int i = 0; i < 13; i++) {
        float l = float(i) / 12.;
        vec3 w = max(1. - abs(l - vec3(0., .5, 1.)) * 2., 0.);
        light += w * ink(mid - n * bend * (1. + spread * (l - .5)));
        direct += w * ink(mix(mid, p, edge) - n * slight * (1. + 2.4 * (l - .5)));
        total += w;
      }
      // Der starke Bruch zeigt am Rand nur, was weiter innen liegt. Was genau unter dem
      // Rand steht, wäre damit nirgends zu sehen und würde beim langsamen Ziehen
      // verschwinden. Deshalb scheint es dort zusätzlich fast gerade durch.
      float through = smoothstep(.04, .4, edge) * g;
      light = max(light / total * (1. - .6 * through * (1. - speed)), direct / total * through);
      vec3 glyph = light * mix(accent, vec3(1.), edge * .6 * g);

      float line = .2 + .8 * vertical;
      vec3 rim = vec3(bell((depth - .9) / .8)) * .55 * line;
      vec3 ring = vec3(bell((depth - 4.2) / 1.1), bell((depth - 4.9) / 1.1), bell((depth - 5.6) / 1.1)) * .34 * vertical * vertical * smoothstep(halfSize.x, halfSize.x * .25, abs(v.x));
      float dark = bell((depth - 2.6) / 1.3) * .5 * line * (.25 + .75 * g);

      // Auch in Ruhe klares Glas mit Lichtkante, angehoben nur etwas kräftiger.
      vec4 lens = vec4(1.) * mix(.13, .08, g);
      lens = lens * (1. - dark) + vec4(0., 0., 0., dark);
      vec3 add = glyph + (rim + ring) * (.5 + .5 * g);
      float a = clamp(max(add.r, max(add.g, add.b)), 0., 1.);
      lens = vec4(min(add, 1.), a) + lens * (1. - a);

      float o = ink(p);
      vec4 outer = vec4(base * o, o);
      float shade = exp(-max(d, 0.) / 5.) * .3 * g;
      outer += vec4(0., 0., 0., shade) * (1. - outer.a);
      gl_FragColor = mix(outer, lens, inside);
    }`;

  function rgb(color) {
    const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    c.fillStyle = color;
    c.fillRect(0, 0, 1, 1);
    return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map((x) => x / 255);
  }

  function refraction(row, tabs, redraw) {
    const canvas = document.createElement("canvas");
    canvas.className = "lens-gl";
    canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false });
    if (!gl) return null;
    let at = null;
    let ready = false;
    let width = 0, height = 0, dpr = 1;
    let colors = "";

    function setup() {
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.warn("Linse:", gl.getProgramInfoLog(program)); return false; }
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const corner = gl.getAttribLocation(program, "a");
      gl.enableVertexAttribArray(corner);
      gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      colors = "";
      at = new Proxy({}, { get: (c, k) => (c[k] ??= gl.getUniformLocation(program, k)) });
      return true;
    }
    if (!setup()) return null;
    // iOS wirft den Kontext im Hintergrund gern weg: bis er zurück ist, die DOM-Lupe zeigen.
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); ready = false; row.classList.remove("live"); });
    canvas.addEventListener("webglcontextrestored", () => { if (setup()) paint(); });
    row.append(canvas);

    // Beschriftung und Symbole als Deckkraft-Bild, deckungsgleich mit den echten Tabs.
    function paint() {
      if (gl.isContextLost()) return;
      const box = row.getBoundingClientRect();
      const scale = box.width / row.offsetWidth;
      if (!scale) return;
      const local = (b) => ({ x: (b.left - box.left) / scale - row.clientLeft + PAD, y: (b.top - box.top) / scale - row.clientTop + PAD, w: b.width / scale, h: b.height / scale });
      const w = row.clientWidth + 2 * PAD, h = row.clientHeight + 2 * PAD;
      const ratio = Math.min(3, devicePixelRatio || 1);
      const sheet = document.createElement("canvas");
      sheet.width = Math.round(w * ratio);
      sheet.height = Math.round(h * ratio);
      const ctx = sheet.getContext("2d");
      ctx.scale(sheet.width / w, sheet.height / h);
      ctx.fillStyle = "#fff";
      for (const tab of tabs) {
        const walk = document.createTreeWalker(tab, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          const node = walk.currentNode;
          if (!node.data.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const b = local(range.getBoundingClientRect());
          const css = getComputedStyle(node.parentElement);
          ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
          const m = ctx.measureText(node.data.trim());
          const up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
          ctx.fillText(node.data.trim(), b.x, b.y + (b.h + up - down) / 2);
        }
        for (const svg of tab.querySelectorAll("svg")) {
          const b = local(svg.getBoundingClientRect());
          const css = getComputedStyle(svg);
          // Direkt zeichnen statt als Bild laden: Safari meldet SVG-Bilder manchmal als
          // fertig, malt sie aber leer. Andere Formen als path bleiben bei der DOM-Lupe.
          if (svg.querySelector(":not(path)")) { ready = false; return; }
          ctx.save();
          ctx.translate(b.x, b.y);
          ctx.scale(b.w / svg.viewBox.baseVal.width, b.h / svg.viewBox.baseVal.height);
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = parseFloat(css.strokeWidth);
          ctx.lineCap = ctx.lineJoin = "round";
          for (const path of svg.children) ctx.stroke(new Path2D(path.getAttribute("d")));
          ctx.restore();
        }
      }
      width = w; height = h; dpr = sheet.width / w;
      canvas.width = sheet.width;
      canvas.height = sheet.height;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
      ready = true;
      redraw();
    }

    return {
      paint,
      // Zeichnet die Linse und meldet, ob das geklappt hat.
      draw({ x, w, g, speed }) {
        // In Ruhe immer die echten Icons: Das WebGL-Bild kann iOS jederzeit wegwerfen,
        // dann wäre die Leiste leer, bis sich die Linse wieder bewegt.
        const live = ready && g > 0;
        row.classList.toggle("live", live);
        if (!live) return;
        const now = getComputedStyle(row.querySelector(".lens-copy")).color;
        if (now !== colors) { gl.uniform3fv(at.accent, rgb(now)); colors = now; }
        gl.uniform3fv(at.base, [0.969, 0.969, 0.973]);
        gl.uniform2f(at.size, width, height);
        gl.uniform2f(at.center, x + PAD, height / 2);
        gl.uniform2f(at.halfSize, w / 2, ((height - 2 * PAD - 8) / 2) * (1 + 0.17 * g));
        gl.uniform1f(at.dpr, dpr);
        gl.uniform1f(at.g, g);
        gl.uniform1f(at.speed, speed);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
    };
  }

  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  // Die Linse ruht nur an Touch-Geräten: PCs melden „Bewegung reduzieren“ oft bloß,
  // weil die Animationen des Desktops abgeschaltet sind.
  const calmLens = matchMedia("(prefers-reduced-motion: reduce) and (pointer: coarse)");

  // iOS wendet :active nur an, wenn irgendwo ein Touch-Listener hängt.
  document.addEventListener("touchstart", () => {}, { passive: true });

  const spring = getComputedStyle(document.documentElement).getPropertyValue("--spring").trim();

  // Karten steigen beim Wechsel der Ansicht nacheinander auf. Jede Karte einzeln,
  // nicht die Ansicht als Ganzes: opacity auf einem Elternelement schaltet den
  // Weichzeichner der Karten darin ab.
  document.addEventListener("screenchange", () => {
    // Beim Laden blendet schon der Vorhang alles auf einmal ein (app.js)
    if (calm.matches || document.getElementById("curtain")) return;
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

  document.querySelectorAll(".filter-row").forEach((row) => {
    const tabs = [...row.querySelectorAll(".filter")];
    if (!tabs.length) return;

    const lens = document.createElement("div");
    lens.className = "lens";
    lens.setAttribute("aria-hidden", "true");
    const copy = `<div class="lens-copy">${tabs.map(() => "<span></span>").join("")}</div>`;
    lens.innerHTML = copy;
    const copies = [...lens.querySelectorAll(".lens-copy")];
    copies.forEach((c) => [...c.children].forEach((s, i) => { s.innerHTML = tabs[i].innerHTML; }));
    row.append(lens);
    row.classList.add("has-lens");
    const optics = refraction(row, tabs, () => draw());

    // x = Mitte, w = Breite, g = wie weit die Linse angehoben ist (0..1); v* = Tempo.
    const s = { x: 0, w: 0, g: 0, vx: 0, vw: 0, vg: 0 };
    let boxes = [];
    let drag = null;
    let pressed = null; // gedrückter Tab: Die Linse rutscht schon vor dem Loslassen hin
    let frame = 0;
    let before = 0;

    // Ohne aktiven Reiter (Ansicht "Mehr") bleibt sie unsichtbar stehen, wo sie war
    let last = 0;
    const activeBox = () => {
      const i = tabs.findIndex((t) => t.classList.contains("active"));
      if (i >= 0) last = i;
      return boxes[last];
    };
    const nearest = (x) => boxes.reduce((a, b) => (Math.abs(b.c - x) < Math.abs(a.c - x) ? b : a));

    function draw() {
      const g = Math.max(0, Math.min(1, s.g));
      // Schnelle Bewegung zieht die Linse in die Länge und verstärkt den Farbbruch.
      const speed = Math.min(1, Math.abs(s.vx) / 1100) * g;
      const w = s.w + (16 + 16 * speed) * g;
      lens.style.setProperty("--g", g.toFixed(3));
      lens.classList.toggle("up", g > 0);
      lens.style.width = `${w}px`;
      lens.style.transform = `translateX(${s.x - w / 2}px) scaleY(${1 + 0.17 * g})`;
      // Kopie deckungsgleich über die echten Tabs legen und um die Linsenmitte vergrößern.
      const z = 1 + 0.14 * g;
      copies[0].style.transform = `translateX(${w / 2 - (s.x - boxes[0].l) * z}px) scale(${z},${z / (1 + 0.17 * g)})`;
      optics?.draw({ x: s.x, w, g, speed });
    }

    function tick(now) {
      // In Schritten von höchstens 8 ms rechnen: Bei 30 Bildern/s (Stromsparmodus)
      // schaukelt sich die straffe Feder beim Ziehen sonst auf, bis die Linse wegfliegt.
      const time = Math.min(0.064, (now - before) / 1000 || 0.016);
      const steps = Math.ceil(time / 0.008);
      const dt = time / steps;
      before = now;
      const goal = drag?.moved ? { c: drag.x, w: nearest(drag.x).w } : pressed || activeBox();
      const far = Math.abs(goal.c - s.x) > 3;
      const lift = drag || far ? 1 : 0;
      const step = (p, v, to, k, d) => { s[v] += (k * (to - s[p]) - d * s[v]) * dt; s[p] += s[v] * dt; };
      for (let i = 0; i < steps; i++) {
        step("x", "vx", goal.c, drag?.moved ? 900 : 260, drag?.moved ? 52 : 25);
        step("w", "vw", goal.w, 260, 27);
        step("g", "vg", lift, 340, 34);
      }
      const still = !drag && Math.abs(goal.c - s.x) < 0.1 && Math.abs(goal.w - s.w) < 0.1 && s.g < 0.004 && Math.abs(s.vx) < 1;
      if (still) Object.assign(s, { x: goal.c, w: goal.w, g: 0, vx: 0, vw: 0, vg: 0 });
      draw();
      frame = still ? 0 : requestAnimationFrame(tick);
    }
    function run() {
      if (!boxes.length) return;
      if (calmLens.matches) { const b = activeBox(); Object.assign(s, { x: b.c, w: b.w, g: 0 }); draw(); return; }
      if (!frame) { before = performance.now(); frame = requestAnimationFrame(tick); }
    }

    function measure() {
      if (!tabs[0].offsetWidth) return;
      boxes = tabs.map((t) => ({ t, l: t.offsetLeft, w: t.offsetWidth, c: t.offsetLeft + t.offsetWidth / 2 }));
      copies.forEach((c) => [...c.children].forEach((el, i) => { el.style.width = `${boxes[i].w}px`; }));
      optics?.paint();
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
      pressed = nearest(local(e));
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
      // Der Klick kommt am Handy erst kurz nach dem Loslassen, bis dahin nicht zurückrutschen
      if (!moved && e.type === "pointerup") setTimeout(() => { if (!drag) { pressed = null; run(); } }, 80);
      else pressed = null;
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
    // Die eigene Farbe kommt erst nach dem Anmelden dazu (--me-color am <html>)
    new MutationObserver(run).observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    // Schrift lädt nach oder das Fenster ändert sich: neu ausmessen.
    new ResizeObserver(measure).observe(row);
    document.fonts?.ready.then(measure);
  });
})();
