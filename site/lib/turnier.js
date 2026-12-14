// Rechnet aus einem Turnier-Dokument den aktuellen Stand: wer spielt wo, wer hat gewonnen, Tabelle, Platzierung.
// Das Dokument speichert nur Aufbau und eingetragene Sätze; alles andere wird hier abgeleitet.

import { spielAuswerten } from "./wertung.js";
import { MODI, gruppenName } from "./modi.js";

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
  const gruppenFertig = new Map();

  // Reihenfolge einer Gruppe, sobald alle ihre Spiele entschieden sind; vorher null
  const gruppenReihe = (gi) => {
    if (!gruppenFertig.has(gi)) {
      const eintraege = doc.spiele.filter((s) => s.gruppe === gi).map(berechnen);
      const fertig = eintraege.length > 0 && eintraege.every((e) => e.status === "fertig");
      gruppenFertig.set(gi, fertig ? gruppenZeilen(doc, eintraege, doc.gruppen[gi]).map((z) => z.i) : null);
    }
    return gruppenFertig.get(gi);
  };

  const quelle = (q) => {
    if (q.frei) return FREILOS;
    if ("team" in q) return q.team;
    if ("spieler" in q) return q.spieler;
    if ("gruppe" in q) return gruppenReihe(q.gruppe)?.[q.platz - 1] ?? null;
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
  doc.gruppen?.forEach((_, gi) => gruppenReihe(gi));

  // Wer hängt von wem ab: ein Ergebnis darf sich nur ändern, solange kein Folgespiel schon Sätze hat
  const folgen = new Map();
  const nachGruppe = new Map();
  for (const s of doc.spiele) if (s.gruppe !== undefined) nachGruppe.set(s.gruppe, [...(nachGruppe.get(s.gruppe) ?? []), s.id]);
  for (const s of doc.spiele) {
    for (const q of [s.a, s.b]) {
      // Ein K.-o.-Spiel hängt von allen Spielen der Gruppe ab, aus der es sein Team bekommt
      const vorher = "gruppe" in q ? nachGruppe.get(q.gruppe) ?? [] : [q.sieger ?? q.verlierer].filter(Boolean);
      for (const von of vorher) folgen.set(von, [...(folgen.get(von) ?? []), s.id]);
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
  stand.gruppen = gruppenFertig;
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
    if ("gruppe" in q) return null;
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
  if ("gruppe" in quelle) return `${quelle.platz}. Gruppe ${gruppenName(quelle.gruppe)}`;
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

// Zählt Spiele, Siege, Sätze und Punkte je Teilnehmer aus den fertigen Spielen
function zaehlen(doc, eintraege, nur) {
  const zeilen = new Map((nur ?? doc.teilnehmer.map((_, i) => i)).map((i) => [i, { i, name: doc.teilnehmer[i].name, spiele: 0, siege: 0, saetzePlus: 0, saetzeMinus: 0, punktePlus: 0, punkteMinus: 0 }]));
  const personen = (wert) => (Array.isArray(wert) ? wert : [wert]);
  for (const e of eintraege) {
    if (e.status !== "fertig") continue;
    const r = e.ergebnis;
    const seiten = [
      [e.a, r.satzA, r.satzB, r.punkteA, r.punkteB, r.seite === "a"],
      [e.b, r.satzB, r.satzA, r.punkteB, r.punkteA, r.seite === "b"],
    ];
    for (const [wert, sp, sm, pp, pm, sieg] of seiten) {
      for (const i of personen(wert)) {
        const z = zeilen.get(i);
        if (!z) continue;
        z.spiele++;
        z.siege += sieg ? 1 : 0;
        z.saetzePlus += sp;
        z.saetzeMinus += sm;
        z.punktePlus += pp;
        z.punkteMinus += pm;
      }
    }
  }
  return [...zeilen.values()];
}

const satzDiff = (z) => z.saetzePlus - z.saetzeMinus;
const punktDiff = (z) => z.punktePlus - z.punkteMinus;

/**
 * Tabelle für "Jeder gegen jeden" (Teams) und "Wechselnde Partner" (Spieler).
 * Sortierung: Siege (bei wechselnden Partnern Siegquote), dann Satzdifferenz, dann Punktdifferenz.
 */
export function tabelle(doc, stand = aufloesen(doc)) {
  const zeilen = zaehlen(doc, stand.values());
  const quote = doc.modus === "partner";
  const siege = (z) => (quote ? (z.spiele ? z.siege / z.spiele : 0) : z.siege);
  zeilen.sort((x, y) => siege(y) - siege(x) || satzDiff(y) - satzDiff(x) || punktDiff(y) - punktDiff(x) || x.name.localeCompare(y.name, "de"));
  // Gleiche Werte → gleicher Platz
  zeilen.forEach((z, k) => {
    const v = zeilen[k - 1];
    const gleich = v && siege(v) === siege(z) && satzDiff(v) === satzDiff(z) && punktDiff(v) === punktDiff(z);
    z.platz = gleich ? v.platz : k + 1;
  });
  return zeilen;
}

/**
 * Tabelle einer Gruppe mit eindeutiger Reihenfolge, weil sie entscheidet, wer weiterkommt:
 * Siege, Satzdifferenz, Punktdifferenz, bei zwei Gleichen der direkte Vergleich, zuletzt die Setzliste.
 */
function gruppenZeilen(doc, eintraege, mitglieder) {
  const zeilen = zaehlen(doc, eintraege, mitglieder);
  const schluessel = (z) => [z.siege, satzDiff(z), punktDiff(z)].join("/");
  const direkt = (x, y) => {
    const e = eintraege.find((e) => e.status === "fertig" && ((e.a === x.i && e.b === y.i) || (e.a === y.i && e.b === x.i)));
    return e ? (e.sieger === x.i ? -1 : 1) : 0;
  };
  zeilen.sort((x, y) => y.siege - x.siege || satzDiff(y) - satzDiff(x) || punktDiff(y) - punktDiff(x) || x.i - y.i);
  // Direkter Vergleich nur, wenn genau zwei Teams in allen Werten gleich sind
  for (let k = 0; k + 1 < zeilen.length; k++) {
    const gleiche = zeilen.filter((z) => schluessel(z) === schluessel(zeilen[k]));
    if (gleiche.length === 2 && gleiche[0] === zeilen[k] && direkt(zeilen[k], zeilen[k + 1]) > 0) {
      [zeilen[k], zeilen[k + 1]] = [zeilen[k + 1], zeilen[k]];
      k++;
    }
  }
  zeilen.forEach((z, k) => (z.platz = k + 1));
  return zeilen;
}

/** Tabellen aller Gruppen: { name, zeilen, fertig, weiter } je Gruppe. Zeilen mit weiter: true kommen in den K.-o. */
export function gruppenTabellen(doc, stand = aufloesen(doc)) {
  return doc.gruppen.map((mitglieder, gi) => {
    const eintraege = [...stand.values()].filter((e) => e.spiel.gruppe === gi);
    const zeilen = gruppenZeilen(doc, eintraege, mitglieder);
    const fertig = eintraege.length > 0 && eintraege.every((e) => e.status === "fertig");
    zeilen.forEach((z) => (z.weiter = z.platz <= doc.weiter));
    return { name: `Gruppe ${gruppenName(gi)}`, zeilen, fertig };
  });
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
  // Gruppen + K.-o.: wer in der Gruppe hängen bleibt, steht hinter allen K.-o.-Teams; gleicher Gruppenplatz = gleicher Platz
  if (doc.modus === "gruppen") {
    for (const reihe of stand.gruppen.values()) {
      reihe?.forEach((t, k) => {
        if (k >= doc.weiter) wert.set(t, -(k + 1));
      });
    }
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
