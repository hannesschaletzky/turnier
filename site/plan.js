// Spielplan für Beachvolleyball 2 gegen 2 mit wechselnden Partnern, für jede Spielerzahl ab 4.
//
// Ziel, in dieser Reihenfolge:
//   1. alle spielen gleich oft (Abweichung höchstens 1 Spiel), Pausen sind gleichmäßig verteilt
//   2. niemand spielt zweimal mit demselben Partner, solange es noch neue Partner gibt
//   3. Gegner wiederholen sich so wenig wie möglich
// Der Plan entsteht Runde für Runde (wer pausiert, dann beste Aufteilung auf die Felder per lokaler
// Suche). Das Ganze läuft mehrmals mit verschiedenen Zufallsstartwerten, der beste Plan gewinnt.

/** Zufallszahlen mit Startwert, damit ein Plan reproduzierbar ist (mulberry32). */
export function zufall(startwert) {
  let a = startwert >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mischen(liste, rnd) {
  const a = liste.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Wie viele Felder sinnvoll sind und wie viele Runden es braucht, damit jeder mit jedem spielen kann. */
export function vorschlag(anzahl, felderWunsch) {
  const felder = Math.max(1, Math.min(felderWunsch || Infinity, Math.floor(anzahl / 4)));
  const plaetze = felder * 4;
  // Jeder hat anzahl-1 mögliche Partner und braucht dafür so viele Spiele.
  const rundenAlle = Math.ceil((anzahl * (anzahl - 1)) / plaetze);
  return { felder, rundenAlle };
}

/** Spiele pro Spieler bei gegebener Rundenzahl: [weniger, mehr] (gleich, wenn es aufgeht). */
export function spieleProSpieler(anzahl, felder, runden) {
  const gesamt = runden * felder * 4;
  return [Math.floor(gesamt / anzahl), Math.ceil(gesamt / anzahl)];
}

const GEWICHT_PARTNER = 1000; // ein wiederholter Partner wiegt schwerer als jede Gegner-Wiederholung
const GEWICHT_GEGNER = 10;

function spielKosten(a, b, c, d, partner, gegner) {
  // Team (a, b) gegen Team (c, d)
  let k = GEWICHT_PARTNER * (partner[a][b] + partner[c][d]);
  k += GEWICHT_GEGNER * (gegner[a][c] + gegner[a][d] + gegner[b][c] + gegner[b][d]);
  return k;
}

/** Teilt die spielenden Spieler (Länge 4·felder) so auf die Felder auf, dass die Kosten minimal werden. */
function besteAufteilung(spielende, partner, gegner, rnd, neustarts) {
  const felder = spielende.length / 4;
  const kosten = (p) => {
    let s = 0;
    for (let f = 0; f < felder; f++) s += spielKosten(p[4 * f], p[4 * f + 1], p[4 * f + 2], p[4 * f + 3], partner, gegner);
    return s;
  };
  let beste = null;
  let besteKosten = Infinity;
  for (let n = 0; n < neustarts; n++) {
    const p = mischen(spielende, rnd);
    let k = kosten(p);
    let besser = true;
    while (besser) {
      besser = false;
      for (let i = 0; i < p.length; i++) {
        for (let j = i + 1; j < p.length; j++) {
          // Tausch innerhalb desselben Teams ändert nichts
          if (Math.floor(i / 2) === Math.floor(j / 2)) continue;
          [p[i], p[j]] = [p[j], p[i]];
          const kNeu = kosten(p);
          if (kNeu < k) {
            k = kNeu;
            besser = true;
          } else {
            [p[i], p[j]] = [p[j], p[i]];
          }
        }
      }
    }
    if (k < besteKosten) {
      besteKosten = k;
      beste = p.slice();
    }
    if (besteKosten === 0) break;
  }
  return beste;
}

function einPlan(anzahl, felder, runden, rnd) {
  const leer = () => Array.from({ length: anzahl }, () => new Array(anzahl).fill(0));
  const partner = leer();
  const gegner = leer();
  const spiele = new Array(anzahl).fill(0);
  const pausen = new Array(anzahl).fill(0);
  const plan = [];
  const neustarts = Math.max(8, Math.min(40, Math.floor(4000 / (felder * felder * 16))));

  for (let r = 0; r < runden; r++) {
    // Pause haben die mit den meisten Spielen, bei Gleichstand die mit den wenigsten Pausen, dann Zufall.
    const reihenfolge = mischen([...Array(anzahl).keys()], rnd).sort(
      (x, y) => spiele[y] - spiele[x] || pausen[x] - pausen[y],
    );
    const anzahlPause = anzahl - felder * 4;
    const pause = reihenfolge.slice(0, anzahlPause);
    const spielende = reihenfolge.slice(anzahlPause);

    const p = besteAufteilung(spielende, partner, gegner, rnd, neustarts);
    const runde = { spiele: [], pause: pause.sort((x, y) => x - y) };
    for (let f = 0; f < felder; f++) {
      const [a, b, c, d] = p.slice(4 * f, 4 * f + 4);
      runde.spiele.push({ a: [a, b], b: [c, d] });
      partner[a][b]++; partner[b][a]++;
      partner[c][d]++; partner[d][c]++;
      for (const x of [a, b]) for (const y of [c, d]) { gegner[x][y]++; gegner[y][x]++; }
      for (const x of [a, b, c, d]) spiele[x]++;
    }
    for (const x of pause) pausen[x]++;
    plan.push(runde);
  }
  return plan;
}

/** Kennzahlen eines Plans, um Pläne zu vergleichen und in Tests zu prüfen. */
export function bewerten(plan, anzahl) {
  const leer = () => Array.from({ length: anzahl }, () => new Array(anzahl).fill(0));
  const partner = leer();
  const gegner = leer();
  const spiele = new Array(anzahl).fill(0);
  for (const runde of plan) {
    for (const s of runde.spiele) {
      const [a, b] = s.a;
      const [c, d] = s.b;
      partner[a][b]++; partner[b][a]++;
      partner[c][d]++; partner[d][c]++;
      for (const x of [a, b]) for (const y of [c, d]) { gegner[x][y]++; gegner[y][x]++; }
      for (const x of [a, b, c, d]) spiele[x]++;
    }
  }
  let partnerWiederholt = 0;
  let paareOhnePartner = 0;
  let gegnerQuadrate = 0;
  for (let i = 0; i < anzahl; i++) {
    for (let j = i + 1; j < anzahl; j++) {
      if (partner[i][j] > 1) partnerWiederholt += partner[i][j] - 1;
      if (partner[i][j] === 0) paareOhnePartner++;
      gegnerQuadrate += gegner[i][j] * gegner[i][j];
    }
  }
  return {
    spieleMin: Math.min(...spiele),
    spieleMax: Math.max(...spiele),
    partnerWiederholt,
    paareOhnePartner,
    gegnerQuadrate,
  };
}

function gesamtKosten(w) {
  return (w.spieleMax - w.spieleMin) * 1e7 + w.partnerWiederholt * 1e5 + w.gegnerQuadrate;
}

/**
 * Erzeugt einen Spielplan.
 * @param {number} anzahl Spieler (ab 4), sie heißen im Plan 0 … anzahl-1
 * @param {number} felder gewünschte Felder (wird auf das Mögliche begrenzt)
 * @param {number} runden Anzahl Runden
 * @param {number} [startwert] für reproduzierbare Pläne
 * @returns {{felder: number, runden: {spiele: {a: number[], b: number[]}[], pause: number[]}[]}}
 */
export function spielplan(anzahl, felder, runden, startwert = 1) {
  if (!Number.isInteger(anzahl) || anzahl < 4) throw new Error("Es braucht mindestens 4 Spieler.");
  if (!Number.isInteger(runden) || runden < 1) throw new Error("Es braucht mindestens eine Runde.");
  const f = vorschlag(anzahl, felder).felder;
  const versuche = Math.max(6, Math.min(40, Math.floor(20000 / (anzahl * anzahl * runden))));
  const rnd = zufall(startwert);
  let bester = null;
  let besteKosten = Infinity;
  for (let v = 0; v < versuche; v++) {
    const plan = einPlan(anzahl, f, runden, rnd);
    const k = gesamtKosten(bewerten(plan, anzahl));
    if (k < besteKosten) {
      besteKosten = k;
      bester = plan;
    }
  }
  return { felder: f, runden: bester };
}

/**
 * Tabelle aus den eingetragenen Ergebnissen. Ein Spiel zählt, sobald beide Punktzahlen da und
 * verschieden sind. Sortiert nach Siegquote, dann Punktdifferenz pro Spiel, dann erzielten Punkten.
 */
export function tabelle(namen, runden) {
  const zeilen = namen.map((name, i) => ({ i, name, spiele: 0, siege: 0, plus: 0, minus: 0 }));
  for (const runde of runden) {
    for (const s of runde.spiele) {
      if (!Number.isInteger(s.pa) || !Number.isInteger(s.pb) || s.pa === s.pb) continue;
      const seiten = [[s.a, s.pa, s.pb], [s.b, s.pb, s.pa]];
      for (const [team, eigene, andere] of seiten) {
        for (const x of team) {
          const z = zeilen[x];
          z.spiele++;
          z.plus += eigene;
          z.minus += andere;
          if (eigene > andere) z.siege++;
        }
      }
    }
  }
  const quote = (z) => (z.spiele ? z.siege / z.spiele : 0);
  const diff = (z) => (z.spiele ? (z.plus - z.minus) / z.spiele : 0);
  return zeilen.sort(
    (x, y) => quote(y) - quote(x) || diff(y) - diff(x) || y.plus - x.plus || x.name.localeCompare(y.name),
  );
}
