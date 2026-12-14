// Server für turnier.tzky.dev: liefert die Seite aus und speichert Turniere in SQLite.
// Keine Abhängigkeiten außer Node selbst (node:http, node:sqlite).
//
// API
//   POST /api/turniere            { daten }            → 201 { id, schluessel, version }
//   GET  /api/turniere/:id                             → 200 { daten, version, geaendert }  (ETag, 304)
//   PUT  /api/turniere/:id        { daten, version }   → 200 { version } | 409 { daten, version }
//        Header X-Schluessel: der Bearbeiten-Schlüssel
//
// Ansehen kann jeder mit dem Link. Bearbeiten nur, wer den Schlüssel hat. Der steht im Link hinter dem #,
// den der Browser nie an den Server schickt: er landet also nicht in Logs. Gespeichert wird nur sein Hash.

import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bereinigen } from "../site/lib/schema.js";
import { datenbank } from "./db.js";
import { adresse, adressSchluessel, begrenzer } from "./grenzen.js";

const SITE = fileURLToPath(new URL("../site/", import.meta.url));
const MAX_BODY = 200_000;
const MAX_DB_BYTES = 1_000_000_000;

const TYPEN = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};

const SICHERHEIT = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "X-Frame-Options": "DENY",
};

const hash = (s) => createHash("sha256").update(s).digest();
const ID_ZEICHEN = "abcdefghjkmnpqrstuvwxyz23456789"; // ohne leicht verwechselbare Zeichen

function neueId() {
  const b = randomBytes(10);
  return [...b].map((x) => ID_ZEICHEN[x % ID_ZEICHEN.length]).join("");
}

function senden(res, status, body, kopf = {}) {
  const istJson = body !== undefined && typeof body !== "string" && !Buffer.isBuffer(body);
  const inhalt = istJson ? JSON.stringify(body) : body;
  res.writeHead(status, {
    ...SICHERHEIT,
    "Cache-Control": "no-cache",
    ...(istJson ? { "Content-Type": "application/json; charset=utf-8" } : {}),
    ...kopf,
  });
  res.end(inhalt);
}

const fehler = (res, status, text, kopf) => senden(res, status, { fehler: text }, kopf);

async function bodyLesen(req) {
  if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) throw Object.assign(new Error("JSON erwartet."), { status: 415 });
  const teile = [];
  let laenge = 0;
  for await (const teil of req) {
    laenge += teil.length;
    // Zu groß: den Rest auslaufen lassen (sonst bricht die Verbindung ab, bevor die Antwort ankommt),
    // aber nicht endlos. Vor dem Server begrenzt Caddy ohnehin auf 100 KB.
    if (laenge > 10 * MAX_BODY) {
      req.destroy();
      break;
    }
    if (laenge <= MAX_BODY) teile.push(teil);
  }
  if (laenge > MAX_BODY) throw Object.assign(new Error("Zu groß."), { status: 413 });
  try {
    return JSON.parse(Buffer.concat(teile).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Kein gültiges JSON."), { status: 400 });
  }
}

export function starten({ port = 3000, host = "0.0.0.0", dbPfad = "./data/turnier.db" } = {}) {
  const db = datenbank(dbPfad);
  const darfAnlegen = begrenzer({ limit: 10, fenster: 10 * 60_000 });
  const darfSchreiben = begrenzer({ limit: 240, fenster: 60_000 });
  const darfLesen = begrenzer({ limit: 600, fenster: 60_000 });

  async function api(req, res, url) {
    const wer = adressSchluessel(adresse(req));
    const teile = url.pathname.split("/").filter(Boolean); // ["api", "turniere", id?]
    if (teile[1] !== "turniere" || teile.length > 3) return fehler(res, 404, "Nicht gefunden.");
    const id = teile[2];

    if (!id && req.method === "POST") {
      if (!darfAnlegen(wer)) return fehler(res, 429, "Zu viele neue Turniere, bitte später nochmal.", { "Retry-After": "600" });
      if (db.groesse() > MAX_DB_BYTES) return fehler(res, 507, "Der Speicher ist voll.");
      const body = await bodyLesen(req);
      const p = bereinigen(body?.daten);
      if (!p.ok) return fehler(res, 422, p.fehler);
      const schluessel = randomBytes(24).toString("base64url");
      let neu;
      for (let versuch = 0; versuch < 5 && !neu; versuch++) neu = db.anlegen(neueId(), hash(schluessel), JSON.stringify(p.daten));
      if (!neu) return fehler(res, 500, "Konnte kein Turnier anlegen.");
      return senden(res, 201, { id: neu, schluessel, version: 1 });
    }

    if (!id || !/^[a-z0-9]{10}$/.test(id)) return fehler(res, 404, "Nicht gefunden.");

    if (req.method === "GET" || req.method === "HEAD") {
      if (!darfLesen(wer)) return fehler(res, 429, "Zu viele Anfragen.", { "Retry-After": "60" });
      const z = db.lesen(id);
      if (!z) return fehler(res, 404, "Dieses Turnier gibt es nicht.");
      const etag = `"v${z.version}"`;
      const kopf = { ETag: etag, "X-Robots-Tag": "noindex" };
      if (req.headers["if-none-match"] === etag) return senden(res, 304, undefined, kopf);
      return senden(res, 200, { daten: JSON.parse(z.daten), version: z.version, geaendert: z.geaendert }, kopf);
    }

    if (req.method === "PUT") {
      if (!darfSchreiben(wer)) return fehler(res, 429, "Zu viele Änderungen, kurz warten.", { "Retry-After": "60" });
      const z = db.lesen(id);
      if (!z) return fehler(res, 404, "Dieses Turnier gibt es nicht.");
      const schluessel = String(req.headers["x-schluessel"] ?? "");
      if (!schluessel || !timingSafeEqual(hash(schluessel), z.schluessel_hash)) return fehler(res, 403, "Dieser Link darf nur ansehen, nicht bearbeiten.");
      const body = await bodyLesen(req);
      if (!Number.isInteger(body?.version)) return fehler(res, 400, "Version fehlt.");
      const p = bereinigen(body.daten);
      if (!p.ok) return fehler(res, 422, p.fehler);
      const version = db.aendern(id, body.version, JSON.stringify(p.daten));
      if (!version) {
        const aktuell = db.lesen(id);
        return senden(res, 409, { fehler: "Jemand anderes hat inzwischen etwas geändert.", daten: JSON.parse(aktuell.daten), version: aktuell.version });
      }
      return senden(res, 200, { version });
    }

    return fehler(res, 405, "Nicht erlaubt.", { Allow: "GET, HEAD, PUT, POST" });
  }

  async function datei(req, res, url) {
    if (req.method !== "GET" && req.method !== "HEAD") return fehler(res, 405, "Nicht erlaubt.");
    let pfad = url.pathname;
    let kopf = {};
    // Seiten der App: Start und /t/<id> liefern dieselbe index.html
    if (pfad === "/" || /^\/t\/[a-z0-9]{10}\/?$/.test(pfad)) {
      if (pfad !== "/") kopf = { "X-Robots-Tag": "noindex" };
      pfad = "/index.html";
    }
    try {
      const ziel = path.join(SITE, path.normalize(decodeURIComponent(pfad)));
      if (!ziel.startsWith(SITE)) throw new Error();
      const typ = TYPEN[path.extname(ziel)];
      if (!typ || !(await stat(ziel)).isFile()) throw new Error();
      const inhalt = await readFile(ziel);
      return senden(res, 200, req.method === "HEAD" ? undefined : inhalt, { "Content-Type": typ, ...kopf });
    } catch {
      return senden(res, 404, "Nicht gefunden.", { "Content-Type": "text/plain; charset=utf-8" });
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname.startsWith("/api/")) await api(req, res, url);
      else await datei(req, res, url);
    } catch (e) {
      if (e.status) return fehler(res, e.status, e.message);
      console.error("Fehler:", e?.message ?? e);
      if (!res.headersSent) fehler(res, 500, "Da ist etwas schiefgegangen.");
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      resolve({
        port: server.address().port,
        stoppen: () => new Promise((r) => server.close(() => { db.schliessen(); r(); })),
      });
    });
  });
}

// Direkt gestartet (node server/server.js): mit Einstellungen aus der Umgebung
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const laufend = await starten({ port: Number(process.env.PORT ?? 3000), dbPfad: process.env.DB_PATH ?? "./data/turnier.db" });
  console.log(`turnier läuft auf Port ${laufend.port}`);
  const ende = async () => {
    await laufend.stoppen();
    process.exit(0);
  };
  process.on("SIGTERM", ende);
  process.on("SIGINT", ende);
}
