/* Mehr > Claude verbinden: Adresse zum Kopieren und bestehende Verbindungen (siehe assistant.py) */
(() => {
  const list = document.getElementById("assistantList");
  const address = document.getElementById("assistantUrl");
  const copy = document.getElementById("assistantCopy");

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
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(address.value); } catch { address.select(); document.execCommand("copy"); }
    copy.textContent = "Kopiert";
    setTimeout(() => { copy.textContent = "Kopieren"; }, 1600);
  });
  const show = () => { if (document.getElementById("screen-assistant").classList.contains("active")) load().catch(() => {}); };
  document.addEventListener("screenchange", show);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") show(); });
})();
