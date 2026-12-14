// Rechnet aus einem Turnier-Dokument den aktuellen Stand: wer spielt wo, wer hat gewonnen, Tabelle, Platzierung.
// Das Dokument speichert nur Aufbau und eingetragene Sätze; alles andere wird hier abgeleitet.

import { spielAuswerten } from "./wertung.js";
import { MODI } from "./modi.js";

export const FREILOS = "frei";

/**
 * Status je Spiel:
 *   wartet     – mindestens eine Seite steht noch nicht fest
 *   offen      – beide Seiten stehen fest, noch kein Ergebnis (evtl. schon Sätze eingetragen)
 *   fertig     – entschieden
 *   freilos    – eine Seite ist ein Freilos, die andere kommt kampflos weiter
 *   leer       – beide Seiten sind Freilose (wird nicht angezeigt)
 *   entfaellt  – zweites Finale, weil der Sieger der Gewinnerrunde das erste gewonnen hat
 */
export function aufloesen(doc) {
  const nachId = new Map(doc.spiele.map((s) => [s.id, s]));
  const stand = new Map();

  const quelle = (q) => {
    if (q.frei) return FREILOS;
    if ("team" in q) return q.team;
    if ("spieler" in q) return q.spieler;
    const s = stand.get(q.sieger ?? q.verlierer) ?? berechnen(nachId.get(q.sieger ?? q.verlierer));
    return ("sieger" in q ? s.sieger : s.verlierer) ?? null;
  };

  function berechnen(spiel) {
    if (stand.has(spiel.id)) return stand.get(spiel.id);
    const a = quelle(spiel.a);
    const b = quelle(spiel.b);
    const e = { spiel, a, b, status: "wartet", sieger: null, verlierer: null, seite: null, ergebnis: null };

    if (spiel.nurWennVerloren) {
      const vor = berechnen(nachId.get(spiel.nurWennVerloren));
      if (vor.status !== "fertig") {
        stand.set(spiel.id, e);
        return e;
      }
      if (vor.seite === "a") {
        Object.assign(e, { status: "entfaellt", sieger: vor.sieger, verlierer: vor.verlierer });
        stand.set(spiel.id, e);
        return e;
      }
    }

    if (a === FREILOS && b === FREILOS) Object.assign(e, { status: "leer", sieger: FREILOS, verlierer: FREILOS });
    else if (a === FREILOS && b !== null) Object.assign(e, { status: "freilos", sieger: b, verlierer: FREILOS, seite: "b" });
    else if (b === FREILOS && a !== null) Object.assign(e, { status: "freilos", sieger: a, verlierer: FREILOS, seite: "a" });
    else if (a !== null && b !== null && a !== FREILOS && b !== FREILOS) {
      e.ergebnis = spielAuswerten(spiel.saetze, doc.wertung);
      if (e.ergebnis.fertig) {
        e.status = "fertig";
        e.seite = e.ergebnis.seite;
        e.sieger = e.seite === "a" ? a : b;
        e.verlierer = e.seite === "a" ? b : a;
      } else e.status = "offen";
    }
    stand.set(spiel.id, e);
    return e;
  }

  doc.spiele.forEach(berechnen);

  // Wer hängt von wem ab: ein Ergebnis darf sich nur ändern, solange kein Folgespiel schon Sätze hat
  const folgen = new Map();
  for (const s of doc.spiele) {
    for (const q of [s.a, s.b]) {
      const von = q.sieger ?? q.verlierer;
      if (von) folgen.set(von, [...(folgen.get(von) ?? []), s.id]);
    }
    if (s.nurWennVerloren) folgen.set(s.nurWennVerloren, [...(folgen.get(s.nurWennVerloren) ?? []), s.id]);
  }
  const hatSaetze = (id) => {
    const e = stand.get(id);
    return e.spiel.saetze.length > 0 || (folgen.get(id) ?? []).some((f) => stand.get(f).status === "fertig" || hatSaetze(f));
  };
  for (const e of stand.values()) {
    e.aenderbar = (e.status === "offen" || e.status === "fertig") && !(folgen.get(e.spiel.id) ?? []).some(hatSaetze);
  }

  // Sichtbare Nummern: nur Spiele, die nicht schon beim Erstellen durch Freilose entschieden sind
  const aufbau = freiloseImAufbau(doc);
  let nr = 0;
  for (const s of doc.spiele) {
    const nie = ["leer", "freilos"].includes(aufbau.get(s.id).status);
    stand.get(s.id).nieGespielt = nie;
    if (!nie) stand.get(s.id).nr = ++nr;
  }
  stand.aufbau = aufbau;
  return stand;
}

// Welche Spiele schon durch den Aufbau entschieden sind (Freilose), unabhängig von Ergebnissen
function freiloseImAufbau(doc) {
  const nachId = new Map(doc.spiele.map((s) => [s.id, s]));
  const stand = new Map();
  const quelle = (q) => {
    if (q.frei) return FREILOS;
    if ("team" in q) return q.team;
    if ("spieler" in q) return q.spieler;
    const s = berechnen(nachId.get(q.sieger ?? q.verlierer));
    return ("sieger" in q ? s.sieger : s.verlierer) ?? null;
  };
  function berechnen(spiel) {
    if (stand.has(spiel.id)) return stand.get(spiel.id);
    const a = quelle(spiel.a);
    const b = quelle(spiel.b);
    // Eine Freilos-Seite heißt: dieses Spiel findet nie statt, egal wer auf der anderen Seite steht
    let e = { a, b, status: "wartet", sieger: null, verlierer: null };
    if (a === FREILOS && b === FREILOS) e = { a, b, status: "leer", sieger: FREILOS, verlierer: FREILOS };
    else if (a === FREILOS) e = { a, b, status: "freilos", sieger: b, verlierer: FREILOS };
    else if (b === FREILOS) e = { a, b, status: "freilos", sieger: a, verlierer: FREILOS };
    stand.set(spiel.id, e);
    return e;
  }
  doc.spiele.forEach(berechnen);
  return stand;
}

/** Name einer Seite: Teamname, "Anna & Ben" oder null, wenn noch offen. */
export function seitenName(doc, wert) {
  if (wert === null || wert === undefined) return null;
  if (wert === FREILOS) return "Freilos";
  if (Array.isArray(wert)) return wert.map((i) => doc.teilnehmer[i].name).join(" & ");
  return doc.teilnehmer[wert].name;
}

/** Platzhalter für eine noch offene Seite, z. B. "Sieger Spiel 5". */
export function platzhalter(quelle, stand) {
  const id = quelle.sieger ?? quelle.verlierer;
  if (!id) return "offen";
  const ref = stand.get(id);
  if (ref?.nieGespielt) {
    // Spiel mit Freilos: der Sieger ist, wer auf der anderen Seite steht; einen Verlierer gibt es nicht
    if ("verlierer" in quelle) return "Freilos";
    const auf = stand.aufbau?.get(id);
    const seite = auf?.a === FREILOS ? "b" : "a";
    return platzhalter(ref.spiel[seite], stand);
  }
  return `${"sieger" in quelle ? "Sieger" : "Verlierer"} Spiel ${ref?.nr ?? "?"}`;
}

/**
 * Tabelle für "Jeder gegen jeden" (Teams) und "Wechselnde Partner" (Spieler).
 * Sortierung: Siege (bei wechselnden Partnern Siegquote), dann Satzdifferenz, dann Punktdifferenz.
 */
export function tabelle(doc, stand = aufloesen(doc)) {
  const zeilen = doc.teilnehmer.map((t, i) => ({ i, name: t.name, spiele: 0, siege: 0, saetzePlus: 0, saetzeMinus: 0, punktePlus: 0, punkteMinus: 0 }));
  const personen = (wert) => (Array.isArray(wert) ? wert : [wert]);
  for (const e of stand.values()) {
    if (e.status !== "fertig") continue;
    const r = e.ergebnis;
    const seiten = [
      [e.a, r.satzA, r.satzB, r.punkteA, r.punkteB, r.seite === "a"],
      [e.b, r.satzB, r.satzA, r.punkteB, r.punkteA, r.seite === "b"],
    ];
    for (const [wert, sp, sm, pp, pm, sieg] of seiten) {
      for (const i of personen(wert)) {
        const z = zeilen[i];
        z.spiele++;
        z.siege += sieg ? 1 : 0;
        z.saetzePlus += sp;
        z.saetzeMinus += sm;
        z.punktePlus += pp;
        z.punkteMinus += pm;
      }
    }
  }
  const quote = doc.modus === "partner";
  const siege = (z) => (quote ? (z.spiele ? z.siege / z.spiele : 0) : z.siege);
  zeilen.sort(
    (x, y) =>
      siege(y) - siege(x) ||
      y.saetzePlus - y.saetzeMinus - (x.saetzePlus - x.saetzeMinus) ||
      y.punktePlus - y.punkteMinus - (x.punktePlus - x.punkteMinus) ||
      x.name.localeCompare(y.name, "de"),
  );
  // Gleiche Werte → gleicher Platz
  zeilen.forEach((z, k) => {
    const v = zeilen[k - 1];
    const gleich = v && siege(v) === siege(z) && v.saetzePlus - v.saetzeMinus === z.saetzePlus - z.saetzeMinus && v.punktePlus - v.punkteMinus === z.punktePlus - z.punkteMinus;
    z.platz = gleich ? v.platz : k + 1;
  });
  return zeilen;
}

/**
 * Platzierung im K.-o. und Doppel-K.-o.: wer später ausscheidet, steht weiter oben; wer gleichzeitig
 * ausscheidet, teilt sich den Platz. Teams, die noch im Rennen sind, stehen ohne Platz am Ende.
 */
export function platzierung(doc, stand = aufloesen(doc)) {
  const wert = new Map();
  let maxStufe = 0;
  for (const e of stand.values()) {
    const s = e.spiel;
    if (s.stufe) maxStufe = Math.max(maxStufe, s.stufe);
    if (!(e.status === "fertig" || e.status === "freilos")) continue;
    if (e.verlierer !== FREILOS && e.verlierer !== null) {
      if (s.raus === "beide" || (s.raus === "b" && e.seite === "a")) wert.set(e.verlierer, s.stufe);
    }
    if (s.platz === 3 && e.sieger !== FREILOS && e.sieger !== null) wert.set(e.sieger, s.stufe + 1);
  }
  // Sieger des Turniers: wer das letzte Finale gewinnt
  // K.-o.: das Finale. Doppel-K.-o.: das zweite Finale, oder das erste, wenn das zweite entfällt.
  const entscheidend = [...stand.values()].find(
    (e) => e.spiel.stufe === maxStufe && e.spiel.raus === "beide" && (e.status === "fertig" || e.status === "entfaellt"),
  );
  if (entscheidend) wert.set(entscheidend.sieger, maxStufe + 1);

  const zeilen = doc.teilnehmer.map((t, i) => ({ i, name: t.name, stufe: wert.get(i) ?? null }));
  zeilen.sort((x, y) => (y.stufe ?? Infinity) - (x.stufe ?? Infinity) || x.i - y.i);
  // Noch im Rennen ohne Platz; danach nach Stufe absteigend
  const fertige = zeilen.filter((z) => z.stufe !== null).sort((x, y) => y.stufe - x.stufe || x.i - y.i);
  const offen = zeilen.filter((z) => z.stufe === null);
  fertige.forEach((z, k) => {
    const v = fertige[k - 1];
    z.platz = v && v.stufe === z.stufe ? v.platz : k + 1;
  });
  // Plätze zählen von oben: noch Spielende stehen davor, also Plätze nach unten verschieben
  const versatz = offen.length;
  if (!entscheidend) fertige.forEach((z) => (z.platz += versatz));
  return { fertig: Boolean(entscheidend), zeilen: [...(entscheidend ? fertige : [...offen, ...fertige])] };
}

/** Ist das Turnier fertig gespielt? */
export function istFertig(doc, stand = aufloesen(doc)) {
  if (MODI[doc.modus].teams && doc.modus !== "jeder") return platzierung(doc, stand).fertig;
  return [...stand.values()].every((e) => e.status !== "offen" && e.status !== "wartet");
}
