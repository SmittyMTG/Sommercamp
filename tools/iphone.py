"""Läuft im Container von tools/iphone.sh: alle Ansichten einmal öffnen und fotografieren."""
import os

from playwright.sync_api import sync_playwright

URL = os.environ["URL"]
errors = []
with sync_playwright() as p:
    browser = p.webkit.launch()
    page = browser.new_context(**p.devices["iPhone 15 Pro"]).new_page()
    page.set_default_timeout(8000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL + "/login")
    page.fill("[name=username]", "Smitty")
    page.fill("[name=password]", "test")
    page.tap("button[type=submit]")
    page.wait_for_selector("#mainNav")
    for screen in ("home", "calendar", "tasks", "polls", "costs", "more"):
        page.tap("#moreButton" if screen == "more" else f"#mainNav [data-screen={screen}]")
        page.wait_for_timeout(2500)
        page.screenshot(path=f"/out/{screen}.png")
    print("WebKit", browser.version, "| JS-Fehler:", errors or "keine")
    browser.close()
raise SystemExit(bool(errors))
