"""Einmal durch die Oberfläche klicken, im echten Browser. Nur mit tools/test.sh --alles."""
import os
import subprocess
import sys
import time
import urllib.request

import pytest
from conftest import ROOT
from playwright.sync_api import sync_playwright

pytestmark = pytest.mark.browser
PORT = 8199
URL = f"http://127.0.0.1:{PORT}"
BROWSER = next((p for p in ("/usr/bin/brave", "/usr/bin/chromium", "/usr/bin/google-chrome-stable") if os.path.exists(p)), None)


@pytest.fixture(scope="module")
def server(tmp_path_factory):
    folder = tmp_path_factory.mktemp("vorschau")
    env = os.environ | {"APP_URL": URL}
    subprocess.run([sys.executable, str(ROOT / "tools/seed.py")], cwd=folder, env=env, check=True)
    run = subprocess.Popen([sys.executable, "-m", "uvicorn", "main:app", "--app-dir", str(ROOT), "--port", str(PORT), "--log-level", "warning"], cwd=folder, env=env)
    for _ in range(80):
        try:
            urllib.request.urlopen(URL + "/login")
            break
        except OSError:
            time.sleep(0.1)
    yield
    run.terminate()
    run.wait()


@pytest.fixture(scope="module")
def browser(server):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=BROWSER)
        yield browser
        browser.close()


@pytest.fixture
def page(browser):
    context = browser.new_context(viewport={"width": 393, "height": 852}, permissions=["clipboard-read", "clipboard-write"])
    page = context.new_page()
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL + "/login")
    page.fill("[name=username]", "Mara")
    page.fill("[name=password]", "test")
    page.click("button[type=submit]")
    page.wait_for_selector("#mainNav")
    page.wait_for_selector("#curtain", state="detached")
    page.wait_for_timeout(300)
    yield page
    context.close()
    assert not errors


def test_alle_ansichten_passen_auf_kleine_handys(page):
    page.set_viewport_size({"width": 320, "height": 640})
    for screen in ("home", "calendar", "tasks", "polls", "costs", "more"):
        page.click("#moreButton" if screen == "more" else f"#mainNav [data-screen={screen}]")
        page.wait_for_timeout(500)
        assert page.evaluate("document.querySelector('.screen.active').id") == f"screen-{screen}"
        assert not page.evaluate("(() => { const s = document.querySelector('.app-shell'); return s.scrollWidth > s.clientWidth })()"), screen


def test_zurueck_fuehrt_zur_vorigen_ansicht(page):
    active = lambda: page.evaluate("document.querySelector('.screen.active').id.slice(7)")

    def back(expected):
        page.go_back()
        page.wait_for_selector(f"#screen-{expected}.active")

    page.click("#mainNav [data-screen=calendar]")
    page.click("#mainNav [data-screen=costs]")
    page.click("#mainNav [data-screen=costs]")  # zweimal dieselbe zählt nur einmal
    page.click("#moreButton")
    page.click("#screen-more [data-goto=display]")
    page.click("#screen-display .back-button")
    page.wait_for_selector("#screen-more.active")
    back("costs")
    back("calendar")
    back("home")
    page.go_forward()
    page.wait_for_selector("#screen-calendar.active")
    page.reload()
    page.wait_for_selector("#screen-calendar.active")
    back("home")
    # Bei offenem Fenster schließt Zurück nur das Fenster und fragt nach Eingaben
    page.click("#mainNav [data-screen=polls]")
    page.click("#mainNav [data-screen=home]")
    page.click("#homeAddExpense")
    page.wait_for_timeout(700)
    page.fill("#modalBody input >> nth=0", "Testkauf")
    page.go_back()
    page.click("#confirmDialogOk")
    page.wait_for_function("!document.querySelector('dialog[open]')")
    assert active() == "home"
    back("polls")


def test_ausgabe_verwerfen_fragt_nach(page):
    page.click("#homeAddExpense")
    page.wait_for_timeout(700)
    page.fill("#modalBody input >> nth=0", "Testkauf")
    page.click("#modalCancel")
    page.click("#confirmDialogOk")
    page.wait_for_timeout(500)
    assert not page.evaluate("modal.open")


def test_ki_verbinden(page):
    page.click("#moreButton")
    page.click("[data-goto=assistant]")
    page.wait_for_function("document.getElementById('assistantUrl').value")
    assert page.input_value("#assistantUrl") == URL + "/mcp"
    page.click("[data-copy=assistantUrl]")
    page.wait_for_function("document.querySelector('[data-copy=assistantUrl]').textContent === 'Kopiert'")
    page.click("#assistantTabs [data-ai=chatgpt]")
    assert page.is_visible("[data-ai-panel=chatgpt]") and not page.is_visible("[data-ai-panel=claude]")
    page.click("#assistantTabs [data-ai=other]")
    page.fill("#keyName", "Cursor")
    page.click("#keyForm button")
    page.wait_for_selector("#keyResult", state="visible")
    assert page.input_value("#keyValue").startswith("sc_")
    assert "Cursor" in page.inner_text("#assistantList")
    page.click("#assistantList button")
    page.click("#confirmDialogOk")
    page.wait_for_selector("#assistantList", state="hidden")


def test_aufgaben_auf_home(page):
    page.wait_for_selector("[data-todo=events]")
    groups = page.evaluate("[...document.querySelectorAll('#homeTodoList [data-todo]')].map((b) => b.dataset.todo)")
    assert groups.count("events") == 2 and "photo" in groups and "polls" not in groups  # Mara hat selbst abgestimmt
    page.click("[data-todo=photo]")
    assert page.evaluate("document.querySelector('.screen.active').id") == "screen-profile"
    page.click("#profileBack")
    # Einladung öffnen und zusagen, danach ist die Aufgabe weg
    page.click("[data-todo=events] >> nth=0")
    page.click("#eventList [data-answer=yes]")
    page.wait_for_function("document.querySelectorAll('[data-todo=events]').length === 1")
    page.click("#mainNav [data-screen=home]")
    page.click(".todo-row:has([data-todo=photo]) .icon-button")
    assert not page.locator("[data-todo=photo]").count()
    page.reload()
    page.wait_for_selector("[data-todo=events]")
    page.wait_for_timeout(500)
    assert not page.locator("[data-todo=photo]").count()


def test_termin_ist_erst_einmal_privat(page):
    """Von anderen sieht man nur „Belegt“. Eigene bleiben privat, bis man jemanden antippt oder sie freigibt."""
    page.click("#mainNav [data-screen=calendar]")
    page.wait_for_selector("#eventBusy >> text=Tom · Belegt")
    assert "Zahnarzt" not in page.content()
    page.click("#addEventButton")
    page.wait_for_timeout(700)
    pressed = lambda: page.evaluate("[...document.querySelectorAll('#modalBody .person-chip[aria-pressed=true]')].map((c) => c.textContent)")
    assert pressed() == ["Mara"] and not page.is_checked("#eventShared")
    page.click("#eventEveryone")
    assert len(pressed()) == page.locator("#modalBody .person-chip").count()
    page.click("#eventEveryone")
    assert pressed() == ["Mara"]
    page.fill("#eventTitle", "Friseur")
    page.click("#modalSubmit")
    card = page.locator("#eventList .event", has_text="Friseur")
    card.get_by_text("Privat").wait_for()
    assert not card.locator(".event-answer").count()
    card.locator(".poll-menu").click()
    page.wait_for_timeout(600)
    page.click("#modalBody .person-chip >> text=Lena")
    page.click("#modalSubmit")
    card.locator(".event-answer").wait_for()
    assert card.locator(".event-face").count() == 2
    card.locator(".poll-menu").click()
    page.wait_for_timeout(600)
    page.click("#eventDelete")
    page.click("#confirmDialogOk")
    card.wait_for(state="detached")


def test_rechenweg_beispiel(page):
    page.click("#mainNav [data-screen=costs]")
    page.click("#costsViewRow [data-view=open]")
    page.click("#explainSettlementsBtn")
    step = lambda: page.get_attribute("[data-example]", "data-step")
    assert step() == "1"
    page.click(".ex-steps button >> nth=4")
    assert step() == "5" and page.is_visible(".ex-again")
    page.click("#settlementExplainNext")
    assert page.locator(".explain-example-item").count()


def test_ausgabe_erklaert_was_fehlt(page):
    page.click("#homeAddExpense")
    page.fill("#expenseBetreffInput", "Eis")
    page.fill("#expenseCashInput", "9")
    page.click("#modalSubmit")
    assert "Für wen" in page.inner_text("#modalError")
    page.click(".beneficiary-chip:has-text('Mara')")
    page.click("#modalSubmit")
    page.wait_for_function("document.getElementById('modalError').textContent.includes('weitere Person')")
    page.click(".beneficiary-chip:has-text('Tom')")
    # Doppelt getippt wird trotzdem nur einmal gespeichert
    page.evaluate("modalForm.requestSubmit(); modalForm.requestSubmit()")
    page.wait_for_function("!modal.open")
    assert len([e for e in page.evaluate("api('/api/expenses')") if e["betreff"] == "Eis"]) == 2


@pytest.mark.parametrize("agent, mobile", [
    ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", False),
    ("Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", True),
])
def test_installieren_und_meldungen_nur_am_handy(browser, page, agent, mobile):
    context = browser.new_context(user_agent=agent, storage_state=page.context.storage_state())
    try:
        other = context.new_page()
        with other.expect_response("**/api/push"):
            other.goto(URL)
        other.wait_for_selector("[data-todo=events]")
        # Manche Browser bieten die Installation von sich aus an
        other.evaluate("window.dispatchEvent(new Event('beforeinstallprompt'))")
        other.wait_for_timeout(500)
        for group in ("install", "notify"):
            assert bool(other.locator(f"[data-todo={group}]").count()) == mobile, group
        other.click("#moreButton")
        for row in ("#installApp", "#moreNotify"):
            assert other.is_visible(row) == mobile, row
    finally:
        context.close()


def test_iban_und_passwort_im_profil(page):
    page.click("#moreButton")
    page.click("#moreProfile")
    unfolded = lambda: page.evaluate("['iban', 'password'].filter((n) => !document.getElementById(n + 'Fields').inert)")
    page.click("#passwordFold .fold-toggle")
    assert unfolded() == ["password"]
    page.click("#passwordFold .fold-toggle")
    page.click("#ibanFold .fold-toggle")
    assert unfolded() == ["iban"]
    page.fill("[name=iban]", "DE89 3704 0044 0532 0103 00")
    page.click("#ibanFields button")
    page.wait_for_selector("#ibanError", state="visible")
    page.fill("[name=iban]", "DE89 3704 0044 0532 0130 00")
    page.fill("[name=holder]", "Mara Beispiel")
    page.click("#ibanFields button")
    page.wait_for_function("document.getElementById('ibanState').textContent === '… 3000'")
    # Profil verlassen und wieder öffnen, ohne neu zu laden
    page.click("#profileBack")
    page.click("#profileButton")
    page.wait_for_timeout(300)
    assert page.evaluate("document.getElementById('ibanState').textContent") == "… 3000"
    page.reload()
    page.wait_for_function("document.querySelector('[name=iban]').value === 'DE89 3704 0044 0532 0130 00'")
    page.click("#ibanFold .fold-toggle")
    page.fill("[name=iban]", "")
    page.click("#ibanFields button")
    page.wait_for_function("document.getElementById('ibanState').textContent === ''")


def test_iban_beim_bezahlen_kopieren(page):
    page.set_viewport_size({"width": 320, "height": 640})
    page.click("#mainNav [data-screen=costs]")
    page.click("#costsViewRow [data-view=open]")
    page.click("#accountList [data-copy-iban]")
    page.wait_for_function("document.querySelector('#accountList [data-copy-iban]').textContent === 'Kopiert'")
    assert page.evaluate("navigator.clipboard.readText()") == "DE89370400440532013000"
    assert not page.evaluate("(() => { const s = document.querySelector('.app-shell'); return s.scrollWidth > s.clientWidth })()")
    # Ändert die Person ihre IBAN, steht ohne Neuladen die neue da

    def changed(route):
        response = route.fetch()
        route.fulfill(response=response, body=response.text().replace("DE89370400440532013000", "GB82WEST12345698765432"))

    page.route("**/api/users", changed)
    page.wait_for_function("document.querySelector('#accountList .account-iban').textContent === 'GB82 WEST 1234 5698 7654 32'")


@pytest.mark.parametrize("motion", ["no-preference", "reduce"])
def test_linse_mit_der_maus_ziehen(page, motion):
    page.emulate_media(reduced_motion=motion)
    lift = lambda: page.evaluate("Number(document.querySelector('#mainNav .lens').style.getPropertyValue('--g'))")
    middle = lambda name: (lambda b: (b["x"] + b["width"] / 2, b["y"] + b["height"] / 2))(page.locator(f"#mainNav [data-screen={name}]").bounding_box())
    page.mouse.move(*middle("home"))
    page.mouse.down()
    page.wait_for_function("Number(document.querySelector('#mainNav .lens').style.getPropertyValue('--g')) > .8")
    page.mouse.move(*middle("costs"), steps=12)
    page.wait_for_timeout(300)
    assert lift() > .8
    page.mouse.up()
    page.wait_for_function("Number(document.querySelector('#mainNav .lens').style.getPropertyValue('--g')) === 0")
    assert page.evaluate("document.querySelector('.screen.active').id") == "screen-costs"
    # Auch beim einfachen Klick gleitet sie hin
    page.click("#mainNav [data-screen=home]")
    page.wait_for_function("Number(document.querySelector('#mainNav .lens').style.getPropertyValue('--g')) > .5")


def test_icons_der_leiste_verschwinden_nie(page):
    """In Ruhe stehen die echten Icons da, in Bewegung sind alle im WebGL-Bild."""
    hidden = lambda: page.evaluate("""() => [...document.querySelectorAll('#mainNav .filter .ico')]
        .filter((i) => getComputedStyle(i).stroke === 'rgba(0, 0, 0, 0)').length""")
    rest = lambda: page.wait_for_function("Number(document.querySelector('#mainNav .lens').style.getPropertyValue('--g')) === 0")
    rest()
    assert page.locator("#mainNav .filter .ico").count() == 5 and hidden() == 0
    assert not page.locator("#mainNav .filter .ico :not(path)").count()
    page.evaluate("""() => { window.wasLive = false; const n = document.querySelector('#mainNav');
        new MutationObserver(() => { wasLive ||= n.classList.contains('live'); }).observe(n, { attributes: true }); }""")
    for screen in ("costs", "polls", "home"):
        page.click(f"#mainNav [data-screen={screen}]")
        page.wait_for_selector(f"#screen-{screen}.active")
        rest()
        assert hidden() == 0
    assert page.evaluate("wasLive || !document.createElement('canvas').getContext('webgl')")


def test_linse_ruht_am_handy_bei_reduzierter_bewegung(browser, page):
    context = browser.new_context(viewport={"width": 393, "height": 852}, is_mobile=True, has_touch=True,
                                  reduced_motion="reduce", storage_state=page.context.storage_state())
    try:
        phone = context.new_page()
        phone.goto(URL)
        phone.wait_for_selector("#mainNav .lens", state="attached")
        phone.evaluate("""() => { window.top_g = 0; const l = document.querySelector('#mainNav .lens');
            new MutationObserver(() => { top_g = Math.max(top_g, Number(l.style.getPropertyValue('--g'))); }).observe(l, { attributes: true }); }""")
        phone.tap("#mainNav [data-screen=costs]")
        phone.wait_for_selector("#screen-costs.active")
        phone.wait_for_timeout(400)
        assert phone.evaluate("top_g") == 0
    finally:
        context.close()


@pytest.mark.parametrize("hold", [0, 700])
def test_linse_gleitet_von_home_zu_finanzen(page, hold):
    """Kurzer Klick und langes Halten, so wie an einem PC mit abgeschalteten Animationen."""
    page.emulate_media(reduced_motion="reduce")
    page.evaluate("""() => { window.path = []; const l = document.querySelector('#mainNav .lens');
        const middle = () => { const b = l.getBoundingClientRect(); return b.x + b.width / 2; };
        new MutationObserver(() => path.push(middle())).observe(l, { attributes: true }); }""")
    center = lambda name: page.evaluate("(n) => { const b = document.querySelector(`#mainNav [data-screen=${n}]`).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }", name)
    start, end = center("home")[0], center("costs")[0]
    page.mouse.move(*center("costs"))
    page.mouse.down()
    page.wait_for_timeout(hold)
    page.mouse.up()
    page.wait_for_selector("#screen-costs.active")
    # Erst wenn sie angekommen ist: Vor dem ersten Bild steht --g auch auf 0
    page.wait_for_function("(end) => path.length && Math.abs(path.at(-1) - end) < 2 && Number(document.querySelector('#mainNav .lens').style.getPropertyValue('--g')) === 0", arg=end)
    path = page.evaluate("path")
    between = [x for x in path if start + 20 < x < end - 20]
    # Auf ausgelasteten Rechnern kommen nur wenige Bilder, ein Sprung hätte gar keins dazwischen
    assert len(between) >= 2, "springt statt zu gleiten"
    assert abs(path[-1] - end) < 2


def test_terminbild_auf_home(page):
    """Bild zeigen, ohne Bild oder bei fehlender Datei gar keins, nie einen Platzhalter."""
    picture = {"path": "/static/bg.svg"}

    def events(route):
        response = route.fetch()
        route.fulfill(response=response, json=[e | {"picture": picture["path"]} for e in response.json()])

    shows = lambda path: page.wait_for_function("(p) => { const i = document.querySelector('.home-event-img'); return i.getAttribute('src') === p && i.complete && i.naturalWidth > 0; }", arg=path)
    hidden = lambda: page.wait_for_selector(".home-event-img", state="hidden")
    hidden()
    page.route("**/api/events", events)
    page.reload()
    shows("/static/bg.svg")
    picture["path"] = "/static/uploads/events/fehlt.svg"
    page.reload()
    page.wait_for_selector("#homeEvent .home-event-date")
    page.wait_for_timeout(300)
    hidden()


def test_terminbild_in_allen_listen(page):
    """Karten im Kalender, weitere Termine auf Home und Zu erledigen. Fehlt die Datei, bleibt nichts Kaputtes stehen."""
    picture = {"path": "/static/bg.svg"}

    def events(route):
        response = route.fetch()
        found = [e | {"picture": picture["path"]} for e in response.json()]
        # Ein Termin zugesagt, einer offen: So stehen beide auch auf Home
        route.fulfill(response=response, json=[e | {"mine": "yes" if i else "open"} for i, e in enumerate(found)])

    page.route("**/api/events", events)
    page.reload()
    page.wait_for_selector("#homeEvent .home-row .event-thumb")
    page.wait_for_selector("#homeTodoList .event-thumb")
    page.click("#mainNav [data-screen=calendar]")
    page.wait_for_function("(() => { const all = [...document.querySelectorAll('#eventList .event')]; return all.length > 1 && all.every((c) => c.querySelector('.event-img')?.naturalWidth > 0); })()")
    page.set_viewport_size({"width": 320, "height": 640})
    assert not page.evaluate("(() => { const s = document.querySelector('.app-shell'); return s.scrollWidth > s.clientWidth })()")
    picture["path"] = "/static/uploads/events/fehlt.svg"
    page.reload()  # der Kalender bleibt dabei offen
    page.wait_for_selector("#homeTodoList [data-todo=events] > .ico:first-child", state="attached")
    page.wait_for_function("!document.querySelector('.event-img, .event-thumb') && document.querySelectorAll('#eventList .event').length > 1")


@pytest.mark.parametrize("touch", [False, True])
def test_linse_rutscht_schon_beim_druecken(browser, page, touch):
    context = browser.new_context(viewport={"width": 393, "height": 852}, is_mobile=touch, has_touch=touch, storage_state=page.context.storage_state())
    try:
        other = context.new_page()
        other.goto(URL)
        other.wait_for_selector("#mainNav .lens", state="attached")
        other.wait_for_timeout(800)
        box = lambda s: other.evaluate("(s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }", s)
        near = lambda name: other.wait_for_function("""(s) => { const m = (e) => { const b = document.querySelector(e).getBoundingClientRect(); return b.x + b.width / 2; };
            return Math.abs(m('#mainNav .lens') - m(s)) < 3; }""", arg=f"#mainNav [data-screen={name}]")
        active = lambda: other.evaluate("document.querySelector('.screen.active').id")
        cdp = context.new_cdp_session(other)
        x, y = box("#mainNav [data-screen=costs]")
        if touch:
            cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        else:
            other.mouse.move(x, y)
            other.mouse.down()
        near("costs")
        assert active() == "screen-home"  # noch gedrückt
        # Weiterziehen geht von dort aus
        x, y = box("#mainNav [data-screen=polls]")
        if touch:
            cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y}]})
            near("polls")
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        else:
            other.mouse.move(x, y, steps=5)
            near("polls")
            other.mouse.up()
        other.wait_for_selector("#screen-polls.active")
        near("polls")
    finally:
        context.close()


def test_umfrage_aus_whatsapp_und_suche(page):
    page.set_viewport_size({"width": 320, "height": 640})
    page.click("#mainNav [data-screen=polls]")
    page.click("#addPollButton")
    page.fill("#pollQuestion", "Käsefondue oder Raclette?")
    page.fill("[placeholder='Antwort 1']", "Fondue")
    assert not page.is_visible(".poll-answer .person-chips")
    page.click("label:has(#pollOld)")
    page.fill("[placeholder='Antwort 2']", "Raclette")
    chip = lambda answer, name: page.locator(".poll-answer", has=page.locator(f"[placeholder='Antwort {answer}']")).locator(f".person-chip:has-text('{name}')")
    chip(1, "Tom").click()
    chip(2, "Tom").click()  # nur eine Antwort erlaubt: wandert mit
    assert chip(1, "Tom").get_attribute("aria-pressed") == "false"
    page.click("#modalSubmit")
    page.wait_for_selector("#pollError", state="visible")  # Datum fehlt
    page.fill("#pollDay", "2026-03-12")
    page.click("#modalSubmit")
    page.wait_for_function("!modal.open")
    page.wait_for_function("document.querySelectorAll('#pollList .poll').length === 2")
    assert "12. März 2026" in page.inner_text("#pollIndexList") and "WhatsApp" not in page.inner_text("#screen-polls")
    shown = lambda: page.locator("#pollList .poll:not(.hidden)").count()
    page.fill("#pollSearch", "raclette kase")
    assert shown() == 1 and page.locator("#pollIndexList [data-poll]").count() == 1
    page.click("#pollIndexList [data-poll]")
    page.fill("#pollSearch", "gibtsnicht")
    assert shown() == 0 and page.is_visible("#pollNoHit")
    page.fill("#pollSearch", "")
    assert shown() == 2
    assert not page.evaluate("(() => { const s = document.querySelector('.app-shell'); return s.scrollWidth > s.clientWidth })()")


def test_aufgaben(page):
    page.click("#mainNav [data-screen=tasks]")
    row = lambda name: page.locator(".task", has_text=name)
    row("Packliste").get_by_text("Übernehmen").click()
    page.wait_for_function("[...document.querySelectorAll('#taskList .group')][0].textContent.includes('Packliste')")
    row("Packliste").get_by_text("Abgeben").wait_for()
    # Öffnen lässt sich nur, was man bearbeiten darf
    assert not row("Packliste").locator(".task-open").count()
    page.click("#addTaskButton")
    page.wait_for_timeout(700)
    page.fill("#taskTitle", "Sonnencreme <b>")
    due = page.evaluate("new Date().toLocaleDateString('sv-SE')")
    # Anfangs ist alles eingeklappt, nur man selbst ist ausgewählt
    option = lambda key: page.locator(f"#modalBody [data-panel={key}]")
    who = lambda: (option("People").locator("span").first.inner_text(), option("People").get_attribute("aria-label"), option("People").locator(".poll-faces > *").count())
    assert [option(k).inner_text() for k in ("Deadline", "Reminder")] == ["Deadline", "Reminder"] and who() == ("Wer", "Wer: Mara", 1)
    assert not page.locator(".task-panel:visible").count() and not page.query_selector("#taskPrivate")
    option("Deadline").click()
    page.fill("#taskDue", due)
    option("People").click()
    assert not page.is_visible("#taskDue") and option("Deadline").inner_text() == "Heute"
    page.click("#modalBody .person-chip >> text=Tom")
    assert who() == ("Wer", "Wer: Mara, Tom", 2)
    page.click("#modalSubmit")
    row("Sonnencreme <b>").get_by_text("Heute").wait_for()
    # Fälliges steht auch im Kalender und führt zurück zur Aufgabe
    page.click("#mainNav [data-screen=calendar]")
    page.click(f"#calGrid [data-day='{due}']")
    assert page.locator("#calGrid .picked i.due").count() == 1
    page.click("#eventTasks >> text=Sonnencreme")
    row("Sonnencreme").locator(".task-check").click()
    page.wait_for_selector(".task.done >> text=Sonnencreme")
    # Ohne weitere Angaben privat, mit Reminder
    page.click("#addTaskButton")
    page.wait_for_timeout(700)
    page.fill("#taskTitle", "Geheim")
    option("Reminder").click()
    page.fill("#taskRemindDay", page.evaluate("new Date(Date.now() + 864e5).toLocaleDateString('sv-SE')"))
    assert option("Reminder").inner_text() == "Morgen, 09:00"
    page.click("#modalSubmit")
    row("Geheim").get_by_text("Morgen, 09:00").wait_for()
    assert row("Geheim").locator(".task-meta").inner_text().strip() == "Morgen, 09:00"  # privat ist normal, kein Zeichen
    assert not row("Geheim").locator("[aria-label=Privat]").count()
    # Beim Bearbeiten steht alles wieder da, ohne Auswahl kann sie jeder übernehmen
    row("Geheim").locator(".task-meta").click(force=True)  # irgendwo in der Zeile
    page.wait_for_timeout(700)
    assert [option(k).inner_text() for k in ("Deadline", "Reminder")] == ["Deadline", "Morgen, 09:00"] and who() == ("Wer", "Wer: Mara", 1)
    option("People").click()
    page.click("#modalBody .person-chip >> text=Mara")
    assert who() == ("Wer will", "Wer will", 0)
    page.click("#modalSubmit")
    row("Geheim").get_by_text("Übernehmen").wait_for()


def test_listen(page):
    page.click("#mainNav [data-screen=tasks]")
    card = lambda name: page.locator(".task-list", has_text=name)
    # Zugeklappt nur der Stand. Was mir darin zugewiesen ist, steht auch oben.
    assert "2 offen · Tom" in card("Einkaufen").inner_text()
    assert "Einkaufen" in page.locator("#taskList > .group").first.locator(".task", has_text="Brötchen").inner_text()
    page.click("#addTaskList")
    page.wait_for_timeout(700)
    page.fill("#taskListName", "Packen <i>")
    page.click("#modalSubmit")
    card("Packen <i>").get_by_text("Leer · Privat").wait_for()
    # Neue Listen sind gleich offen
    card("Packen").locator("[data-add]").click()
    page.wait_for_timeout(700)
    option = lambda key: page.locator(f"#modalBody [data-panel={key}]")
    assert (option("People").get_attribute("aria-label"), option("Lists").inner_text()) == ("Wer: Mara", "Packen <i>")
    page.fill("#taskTitle", "Schlafsack")
    page.click("#modalSubmit")
    card("Packen").locator(".task", has_text="Schlafsack").wait_for()
    assert "1 offen" in card("Packen").inner_text() and not card("Packen").get_by_text("Übernehmen").count()
    assert page.locator(".task", has_text="Schlafsack").count() == 1  # nicht noch einmal unter „Für dich“
    page.reload()
    page.wait_for_selector("#curtain", state="detached")
    page.wait_for_timeout(500)
    folded = lambda name: card(name).locator(".fold-body").evaluate("(e) => e.inert && e.getBoundingClientRect().height < 1")
    assert not folded("Packen") and folded("Einkaufen")
    # In die geteilte Liste verschieben: Zur Auswahl stehen nur deren Leute
    card("Packen").locator(".task-open").click()
    page.wait_for_timeout(700)
    page.click("#modalBody [data-panel=Lists]")
    page.click("#taskLists >> text=Einkaufen")
    page.click("#modalBody [data-panel=People]")
    assert page.locator("#taskPeople .person-chip").all_inner_texts() == ["Mara", "Tom"]
    page.click("#modalSubmit")
    card("Einkaufen").locator(".task", has_text="Schlafsack").wait_for()
    card("Einkaufen").locator(".task", has_text="Schlafsack").locator(".task-check").click()
    card("Einkaufen").locator(".task.done", has_text="Schlafsack").wait_for()
    card("Packen").locator("[data-edit]").click()
    page.wait_for_timeout(600)
    page.click("#taskListDelete")
    page.click("#confirmDialogOk")
    card("Packen").wait_for(state="detached")


def test_mehr_sitzt_oben(page):
    """Dort ist unten nichts aktiv, die Linse verschwindet und kommt beim nächsten Punkt wieder."""
    shown = lambda: page.evaluate("[...document.querySelectorAll('#mainNav .lens, #mainNav .lens-gl')].some((e) => getComputedStyle(e).visibility === 'visible')")
    assert shown()
    page.click("#moreButton")
    page.wait_for_selector("#screen-more.active")
    assert not shown() and not page.locator("#mainNav .active").count()
    page.click("#mainNav [data-screen=tasks]")
    page.wait_for_selector("#screen-tasks.active")
    assert shown()


def test_beim_laden_kommt_alles_auf_einmal(page):
    """Der Vorhang bleibt zu, solange noch etwas lädt, aber nie ewig."""
    waiting = []
    page.route("**/api/expenses/open", lambda route: waiting.append(route))
    page.reload()
    page.wait_for_timeout(900)
    assert waiting and page.evaluate("getComputedStyle(document.getElementById('curtain')).opacity") == "1"
    for route in waiting:
        route.continue_()
    page.unroute("**/api/expenses/open")
    page.wait_for_selector("#curtain", state="detached", timeout=1500)
    page.route("**/api/expenses/open", lambda route: None)
    page.reload()
    page.wait_for_selector("#curtain", state="detached", timeout=4000)


def test_loeschen_ohne_netz_sagt_bescheid(page):
    page.click("#mainNav [data-screen=polls]")
    page.locator("#pollList .poll-menu").first.click()
    page.wait_for_timeout(600)
    page.route("**/api/polls/*", lambda route: route.fulfill(status=403, json={"error": "Das darfst du nicht"}))
    page.click("#pollDelete")
    page.click("#confirmDialogOk")
    page.wait_for_selector("#modalError >> text=Das darfst du nicht")
    page.unroute("**/api/polls/*")


def test_muelleimer_bei_allen_ausgaben(page):
    """Alle Beträge stehen untereinander. Bei fremden Ausgaben steht im Fenster, wem man Bescheid sagen muss."""
    page.click("#mainNav [data-screen=costs]")
    page.click("#costsViewRow [data-view=entry]")
    page.wait_for_selector("#expenseList .list-card")
    page.wait_for_timeout(1200)  # erst messen, wenn die Karten zur Ruhe gekommen sind
    assert page.locator("#expenseList .list-card").count() == page.locator("#expenseList .delete-btn").count()
    assert page.evaluate("new Set([...document.querySelectorAll('#expenseList .list-card-sum')].map((b) => Math.round(b.getBoundingClientRect().right))).size") == 1
    foreign = page.evaluate("""async () => { const all = await (await fetch('/api/expenses')).json();
        return all.find((e) => e.status === 'offen' && e.created_by && e.created_by !== 'Mara').betreff; }""")
    count = page.locator("#expenseList .list-card").count()
    page.locator("#expenseList .list-card", has_text=foreign).first.locator(".delete-btn").click()
    page.wait_for_selector("#modal >> text=/Bitte sag .+ Bescheid/")
    page.wait_for_timeout(600)
    page.click("#modalSubmit")
    page.wait_for_selector("#modal", state="hidden")
    assert page.locator("#expenseList .list-card").count() == count


def test_ueberweisung_zuruecknehmen(page):
    """Den Mülleimer sehen alle, bei fremden steht dort nur, wem man Bescheid sagen muss."""
    page.evaluate("""async () => { const open = await (await fetch('/api/expenses/open')).json(); const d = open.find((x) => x.from === 'Mara');
        const users = await (await fetch('/api/users')).json();
        await fetch('/api/expenses/settle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to_id: users.find((u) => u.username === d.to).id, amount: 1 }) }); }""")
    # Dieselbe Überweisung einmal so, als käme sie von Tom
    foreign = {"on": True}

    def rows(route):
        response = route.fetch()
        route.fulfill(response=response, json=[e | ({"glaubiger": "Tom"} if foreign["on"] and e["status"] == "getilgt" else {}) for e in response.json()])

    page.route("**/api/expenses", rows)
    page.reload()
    page.click("#mainNav [data-screen=costs]")
    page.click("#costsViewRow [data-view=entry]")
    trash = page.locator("#expenseList [aria-label=Zurücknehmen]")
    trash.click()
    page.wait_for_selector("#modal >> text=Bitte sag Tom Bescheid")
    page.wait_for_timeout(600)
    page.click("#modalSubmit")
    assert trash.count() == 1
    foreign["on"] = False
    page.reload()
    trash.click()
    page.wait_for_timeout(600)
    page.click("#modalSubmit")
    page.wait_for_function("!document.querySelector('#expenseList [aria-label=Zurücknehmen]')")
