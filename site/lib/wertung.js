// Beachvolleyball-Wertung: Sätze bis zu einer Punktzahl, Entscheidungssatz, 2 Punkte Vorsprung.

/** Übliche Wertung im Beach: 2 Gewinnsätze bis 21, dritter Satz bis 15, 2 Punkte Vorsprung. */
export const STANDARD = Object.freeze({ saetze: 2, punkte: 21, entscheid: 15, vorsprung: true });

/** Bis wie viele Punkte Satz Nummer i (ab 0) geht. */
export function satzZiel(wertung, i) {
  const letzter = 2 * wertung.saetze - 2;
  return wertung.saetze > 1 && i === letzter ? wertung.entscheid : wertung.punkte;
}

/** Prüft einen Satz. Gibt einen Fehlertext zurück oder null, wenn der Satz so enden kann. */
export function satzPruefen(a, b, ziel, vorsprung) {
  if (![a, b].every((x) => Number.isInteger(x) && x >= 0 && x <= 99)) return "Bitte ganze Zahlen von 0 bis 99 eingeben.";
  if (a === b) return "Ein Satz endet nicht unentschieden.";
  const hoch = Math.max(a, b);
  const tief = Math.min(a, b);
  if (!vorsprung) return hoch === ziel ? null : `Der Satz geht bis ${ziel}.`;
  if (hoch < ziel) return `Der Satz geht bis ${ziel}.`;
  if (hoch === ziel && hoch - tief < 2) return "Es braucht 2 Punkte Vorsprung.";
  if (hoch > ziel && hoch - tief !== 2) return `Über ${ziel} hinaus endet der Satz mit genau 2 Punkten Vorsprung.`;
  return null;
}

/**
 * Wertet die Sätze eines Spiels aus. saetze: [[a, b], ...].
 * fertig: eine Seite hat genug Sätze gewonnen. fehler: Text, wenn die Eingabe so nicht sein kann.
 */
export function spielAuswerten(saetze, wertung) {
  const e = { fertig: false, seite: null, satzA: 0, satzB: 0, punkteA: 0, punkteB: 0, fehler: null };
  if (!Array.isArray(saetze)) return e;
  for (let i = 0; i < saetze.length; i++) {
    if (e.fertig) return { ...e, fehler: "Das Spiel war schon entschieden, ein Satz ist zu viel." };
    const [a, b] = saetze[i];
    const fehler = satzPruefen(a, b, satzZiel(wertung, i), wertung.vorsprung);
    if (fehler) return { ...e, fehler: `Satz ${i + 1}: ${fehler}` };
    e.punkteA += a;
    e.punkteB += b;
    if (a > b) e.satzA++;
    else e.satzB++;
    if (e.satzA === wertung.saetze || e.satzB === wertung.saetze) {
      e.fertig = true;
      e.seite = e.satzA > e.satzB ? "a" : "b";
    }
  }
  return e;
}

/** Kurzer Text zur Wertung, z. B. "2 Gewinnsätze bis 21, 3. Satz bis 15". */
export function wertungText(w) {
  const teile = [w.saetze === 1 ? `1 Satz bis ${w.punkte}` : `${w.saetze} Gewinnsätze bis ${w.punkte}`];
  if (w.saetze > 1 && w.entscheid !== w.punkte) teile.push(`${2 * w.saetze - 1}. Satz bis ${w.entscheid}`);
  teile.push(w.vorsprung ? "2 Punkte Vorsprung" : "ohne Verlängerung");
  return teile.join(", ");
}
