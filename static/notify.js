/* Benachrichtigungen: Schalter für dieses Gerät und je Art (siehe push.py). Auf dem
   iPhone gibt es sie nur in der installierten App, dort führt der Schalter sonst zur
   Installation. Am PC wird nichts davon angeboten. */
(() => {
  const toggle = document.getElementById("notifyDevice");
  const note = document.getElementById("notifyNote");
  const kinds = document.getElementById("notifyKinds");
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const menuRow = document.getElementById("moreNotify");
  let key = "";
  menuRow.classList.toggle("hidden", !isMobile);

  const send = (path, method, body) => fetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => { if (!r.ok) throw new Error("Der Server hat das nicht angenommen."); return r.json(); });
  const bytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const same = (sub) => {
    const used = sub.options?.applicationServerKey;
    return !used || String(new Uint8Array(used)) === String(bytes(key));
  };
  const subscription = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();

  function say(text) {
    note.textContent = text || "";
    note.classList.toggle("hidden", !text);
  }

  async function enable() {
    if (!supported) {
      if (isIos && !isInstalled) { document.getElementById("installApp").click(); return false; }
      throw new Error("Dieser Browser kann keine Benachrichtigungen.");
    }
    // Zuerst die Erlaubnis: iOS zeigt die Frage nur direkt nach dem Tippen.
    if (await Notification.requestPermission() !== "granted") {
      throw new Error("In den Einstellungen des Geräts sind Benachrichtigungen für diese App aus.");
    }
    await navigator.serviceWorker.register("/sw.js");
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub && !same(sub)) { await sub.unsubscribe(); sub = null; }
    try {
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
    } catch {
      throw new Error(navigator.brave
        ? "Brave blockiert das. Einstellungen → Datenschutz → „Google-Dienste für Push-Nachrichten“ einschalten."
        : "Der Browser lässt Benachrichtigungen gerade nicht zu.");
    }
    const { new: fresh } = await send("/api/push/devices", "POST", sub.toJSON());
    if (fresh) await send("/api/push/test", "POST", {});
    return true;
  }

  async function disable() {
    const sub = await subscription();
    if (!sub) return;
    await send("/api/push/devices/remove", "POST", { endpoint: sub.endpoint });
    await sub.unsubscribe();
  }

  async function refresh() {
    const res = await fetch("/api/push");
    if (!res.ok) return;
    const state = await res.json();
    key = state.key;
    kinds.querySelectorAll("input").forEach((i) => { i.checked = state.kinds[i.dataset.kind]; });
    const sub = supported && Notification.permission === "granted" ? await subscription() : null;
    toggle.checked = !!sub;
    kinds.classList.toggle("off", !sub);
    // Am PC nur, wenn hier schon eingeschaltet: sonst ließe es sich nicht mehr ausschalten.
    menuRow.classList.toggle("hidden", !isMobile && !sub);
    // Anmeldung auffrischen, falls hier inzwischen jemand anderes angemeldet ist.
    if (sub) send("/api/push/devices", "POST", sub.toJSON()).catch(() => {});
    // Ohne Unterstützung (iPhone im Browser) steht stattdessen "App installieren" in der Liste
    todos.set("notify", isMobile && supported && !sub ? [{
      title: "Meldungen einschalten", text: "Termine, Umfragen und Geld", later: true,
      open: async () => {
        await set(true);
        if (!note.classList.contains("hidden")) goToScreen("notify");
      },
    }] : []);
  }

  async function set(on) {
    say("");
    toggle.disabled = true;
    try {
      if (on) await enable(); else await disable();
    } catch (err) {
      say(err.message);
    }
    toggle.disabled = false;
    await refresh();
  }

  toggle.addEventListener("change", () => set(toggle.checked));
  kinds.addEventListener("change", (e) => {
    send("/api/push", "PATCH", { [e.target.dataset.kind]: e.target.checked }).catch((err) => { e.target.checked = !e.target.checked; say(err.message); });
  });
  // Nach dem Abmelden soll dieses Gerät keine Meldungen der Person mehr bekommen.
  document.querySelector(".logout-row").addEventListener("click", async (e) => {
    e.preventDefault();
    const target = e.currentTarget.href;
    if (supported) await Promise.race([disable().catch(() => {}), new Promise((r) => setTimeout(r, 2500))]);
    location.href = target;
  });

  // Tipp auf eine Meldung: passende Ansicht öffnen.
  const open = (screen) => { if (document.getElementById(`screen-${screen}`)) goToScreen(screen); };
  navigator.serviceWorker?.addEventListener("message", (e) => open(e.data?.screen));
  const wanted = new URLSearchParams(location.search).get("screen");
  if (wanted) { history.replaceState(history.state, "", "/"); open(wanted); }

  refresh().catch(() => {});
})();
