// Tests für die Spielplan-Logik. Ausführen: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spielplan, vorschlag, bewerten, spieleProSpieler, tabelle } from "../site/plan.js";

function pruefeAufbau(plan, anzahl) {
  for (const runde of plan.runden) {
    const gesehen = [...runde.pause, ...runde.spiele.flatMap((s) => [...s.a, ...s.b])];
    assert.equal(gesehen.length, anzahl, "jeder ist pro Runde genau einmal dabei (spielt oder pausiert)");
    assert.equal(new Set(gesehen).size, anzahl, "niemand steht doppelt in einer Runde");
    assert.equal(runde.spiele.length, plan.felder);
  }
}

test("Aufbau stimmt für 4 bis 30 Spieler", () => {
  for (let n = 4; n <= 30; n++) {
    const plan = spielplan(n, 99, 6, n);
    pruefeAufbau(plan, n);
  }
});

test("bei 4, 5, 8, 9, 12, 13, 16, 17 Spielern spielt jeder genau einmal mit jedem", () => {
  for (const n of [4, 5, 8, 9, 12, 13, 16, 17]) {
    const { rundenAlle } = vorschlag(n, 99);
    const w = bewerten(spielplan(n, 99, rundenAlle, 1).runden, n);
    assert.equal(w.partnerWiederholt, 0, `${n} Spieler: kein Partner doppelt`);
    assert.equal(w.paareOhnePartner, 0, `${n} Spieler: jeder hatte jeden als Partner`);
    assert.equal(w.spieleMin, w.spieleMax, `${n} Spieler: alle gleich viele Spiele`);
  }
});

test("alle spielen gleich oft (±1) und Partner wiederholen sich nur, wenn es nicht anders geht", () => {
  for (let n = 4; n <= 20; n++) {
    for (let felder = 1; felder <= Math.floor(n / 4); felder++) {
      const { rundenAlle } = vorschlag(n, felder);
      for (let r = 1; r <= Math.min(rundenAlle, 10); r++) {
        const w = bewerten(spielplan(n, felder, r, 5).runden, n);
        assert.ok(w.spieleMax - w.spieleMin <= 1, `${n}/${felder}/${r}: Spiele ${w.spieleMin}–${w.spieleMax}`);
        if (w.spieleMax <= n - 1) assert.equal(w.partnerWiederholt, 0, `${n}/${felder}/${r}: Partner doppelt`);
      }
    }
  }
});

test("gleicher Startwert ergibt gleichen Plan", () => {
  assert.deepEqual(spielplan(10, 2, 6, 42), spielplan(10, 2, 6, 42));
});

test("Felder werden auf das Mögliche begrenzt", () => {
  assert.equal(vorschlag(7, 3).felder, 1);
  assert.equal(vorschlag(12, 2).felder, 2);
  assert.equal(vorschlag(12, 99).felder, 3);
  assert.deepEqual(spieleProSpieler(10, 2, 5), [4, 4]);
  assert.deepEqual(spieleProSpieler(6, 1, 5), [3, 4]);
});

test("zu wenige Spieler oder Runden werden abgelehnt", () => {
  assert.throws(() => spielplan(3, 1, 3), /mindestens 4 Spieler/);
  assert.throws(() => spielplan(8, 2, 0), /mindestens eine Runde/);
});

test("Tabelle zählt nur fertige Spiele und sortiert nach Siegquote, dann Differenz", () => {
  const namen = ["A", "B", "C", "D"];
  const runden = [
    { spiele: [{ a: [0, 1], b: [2, 3], pa: 21, pb: 15 }], pause: [] },
    { spiele: [{ a: [0, 2], b: [1, 3], pa: 18, pb: 21 }], pause: [] },
    { spiele: [{ a: [0, 3], b: [1, 2], pa: 21, pb: 21 }], pause: [] }, // unentschieden: zählt nicht
    { spiele: [{ a: [0, 3], b: [1, 2], pa: null, pb: 12 }], pause: [] }, // unvollständig: zählt nicht
  ];
  const t = tabelle(namen, runden);
  assert.deepEqual(t.map((z) => z.name), ["B", "A", "D", "C"]);
  const b = t[0];
  assert.equal(b.spiele, 2);
  assert.equal(b.siege, 2);
  assert.equal(b.plus - b.minus, 9);
});
