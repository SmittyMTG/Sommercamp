/* Liquid Glass: Nachwackeln beim Antippen und wandernder Tropfen in der Tab-Leiste.
   Rein optisch und unabhängig von app.js — fällt die Datei aus, läuft alles weiter. */
(() => {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const WOBBLE = ".primary,.secondary,.icon-button,.tiny,.pager-page,.pager-nav,.jump-top-btn,.beneficiary-chip,.payer-dropdown-trigger,.list-card,.money-flow-card";
  // Knöpfe dürfen kräftig wackeln, große Kacheln nur leicht (sonst wirkt es unruhig).
  const strengthOf = (el) => (el.matches(".list-card,.money-flow-card,.payer-dropdown-trigger") ? 0.022 : 0.085);

  function wobble(el, k = strengthOf(el)) {
    if (calm.matches || !el.animate) return;
    const at = (f) => `${1 + k * f} ${1 - k * f}`;
    el.animate(
      { scale: ["1 1", at(1), at(-0.75), at(0.45), at(-0.22), at(0.08), "1 1"] },
      { duration: 620, easing: "ease-out" }
    );
  }

  document.addEventListener("pointerdown", (e) => {
    const el = e.target.closest?.(WOBBLE);
    if (el && !el.disabled) wobble(el);
  }, { passive: true });

  document.querySelectorAll(".filter-row").forEach((row) => {
    const drop = document.createElement("span");
    drop.className = "liquid-drop";
    drop.setAttribute("aria-hidden", "true");
    row.prepend(drop);
    row.classList.add("has-drop");
    let last = null;

    function place(animate) {
      const tab = row.querySelector(".filter.active");
      if (!tab || !tab.offsetWidth) return;
      const next = { l: tab.offsetLeft, t: tab.offsetTop, w: tab.offsetWidth, h: tab.offsetHeight };
      const css = (r) => ({ left: `${r.l}px`, top: `${r.t}px`, width: `${r.w}px`, height: `${r.h}px` });
      if (last && last.l === next.l && last.t === next.t && last.w === next.w && last.h === next.h) return;
      Object.assign(drop.style, css(next));
      if (animate && last && !calm.matches && drop.animate) {
        // Unterwegs zieht sich der Tropfen über beide Tabs lang, wird dabei
        // flacher und schwappt am Ziel einmal über.
        const l = Math.min(last.l, next.l);
        const right = Math.max(last.l + last.w, next.l + next.w);
        const dir = Math.sign(next.l - last.l);
        const thin = next.h * 0.2;
        drop.animate([
          css(last),
          { ...css({ l, t: next.t + thin / 2, w: right - l, h: next.h - thin }), offset: 0.35 },
          { ...css({ l: next.l + dir * 5, t: next.t - 1.5, w: next.w - 4, h: next.h + 3 }), offset: 0.65 },
          { ...css({ l: next.l - dir * 2, t: next.t + 1, w: next.w + 3, h: next.h - 2 }), offset: 0.83 },
          css(next),
        ], { duration: 560, easing: "ease-out" });
      }
      last = next;
    }

    place(false);
    new MutationObserver(() => place(true)).observe(row, { subtree: true, attributes: true, attributeFilter: ["class"] });
    // Schrift lädt nach oder das Fenster ändert sich: ohne Animation nachführen.
    new ResizeObserver(() => place(false)).observe(row);
  });
})();
