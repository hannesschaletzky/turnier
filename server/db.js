// SQLite über node:sqlite. Ein Turnier ist eine Zeile mit dem Dokument als JSON.
// Turniere werden nicht automatisch gelöscht.

import { DatabaseSync } from "node:sqlite";
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";

export function datenbank(pfad) {
  if (pfad !== ":memory:") mkdirSync(path.dirname(pfad), { recursive: true });
  const db = new DatabaseSync(pfad);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS turniere (
      id              TEXT PRIMARY KEY,
      schluessel_hash BLOB NOT NULL,
      daten           TEXT NOT NULL,
      version         INTEGER NOT NULL,
      erstellt        TEXT NOT NULL,
      geaendert       TEXT NOT NULL
    ) STRICT;
  `);

  const anlegen = db.prepare(
    "INSERT OR IGNORE INTO turniere (id, schluessel_hash, daten, version, erstellt, geaendert) VALUES (?, ?, ?, 1, ?, ?)",
  );
  const lesen = db.prepare("SELECT schluessel_hash, daten, version, geaendert FROM turniere WHERE id = ?");
  // Nur ändern, wenn die Version noch stimmt: so überschreibt niemand unbemerkt eine neuere Fassung
  const aendern = db.prepare("UPDATE turniere SET daten = ?, version = version + 1, geaendert = ? WHERE id = ? AND version = ?");

  return {
    anlegen(id, schluesselHash, daten) {
      const jetzt = new Date().toISOString();
      return anlegen.run(id, schluesselHash, daten, jetzt, jetzt).changes === 1 ? id : null;
    },
    lesen(id) {
      const z = lesen.get(id);
      return z ? { ...z, schluessel_hash: Buffer.from(z.schluessel_hash) } : null;
    },
    aendern(id, version, daten) {
      return aendern.run(daten, new Date().toISOString(), id, version).changes === 1 ? version + 1 : null;
    },
    groesse() {
      if (pfad === ":memory:") return 0;
      try {
        return statSync(pfad).size + (statSync(`${pfad}-wal`, { throwIfNoEntry: false })?.size ?? 0);
      } catch {
        return 0;
      }
    },
    schliessen() {
      db.close();
    },
  };
}
