# turnier

Spielplan für Beachvolleyball 2 gegen 2 mit wechselnden Partnern, unter
[turnier.tzky.dev](https://turnier.tzky.dev). Statische Seite, keine Abhängigkeiten, kein Tracking.

Namen eintragen, Felder und Runden wählen, Plan erstellen, Ergebnisse eintippen. Die Tabelle rechnet
mit. Alles bleibt im Browser des Geräts (localStorage), nichts geht an einen Server.

## Wie der Plan entsteht

Für jede Spielerzahl ab 4 (`site/plan.js`):

1. Alle spielen gleich oft, höchstens ein Spiel Unterschied. Pausen gehen reihum.
2. Niemand spielt zweimal mit demselben Partner, solange es noch neue Partner gibt.
3. Gegner wiederholen sich so selten wie möglich.

Bei 4, 5, 8, 9, 12, 13, … Spielern (durch 4 teilbar oder Rest 1) und genug Runden spielt jeder genau
einmal mit jedem (Whist-Schema). Bei anderen Zahlen geht das mathematisch nicht ganz auf, dann gibt es
wenige Wiederholungen. Der Plan wird Runde für Runde gebaut (wer pausiert, dann lokale Suche für die
Aufteilung auf die Felder) und mehrfach mit anderen Zufallswerten erzeugt; der beste gewinnt.

Tabelle: Siegquote, dann Punktdifferenz pro Spiel, dann erzielte Punkte. Ein Spiel zählt, sobald beide
Punktzahlen eingetragen und verschieden sind.

## Entwickeln

```sh
node --test                                             # Tests für die Spielplan-Logik
docker build -t turnier . && docker run --rm -p 8081:80 turnier   # lokal unter http://localhost:8081
```

- `site/` – `index.html`, `app.js` (Oberfläche), `plan.js` (Logik), `stil.css`
- `deploy/Caddyfile` – Webserver im Container (Header, CSP); TLS macht der Caddy in tzky-infra
- `.github/workflows/deploy.yml` – Tests, Image nach ghcr.io, dann `ssh deploy@server deploy turnier`
