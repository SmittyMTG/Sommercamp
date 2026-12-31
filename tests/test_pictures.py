import io
import json
import urllib.error
from datetime import datetime

import events
import photos
import pictures
import pytest
from database import SessionLocal
from PIL import Image, ImageDraw

ID = "74952e8f-4c05-44ae-8708-d668c354172%d"


def jpeg(size=(1600, 1000)):
    out = io.BytesIO()
    Image.new("RGB", size, "teal").save(out, "JPEG")
    return out.getvalue()


@pytest.fixture
def web(monkeypatch, tmp_path):
    """Statt Ollama und Openverse: feste Antworten. asked und urls sammeln, was hinausgeht."""
    state = {"check": {"activity": "Grillen", "searches": ["bbq lake", "summer party"]},
             "film": 1, "crop": 1, "films": [{"id": "tt0000001", "name": "Weltende", "releaseInfo": "2099"}, {"id": "tt0000002", "name": "Weltende", "releaseInfo": "2008"}],
             "choice": 2, "photo": jpeg(), "down": None, "asked": [], "urls": [],
             "found": [{"id": ID % i, "title": "Lake", "filetype": "jpg"} for i in range(3)]}

    def ask(system, user, schema, images=()):
        state["asked"].append((user, len(images)))
        return {photos.CHECK: state["check"], photos.CHOOSE: {"choice": state["choice"]}, photos.CHOOSE_GAG: {"choice": state["choice"]},
                photos.PICK_FILM: {"choice": state["film"]}, photos.CROP: {"choice": state["crop"]}}[system]

    def download(url):
        state["urls"].append(url)
        if state["down"]:
            raise state["down"]
        if url.startswith(photos.FILMS):
            return json.dumps({"metas": state["films"]}).encode()
        return json.dumps({"results": state["found"]}).encode() if "?q=" in url else state["photo"]

    monkeypatch.setattr(photos, "_ask", ask)
    monkeypatch.setattr(photos, "_download", download)
    monkeypatch.setattr(pictures, "FOLDER", tmp_path)
    for memory in ("_found", "_postponed", "_paused"):
        monkeypatch.setattr(photos, memory, {})
    return state


def refresh():
    with SessionLocal() as db:
        pictures.refresh(db)


def new(client, title="Grillen", start="2099-07-10T18:00"):
    data = {"title": title, "place": "See", "start": start, "user_ids": []}
    return client.post("/api/events", json=data).json()["id"], data


def picture(client, event_id):
    return next(e["picture"] for e in client.get("/api/events").json() if e["id"] == event_id)


def test_bild_verschwindet_wenn_der_termin_um_ist(login, web, tmp_path, monkeypatch):
    tom = login("Tom")
    event_id, _ = new(tom)
    whole_day = tom.post("/api/events", json={"title": "Kanutour", "start": "2099-07-10T00:00", "all_day": True}).json()["id"]
    refresh()
    files = lambda: len(list(tmp_path.iterdir()))
    before = files()
    calls = len(web["urls"])
    # Bis 20:00 geht der eine, der ganztägige bis Mitternacht
    for now, gone in (("2099-07-10T19:59", 0), ("2099-07-10T20:00", 1), ("2099-07-10T23:59", 1), ("2099-07-11T00:00", 2)):
        monkeypatch.setattr(events, "now_berlin", lambda now=now: datetime.fromisoformat(now))
        refresh()
        assert files() == before - gone, now
    assert picture(tom, event_id) is None and len(web["urls"]) == calls  # und sucht sich kein neues
    for i in (event_id, whole_day):
        tom.delete(f"/api/events/{i}")


def test_gemeinsame_termine_suchen_zuerst(login, ids, web):
    tom = login("Tom")
    data = {"title": "Joggen", "start": "2099-01-01T08:00"}
    made = [tom.post("/api/events", json=data | extra).json()["id"] for extra in ({}, {"title": "Wandern", "start": "2099-02-01T08:00", "user_ids": [ids["Mara"]]})]
    web["asked"].clear()
    refresh()
    titles = [a[0]["titel"] for a in web["asked"] if "titel" in a[0]]
    assert titles.index("Wandern") < titles.index("Joggen")
    for i in made:
        tom.delete(f"/api/events/{i}")


def test_foto_folgt_dem_termin(login, web, tmp_path):
    tom = login("Tom")
    event_id, data = new(tom)
    assert picture(tom, event_id) is None
    refresh()
    first = picture(tom, event_id)
    with Image.open(tmp_path / first.rsplit("/", 1)[1]) as image:
        assert (image.format, image.size) == ("JPEG", photos.SIZE)
    assert ID % 1 in web["urls"][-1]  # das zweite war gewählt
    calls = len(web["urls"])
    refresh()
    assert len(web["urls"]) == calls  # fertig, keine zweite Suche
    tom.put(f"/api/events/{event_id}", json=data | {"title": "Kanutour"})
    assert picture(tom, event_id) is None  # das alte passt nicht mehr
    refresh()
    assert picture(tom, event_id) not in (None, first) and len(list(tmp_path.iterdir())) == 1
    tom.delete(f"/api/events/{event_id}")
    refresh()
    assert not list(tmp_path.iterdir())


def test_bild_steht_schon_in_der_seite(login, web):
    """Sonst sieht man beim Neuladen kurz etwas anderes."""
    tom = login("Tom")
    data = {"title": "Kanu <b>", "place": "", "start": "2098-01-01T18:00", "user_ids": [tom.get("/api/me").json()["id"]]}
    event_id = tom.post("/api/events", json=data).json()["id"]
    page = tom.get("/").text
    assert "Kanu &lt;b&gt;" in page and 'home-event-img hidden" width' in page
    refresh()
    assert f'home-event-img" src="{picture(tom, event_id)}"' in tom.get("/").text
    assert "Kanu" not in login("Lena").get("/").text  # nicht eingeladen


def test_alle_kommenden_ohne_bild_bekommen_eins(login, web):
    """Auch Termine, die es vor dieser Funktion schon gab. Vergangene nicht."""
    tom = login("Tom")
    coming = [new(tom, start=f"2099-07-{day}T18:00")[0] for day in range(10, 25)]
    past, _ = new(tom, start="2020-07-10T18:00")
    refresh()
    assert all(picture(tom, i) for i in coming) and picture(tom, past) is None


@pytest.mark.parametrize("title", ["Auto sprengen", "Beerdigung Opa", "OP Termin"])
def test_heikle_themen_bekommen_auch_ein_bild(web, title):
    web["check"] = {"activity": title, "searches": ["car explosion", "funeral"]}
    assert photos.find(title, "") and "q=car+explosion&" in web["urls"][0]


GAG = {"activity": "Quatsch", "film": "", "gag": "big explosion", "searches": ["tesla car", "car"]}


def painted(background="black"):
    picture = Image.new("RGB", (768, 512), background)
    draw = ImageDraw.Draw(picture)
    draw.ellipse((200, 100, 560, 420), "white")
    draw.ellipse((230, 130, 530, 390), "orange")
    draw.ellipse((350, 230, 410, 290), "black")
    out = io.BytesIO()
    picture.save(out, "PNG")
    return out.getvalue()


@pytest.fixture
def painter(web, monkeypatch):
    state = {"answer": painted(), "prompts": []}

    def urlopen(request, timeout):
        assert request.full_url == photos.PAINTER
        state["prompts"].append(json.loads(request.data)["prompt"])
        if isinstance(state["answer"], Exception):
            raise state["answer"]
        return io.BytesIO(state["answer"])

    monkeypatch.setattr(photos, "PAINTER", "http://painter")
    monkeypatch.setattr(photos.urllib.request, "urlopen", urlopen)
    web["check"] = GAG
    ask = photos._ask
    monkeypatch.setattr(photos, "_ask", lambda s, *a: {"choice": 1} if s == photos.PLACE else ask(s, *a))
    return state


def test_quatsch_bekommt_einen_aufkleber_aufs_echte_foto(web, painter):
    with Image.open(io.BytesIO(photos.find("Tesla sprengen", ""))) as image:
        assert (image.format, image.size) == ("JPEG", photos.SIZE)
        near = lambda at, color: all(abs(a - b) < 40 for a, b in zip(image.getpixel(at), color))
        middle = int(photos.SIZE[0] * 0.27)
        assert near((middle, 160), (0, 0, 0)) and near((middle - 75, 160), (255, 165, 0))  # Schwarz im Aufkleber bleibt
        assert image.getpixel((900, 160)) == image.getpixel((1000, 10))  # daneben nur das Foto
    assert "q=tesla+car&" in web["urls"][0] and painter["prompts"][0].startswith("big explosion")


def test_normale_termine_brauchen_das_bildmodell_nicht(web, painter):
    web["check"] = GAG | {"gag": ""}
    assert photos.find("Grillen", "") and not painter["prompts"]


@pytest.mark.parametrize("answer, error", [
    (OSError("aus"), photos.Later), (urllib.error.HTTPError("", 500, "", {}, None), photos.Unusable),
    (b"kaputt", photos.Unusable), (painted("white"), photos.Unusable)], ids=["aus", "fehler", "kaputt", "kein Hintergrund"])
def test_misslungener_aufkleber(web, painter, answer, error):
    """Ist das Bildmodell aus, später noch einmal. Ein Bild, das sich nicht ausschneiden lässt, nie zeigen."""
    painter["answer"] = answer
    with pytest.raises(error):
        photos.find("Tesla sprengen", "")


def test_aufkleber_wird_beim_warten_nicht_neu_gemalt(web, painter):
    web["down"] = photos.Later("aufgebraucht")
    for _ in range(3):
        with pytest.raises(photos.Later):
            photos.find("Tesla sprengen", "")
    web["down"] = None
    assert photos.find("Tesla sprengen", "") and len(painter["prompts"]) == 1


def test_frueher_gesperrte_termine_suchen_noch_einmal(login, web):
    tom = login("Tom")
    event_id, _ = new(tom, "Auto sprengen")
    with SessionLocal() as db:
        source = pictures._source(db.get(events.Event, event_id))
        db.merge(pictures.EventPicture(event_id=event_id, source=source, tries=1, done=1))
        db.commit()
    refresh()
    assert picture(tom, event_id)


def test_ohne_suchbegriffe_keine_suche(web):
    web["check"] = {"activity": "Grillen", "searches": None}
    with pytest.raises(photos.Unusable):
        photos.find("Grillen", "")
    assert not web["urls"]


CINEMA = {"activity": "Sie sehen einen Film", "film": "Weltende", "searches": ["cinema", "film"]}


def test_film_bekommt_sein_eigenes_bild(login, web, tmp_path):
    web["check"] = CINEMA
    tom = login("Tom")
    event_id, _ = new(tom, "Weltende")
    refresh()
    with Image.open(tmp_path / picture(tom, event_id).rsplit("/", 1)[1]) as image:
        assert image.size == photos.SIZE
    assert web["urls"] == [photos.FILMS + "Weltende.json", photos.FILM_PICTURE + "tt0000001/img"]
    films = next(user for user, _ in web["asked"] if "filme" in user)
    assert films["jahr"] == 2099 and films["filme"] == ["1: Weltende (2099)", "2: Weltende (2008)"]


@pytest.mark.parametrize("change", [{"film": 0}, {"film": 9}, {"films": []}, {"films": [{"id": "../boese", "name": "x"}]}])
def test_unbekannter_film_bekommt_ein_foto(web, change):
    web["check"] = CINEMA
    web.update(change)
    assert photos.find("Weltende", "Kino") and web["urls"][-1].startswith(photos.SEARCH)
    assert not any("boese" in u for u in web["urls"])


def test_film_verraet_keine_namen(web):
    web["check"] = CINEMA | {"film": "Weltende mit Tom/../?x"}
    photos.find("Weltende mit Tom", "Kino", ["Tom"])
    assert web["urls"][0] == photos.FILMS + "Weltende%20mit%20x.json"


@pytest.mark.parametrize("code, error", [(404, None), (500, photos.Unusable)])
def test_filmsuche_gestoert(web, monkeypatch, code, error):
    """Ohne Filmbild lieber ein Foto. Bei einer Störung lieber später noch einmal."""
    web["check"] = CINEMA
    download = photos._download

    def broken(url):
        if url.startswith(photos.FILM_PICTURE):
            raise urllib.error.HTTPError(url, code, "", {}, None)
        return download(url)

    monkeypatch.setattr(photos, "_download", broken)
    if error:
        with pytest.raises(error):
            photos.find("Weltende", "Kino")
    else:
        assert photos.find("Weltende", "Kino")


def test_nach_aussen_gehen_nur_allgemeine_begriffe(web):
    web["check"]["searches"] = ["Tom birthday & cake", "Mara"]
    web["choice"] = 0
    with pytest.raises(photos.Unusable):
        photos.find("Toms Geheimparty", "Musterweg 3", ["Tom", "Mara"])
    searches = [u for u in web["urls"] if "?q=" in u]
    assert len(searches) == 1 and "q=birthday+cake&" in searches[0] and "mature=false" in searches[0] and "license=cc0%2Cpdm" in searches[0]
    assert all(u.startswith("https://api.openverse.org/") for u in web["urls"])


def test_fremde_treffer_werden_gefiltert(web):
    web["found"] = [{"id": "../../boese", "title": "x"}, {"id": ID % 5, "title": "Lake sticker"}, {"id": ID % 6, "title": None}]
    web["choice"] = 1
    assert photos.find("Grillen", "") and ID % 6 in web["urls"][-1]
    assert not any("boese" in u or ID % 5 in u for u in web["urls"])


@pytest.mark.parametrize("photo", [b"<svg onload=alert(1)>", b"\xff\xd8\xffkaputt", b""])
def test_kaputte_dateien_werden_nie_gespeichert(web, photo):
    web["photo"] = photo
    with pytest.raises(photos.Unusable):
        photos.find("Grillen", "")


def test_nichts_passendes_gibt_nach_drei_versuchen_auf(login, web):
    tom = login("Tom")
    event_id, _ = new(tom)
    web["choice"] = 0
    for _ in range(5):
        refresh()
    assert len([a for a in web["asked"] if a[1] == 3]) == 2 * pictures.MAX_TRIES
    assert len([u for u in web["urls"] if "?q=" in u]) == 2 and picture(tom, event_id) is None


def test_ausfall_zaehlt_nicht_als_versuch(login, web):
    tom = login("Tom")
    event_id, _ = new(tom)
    web["down"] = photos.Later("aufgebraucht")
    for _ in range(5):
        with pytest.raises(OSError):
            refresh()
    web["down"] = None
    refresh()
    assert picture(tom, event_id)


def test_ohne_freie_suche_kommen_filme_trotzdem(login, web, monkeypatch):
    """Und wartende Termine fragen das Modell nicht alle fünf Minuten neu."""
    tom = login("Tom")
    grill, _ = new(tom, "Grillfest")
    film, _ = new(tom, "Weltende", "2099-07-11T18:00")
    ask, download = photos._ask, photos._download
    monkeypatch.setattr(photos, "_ask", lambda s, u, *a: CINEMA if s == photos.CHECK and u["titel"] == "Weltende" else ask(s, u, *a))
    empty = [True]

    def limited(url):
        if empty[0] and url.startswith(photos.SEARCH):
            raise photos.Later("aufgebraucht")
        return download(url)

    monkeypatch.setattr(photos, "_download", limited)
    with pytest.raises(photos.Later):
        refresh()
    assert picture(tom, film) and picture(tom, grill) is None
    web["asked"].clear()
    with pytest.raises(photos.Later):
        refresh()
    assert not web["asked"]
    empty[0] = False
    refresh()
    assert picture(tom, grill)


def test_gleiche_begriffe_kosten_nur_eine_suche(web):
    for title in ("Grillen", "Grillfest"):
        assert photos.find(title, "")
    assert len([u for u in web["urls"] if "?q=" in u]) == 1


def test_tageslimit_macht_pause(monkeypatch):
    calls = []
    monkeypatch.setattr(photos, "_found", {})

    def limit(request, timeout):
        calls.append(request.full_url)
        raise urllib.error.HTTPError(request.full_url, 429, "", {}, None)

    monkeypatch.setattr(photos._web, "open", limit)
    monkeypatch.setattr(photos, "_paused", {})
    for _ in range(3):
        with pytest.raises(photos.Later):
            photos._search("lake")
    assert len(calls) == 1
    with pytest.raises(photos.Later):
        photos._download(photos.FILMS + "x.json")
    assert len(calls) == 2  # andere Server sind nicht betroffen


def test_gestoertes_ipv6_haelt_nicht_auf(monkeypatch):
    tried = []

    class Fake:
        def __init__(self, family, *_):
            self.family = family

        def connect(self, target):
            tried.append(target[0])
            if target[0] != "2.2.2.2":
                raise TimeoutError

        settimeout = close = lambda self, *_: None

    six, four = photos.socket.AF_INET6, photos.socket.AF_INET
    monkeypatch.setattr(photos.socket, "getaddrinfo", lambda *a, **k: [(six, 1, 6, "", ("::1", 443)), (four, 1, 6, "", ("1.1.1.1", 443)), (four, 1, 6, "", ("2.2.2.2", 443))])
    monkeypatch.setattr(photos.socket, "socket", Fake)
    assert photos._connect(("example.org", 443), 30).family == four and tried == ["1.1.1.1", "2.2.2.2"]


def test_ohne_adresse_passiert_nichts(login, web):
    assert not photos.URL
    new(login("Tom"))
    assert not web["asked"] and not pictures._waiting.is_set()
