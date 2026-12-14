// Tests für den Modus "Gruppen + K.-o.". Ausführen: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { erzeugen, gruppenBilden, gruppenSetzliste, setzReihenfolge } from "../site/lib/modi.js";
import { aufloesen, gruppenTabellen, platzierung, istFertig, platzhalter } from "../site/lib/turnier.js";
import { bereinigen } from "../site/lib/schema.js";
import { zufall } from "../site/lib/plan.js";

const EIN_SATZ = { saetze: 1, punkte: 21, entscheid: 21, vorsprung: true };

function turnier(n, gruppen, weiter, extra = {}) {
  const teilnehmer = Array.from({ length: n }, (_, i) => ({ name: `T${i + 1}` }));
  return { v: 1, name: "Test", modus: "gruppen", teilnehmer, wertung: EIN_SATZ, ...erzeugen({ modus: "gruppen", teilnehmer, gruppen, weiter, felder: 2, dritter: true, ...extra }) };
}

function durchspielen(doc, rnd) {
  for (let schritt = 0; schritt < 1000; schritt++) {
    const offen = [...aufloesen(doc).values()].filter((e) => e.status === "offen");
    if (!offen.length) return;
    for (const e of offen) e.spiel.saetze = rnd() < 0.5 ? [[21, 15]] : [[17, 21]];
  }
  throw new Error("Turnier endet nicht");
}

test("Schlange: Gruppen gleich groß (±1), Setzliste verteilt", () => {
  assert.deepEqual(gruppenBilden(8, 2), [[0, 3, 4, 7], [1, 2, 5, 6]]);
  for (let n = 4; n <= 64; n++) {
    for (let g = 1; g <= Math.min(16, n / 2); g++) {
      const gr = gruppenBilden(n, g);
      const groessen = gr.map((x) => x.length);
      assert.ok(Math.max(...groessen) - Math.min(...groessen) <= 1);
      assert.deepEqual(gr.flat().sort((a, b) => a - b), [...Array(n).keys()]);
      // die g Besten landen in verschiedenen Gruppen
      assert.deepEqual(gr.map((x) => x[0]), [...Array(g).keys()]);
    }
  }
});

test("K.-o.-Setzliste: keine Gruppe trifft sich selbst in Runde 1, Gruppensieger vorne", () => {
  for (let g = 2; g <= 16; g++) {
    for (let k = 1; k <= 4 && g * k <= 64; k++) {
      const l = gruppenSetzliste(g, k);
      assert.equal(l.length, g * k);
      assert.ok(l.slice(0, g).every((e, i) => e.platz === 1 && e.gruppe === i), `g=${g} k=${k}`);
      let p = 2;
      while (p < l.length) p *= 2;
      const f = setzReihenfolge(p);
      for (let i = 0; i < p; i += 2) {
        const [x, y] = [l[f[i] - 1], l[f[i + 1] - 1]];
        assert.ok(!(x && y && x.gruppe === y.gruppe), `g=${g} k=${k}: ${JSON.stringify([x, y])}`);
      }
    }
  }
});

test("Gruppenspiele: jedes Paar einer Gruppe genau einmal, kein Team doppelt pro Runde", () => {
  const doc = turnier(14, 3, 2, { felder: 4 });
  const g = doc.spiele.filter((s) => s.bereich === "G");
  for (const [gi, mitglieder] of doc.gruppen.entries()) {
    const paare = g.filter((s) => s.gruppe === gi).map((s) => [s.a.team, s.b.team].sort((a, b) => a - b).join("-"));
    assert.equal(paare.length, (mitglieder.length * (mitglieder.length - 1)) / 2);
    assert.equal(new Set(paare).size, paare.length);
  }
  const runden = new Map();
  for (const s of g) runden.set(s.runde, [...(runden.get(s.runde) ?? []), s]);
  for (const liste of runden.values()) {
    assert.ok(liste.length <= 4);
    const teams = liste.flatMap((s) => [s.a.team, s.b.team]);
    assert.equal(new Set(teams).size, teams.length);
  }
  assert.equal(bereinigen(doc).ok, true);
});

test("Läuft für viele Größen durch: ein Sieger, jede Gruppe liefert die richtigen Teams", () => {
  const rnd = zufall(7);
  for (let n = 4; n <= 40; n += 3) {
    for (const g of [1, 2, 3, 4, 8]) {
      if (g > n / 2 || g > 16) continue;
      for (const k of [1, 2, 3]) {
        if (k > Math.floor(n / g) || g * k < 2) continue;
        const doc = turnier(n, g, k);
        assert.equal(bereinigen(doc).ok, true, `n=${n} g=${g} k=${k}: ${bereinigen(doc).fehler}`);
        // vor den Gruppenspielen: K.-o. wartet mit Platzhaltern
        const vorher = aufloesen(doc);
        const ersterKo = [...vorher.values()].find((e) => e.spiel.bereich === "W" && !e.nieGespielt);
        assert.ok(ersterKo.status === "wartet");
        assert.match(platzhalter(ersterKo.spiel.a, vorher), /^\d\. Gruppe [A-P]$/);

        durchspielen(doc, rnd);
        const stand = aufloesen(doc);
        assert.equal(istFertig(doc, stand), true, `n=${n} g=${g} k=${k}`);
        const tabellen = gruppenTabellen(doc, stand);
        const weiter = new Set(tabellen.flatMap((t) => t.zeilen.filter((z) => z.weiter).map((z) => z.i)));
        assert.equal(weiter.size, g * k);
        // genau die Weiterkommenden spielen im K.-o.
        const imKo = new Set([...stand.values()].filter((e) => e.spiel.bereich === "W").flatMap((e) => [e.a, e.b]).filter((x) => Number.isInteger(x)));
        assert.deepEqual([...imKo].sort((a, b) => a - b), [...weiter].sort((a, b) => a - b));
        const p = platzierung(doc, stand);
        assert.equal(p.fertig, true);
        assert.equal(p.zeilen.filter((z) => z.platz === 1).length, 1);
        assert.ok(p.zeilen.every((z) => z.stufe !== null));
        // Ausgeschiedene der Gruppenphase stehen hinter allen K.-o.-Teams
        const letzterKo = Math.max(...p.zeilen.filter((z) => weiter.has(z.i)).map((z) => z.platz));
        assert.ok(p.zeilen.filter((z) => !weiter.has(z.i)).every((z) => z.platz > letzterKo));
      }
    }
  }
});

test("Gruppentabelle: Gleichstand zu zweit entscheidet der direkte Vergleich", () => {
  const doc = turnier(4, 1, 2);
  const spiel = (x, y) => doc.spiele.find((s) => s.bereich === "G" && [s.a.team, s.b.team].sort().join() === [x, y].sort().join());
  const setze = (x, y, px, py) => {
    const s = spiel(x, y);
    s.saetze = s.a.team === x ? [[px, py]] : [[py, px]];
  };
  // T1(0) und T2(1) je 2 Siege, gleiche Satz- und Punktdifferenz. T2 hat den direkten Vergleich gewonnen,
  // steht in der Setzliste aber hinter T1: also muss der direkte Vergleich entscheiden.
  setze(0, 1, 19, 21);
  setze(0, 2, 21, 19);
  setze(0, 3, 21, 15);
  setze(1, 2, 19, 21);
  setze(1, 3, 21, 15);
  setze(2, 3, 15, 21);
  const t = gruppenTabellen(doc)[0];
  assert.equal(t.fertig, true);
  const z0 = t.zeilen.find((z) => z.i === 0);
  const z1 = t.zeilen.find((z) => z.i === 1);
  assert.equal(z0.siege, z1.siege);
  assert.equal(z0.punktePlus - z0.punkteMinus, z1.punktePlus - z1.punkteMinus);
  assert.equal(z1.platz, 1);
  assert.equal(z0.platz, 2);
});

test("Gruppenergebnis gesperrt, sobald ein K.-o.-Spiel aus dieser Gruppe Sätze hat", () => {
  const doc = turnier(8, 2, 2);
  durchspielen({ ...doc, spiele: doc.spiele }, () => 0.3); // nur zum Füllen; danach K.-o. zurücksetzen
  for (const s of doc.spiele) if (s.bereich !== "G") s.saetze = [];
  let stand = aufloesen(doc);
  const gSpiel = [...stand.values()].find((e) => e.spiel.gruppe === 0);
  assert.equal(gSpiel.aenderbar, true);
  const ko = [...stand.values()].find((e) => e.spiel.bereich === "W" && e.status === "offen");
  ko.spiel.saetze = [[21, 10]];
  stand = aufloesen(doc);
  assert.equal(stand.get(gSpiel.spiel.id).aenderbar, false);
});

test("Schema lehnt kaputte Gruppen ab", () => {
  const doc = turnier(8, 2, 2);
  assert.equal(bereinigen({ ...doc, gruppen: [[0, 1, 2, 3], [4, 5, 6]] }).ok, false);
  assert.equal(bereinigen({ ...doc, weiter: 5 }).ok, false);
  const fremd = structuredClone(doc);
  fremd.spiele[0].b = { team: doc.gruppen[1][0] };
  assert.equal(bereinigen(fremd).ok, false);
  assert.throws(() => erzeugen({ modus: "gruppen", teilnehmer: doc.teilnehmer, gruppen: 5, weiter: 1 }), /1 bis 4 Gruppen/);
  assert.throws(() => erzeugen({ modus: "gruppen", teilnehmer: doc.teilnehmer, gruppen: 2, weiter: 5 }), /1 bis 4 Teams/);
});
