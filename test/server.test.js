// Tests für den Server gegen eine echte SQLite-Datei in einem Temp-Ordner. Ausführen: node --test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { starten } from "../server/server.js";
import { erzeugen } from "../site/lib/modi.js";
import { STANDARD } from "../site/lib/wertung.js";

let laufend;
let basis;
let ordner;

before(async () => {
  ordner = mkdtempSync(path.join(tmpdir(), "turnier-test-"));
  laufend = await starten({ port: 0, host: "127.0.0.1", dbPfad: path.join(ordner, "t.db") });
  basis = `http://127.0.0.1:${laufend.port}`;
});

after(async () => {
  await laufend.stoppen();
  rmSync(ordner, { recursive: true, force: true });
});

function beispiel() {
  const teilnehmer = ["Anna/Ben", "Cleo/Dan", "Eva/Finn", "Gina/Hans"].map((name) => ({ name }));
  return { v: 1, name: "Testturnier", modus: "ko", wertung: STANDARD, teilnehmer, ...erzeugen({ modus: "ko", teilnehmer, dritter: true }), dritter: true };
}

const json = (methode, body, kopf = {}) => ({
  method: methode,
  headers: { "Content-Type": "application/json", ...kopf },
  body: JSON.stringify(body),
});

test("anlegen, lesen, bearbeiten mit Schlüssel", async () => {
  const r = await fetch(`${basis}/api/turniere`, json("POST", { daten: beispiel() }));
  assert.equal(r.status, 201);
  const { id, schluessel, version } = await r.json();
  assert.match(id, /^[a-z0-9]{10}$/);
  assert.ok(schluessel.length >= 30);
  assert.equal(version, 1);

  const g = await fetch(`${basis}/api/turniere/${id}`);
  assert.equal(g.status, 200);
  assert.equal(g.headers.get("x-robots-tag"), "noindex");
  const etag = g.headers.get("etag");
  const gelesen = await g.json();
  assert.equal(gelesen.daten.name, "Testturnier");

  const nochmal = await fetch(`${basis}/api/turniere/${id}`, { headers: { "If-None-Match": etag } });
  assert.equal(nochmal.status, 304);

  const daten = gelesen.daten;
  daten.spiele[0].saetze = [[21, 15], [21, 19]];
  const p = await fetch(`${basis}/api/turniere/${id}`, json("PUT", { daten, version: 1 }, { "X-Schluessel": schluessel }));
  assert.equal(p.status, 200);
  assert.equal((await p.json()).version, 2);

  // veraltete Version: Konflikt mit aktuellem Stand
  const k = await fetch(`${basis}/api/turniere/${id}`, json("PUT", { daten, version: 1 }, { "X-Schluessel": schluessel }));
  assert.equal(k.status, 409);
  const konflikt = await k.json();
  assert.equal(konflikt.version, 2);
  assert.deepEqual(konflikt.daten.spiele[0].saetze, [[21, 15], [21, 19]]);

  // falscher oder fehlender Schlüssel
  for (const kopf of [{ "X-Schluessel": "falsch" }, {}]) {
    const f = await fetch(`${basis}/api/turniere/${id}`, json("PUT", { daten, version: 2 }, kopf));
    assert.equal(f.status, 403);
  }
});

test("ungültige Daten werden abgelehnt, unbekannte Felder entfernt", async () => {
  const kaputt = beispiel();
  kaputt.teilnehmer[1].name = "Anna/Ben";
  const r = await fetch(`${basis}/api/turniere`, json("POST", { daten: kaputt }));
  assert.equal(r.status, 422);
  assert.match((await r.json()).fehler, /nur einmal/);

  const kreis = beispiel();
  kreis.spiele[0].a = { sieger: kreis.spiele[2].id };
  assert.equal((await fetch(`${basis}/api/turniere`, json("POST", { daten: kreis }))).status, 422);

  const extra = beispiel();
  extra.boese = "<script>";
  extra.spiele[0].boese = 1;
  const ok = await fetch(`${basis}/api/turniere`, json("POST", { daten: extra }));
  assert.equal(ok.status, 201);
  const { id } = await ok.json();
  const d = (await (await fetch(`${basis}/api/turniere/${id}`)).json()).daten;
  assert.equal(d.boese, undefined);
  assert.equal(d.spiele[0].boese, undefined);

  assert.equal((await fetch(`${basis}/api/turniere`, { method: "POST", body: "x" })).status, 415);
  assert.equal((await fetch(`${basis}/api/turniere`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" })).status, 400);
  const gross = await fetch(`${basis}/api/turniere`, json("POST", { daten: beispiel(), auffuellen: "x".repeat(300_000) }));
  assert.equal(gross.status, 413);
});

test("unbekannte Turniere und Pfade", async () => {
  assert.equal((await fetch(`${basis}/api/turniere/aaaaaaaaaa`)).status, 404);
  assert.equal((await fetch(`${basis}/api/turniere/../../etc`)).status, 404);
  assert.equal((await fetch(`${basis}/%2e%2e/server/db.js`)).status, 404);
  assert.equal((await fetch(`${basis}/server/db.js`)).status, 404);
  assert.equal((await fetch(`${basis}/%E0%A4%A`)).status, 404);
});

test("Seite und Sicherheits-Header", async () => {
  const start = await fetch(`${basis}/`);
  assert.equal(start.status, 200);
  assert.match(start.headers.get("content-security-policy"), /script-src 'self'/);
  assert.match(await start.text(), /<title>/);
  const t = await fetch(`${basis}/t/abcdefghjk`);
  assert.equal(t.status, 200);
  assert.equal(t.headers.get("x-robots-tag"), "noindex");
  const js = await fetch(`${basis}/lib/wertung.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get("content-type"), /javascript/);
});

test("Anlegen ist pro Adresse begrenzt", async () => {
  const kopf = { "X-Forwarded-For": "203.0.113.7" };
  const stati = [];
  for (let i = 0; i < 12; i++) stati.push((await fetch(`${basis}/api/turniere`, json("POST", { daten: beispiel() }, kopf))).status);
  assert.deepEqual(stati.slice(0, 10), Array(10).fill(201));
  assert.equal(stati[10], 429);
});
