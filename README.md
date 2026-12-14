# turnier

Beachvolleyball-Turniere planen und teilen, unter [turnier.tzky.dev](https://turnier.tzky.dev).
Node ohne Abhängigkeiten: `node:http` und `node:sqlite`, die Seite ist reines HTML/CSS/JS ohne Build.

## Was es kann

- **Modi:** wechselnde Partner (Einzelspieler, jede Runde neue Teams), jeder gegen jeden (feste Teams),
  Single Out (K.-o., mit Spiel um Platz 3) und Double Out (Doppel-K.-o., mit zweitem Finale, wenn nötig). 2 bis 64 Teams,
  Freilose für die Bestgesetzten. Dazu Gruppe + Single Out: Teams per Schlange auf bis zu 16 Gruppen verteilt,
  jeder gegen jeden in der Gruppe, die Besten jeder Gruppe spielen Single Out. Gruppensieger sind vorne gesetzt,
  in der ersten K.-o.-Runde treffen keine zwei Teams aus derselben Gruppe aufeinander. Gleichstand in der Gruppe:
  Siege, Satzdifferenz, Punktdifferenz, bei zwei Gleichen der direkte Vergleich, zuletzt die Setzliste.
- **Beach-Wertung:** 1 Satz oder 2 Gewinnsätze, Punktzahl und Entscheidungssatz wählbar, 2 Punkte Vorsprung
  an oder aus. Eingaben werden geprüft (21:20 geht nicht, 23:21 schon).
- **Teilen:** Jedes Turnier hat einen Link zum Ansehen und einen zum Bearbeiten. Der Bearbeiten-Schlüssel
  steht hinter dem `#` im Link: Der Browser schickt ihn nie in der URL mit, er steht also nicht in Logs.
  Der Server speichert nur seinen SHA-256-Hash. Zuschauer sehen Änderungen nach höchstens 15 Sekunden.
- **Gespeichert** wird in SQLite (`/data/turnier.db` im Volume). Turniere werden nicht automatisch gelöscht.

## Aufbau

- `site/lib/` – Logik, läuft im Browser und auf dem Server:
  `plan.js` (wechselnde Partner), `modi.js` (Spiele erzeugen), `turnier.js` (Stand, Tabelle, Platzierung),
  `wertung.js` (Sätze), `schema.js` (Prüfung vor dem Speichern)
- `site/app.js`, `site/index.html`, `site/stil.css` – Oberfläche
- `server/` – `server.js` (HTTP, API), `db.js` (SQLite), `grenzen.js` (Missbrauchsbremse pro IP)

Ein Spiel verweist auf seine Quellen (`{team}`, `{spieler}`, `{sieger: id}`, `{verlierer: id}`, `{frei}`,
`{gruppe, platz}` für den K.-o. nach der Gruppenphase).
So hängen K.-o.-Bäume zusammen, und der Stand wird aus den eingetragenen Sätzen berechnet statt gespeichert.
Ein Ergebnis lässt sich ändern, solange kein Folgespiel Sätze hat.

## Entwickeln

```sh
node --test                                    # Tests (Logik, Simulation 2–64 Teams, Server)
DB_PATH=./data/dev.db node server/server.js    # lokal unter http://localhost:3000
docker build -t turnier . && docker run --rm -p 3000:3000 -v turnier_dev:/data turnier
```

Deploy: `.github/workflows/deploy.yml` testet, baut das Image nach ghcr.io und ruft
`ssh deploy@server deploy turnier` auf. Dienst, Volume und Caddy stehen in tzky-infra.
