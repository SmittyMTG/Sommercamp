# Aussehen

Dunkles, flüssiges Glas wie bei Apple. Ruhig und erwachsen, nicht verspielt.

## Regeln

- Dunkler Hintergrund mit Wellen. Er bleibt scharf, unscharf wird er nur hinter Glas.
- Jedes Bedienelement ist aus Glas: Karten, Knöpfe, Namenskarten, Antworten. Farbiges Glas läuft über den
  Block „Farbiges Glas“ in `static/style.css` mit `--hue`, `--dye` und `--glow`.
- Die Farbe der angemeldeten Person (`--me-color`) färbt Aktives.
- Am Computer dieselbe Hochkant-Ansicht wie am Handy.
- Schriften (Figtree, im Diagramm Outfit) liegen in `static/fonts/`, nichts kommt von fremden Servern.
- Beträge stehen rechts und fett, Datum und Person klein darunter.
- Icons sind Linien-SVGs der Klasse `ico`, keine Emojis.
- Keine Erklärtexte. Ein Knopf sagt, was er tut.
- Nicht alles auf einmal: Was man selten braucht, steckt im Fenster hinter einem kleinen Glas-Knopf (`.task-options`).
  Zugeklappt zeigt der Knopf, was eingestellt ist, bei „Wer“ die Profilbilder.
- Aufgaben öffnet ein Tipp auf die Zeile, ohne Drei-Punkte-Knopf. Kreis und „Übernehmen“ bleiben eigene Knöpfe.
  Privat ist der Normalfall und bekommt kein Zeichen, auch kein Schloss. Steht jemand dabei, sieht die Person sie.
- „Mehr“ sitzt oben neben dem Profilbild, unten sind höchstens fünf Punkte: Mehr passen am Handy nicht nebeneinander.
- Die untere Leiste bleibt beim Scrollen gleich groß, die Linse darin lässt sich ziehen.
  Beim Drücken rutscht sie sofort zum gedrückten Punkt, die Ansicht wechselt beim Loslassen.
  In Ruhe zeigt sie immer die echten Icons, das WebGL-Bild nur in Bewegung. Icons darin nur aus `path`.
- Fotos zeigen, wo es welche gibt. Kein Kreis mit Anfangsbuchstaben auf Namenskarten.
- Terminbilder: breit auf Home und auf den Karten im Kalender, klein (`.event-thumb`) in Zeilen. Ohne Bild bleibt nichts frei.
- Bewegungen kurz und federnd. „Bewegung reduzieren“ im System wird beachtet. Ausnahme: die Linse
  am PC, denn viele PCs melden das nur wegen abgeschalteter Animationen.
- Beim Laden liegt der Hintergrund als Vorhang (`#curtain`) über allem, bis alles da ist, höchstens 2,5 Sekunden.
  Dann wird alles auf einmal eingeblendet. Nichts darf danach noch umspringen.
- Bis 320 px Breite darf nichts seitlich überlaufen.

Milchigkeit und Durchsicht stellt jeder unter Mehr, Darstellung ein. Startwerte: `--blur` und `--tint` in
`style.css`, `GLASS_DEFAULT` im JavaScript.

## Diagramm „Wer zahlt wem“

Aufgeräumt statt gläsern: große Profilbilder mit farbigem Ring, ruhige Bänder mit Leuchten, Ring leuchtet
beim Ankommen. Höchstens 30 Bilder pro Sekunde, Pause wenn es nicht zu sehen ist.

## Schon verworfen

- Fast schwarzer, leerer Hintergrund
- Helles, buntes oder wackelndes Glas
- Glaskacheln und Glasröhren im Diagramm
- Leiste, die beim Scrollen schrumpft, und ein Strich unter dem aktiven Punkt
- Breite Computer-Ansicht mit Seitenleiste
