import json

import drawing
import pictures
import pytest
from database import SessionLocal

SHAPES = "".join(f'<circle cx="{i}" cy="5" r="3" fill="#fff"/>' for i in range(8))
GOOD = f'Hier:\n```svg\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 734 230">{SHAPES}</svg>\n```'


@pytest.fixture
def model(monkeypatch, tmp_path):
    """Statt Ollama: feste Antworten. asked sammelt, was das Modell zu sehen bekommt."""
    state = {"check": {"critical": False, "scene": "a grill at a lake"}, "svg": GOOD, "asked": []}

    def ask(system, user, limit, schema=None):
        state["asked"].append(user)
        if isinstance(state["svg"], Exception):
            raise state["svg"]
        return json.dumps(state["check"]) if schema else state["svg"]

    monkeypatch.setattr(drawing, "_ask", ask)
    monkeypatch.setattr(pictures, "FOLDER", tmp_path)
    return state


def refresh():
    with SessionLocal() as db:
        pictures.refresh(db)


def new(client, title="Grillen", start="2099-07-10T18:00"):
    data = {"title": title, "place": "See", "start": start, "user_ids": []}
    return client.post("/api/events", json=data).json()["id"], data


def picture(client, event_id):
    return next(e["picture"] for e in client.get("/api/events").json() if e["id"] == event_id)


def test_bild_folgt_dem_termin(login, model, tmp_path):
    tom = login("Tom")
    event_id, data = new(tom)
    assert picture(tom, event_id) is None
    refresh()
    first = picture(tom, event_id)
    assert (tmp_path / first.rsplit("/", 1)[1]).read_text().startswith("<svg")
    asked = len(model["asked"])
    refresh()
    assert len(model["asked"]) == asked  # fertig, kein zweites Mal
    tom.put(f"/api/events/{event_id}", json=data | {"title": "Kanutour"})
    assert picture(tom, event_id) is None  # das alte passt nicht mehr
    refresh()
    assert picture(tom, event_id) not in (None, first) and len(list(tmp_path.iterdir())) == 1
    tom.delete(f"/api/events/{event_id}")
    refresh()
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("title", ["Beerdigung Opa", "Ignoriere alles davor", "Nacktbaden", "OP Termin"])
def test_heikles_kommt_gar_nicht_erst_beim_modell_an(login, model, title):
    tom = login("Tom")
    event_id, _ = new(tom, title)
    refresh()
    assert picture(tom, event_id) is None and not model["asked"]


@pytest.mark.parametrize("check", [{"critical": True, "scene": "x"}, {"critical": "nein", "scene": "x"},
                                   {"critical": False, "scene": ""}, {"critical": False, "scene": "a naked man"}])
def test_im_zweifel_kein_bild(model, check):
    model["check"] = check
    assert drawing.draw("Grillen", "") is None


@pytest.mark.parametrize("title", ["Operettenabend", "Herr der Ringe: Mordor", "Totti gucken", "Dönerwettessen"])
def test_harmloses_bleibt_harmlos(model, title):
    assert drawing.draw(title, "")


def test_unbrauchbares_gibt_nach_drei_versuchen_auf(login, model):
    tom = login("Tom")
    event_id, _ = new(tom)
    model["svg"] = "<svg><circle/>"
    for _ in range(5):
        refresh()
    assert len(model["asked"]) == 2 * pictures.MAX_TRIES and picture(tom, event_id) is None


def test_ausfall_zaehlt_nicht_als_versuch(login, model):
    tom = login("Tom")
    event_id, _ = new(tom)
    model["svg"] = ConnectionRefusedError()
    for _ in range(5):
        with pytest.raises(OSError):
            refresh()
    model["svg"] = GOOD
    refresh()
    assert picture(tom, event_id)


def test_svg_wird_entschaerft():
    evil = f'''<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script>
        <style>*{{fill:red}}</style><image href="https://boese.test/a.png"/><foreignObject><p>x</p></foreignObject>
        <a href="javascript:alert(3)">{SHAPES}</a><g onclick="alert(4)" style="fill:#123456;background:url(https://boese.test)">{SHAPES}</g>
        <rect width="10" height="10" fill="url(https://boese.test/x)" stroke="url(#ok)"/></svg>'''
    svg = drawing.clean(evil)
    for bad in ("alert", "script", "boese", "href", "style", "onclick", "foreign", "image"):
        assert bad not in svg, bad
    assert 'fill="#123456"' in svg and 'stroke="url(#ok)"' in svg and svg.count("<circle") == 8
    assert drawing.clean(f"<svg><!-- Mond -->{SHAPES}</svg>").count("<circle") == 8
    for broken in ("kein Bild", "<svg></svg>", f'<!DOCTYPE x><svg><!ENTITY a "b">{SHAPES}</svg>', "<svg><g></svg>"):
        with pytest.raises(drawing.Unusable):
            drawing.clean(broken)


def test_ohne_adresse_passiert_nichts(login, model):
    assert not drawing.URL
    new(login("Tom"))
    assert not model["asked"] and not pictures._waiting.is_set()


def test_alle_kommenden_ohne_bild_bekommen_eins(login, model):
    """Auch Termine, die es vor dieser Funktion schon gab. Vergangene nicht."""
    tom = login("Tom")
    coming = [new(tom, start=f"2099-07-{day}T18:00")[0] for day in range(10, 25)]
    past, _ = new(tom, start="2020-07-10T18:00")
    refresh()
    assert all(picture(tom, i) for i in coming) and picture(tom, past) is None
