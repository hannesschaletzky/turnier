// Tests für Wertung, Modi und Auflösung. Ausführen: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { satzPruefen, spielAuswerten, wertungText, STANDARD } from "../site/lib/wertung.js";
import { erzeugen, kreisRunden, setzReihenfolge } from "../site/lib/modi.js";
import { aufloesen, tabelle, platzierung, istFertig, FREILOS } from "../site/lib/turnier.js";
import { zufall } from "../site/lib/plan.js";

const EIN_SATZ = { saetze: 1, punkte: 21, entscheid: 21, vorsprung: true };

function turnier(modus, n, extra = {}) {
  const teilnehmer = Array.from({ length: n }, (_, i) => ({ name: `T${i + 1}` }));
  const wertung = extra.wertung ?? EIN_SATZ;
  return { modus, teilnehmer, wertung, ...erzeugen({ modus, teilnehmer, felder: 2, runden: 6, startwert: 1, ...extra }) };
}

/** Spielt alle offenen Spiele mit zufälligen Siegern durch, bis nichts mehr offen ist. */
function durchspielen(doc, rnd) {
  for (let schritt = 0; schritt < 1000; schritt++) {
    const offen = [...aufloesen(doc).values()].filter((e) => e.status === "offen");
    if (!offen.length) return;
    for (const e of offen) e.spiel.saetze = rnd() < 0.5 ? [[21, 15]] : [[17, 21]];
  }
  throw new Error("Turnier endet nicht");
}

// ---------- Wertung ----------

test("Satz: bis 21 mit 2 Punkten Vorsprung", () => {
  assert.equal(satzPruefen(21, 19, 21, true), null);
  assert.equal(satzPruefen(25, 23, 21, true), null);
  assert.match(satzPruefen(21, 20, 21, true), /2 Punkte Vorsprung/);
  assert.match(satzPruefen(26, 23, 21, true), /genau 2 Punkten/);
  assert.match(satzPruefen(20, 18, 21, true), /bis 21/);
  assert.match(satzPruefen(15, 15, 15, true), /unentschieden/);
  assert.equal(satzPruefen(15, 14, 15, false), null);
  assert.match(satzPruefen(16, 14, 15, false), /bis 15/);
  assert.match(satzPruefen(-1, 21, 21, true), /ganze Zahlen/);
});

test("Spiel: 2 Gewinnsätze, dritter Satz bis 15", () => {
  const e = spielAuswerten([[21, 18], [19, 21], [15, 12]], STANDARD);
  assert.equal(e.fertig, true);
  assert.equal(e.seite, "a");
  assert.equal(e.satzA, 2);
  assert.equal(e.punkteA, 55);
  assert.match(spielAuswerten([[21, 18], [19, 21], [21, 17]], STANDARD).fehler, /Satz 3: Über 15/);
  assert.equal(spielAuswerten([[21, 18], [19, 21], [21, 19]], STANDARD).fehler, null); // Verlängerung im 3. Satz
  assert.match(spielAuswerten([[21, 18], [21, 19], [15, 10]], STANDARD).fehler, /schon entschieden/);
  const halb = spielAuswerten([[21, 18]], STANDARD);
  assert.equal(halb.fertig, false);
  assert.equal(halb.fehler, null);
  assert.equal(wertungText(STANDARD), "2 Gewinnsätze bis 21, 3. Satz bis 15, 2 Punkte Vorsprung");
  assert.equal(wertungText({ saetze: 1, punkte: 15, entscheid: 15, vorsprung: false }), "1 Satz bis 15, ohne Verlängerung");
});

// ---------- Jeder gegen jeden ----------

test("Kreismethode: jedes Paar genau einmal", () => {
  for (let n = 2; n <= 21; n++) {
    const paare = kreisRunden(n).flat().map(([x, y]) => [x, y].sort((a, b) => a - b).join("-"));
    assert.equal(paare.length, (n * (n - 1)) / 2, `${n} Teams`);
    assert.equal(new Set(paare).size, paare.length, `${n} Teams: kein Paar doppelt`);
  }
});

test("Jeder gegen jeden: kein Team zweimal in einer Runde, Tabelle stimmt", () => {
  for (let n = 2; n <= 16; n++) {
    const doc = turnier("jeder", n, { felder: 3 });
    const proRunde = new Map();
    for (const s of doc.spiele) {
      const teams = proRunde.get(s.runde) ?? [];
      teams.push(s.a.team, s.b.team);
      proRunde.set(s.runde, teams);
      assert.ok(s.feld <= doc.felder);
    }
    for (const teams of proRunde.values()) assert.equal(new Set(teams).size, teams.length);
    durchspielen(doc, zufall(n));
    assert.equal(istFertig(doc), true);
    const t = tabelle(doc);
    assert.ok(t.every((z) => z.spiele === n - 1), `${n} Teams: jeder spielt n-1 Spiele`);
    assert.equal(t.reduce((s, z) => s + z.siege, 0), (n * (n - 1)) / 2);
    assert.equal(t[0].platz, 1);
  }
});

// ---------- K.-o. ----------

test("Setzliste: 1 und 2 treffen erst im Finale", () => {
  assert.deepEqual(setzReihenfolge(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.deepEqual(setzReihenfolge(4), [1, 4, 2, 3]);
});

function niederlagen(doc, stand) {
  const n = new Map();
  for (const e of stand.values()) {
    if (e.status !== "fertig") continue;
    n.set(e.verlierer, (n.get(e.verlierer) ?? 0) + 1);
  }
  return n;
}

test("K.-o.: läuft für 2 bis 64 Teams durch, jeder verliert höchstens einmal", () => {
  for (let n = 2; n <= 64; n++) {
    for (const dritter of [false, true]) {
      const doc = turnier("ko", n, { dritter });
      durchspielen(doc, zufall(n * 7 + Number(dritter)));
      const stand = aufloesen(doc);
      assert.ok([...stand.values()].every((e) => !["offen", "wartet"].includes(e.status)), `${n}: alles gespielt`);
      const gespielt = [...stand.values()].filter((e) => e.status === "fertig").length;
      assert.equal(gespielt, n - 1 + (dritter && n >= 4 ? 1 : 0), `${n}: Anzahl Spiele`);
      const nl = niederlagen(doc, stand);
      const p = platzierung(doc, stand);
      assert.equal(p.fertig, true);
      const sieger = p.zeilen.filter((z) => z.platz === 1);
      assert.equal(sieger.length, 1, `${n}: genau ein Sieger`);
      assert.equal(nl.get(sieger[0].i) ?? 0, 0, `${n}: Sieger ohne Niederlage`);
      assert.equal(p.zeilen.filter((z) => z.platz === 2).length, 1, `${n}: genau ein Zweiter`);
      if (dritter && n >= 4) assert.equal(p.zeilen.filter((z) => z.platz === 3).length, 1, `${n}: genau ein Dritter`);
      for (const [team, anzahl] of nl) {
        if (dritter && n >= 4) assert.ok(anzahl <= 2, `${n}: höchstens 2 Niederlagen mit Spiel um Platz 3`);
        else assert.equal(anzahl, 1, `${n}: Team ${team} verliert genau einmal`);
      }
      assert.equal(p.zeilen.length, n);
    }
  }
});

test("K.-o. mit 5 Teams: Freilose für die Besten, Nummern nur für echte Spiele", () => {
  const doc = turnier("ko", 5);
  const stand = aufloesen(doc);
  const erste = [...stand.values()].filter((e) => e.spiel.runde === 1);
  assert.equal(erste.filter((e) => e.status === "freilos").length, 3);
  assert.equal(erste.filter((e) => e.status === "offen").length, 1); // 4 gegen 5
  const nummern = [...stand.values()].filter((e) => e.nr).map((e) => e.nr);
  assert.deepEqual(nummern, [1, 2, 3, 4]); // 4 echte Spiele bei 5 Teams
});

// ---------- Doppel-K.-o. ----------

test("Doppel-K.-o.: läuft für 2 bis 64 Teams durch, raus erst nach 2 Niederlagen", () => {
  for (let n = 2; n <= 64; n++) {
    for (let lauf = 0; lauf < 3; lauf++) {
      const doc = turnier("doppelko", n);
      durchspielen(doc, zufall(n * 31 + lauf));
      const stand = aufloesen(doc);
      assert.ok([...stand.values()].every((e) => !["offen", "wartet"].includes(e.status)), `${n}/${lauf}: alles gespielt`);
      const nl = niederlagen(doc, stand);
      const p = platzierung(doc, stand);
      assert.equal(p.fertig, true, `${n}/${lauf}: fertig`);
      const sieger = p.zeilen.filter((z) => z.platz === 1);
      assert.equal(sieger.length, 1, `${n}/${lauf}: genau ein Sieger`);
      assert.ok((nl.get(sieger[0].i) ?? 0) <= 1, `${n}/${lauf}: Sieger höchstens eine Niederlage`);
      for (let t = 0; t < n; t++) {
        if (t === sieger[0].i) continue;
        assert.equal(nl.get(t), 2, `${n}/${lauf}: Team ${t} scheidet nach genau 2 Niederlagen aus`);
      }
      const gespielt = [...stand.values()].filter((e) => e.status === "fertig").length;
      assert.ok(gespielt === 2 * n - 2 || gespielt === 2 * n - 1, `${n}/${lauf}: ${gespielt} Spiele`);
      assert.equal(p.zeilen.filter((z) => z.platz === 2).length, 1, `${n}/${lauf}: genau ein Zweiter`);
      if (n >= 3) assert.equal(p.zeilen.filter((z) => z.platz === 3).length, 1, `${n}/${lauf}: genau ein Dritter`);
    }
  }
});

test("Doppel-K.-o.: zweites Finale nur, wenn der Sieger der Gewinnerrunde das erste verliert", () => {
  const doc = turnier("doppelko", 4);
  const stand0 = aufloesen(doc);
  const [f1, f2] = [...stand0.values()].filter((e) => e.spiel.bereich === "F").map((e) => e.spiel);
  // alles bis zum Finale: immer gewinnt Seite a
  for (let i = 0; i < 20; i++) {
    for (const e of aufloesen(doc).values()) if (e.status === "offen" && e.spiel.bereich !== "F") e.spiel.saetze = [[21, 10]];
  }
  f1.saetze = [[21, 10]]; // Sieger der Gewinnerrunde gewinnt
  assert.equal(aufloesen(doc).get(f2.id).status, "entfaellt");
  assert.equal(platzierung(doc).fertig, true);
  f1.saetze = [[10, 21]]; // er verliert: zweites Finale
  assert.equal(aufloesen(doc).get(f2.id).status, "offen");
  assert.equal(platzierung(doc).fertig, false);
});

test("Ergebnis bleibt änderbar, bis ein Folgespiel Sätze hat", () => {
  const doc = turnier("ko", 4);
  const [h1, h2, fin] = doc.spiele;
  h1.saetze = [[21, 10]];
  h2.saetze = [[21, 12]];
  let stand = aufloesen(doc);
  assert.equal(stand.get(h1.id).aenderbar, true);
  fin.saetze = [[21, 19]];
  stand = aufloesen(doc);
  assert.equal(stand.get(h1.id).aenderbar, false);
  assert.equal(stand.get(fin.id).aenderbar, true);
});

// ---------- Wechselnde Partner ----------

test("Wechselnde Partner: Tabelle pro Spieler nach Siegquote", () => {
  const doc = turnier("partner", 8, { runden: 7 });
  assert.equal(doc.spiele.length, 14);
  assert.equal(doc.pausen.length, 7);
  durchspielen(doc, zufall(3));
  const t = tabelle(doc);
  assert.ok(t.every((z) => z.spiele === 7));
  assert.equal(t.reduce((s, z) => s + z.siege, 0), 14 * 2);
  assert.ok(!t.some((z) => z.i === FREILOS));
});

test("Modus prüft die Teilnehmerzahl", () => {
  assert.throws(() => turnier("partner", 3), /mindestens 4 Spieler/);
  assert.throws(() => turnier("ko", 1), /mindestens 2 Teams/);
  assert.throws(() => turnier("ko", 65), /höchstens 64/);
  assert.throws(() => erzeugen({ modus: "quatsch", teilnehmer: [] }), /Unbekannter Modus/);
});
