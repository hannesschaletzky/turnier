// Prüft ein Turnier-Dokument und gibt eine bereinigte Kopie zurück (nur bekannte Felder).
// Läuft auf dem Server vor jedem Speichern und im Browser vor dem Senden.

import { MODI } from "./modi.js";

export const GRENZEN = Object.freeze({ name: 80, teilnehmerName: 40, spiele: 3000, saetze: 5, felder: 32 });

class Ungueltig extends Error {}

function pruefe(bedingung, text) {
  if (!bedingung) throw new Ungueltig(text);
}

const ganz = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
const text = (x, max) => typeof x === "string" && x.trim().length > 0 && x.length <= max;

function quelle(q, idsVorher, anzahl, partner) {
  pruefe(q && typeof q === "object", "Spielseite fehlt.");
  if (q.frei === true) return { frei: true };
  if ("team" in q) {
    pruefe(!partner && ganz(q.team, 0, anzahl - 1), "Ungültiges Team.");
    return { team: q.team };
  }
  if ("spieler" in q) {
    pruefe(partner && Array.isArray(q.spieler) && q.spieler.length === 2 && q.spieler.every((i) => ganz(i, 0, anzahl - 1)) && q.spieler[0] !== q.spieler[1], "Ungültige Spieler.");
    return { spieler: [q.spieler[0], q.spieler[1]] };
  }
  const art = "sieger" in q ? "sieger" : "verlierer" in q ? "verlierer" : null;
  pruefe(art && idsVorher.has(q[art]), "Ungültiger Verweis auf ein anderes Spiel.");
  return { [art]: q[art] };
}

/** @returns {{ok: true, daten: object} | {ok: false, fehler: string}} */
export function bereinigen(doc) {
  try {
    pruefe(doc && typeof doc === "object" && !Array.isArray(doc), "Kein Turnier.");
    pruefe(doc.v === 1, "Unbekannte Version.");
    pruefe(text(doc.name, GRENZEN.name), `Name fehlt oder ist länger als ${GRENZEN.name} Zeichen.`);
    const modus = MODI[doc.modus];
    pruefe(modus && Object.hasOwn(MODI, doc.modus), "Unbekannter Modus.");

    const w = doc.wertung ?? {};
    pruefe(ganz(w.saetze, 1, 3) && ganz(w.punkte, 1, 99) && ganz(w.entscheid, 1, 99) && typeof w.vorsprung === "boolean", "Ungültige Wertung.");

    pruefe(Array.isArray(doc.teilnehmer) && doc.teilnehmer.length >= modus.min && doc.teilnehmer.length <= modus.max, "Ungültige Teilnehmerzahl.");
    const teilnehmer = doc.teilnehmer.map((t) => {
      pruefe(t && text(t.name, GRENZEN.teilnehmerName), `Namen dürfen höchstens ${GRENZEN.teilnehmerName} Zeichen haben.`);
      return { name: t.name.trim() };
    });
    pruefe(new Set(teilnehmer.map((t) => t.name.toLowerCase())).size === teilnehmer.length, "Jeder Name darf nur einmal vorkommen.");

    pruefe(doc.felder === undefined || ganz(doc.felder, 1, GRENZEN.felder), "Ungültige Anzahl Felder.");
    pruefe(Array.isArray(doc.spiele) && doc.spiele.length <= GRENZEN.spiele, "Zu viele Spiele.");

    const partner = doc.modus === "partner";
    const ids = new Set();
    const spiele = doc.spiele.map((s) => {
      pruefe(s && ganz(s.id, 1, 1e6) && !ids.has(s.id), "Ungültige Spiel-Nummer.");
      // Verweise nur auf frühere Spiele: so kann kein Kreis entstehen
      const a = quelle(s.a, ids, teilnehmer.length, partner);
      const b = quelle(s.b, ids, teilnehmer.length, partner);
      pruefe(Array.isArray(s.saetze) && s.saetze.length <= GRENZEN.saetze, "Zu viele Sätze.");
      const saetze = s.saetze.map((satz) => {
        pruefe(Array.isArray(satz) && satz.length === 2 && satz.every((x) => ganz(x, 0, 99)), "Ungültiger Satz.");
        return [satz[0], satz[1]];
      });
      const r = { id: s.id, a, b, saetze };
      if (s.runde !== undefined) { pruefe(ganz(s.runde, 1, 1000), "Ungültige Runde."); r.runde = s.runde; }
      if (s.feld !== undefined) { pruefe(ganz(s.feld, 1, GRENZEN.felder), "Ungültiges Feld."); r.feld = s.feld; }
      if (s.bereich !== undefined) { pruefe(["W", "L", "F", "P3"].includes(s.bereich), "Ungültiger Bereich."); r.bereich = s.bereich; }
      if (s.stufe !== undefined) { pruefe(ganz(s.stufe, 0, 100000), "Ungültige Stufe."); r.stufe = s.stufe; }
      if (s.raus !== undefined) { pruefe([null, "beide", "b"].includes(s.raus), "Ungültige Angabe."); r.raus = s.raus; }
      if (s.platz !== undefined) { pruefe(s.platz === 3, "Ungültiger Platz."); r.platz = 3; }
      if (s.nurWennVerloren !== undefined) { pruefe(ids.has(s.nurWennVerloren), "Ungültiger Verweis."); r.nurWennVerloren = s.nurWennVerloren; }
      ids.add(s.id);
      return r;
    });

    const daten = { v: 1, name: doc.name.trim(), modus: doc.modus, wertung: { saetze: w.saetze, punkte: w.punkte, entscheid: w.entscheid, vorsprung: w.vorsprung }, teilnehmer, spiele };
    if (doc.felder !== undefined) daten.felder = doc.felder;
    if (doc.pausen !== undefined) {
      pruefe(Array.isArray(doc.pausen) && doc.pausen.length <= 1000 && doc.pausen.every((p) => Array.isArray(p) && p.every((i) => ganz(i, 0, teilnehmer.length - 1))), "Ungültige Pausen.");
      daten.pausen = doc.pausen.map((p) => [...p]);
    }
    if (doc.dritter !== undefined) daten.dritter = doc.dritter === true;
    return { ok: true, daten };
  } catch (e) {
    if (e instanceof Ungueltig) return { ok: false, fehler: e.message };
    throw e;
  }
}
