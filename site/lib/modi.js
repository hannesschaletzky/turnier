// Erzeugt die Spiele eines Turniers je nach Modus.
//
// Jedes Spiel hat zwei Seiten a und b. Eine Seite ist eine Quelle:
//   { team: i }          Teilnehmer i (Modi mit festen Teams)
//   { spieler: [i, j] }  zwei Spieler als Team für dieses eine Spiel (wechselnde Partner)
//   { sieger: id }       Sieger von Spiel id
//   { verlierer: id }    Verlierer von Spiel id
//   { frei: true }       Freilos
// So hängen K.-o.-Bäume zusammen, ohne dass beim Eintragen etwas umgebaut werden muss.

import { spielplan } from "./plan.js";

export const MODI = Object.freeze({
  partner: { name: "Wechselnde Partner", teams: false, min: 4, max: 60 },
  jeder: { name: "Jeder gegen jeden", teams: true, min: 2, max: 40 },
  ko: { name: "Single Out", teams: true, min: 2, max: 64 },
  doppelko: { name: "Double Out", teams: true, min: 2, max: 64 },
});

export const FREI = Object.freeze({ frei: true });

/** Setzliste für einen Baum der Größe p (Zweierpotenz): Reihenfolge der Setzplätze im Baum. 1 und 2 treffen erst im Finale. */
export function setzReihenfolge(p) {
  let r = [1];
  while (r.length < p) {
    const n = r.length * 2;
    r = r.flatMap((s) => [s, n + 1 - s]);
  }
  return r;
}

function zweierPotenz(n) {
  let p = 1;
  while (p < n) p *= 2;
  return Math.max(p, 2);
}

function zaehler() {
  let n = 0;
  return () => ++n;
}

// ---------- Wechselnde Partner ----------

function partner({ teilnehmer, felder, runden, startwert }) {
  const plan = spielplan(teilnehmer.length, felder, runden, startwert);
  const id = zaehler();
  const spiele = [];
  const pausen = [];
  plan.runden.forEach((r, ri) => {
    pausen.push(r.pause);
    r.spiele.forEach((s, fi) => {
      spiele.push({ id: id(), runde: ri + 1, feld: fi + 1, a: { spieler: s.a }, b: { spieler: s.b }, saetze: [] });
    });
  });
  return { felder: plan.felder, spiele, pausen };
}

// ---------- Jeder gegen jeden (feste Teams) ----------

/** Rundenplan nach der Kreismethode: jede Runde spielt jedes Team einmal (bei ungerader Zahl hat eins frei). */
export function kreisRunden(n) {
  const liste = [...Array(n).keys()];
  if (n % 2) liste.push(null);
  const m = liste.length;
  const runden = [];
  for (let r = 0; r < m - 1; r++) {
    const paare = [];
    for (let i = 0; i < m / 2; i++) {
      const x = liste[i];
      const y = liste[m - 1 - i];
      if (x !== null && y !== null) paare.push(r % 2 && i === 0 ? [y, x] : [x, y]);
    }
    runden.push(paare);
    // erstes Team bleibt stehen, die anderen rücken eins weiter
    liste.splice(1, 0, liste.pop());
  }
  return runden;
}

function jeder({ teilnehmer, felder }) {
  const n = teilnehmer.length;
  const f = Math.max(1, Math.min(felder || 1, Math.floor(n / 2)));
  const id = zaehler();
  const spiele = [];
  let runde = 0;
  for (const paare of kreisRunden(n)) {
    // Mehr Spiele als Felder: die Runde läuft in mehreren Durchgängen
    for (let i = 0; i < paare.length; i += f) {
      runde++;
      paare.slice(i, i + f).forEach(([x, y], k) => {
        spiele.push({ id: id(), runde, feld: k + 1, a: { team: x }, b: { team: y }, saetze: [] });
      });
    }
  }
  return { felder: f, spiele };
}

// ---------- K.-o. und Doppel-K.-o. ----------

function gewinnerBaum(n, id, bereich) {
  const p = zweierPotenz(n);
  const quelle = (setz) => (setz <= n ? { team: setz - 1 } : FREI);
  const reihen = [];
  const folge = setzReihenfolge(p);
  let vorher = [];
  for (let i = 0; i < p; i += 2) {
    vorher.push({ id: id(), bereich, runde: 1, a: quelle(folge[i]), b: quelle(folge[i + 1]), saetze: [] });
  }
  reihen.push(vorher);
  let runde = 1;
  while (vorher.length > 1) {
    runde++;
    const neu = [];
    for (let i = 0; i < vorher.length; i += 2) {
      neu.push({ id: id(), bereich, runde, a: { sieger: vorher[i].id }, b: { sieger: vorher[i + 1].id }, saetze: [] });
    }
    reihen.push(neu);
    vorher = neu;
  }
  return reihen;
}

function ko({ teilnehmer, dritter }) {
  const id = zaehler();
  const reihen = gewinnerBaum(teilnehmer.length, id, "W");
  const k = reihen.length;
  reihen.forEach((reihe, r) => reihe.forEach((s) => {
    s.stufe = 10 * (r + 1);
    s.raus = "beide"; // der Verlierer ist ausgeschieden
  }));
  const spiele = reihen.flat();
  if (dritter && teilnehmer.length >= 4) {
    const halb = reihen[k - 2];
    halb.forEach((s) => (s.raus = null)); // Halbfinal-Verlierer spielen noch um Platz 3
    spiele.push({
      id: id(), bereich: "P3", runde: k, a: { verlierer: halb[0].id }, b: { verlierer: halb[1].id },
      saetze: [], stufe: 10 * k - 5, raus: "beide", platz: 3,
    });
  }
  return { spiele };
}

function doppelko({ teilnehmer }) {
  const id = zaehler();
  const gewinner = gewinnerBaum(teilnehmer.length, id, "W");
  const k = gewinner.length;
  gewinner.flat().forEach((s) => (s.raus = null)); // in der Gewinnerrunde scheidet niemand aus
  const verlierer = [];
  let stufe = 0;
  const lRunde = (spiele) => {
    stufe++;
    spiele.forEach((s) => {
      s.bereich = "L";
      s.runde = stufe;
      s.stufe = 10 * stufe;
      s.raus = "beide";
      s.saetze = [];
    });
    verlierer.push(spiele);
    return spiele;
  };

  let lVorher = null;
  if (k >= 2) {
    // Verliererrunde 1: Verlierer der ersten Gewinnerrunde gegeneinander
    const w1 = gewinner[0];
    const r1 = [];
    for (let i = 0; i < w1.length; i += 2) r1.push({ id: id(), a: { verlierer: w1[i].id }, b: { verlierer: w1[i + 1].id } });
    lVorher = lRunde(r1);
    for (let r = 1; r < k; r++) {
      // Hauptrunde: Sieger der Verliererrunde gegen die Verlierer aus Gewinnerrunde r+1.
      // Jede zweite Runde in umgekehrter Reihenfolge, damit sich Paarungen nicht gleich wiederholen.
      const wr = gewinner[r];
      const fallend = r % 2 ? [...wr].reverse() : wr;
      lVorher = lRunde(lVorher.map((s, i) => ({ id: id(), a: { sieger: s.id }, b: { verlierer: fallend[i].id } })));
      if (r < k - 1) {
        // Zwischenrunde: Sieger der Hauptrunde untereinander
        const z = [];
        for (let i = 0; i < lVorher.length; i += 2) z.push({ id: id(), a: { sieger: lVorher[i].id }, b: { sieger: lVorher[i + 1].id } });
        lVorher = lRunde(z);
      }
    }
  }

  const wFinale = gewinner[k - 1][0];
  const bQuelle = lVorher ? { sieger: lVorher[0].id } : { verlierer: wFinale.id };
  const fStufe = 10 * (stufe + 1);
  // Finale: der Sieger der Gewinnerrunde (a) hat noch keine Niederlage. Verliert er, gibt es ein zweites Finale.
  const f1 = { id: id(), bereich: "F", runde: 1, a: { sieger: wFinale.id }, b: bQuelle, saetze: [], stufe: fStufe, raus: "b" };
  const f2 = {
    id: id(), bereich: "F", runde: 2, a: { sieger: wFinale.id }, b: bQuelle, saetze: [], stufe: fStufe, raus: "beide",
    nurWennVerloren: f1.id,
  };
  return { spiele: [...gewinner.flat(), ...verlierer.flat(), f1, f2] };
}

/**
 * Erzeugt die Spiele für ein neues Turnier.
 * @param {{modus: string, teilnehmer: {name: string}[], felder?: number, runden?: number, dritter?: boolean, startwert?: number}} e
 */
export function erzeugen(e) {
  const modus = MODI[e.modus];
  if (!modus) throw new Error("Unbekannter Modus.");
  const n = e.teilnehmer.length;
  if (n < modus.min) throw new Error(`${modus.name} braucht mindestens ${modus.min} ${modus.teams ? "Teams" : "Spieler"}.`);
  if (n > modus.max) throw new Error(`${modus.name}: höchstens ${modus.max} ${modus.teams ? "Teams" : "Spieler"}.`);
  if (e.modus === "partner") return partner(e);
  if (e.modus === "jeder") return jeder(e);
  if (e.modus === "ko") return ko(e);
  return doppelko(e);
}
