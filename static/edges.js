/* Dauerhafte Lichtbrechung an den Glasrändern. Safari lässt niemanden an die Pixel
   hinter einem Element, das Wellenbild (bg.svg) kennen wir aber selbst: Eine
   WebGL-Fläche hinter den Karten zeichnet es noch einmal — in der Fläche milchig, am
   Rand umgebogen und nach Wellenlängen zerlegt. Ersetzt für diese Elemente den
   backdrop-filter. Ohne WebGL bleibt es bei der reinen CSS-Fassung. */
(() => {
  const shell = document.querySelector(".app-shell");
  const content = document.getElementById("appContent");
  const bar = document.querySelector(".tabbar");
  if (!shell || !content) return;

  // Querformat zeigt bg-wide.svg: dasselbe Bild, nur breit gezogen. Die Textur passt
  // für beide, es ändern sich nur die Maße.
  const wide = matchMedia("(min-aspect-ratio:1/1)");
  const TEX = { w: 1024, h: 2048 }; // Zweierpotenzen, sonst gibt es in WebGL 1 keine Mipmaps
  const FRAGMENT = `
    precision highp float;
    uniform sampler2D art;
    uniform vec2 size, origin, screen, center, halfSize;
    uniform float height, dpr, radius, blur, alpha, inner;
    vec2 uv(vec2 p) {
      float s = max(screen.x / size.x, screen.y / size.y);
      return (p - screen * .5) / (s * size) + .5;
    }
    vec3 frosted(vec2 p) {
      float s = max(screen.x / size.x, screen.y / size.y);
      float lod = max(log2(max(blur, .01) / s) - .3, 0.) + log2(dpr * s);
      vec3 c = texture2D(art, uv(p), lod).rgb * 2.;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * .7854;
        c += texture2D(art, uv(p + vec2(cos(a), sin(a)) * blur * 1.25), lod).rgb;
      }
      c /= 10.;
      return max(mix(vec3(dot(c, vec3(.213, .715, .072))), c, 1.65), 0.) * 1.08;
    }
    void main() {
      vec2 p = vec2(gl_FragCoord.x / dpr, height - gl_FragCoord.y / dpr);
      vec2 v = p - center;
      vec2 q = abs(v) - halfSize + radius;
      float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - radius;
      if (d > .7) discard;
      vec2 n = max(q.x, q.y) > 0. ? normalize(max(q, vec2(1e-4))) : (q.x > q.y ? vec2(1., 0.) : vec2(0., 1.));
      n *= vec2(v.x < 0. ? -1. : 1., v.y < 0. ? -1. : 1.);
      float band = min(radius * .62, 17.);
      float edge = 1. - clamp(-d / band, 0., 1.);
      vec2 at = origin + p;
      vec3 color = inner > 0. ? frosted(at) : vec3(0.);
      float cover = inner;
      if (edge > 0.) {
        float bend = edge * edge * band * 3.4;
        vec3 sum = vec3(0.), total = vec3(0.);
        for (int i = 0; i < 11; i++) {
          float l = float(i) / 10.;
          vec3 w = max(1. - abs(l - vec3(0., .5, 1.)) * 2., 0.);
          sum += w * texture2D(art, uv(at - n * bend * (1. + 1.1 * (l - .5)))).rgb;
          total += w;
        }
        vec3 bent = sum / total;
        // Der Hintergrund ist sehr dunkel: das gebrochene Licht am Rand etwas sammeln
        // und dort, wo überhaupt Licht ist, leicht schillern lassen.
        float light = dot(bent, vec3(.333));
        vec3 iris = .5 + .5 * cos(6.283 * (edge * 1.1 + (at.x + at.y) / 420.) + vec3(0., 2.1, 4.2));
        bent = bent * (1. + 1.1 * edge) + iris * light * edge * edge * 1.5;
        float k = smoothstep(0., .45, edge);
        color = mix(color, bent, inner > 0. ? k : 1.);
        cover = max(cover, k * .85);
      }
      float a = smoothstep(.6, -.6, d) * alpha * cover;
      gl_FragColor = vec4(min(color, 1.) * a, a);
    }`;

  let art = null;
  let blur = 7;
  let sharpness = 2; // höchstens so viele Pixel je CSS-Pixel, siehe pace()

  function surface(canvas) {
    const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false });
    if (!gl) return null;
    let at = null;
    function setup() {
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}"], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.warn("Glasrand:", gl.getProgramInfoLog(program)); return false; }
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const corner = gl.getAttribLocation(program, "a");
      gl.enableVertexAttribArray(corner);
      gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, art);
      gl.generateMipmap(gl.TEXTURE_2D);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.enable(gl.SCISSOR_TEST);
      at = new Proxy({}, { get: (c, k) => (c[k] ??= gl.getUniformLocation(program, k)) });
      return true;
    }
    if (!setup()) return null;
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); document.documentElement.classList.remove("edges"); });
    canvas.addEventListener("webglcontextrestored", () => { if (setup()) { document.documentElement.classList.add("edges"); wake(300); } });

    return {
      // box = Lage der Zeichenfläche im Fenster, shapes = Glasflächen in Fensterkoordinaten
      draw(box, shapes, inner) {
        if (gl.isContextLost()) return;
        const dpr = Math.min(sharpness, devicePixelRatio || 1);
        const W = Math.round(box.width * dpr), H = Math.round(box.height * dpr);
        if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
        gl.viewport(0, 0, W, H);
        gl.scissor(0, 0, W, H);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(at.origin, box.left, box.top);
        gl.uniform2f(at.size, wide.matches ? 1800 : 1000, wide.matches ? 1000 : 1800);
        gl.uniform2f(at.screen, innerWidth, innerHeight);
        gl.uniform1f(at.height, H / dpr);
        gl.uniform1f(at.dpr, dpr);
        gl.uniform1f(at.blur, blur);
        gl.uniform1f(at.inner, inner);
        for (const s of shapes) {
          const x = s.left - box.left, y = s.top - box.top;
          gl.scissor(Math.floor((x - 1) * dpr), Math.floor(H - (y + s.height + 1) * dpr), Math.ceil((s.width + 2) * dpr), Math.ceil((s.height + 2) * dpr));
          gl.uniform2f(at.center, x + s.width / 2, y + s.height / 2);
          gl.uniform2f(at.halfSize, s.width / 2, s.height / 2);
          gl.uniform1f(at.radius, Math.min(s.radius, s.height / 2, s.width / 2));
          gl.uniform1f(at.alpha, s.alpha);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
      },
    };
  }

  const MARGIN = 220; // Vorrat ober- und unterhalb, für Bilder zwischen zwei Zeichnungen
  const page = document.createElement("canvas");
  page.className = "edge-page";
  const pill = document.createElement("canvas");
  pill.className = "edge-bar";
  let pageGl = null, pillGl = null;
  let top = -1;
  const radii = new WeakMap();
  function shape(el, moving) {
    const b = el.getBoundingClientRect();
    if (!radii.has(el)) radii.set(el, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
    return { left: b.left, top: b.top, width: b.width, height: b.height, radius: radii.get(el), alpha: moving ? Number(getComputedStyle(el).opacity) : 1 };
  }

  function draw() {
    const moving = document.getAnimations().length > 0;
    // Die Fläche liegt im Scrollbereich und fährt mit den Karten mit. Nur wenn der
    // Vorrat knapp wird, rückt sie nach. Nie über das Inhaltsende hinaus, sonst
    // würde sie selbst den Scrollbereich verlängern.
    const end = Math.max(shell.clientHeight, content.offsetTop + content.offsetHeight + parseFloat(getComputedStyle(shell).paddingBottom));
    const height = Math.min(end, shell.clientHeight + 2 * MARGIN);
    const want = Math.max(0, Math.min(end - height, shell.scrollTop - MARGIN));
    if (top < 0 || Math.abs(want - top) > MARGIN / 2 || top + height > end || want === 0) {
      top = want;
      page.style.transform = `translate3d(0,${top}px,0)`;
    }
    page.style.height = `${height}px`;
    const box = page.getBoundingClientRect();
    const shapes = [];
    for (const el of content.querySelectorAll(".screen.active :is(.card,.list-card,.filter-row.has-lens)")) {
      if (!el.offsetParent) continue;
      const s = shape(el, moving);
      if (s.top < box.bottom && s.top + s.height > box.top) shapes.push(s);
    }
    pageGl.draw(box, shapes, 1);
    if (pillGl) pillGl.draw(pill.getBoundingClientRect(), [shape(bar, false)], 0);
  }

  let until = 0;
  let frame = 0;
  let last = 0;
  let slow = 0;
  // Schwache Geräte: erst gröber zeichnen, hilft das nicht, ganz zurück zur
  // CSS-Fassung. 40 ms, weil der Stromsparmodus am iPhone auf 30 Bilder/s drosselt.
  function pace(now) {
    const dt = last ? now - last : 0;
    last = now;
    if (dt > 1000) return true;
    slow = dt > 40 ? slow + Math.min(4, dt / 40) : Math.max(0, slow - 0.5);
    if (slow < 24) return true;
    slow = 0;
    if (sharpness > 1) { sharpness = 1; return true; }
    document.documentElement.classList.remove("edges");
    page.remove();
    pill.remove();
    pageGl = null;
    return false;
  }
  function loop(now) {
    frame = 0;
    if (!pace(now)) return;
    draw();
    if (performance.now() < until) frame = requestAnimationFrame(loop);
    else last = 0;
  }
  function wake(ms) {
    until = Math.max(until, performance.now() + ms);
    if (pageGl && !frame) frame = requestAnimationFrame(loop);
  }

  const image = new Image();
  image.onload = () => {
    art = document.createElement("canvas");
    art.width = TEX.w;
    art.height = TEX.h;
    art.getContext("2d").drawImage(image, 0, 0, TEX.w, TEX.h);
    pageGl = surface(page);
    if (!pageGl) return;
    shell.prepend(page);
    if (bar) { bar.prepend(pill); pillGl = surface(pill); }
    document.documentElement.classList.add("edges");
    const readBlur = () => { blur = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--blur")) || 0; };
    readBlur();
    shell.addEventListener("scroll", () => wake(200), { passive: true });
    document.addEventListener("screenchange", () => wake(1300));
    document.addEventListener("input", () => { readBlur(); wake(100); });
    document.addEventListener("click", () => { readBlur(); wake(900); });
    document.addEventListener("pointerdown", () => wake(900), { passive: true });
    // Mit der Maus heben sich Karten leicht an, der Rand muss mit.
    for (const type of ["pointerover", "pointerout"]) document.addEventListener(type, (e) => { if (e.pointerType === "mouse" && e.target.closest?.(".clickable")) wake(550); }, { passive: true });
    document.addEventListener("load", () => wake(100), true);
    document.addEventListener("visibilitychange", () => wake(100));
    window.addEventListener("resize", () => wake(300));
    new MutationObserver(() => wake(700)).observe(content, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    new ResizeObserver(() => wake(300)).observe(content);
    document.fonts?.ready.then(() => wake(300));
    wake(1300);
  };
  image.src = "/static/bg.svg";
})();
