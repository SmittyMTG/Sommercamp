/* Mehr > KI verbinden: Adresse, Schlüssel und bestehende Verbindungen (siehe assistant.py) */
(() => {
  const list = document.getElementById("assistantList");
  const address = document.getElementById("assistantUrl");
  const screen = document.getElementById("screen-assistant");
  const tabs = document.getElementById("assistantTabs");
  const keyResult = document.getElementById("keyResult");
  const keyValue = document.getElementById("keyValue");

  async function load() {
    const { url, connected } = await api("/api/assistants");
    address.value = url;
    list.classList.toggle("hidden", !connected.length);
    list.innerHTML = connected.map((c) => `<div class="group-row"><span>${escapeHtml(c.app)}<small>seit ${new Date(c.since).toLocaleDateString("de-DE", { day: "numeric", month: "long" })}</small></span>
      <button type="button" class="secondary compact" data-id="${escapeHtml(c.id)}">Trennen</button></div>`).join("");
  }
  list.addEventListener("click", async (e) => {
    const id = e.target.closest("[data-id]")?.dataset.id;
    if (!id || !(await showConfirm("Der Zugriff endet sofort.", "Trennen", "Verbindung trennen?"))) return;
    await api(`/api/assistants/${id}`, "DELETE");
    await load();
  });
  screen.addEventListener("click", async (e) => {
    const copy = e.target.closest("[data-copy]");
    if (!copy) return;
    const field = document.getElementById(copy.dataset.copy);
    try { await navigator.clipboard.writeText(field.value); } catch { field.select(); document.execCommand("copy"); }
    copy.textContent = "Kopiert";
    setTimeout(() => { copy.textContent = "Kopieren"; }, 1600);
  });
  tabs.addEventListener("click", (e) => {
    const chosen = e.target.closest("[data-ai]")?.dataset.ai;
    if (!chosen) return;
    tabs.querySelectorAll("[data-ai]").forEach((b) => b.classList.toggle("active", b.dataset.ai === chosen));
    screen.querySelectorAll("[data-ai-panel]").forEach((p) => p.classList.toggle("hidden", p.dataset.aiPanel !== chosen));
  });
  document.getElementById("keyForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("keyName");
    try {
      keyValue.value = (await api("/api/assistants/key", "POST", { name: name.value })).key;
    } catch (err) { await showConfirm(err.message, "OK", "Kein Schlüssel erstellt"); return; }
    keyResult.classList.remove("hidden");
    name.value = "";
    await load();
  });
  // Der Schlüssel bleibt nicht stehen, wenn man die Seite verlässt
  document.addEventListener("screenchange", () => { if (!screen.classList.contains("active")) { keyValue.value = ""; keyResult.classList.add("hidden"); } });
  const show = () => { if (screen.classList.contains("active")) load().catch(() => {}); };
  document.addEventListener("screenchange", show);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") show(); });
})();
