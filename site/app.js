// Oberfläche von turnier.tzky.dev. Kein Framework: DOM-Funktionen, Namen immer als Text (nie als HTML).
import { MODI, erzeugen, gruppenGrenzen, gruppenBilden } from "./lib/modi.js";
import { vorschlag, spieleProSpieler } from "./lib/plan.js";
import { aufloesen, seitenName, platzhalter, tabelle, platzierung, gruppenTabellen } from "./lib/turnier.js";
import { spielAuswerten, satzZiel, wertungText } from "./lib/wertung.js";
import { bereinigen } from "./lib/schema.js";

const $ = (id) => document.getElementById(id);
const MEINE = "turnier-meine";

function el(tag, attrs = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "klasse") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "text") e.textContent = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const kind of kinder.flat()) if (kind !== null && kind !== undefined && kind !== false) e.append(kind);
  return e;
}

let meldungsTimer;
function melden(text, art = "ok") {
  const m = $("meldung");
  m.textContent = text;
  m.className = `meldung sichtbar art-${art}`;
  clearTimeout(meldungsTimer);
  meldungsTimer = setTimeout(() => (m.className = "meldung"), art === "fehler" ? 6000 : 2500);
}

// ---------- Turniere auf diesem Gerät ----------

function meineLesen() {
  try {
    const l = JSON.parse(localStorage.getItem(MEINE));
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
}

function meineMerken(eintrag) {
  const liste = meineLesen().filter((t) => t.id !== eintrag.id);
  const alt = meineLesen().find((t) => t.id === eintrag.id);
  liste.unshift({ ...alt, ...eintrag, zuletzt: Date.now() });
  try {
    localStorage.setItem(MEINE, JSON.stringify(liste.slice(0, 50)));
  } catch {}
}

// ---------- API ----------

async function api(pfad, { methode = "GET", body, schluessel, etag } = {}) {
  const kopf = {};
  if (body) kopf["Content-Type"] = "application/json";
  if (schluessel) kopf["X-Schluessel"] = schluessel;
  if (etag) kopf["If-None-Match"] = etag;
  const r = await fetch(pfad, { method: methode, headers: kopf, body: body ? JSON.stringify(body) : undefined, cache: "no-cache" });
  const daten = r.status === 304 ? null : await r.json().catch(() => ({}));
  return { status: r.status, daten, etag: r.headers.get("etag") };
}

// ---------- Start ----------

function teilnehmerLesen() {
  return $("teilnehmer").value.split("\n").map((s) => s.trim()).filter(Boolean);
}

function modusLesen() {
  return document.querySelector('input[name="modus"]:checked').value;
}

// Felder, die das Formular selbst vorschlägt, bis jemand sie von Hand ändert
const auto = (id, wert) => {
  if ($(id).dataset.hand !== "1") $(id).value = wert;
};

function formAktualisieren(felderNeu) {
  const modus = modusLesen();
  const m = MODI[modus];
  const namen = teilnehmerLesen();
  const n = new Set(namen.map((x) => x.toLowerCase())).size;
  const ko = modus === "ko" || modus === "doppelko";
  const gruppen = modus === "gruppen";

  $("teilnehmer-label").textContent = m.teams ? "Teams, eins pro Zeile (z. B. Anna / Ben)" : "Spieler, einer pro Zeile";
  $("teilnehmer-hinweis").textContent = ko ? "Reihenfolge = Setzliste: oben steht das stärkste Team." : gruppen ? "Reihenfolge = Setzliste: die Besten kommen in verschiedene Gruppen." : "";
  $("zufall-feld").hidden = !(ko || gruppen);
  $("dritter-feld").hidden = !(modus === "ko" || gruppen);
  $("gruppen-feld").hidden = !gruppen;
  $("felder-feld").hidden = ko;
  $("runden-feld").hidden = modus !== "partner";
  $("entscheid-feld").hidden = $("saetze").value === "1";
  $("fehler").textContent = "";

  const info = [];
  if (n !== namen.length) info.push("Doppelte Namen werden zusammengefasst.");
  if (n < m.min) {
    info.unshift(`${n} ${m.teams ? "Teams" : "Spieler"}, es braucht mindestens ${m.min}.`);
  } else if (modus === "partner") {
    const max = Math.floor(n / 4);
    if (felderNeu || !$("felder").value) $("felder").value = max;
    const { felder, rundenAlle } = vorschlag(n, Number($("felder").value) || max);
    if (felderNeu || !$("runden").value) $("runden").value = Math.min(rundenAlle, 12);
    const runden = Number($("runden").value) || 1;
    const [w, v] = spieleProSpieler(n, felder, runden);
    const pause = n - felder * 4;
    info.unshift(
      `${n} Spieler auf ${felder} ${felder === 1 ? "Feld" : "Feldern"}.`,
      w === v ? `Jeder spielt ${w} Spiele.` : `Jeder spielt ${w} oder ${v} Spiele.`,
      pause ? `Pro Runde ${pause === 1 ? "pausiert 1" : `pausieren ${pause}`}.` : "Niemand pausiert.",
      runden >= rundenAlle ? "Jeder spielt mindestens einmal mit jedem." : `Für „jeder mit jedem“ braucht es ${rundenAlle} Runden.`,
    );
  } else if (gruppen) {
    const { maxGruppen } = gruppenGrenzen(n, 1);
    auto("gruppen", Math.min(maxGruppen, Math.max(1, Math.round(n / 4))));
    const g = Number($("gruppen").value);
    const { maxWeiter } = gruppenGrenzen(n, g);
    auto("weiter", Math.min(2, maxWeiter));
    const k = Number($("weiter").value);
    if (felderNeu || !$("felder").value) $("felder").value = Math.min(g || 1, Math.floor(n / 2));
    const f = Math.max(1, Math.min(Number($("felder").value) || 1, Math.floor(n / 2)));
    if (!Number.isInteger(g) || g < 1 || g > maxGruppen) info.unshift(`Bei ${n} Teams gehen 1 bis ${maxGruppen} Gruppen.`);
    else if (!Number.isInteger(k) || k < 1 || k > maxWeiter) info.unshift(`Pro Gruppe können 1 bis ${maxWeiter} Teams weiterkommen.`);
    else if (g * k < 2) info.unshift("Es müssen mindestens 2 Teams ins Single Out kommen.");
    else {
      const groessen = gruppenBilden(n, g).map((x) => x.length);
      const gSpiele = groessen.reduce((s, x) => s + (x * (x - 1)) / 2, 0);
      const q = g * k;
      let p = 2;
      while (p < q) p *= 2;
      const frei = p - q;
      const koSpiele = q - 1 + ($("dritter").checked && q >= 4 ? 1 : 0);
      info.unshift(
        `${n} Teams in ${g} ${g === 1 ? "Gruppe" : `Gruppen (${groessen.join(", ")})`}, ${gSpiele} Gruppenspiele auf ${f} ${f === 1 ? "Feld" : "Feldern"}.`,
        `${g === 1 ? `Die besten ${k}` : `Pro Gruppe ${k === 1 ? "kommt 1" : `kommen ${k}`}`} weiter: Single Out mit ${q} Teams, ${koSpiele} ${koSpiele === 1 ? "Spiel" : "Spiele"}${frei ? `, ${frei} ${frei === 1 ? "Freilos" : "Freilose"} für Gruppensieger` : ""}.`,
      );
    }
  } else if (modus === "jeder") {
    const max = Math.floor(n / 2);
    if (felderNeu || !$("felder").value) $("felder").value = Math.min(max, 2);
    const f = Math.min(Number($("felder").value) || 1, max);
    const spiele = (n * (n - 1)) / 2;
    info.unshift(`${n} Teams, ${spiele} Spiele, jedes Team spielt ${n - 1}-mal. Auf ${f} ${f === 1 ? "Feld" : "Feldern"}.`);
  } else {
    let p = 2;
    while (p < n) p *= 2;
    const frei = p - n;
    const spiele = modus === "ko" ? n - 1 + ($("dritter").checked && n >= 4 ? 1 : 0) : `${2 * n - 2} bis ${2 * n - 1}`;
    info.unshift(`${n} Teams, ${spiele} Spiele.`, frei ? `${frei} ${frei === 1 ? "Freilos" : "Freilose"} in Runde 1 für die Bestgesetzten.` : "");
  }
  if (n > m.max) info.unshift(`Höchstens ${m.max} ${m.teams ? "Teams" : "Spieler"}.`);
  $("info").textContent = info.filter(Boolean).join(" ");
}

function startZeigen() {
  document.title = "Beach-Turnier · tzky.dev";
  $("ansicht").hidden = true;
  $("start").hidden = false;
  const liste = meineLesen();
  $("meine").hidden = liste.length === 0;
  $("meine-liste").replaceChildren(
    ...liste.map((t) => {
      // Ganze Zeile ist ein Link; Modus und Datum unterscheiden gleich benannte Turniere
      const datum = t.erstellt ?? t.zuletzt;
      const unter = [MODI[t.modus]?.name, datum ? new Date(datum).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" }) : null].filter(Boolean).join(" · ");
      return el("li", {},
        el("a", { href: `/t/${t.id}${t.schluessel ? `#k=${t.schluessel}` : ""}` },
          el("span", { klasse: "meine-text" },
            el("span", { klasse: "meine-name", text: t.name || "Turnier" }),
            unter ? el("span", { klasse: "meine-unter", text: unter }) : null,
          ),
          el("span", { klasse: "label", text: t.schluessel ? "bearbeiten →" : "ansehen →" }),
        ),
      );
    }),
  );
  formAktualisieren(true);
}

function mischen(liste) {
  const a = [...liste];
  const zahlen = crypto.getRandomValues(new Uint32Array(a.length));
  for (let i = a.length - 1; i > 0; i--) {
    const j = zahlen[i] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function anlegen(e) {
  e.preventDefault();
  const fehler = $("fehler");
  fehler.textContent = "";
  const modus = modusLesen();
  let namen = [...new Map(teilnehmerLesen().map((x) => [x.toLowerCase(), x.slice(0, 40)])).values()];
  if (["ko", "doppelko", "gruppen"].includes(modus) && $("zufall").checked) namen = mischen(namen);
  const saetze = Number($("saetze").value);
  const wertung = {
    saetze,
    punkte: Number($("punkte").value),
    entscheid: saetze === 1 ? Number($("punkte").value) : Number($("entscheid").value),
    vorsprung: $("vorsprung").checked,
  };
  if (![wertung.punkte, wertung.entscheid].every((x) => Number.isInteger(x) && x >= 1 && x <= 99)) {
    fehler.textContent = "Punkte pro Satz: 1 bis 99.";
    return;
  }
  let doc;
  try {
    const teilnehmer = namen.map((name) => ({ name }));
    const startwert = crypto.getRandomValues(new Uint32Array(1))[0];
    const aufbau = erzeugen({
      modus, teilnehmer, felder: Number($("felder").value), runden: Number($("runden").value), dritter: $("dritter").checked, startwert,
      gruppen: Number($("gruppen").value), weiter: Number($("weiter").value),
    });
    doc = { v: 1, name: $("name").value.trim() || "Beach-Turnier", modus, wertung, teilnehmer, ...aufbau };
    if (modus === "ko" || modus === "gruppen") doc.dritter = $("dritter").checked;
  } catch (err) {
    fehler.textContent = err.message;
    return;
  }
  const p = bereinigen(doc);
  if (!p.ok) {
    fehler.textContent = p.fehler;
    return;
  }
  $("anlegen").disabled = true;
  try {
    const r = await api("/api/turniere", { methode: "POST", body: { daten: p.daten } });
    if (r.status !== 201) throw new Error(r.daten?.fehler ?? `Fehler ${r.status}`);
    meineMerken({ id: r.daten.id, name: p.daten.name, modus: p.daten.modus, erstellt: Date.now(), schluessel: r.daten.schluessel });
    history.pushState(null, "", `/t/${r.daten.id}#k=${r.daten.schluessel}`);
    window.scrollTo(0, 0);
    route();
  } catch (err) {
    fehler.textContent = err.message === "Failed to fetch" ? "Keine Verbindung zum Server." : err.message;
  } finally {
    $("anlegen").disabled = false;
  }
}

// ---------- Ansicht eines Turniers ----------

const zustand = { id: null, schluessel: null, doc: null, version: 0, etag: null, reiter: "spiele", offen: null, timer: null };

function schluesselAusLink() {
  const m = location.hash.match(/k=([A-Za-z0-9_-]{20,})/);
  return m ? m[1] : null;
}

async function ansichtLaden(id) {
  $("start").hidden = true;
  $("ansicht").hidden = false;
  const neu = zustand.id !== id;
  Object.assign(zustand, { id, schluessel: schluesselAusLink() ?? meineLesen().find((t) => t.id === id)?.schluessel ?? null });
  if (neu) Object.assign(zustand, { doc: null, version: 0, etag: null, reiter: "spiele", offen: null });
  if (!zustand.doc) $("ansicht").replaceChildren(el("p", { klasse: "info", text: "Lädt …" }));
  await neuLaden();
  clearInterval(zustand.timer);
  zustand.timer = setInterval(() => {
    if (document.visibilityState === "visible" && zustand.offen === null) neuLaden();
  }, 15000);
}

async function neuLaden() {
  try {
    const r = await api(`/api/turniere/${zustand.id}`, { etag: zustand.etag });
    if (r.status === 304) return;
    if (r.status === 404) {
      $("ansicht").replaceChildren(el("h1", { text: "Nicht gefunden" }), el("p", { klasse: "unter", text: "Dieses Turnier gibt es nicht. Ist der Link vollständig?" }), el("a", { href: "/", klasse: "knopf", text: "Zur Startseite" }));
      return;
    }
    if (r.status !== 200) throw new Error(r.daten?.fehler ?? `Fehler ${r.status}`);
    const erstes = !zustand.doc;
    Object.assign(zustand, { doc: r.daten.daten, version: r.daten.version, etag: r.etag });
    // Gruppen fertig gespielt: gleich den K.-o. zeigen
    if (erstes && zustand.doc.modus === "gruppen") {
      const g = [...aufloesen(zustand.doc).values()].filter((e) => e.spiel.bereich === "G");
      if (g.every((e) => e.status === "fertig")) zustand.reiter = "ko";
    }
    meineMerken({ id: zustand.id, name: zustand.doc.name, modus: zustand.doc.modus, ...(zustand.schluessel ? { schluessel: zustand.schluessel } : {}) });
    zeichnen();
  } catch (err) {
    if (!zustand.doc) $("ansicht").replaceChildren(el("p", { klasse: "fehler", text: "Keine Verbindung. Seite neu laden?" }));
  }
}

/** Ändert das Turnier und speichert. Bei einem Konflikt: neuen Stand holen, Änderung erneut anwenden. */
async function aendern(fn) {
  for (let versuch = 0; versuch < 2; versuch++) {
    const doc = structuredClone(zustand.doc);
    const fehler = fn(doc);
    if (fehler) return melden(fehler, "fehler");
    const r = await api(`/api/turniere/${zustand.id}`, { methode: "PUT", body: { daten: doc, version: zustand.version }, schluessel: zustand.schluessel }).catch(() => ({ status: 0 }));
    if (r.status === 200) {
      Object.assign(zustand, { doc, version: r.daten.version, etag: `"v${r.daten.version}"` });
      meineMerken({ id: zustand.id, name: doc.name, modus: doc.modus });
      zeichnen();
      return melden("Gespeichert");
    }
    if (r.status === 409) {
      Object.assign(zustand, { doc: r.daten.daten, version: r.daten.version, etag: `"v${r.daten.version}"` });
      continue;
    }
    if (r.status === 403) zustand.schluessel = null;
    zeichnen();
    return melden(r.daten?.fehler ?? "Speichern ging nicht. Verbindung prüfen.", "fehler");
  }
  zeichnen();
  melden("Jemand hat gleichzeitig eingetragen. Bitte nochmal prüfen.", "fehler");
}

function linkKopieren(text, was) {
  const url = text;
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url).then(() => melden(`${was} kopiert`), () => prompt("Link kopieren:", url));
  } else prompt("Link kopieren:", url);
}

function teilen() {
  const ansehen = `${location.origin}/t/${zustand.id}`;
  const box = el("section", { klasse: "teilen", "aria-label": "Teilen" },
    el("div", { klasse: "teilen-zeile" },
      el("span", { klasse: "label", text: "Zum Ansehen" }),
      el("button", { type: "button", klasse: "knopf klein-knopf", text: "Link kopieren", onclick: () => linkKopieren(ansehen, "Link zum Ansehen") }),
      navigator.share ? el("button", { type: "button", klasse: "knopf klein-knopf leise", text: "Teilen …", onclick: () => navigator.share({ title: zustand.doc.name, url: ansehen }).catch(() => {}) }) : null,
    ),
  );
  if (zustand.schluessel) {
    box.append(
      el("div", { klasse: "teilen-zeile" },
        el("span", { klasse: "label", text: "Zum Bearbeiten" }),
        el("button", { type: "button", klasse: "knopf klein-knopf leise", text: "Link kopieren", onclick: () => linkKopieren(`${ansehen}#k=${zustand.schluessel}`, "Link zum Bearbeiten") }),
      ),
      el("p", { klasse: "hinweis", text: "Wer den Bearbeiten-Link hat, kann Ergebnisse eintragen. Nur an Mitorganisatoren geben." }),
    );
  }
  return box;
}

// Titel; mit Bearbeiten-Link lässt sich der Name ändern. zustand.offen = "name" pausiert das Neuladen.
function titel(doc) {
  if (zustand.offen !== "name") {
    return el("div", { klasse: "titel-zeile" },
      el("h1", { klasse: "titel", text: doc.name }),
      zustand.schluessel ? el("button", { type: "button", klasse: "text-knopf label", text: "Name ändern", onclick: () => { zustand.offen = "name"; zeichnen(); } }) : null,
    );
  }
  const eingabe = el("input", { type: "text", id: "neuer-name", maxlength: "80", autocomplete: "off", value: doc.name, "aria-label": "Name des Turniers" });
  const fehler = el("p", { klasse: "fehler", role: "alert" });
  const form = el("form", { klasse: "name-form", novalidate: true },
    eingabe,
    fehler,
    el("div", { klasse: "knoepfe" },
      el("button", { type: "submit", klasse: "knopf klein-knopf", text: "Speichern" }),
      el("button", { type: "button", klasse: "knopf klein-knopf leise", text: "Abbrechen", onclick: () => { zustand.offen = null; zeichnen(); } }),
    ),
  );
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const name = eingabe.value.trim();
    if (!name) return (fehler.textContent = "Der Name darf nicht leer sein.");
    zustand.offen = null;
    if (name === doc.name) return zeichnen();
    aendern((d) => {
      d.name = name;
    });
  });
  eingabe.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      zustand.offen = null;
      zeichnen();
    }
  });
  setTimeout(() => eingabe.select(), 0);
  return form;
}

function seiteText(doc, stand, e, seite) {
  const wert = e[seite];
  if (wert !== null && wert !== undefined) return { text: seitenName(doc, wert), offen: false };
  return { text: platzhalter(e.spiel[seite], stand), offen: true };
}

function spielKarte(doc, stand, e) {
  const s = e.spiel;
  const editor = Boolean(zustand.schluessel);
  const kopf = [];
  if (e.nr) kopf.push(`Spiel ${e.nr}`);
  if (s.gruppe !== undefined) kopf.push(`Gruppe ${String.fromCharCode(65 + s.gruppe)}`);
  if (s.feld) kopf.push(`Feld ${s.feld}`);
  const statusText = { wartet: "wartet", offen: s.saetze.length ? "läuft" : "offen", fertig: "", entfaellt: "entfällt", freilos: "Freilos" }[e.status] ?? "";

  const karte = el("article", { klasse: `spiel ${e.status}` },
    el("div", { klasse: "spiel-kopf label" }, el("span", { text: kopf.join(" · ") }), el("span", { text: statusText })),
  );
  const saetzeA = s.saetze.map((x) => x[0]);
  const saetzeB = s.saetze.map((x) => x[1]);
  for (const [seite, saetze] of [["a", saetzeA], ["b", saetzeB]]) {
    const t = seiteText(doc, stand, e, seite);
    const sieg = e.status === "fertig" && e.seite === seite;
    karte.append(
      el("div", { klasse: `team-zeile${sieg ? " sieg" : ""}${t.offen ? " platzhalter" : ""}` },
        el("span", { klasse: "team-name", text: t.text }),
        el("span", { klasse: "saetze" }, ...saetze.map((p, i) => el("span", { klasse: (seite === "a" ? p > saetzeB[i] : p > saetzeA[i]) ? "satz gewonnen" : "satz", text: String(p) }))),
      ),
    );
  }

  if (editor && (e.status === "offen" || e.status === "fertig")) {
    if (zustand.offen === s.id) karte.append(ergebnisForm(doc, e));
    else if (e.aenderbar) {
      karte.append(el("button", { type: "button", klasse: "eintragen", text: e.status === "fertig" ? "Ergebnis ändern" : "Ergebnis eintragen", onclick: () => { zustand.offen = s.id; zeichnen(); } }));
    } else {
      karte.append(el("p", { klasse: "hinweis", text: "Folgespiel hat schon Ergebnisse, daher gesperrt." }));
    }
  }
  return karte;
}

function ergebnisForm(doc, e) {
  const s = e.spiel;
  const w = doc.wertung;
  const max = 2 * w.saetze - 1;
  const form = el("form", { klasse: "ergebnis", novalidate: true });
  const zeilen = [];
  for (let i = 0; i < max; i++) {
    const [a, b] = s.saetze[i] ?? ["", ""];
    const ia = el("input", { type: "number", inputmode: "numeric", min: "0", max: "99", value: String(a), "aria-label": `Satz ${i + 1}, ${seitenName(doc, e.a)}` });
    const ib = el("input", { type: "number", inputmode: "numeric", min: "0", max: "99", value: String(b), "aria-label": `Satz ${i + 1}, ${seitenName(doc, e.b)}` });
    zeilen.push([ia, ib]);
    form.append(el("div", { klasse: "satz-zeile" }, el("span", { klasse: "label", text: `Satz ${i + 1} · bis ${satzZiel(w, i)}` }), ia, el("span", { klasse: "trenner", text: ":" }), ib));
  }
  const fehler = el("p", { klasse: "fehler", role: "alert" });
  const lesen = () => {
    const saetze = [];
    for (const [ia, ib] of zeilen) {
      if (ia.value === "" && ib.value === "") continue;
      saetze.push([Number(ia.value), Number(ib.value)]);
    }
    return saetze;
  };
  const pruefen = () => {
    const saetze = lesen();
    const r = spielAuswerten(saetze, w);
    fehler.textContent = r.fehler ?? (saetze.length && !r.fertig ? "Noch nicht entschieden: wird als laufendes Spiel gespeichert." : "");
    fehler.className = r.fehler ? "fehler" : "hinweis";
    return r.fehler ? null : saetze;
  };
  form.addEventListener("input", pruefen);
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const saetze = pruefen();
    if (!saetze) return;
    zustand.offen = null;
    aendern((d) => {
      const ziel = d.spiele.find((x) => x.id === s.id);
      ziel.saetze = saetze;
      const stand = aufloesen(d);
      const neu = stand.get(s.id);
      if (!["offen", "fertig"].includes(neu.status)) return "Dieses Spiel kann gerade nicht eingetragen werden.";
    });
  });
  form.append(
    fehler,
    el("div", { klasse: "knoepfe" },
      el("button", { type: "submit", klasse: "knopf klein-knopf", text: "Speichern" }),
      el("button", { type: "button", klasse: "knopf klein-knopf leise", text: "Abbrechen", onclick: () => { zustand.offen = null; zeichnen(); } }),
      s.saetze.length ? el("button", { type: "button", klasse: "knopf klein-knopf leise", text: "Ergebnis löschen", onclick: () => { zustand.offen = null; aendern((d) => { d.spiele.find((x) => x.id === s.id).saetze = []; }); } }) : null,
    ),
  );
  setTimeout(() => zeilen[0]?.[0].focus(), 0);
  return form;
}

function rundenListe(doc, stand, nur = () => true) {
  const runden = new Map();
  for (const e of [...stand.values()].filter(nur)) {
    const r = e.spiel.runde;
    runden.set(r, [...(runden.get(r) ?? []), e]);
  }
  const jetzt = [...runden.entries()].find(([, liste]) => liste.some((e) => e.status === "offen"))?.[0];
  return el("div", { klasse: "runden" },
    ...[...runden.entries()].map(([r, liste]) => {
      const pause = doc.pausen?.[r - 1] ?? [];
      return el("section", { klasse: `runde${r === jetzt ? " jetzt" : ""}` },
        el("div", { klasse: "runde-kopf" },
          el("h3", { text: `Runde ${r}` }),
          pause.length ? el("p", { klasse: "label", text: `Pause: ${pause.map((i) => doc.teilnehmer[i].name).join(", ")}` }) : null,
        ),
        ...liste.map((e) => spielKarte(doc, stand, e)),
      );
    }),
  );
}

function rundenName(bereich, r, anzahl, doppel) {
  if (bereich === "W") {
    const vomEnde = anzahl - r;
    const namen = ["Finale", "Halbfinale", "Viertelfinale", "Achtelfinale"];
    const n = namen[vomEnde] ?? `Runde ${r}`;
    return doppel && vomEnde === 0 ? "Finale Gewinnerrunde" : n;
  }
  if (bereich === "L") return r === anzahl ? "Finale Verliererrunde" : `Runde ${r}`;
  if (bereich === "F") return r === 1 ? "Finale" : "Finale 2 (nur wenn nötig)";
  return "";
}

function baum(doc, stand) {
  const doppel = doc.modus === "doppelko";
  const bereiche = doppel
    ? [["W", "Gewinnerrunde"], ["L", "Verliererrunde"], ["F", "Finale"]]
    : [["W", null], ["P3", "Spiel um Platz 3"]];
  const teile = [];
  for (const [b, titel] of bereiche) {
    const liste = [...stand.values()].filter((e) => e.spiel.bereich === b && e.status !== "leer");
    if (!liste.length) continue;
    const runden = new Map();
    for (const e of liste) runden.set(e.spiel.runde, [...(runden.get(e.spiel.runde) ?? []), e]);
    const nummern = [...runden.keys()].sort((x, y) => x - y);
    const anzahl = Math.max(...nummern);
    const spalten = nummern.map((r) => {
      const sichtbar = runden.get(r).filter((e) => !e.nieGespielt && e.status !== "freilos" && !(b === "F" && r === 2 && e.status === "entfaellt"));
      if (!sichtbar.length) return null;
      return el("div", { klasse: "spalte" },
        el("h3", { klasse: "label", text: b === "P3" ? "" : rundenName(b, r, anzahl, doppel) }),
        el("div", { klasse: "spalte-spiele" }, ...sichtbar.map((e) => spielKarte(doc, stand, e))),
      );
    }).filter(Boolean);
    if (!spalten.length) continue;
    teile.push(el("section", { klasse: "bereich" }, titel ? el("h2", { klasse: "bereich-titel", text: titel }) : null, el("div", { klasse: "baum" }, ...spalten)));
  }
  return el("div", {}, ...teile);
}

function tabelleZeichnen(doc, stand) {
  const zeilen = tabelle(doc, stand);
  const quote = doc.modus === "partner";
  return el("section", { klasse: "tabelle" },
    el("p", { klasse: "hinweis", text: `Sortiert nach ${quote ? "Siegquote" : "Siegen"}, dann Satzdifferenz, dann Punktdifferenz.` }),
    el("div", { klasse: "tabelle-rahmen" },
      el("table", {},
        el("thead", {}, el("tr", {}, ...["#", doc.modus === "partner" ? "Spieler" : "Team", "Sp.", "S", "Sätze", "Punkte"].map((t) => el("th", { scope: "col", text: t })))),
        el("tbody", {},
          ...zeilen.map((z) => {
            const pd = z.punktePlus - z.punkteMinus;
            return el("tr", {},
              el("td", { klasse: "zahl", text: String(z.platz) }),
              el("th", { scope: "row", text: z.name }),
              el("td", { klasse: "zahl", text: String(z.spiele) }),
              el("td", { klasse: "zahl", text: String(z.siege) }),
              el("td", { klasse: "zahl", text: `${z.saetzePlus}:${z.saetzeMinus}` }),
              el("td", { klasse: "zahl", text: pd > 0 ? `+${pd}` : String(pd) }),
            );
          }),
        ),
      ),
    ),
  );
}

function gruppenZeichnen(doc, stand) {
  const tabellen = gruppenTabellen(doc, stand);
  return el("section", { klasse: "tabelle" },
    el("p", { klasse: "hinweis", text: `Die besten ${doc.weiter} jeder Gruppe kommen weiter (markiert). Sortiert nach Siegen, Satzdifferenz, Punktdifferenz; bei zwei Gleichen zählt der direkte Vergleich, sonst die Setzliste.` }),
    ...tabellen.map((t) =>
      el("div", { klasse: "gruppe" },
        el("h3", { text: t.name, klasse: "gruppe-titel" }, t.fertig ? el("span", { klasse: "label", text: " · fertig" }) : null),
        el("div", { klasse: "tabelle-rahmen" },
          el("table", {},
            el("thead", {}, el("tr", {}, ...["#", "Team", "Sp.", "S", "Sätze", "Punkte"].map((x) => el("th", { scope: "col", text: x })))),
            el("tbody", {},
              ...t.zeilen.map((z) => {
                const pd = z.punktePlus - z.punkteMinus;
                return el("tr", { klasse: z.weiter ? "weiter" : "" },
                  el("td", { klasse: "zahl", text: String(z.platz) }),
                  el("th", { scope: "row", text: z.name }),
                  el("td", { klasse: "zahl", text: String(z.spiele) }),
                  el("td", { klasse: "zahl", text: String(z.siege) }),
                  el("td", { klasse: "zahl", text: `${z.saetzePlus}:${z.saetzeMinus}` }),
                  el("td", { klasse: "zahl", text: pd > 0 ? `+${pd}` : String(pd) }),
                );
              }),
            ),
          ),
        ),
      ),
    ),
  );
}

function platzierungZeichnen(doc, stand) {
  const p = platzierung(doc, stand);
  return el("section", { klasse: "tabelle" },
    el("p", { klasse: "hinweis", text: p.fertig ? "Turnier beendet." : "Läuft noch. Wer zusammen ausscheidet, teilt sich den Platz." }),
    el("div", { klasse: "tabelle-rahmen" },
      el("table", {},
        el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Platz" }), el("th", { scope: "col", text: "Team" }))),
        el("tbody", {},
          ...p.zeilen.map((z) => el("tr", { klasse: z.platz === 1 && p.fertig ? "erster" : "" },
            el("td", { klasse: "zahl", text: z.stufe === null ? "–" : String(z.platz) }),
            el("th", { scope: "row", text: z.stufe === null ? `${z.name} (noch im Turnier)` : z.name }),
          )),
        ),
      ),
    ),
  );
}

function zeichnen() {
  const doc = zustand.doc;
  if (!doc) return;
  document.title = `${doc.name} · Beach-Turnier`;
  const stand = aufloesen(doc);
  const ko = doc.modus === "ko" || doc.modus === "doppelko";
  const gruppen = doc.modus === "gruppen";
  const scrollY = window.scrollY;

  const reiterListe = gruppen
    ? [["spiele", "Spiele"], ["gruppen", "Gruppen"], ["ko", "Single Out"], ["stand", "Platzierung"]]
    : [["spiele", "Spiele"], ["stand", ko ? "Platzierung" : "Tabelle"]];
  if (!reiterListe.some(([k]) => k === zustand.reiter)) zustand.reiter = "spiele";
  const reiter = el("nav", { klasse: "reiter", "aria-label": "Ansicht" },
    ...reiterListe.map(([k, t]) =>
      el("button", { type: "button", klasse: zustand.reiter === k ? "aktiv" : "", "aria-pressed": String(zustand.reiter === k), text: t, onclick: () => { zustand.reiter = k; zeichnen(); } }),
    ),
  );

  let inhalt;
  if (gruppen) {
    inhalt = {
      spiele: () => rundenListe(doc, stand, (e) => e.spiel.bereich === "G"),
      gruppen: () => gruppenZeichnen(doc, stand),
      ko: () => baum(doc, stand),
      stand: () => platzierungZeichnen(doc, stand),
    }[zustand.reiter]();
  } else if (zustand.reiter === "stand") inhalt = ko ? platzierungZeichnen(doc, stand) : tabelleZeichnen(doc, stand);
  else inhalt = ko ? baum(doc, stand) : rundenListe(doc, stand);

  const anzahl = `${doc.teilnehmer.length} ${MODI[doc.modus].teams ? "Teams" : "Spieler"}`;
  $("ansicht").replaceChildren(
    titel(doc),
    el("p", { klasse: "unter", text: `${MODI[doc.modus].name} · ${anzahl} · ${wertungText(doc.wertung)}` }),
    el("p", { klasse: `rolle label${zustand.schluessel ? " darf" : ""}`, text: zustand.schluessel ? "Du kannst Ergebnisse eintragen" : "Nur ansehen · aktualisiert sich von selbst" }),
    teilen(),
    reiter,
    inhalt,
  );
  window.scrollTo(0, scrollY);
}

// ---------- Start und Navigation ----------

function route() {
  const m = location.pathname.match(/^\/t\/([a-z0-9]{10})\/?$/);
  if (m) ansichtLaden(m[1]);
  else {
    clearInterval(zustand.timer);
    zustand.id = null;
    startZeigen();
  }
}

$("form").addEventListener("submit", anlegen);
$("form").addEventListener("change", (e) => formAktualisieren(e.target.name === "modus"));
$("teilnehmer").addEventListener("input", () => formAktualisieren(true));
$("felder").addEventListener("input", () => {
  $("runden").value = "";
  formAktualisieren(false);
});
$("runden").addEventListener("input", () => formAktualisieren(false));
for (const id of ["gruppen", "weiter"]) {
  $(id).addEventListener("input", () => {
    $(id).dataset.hand = $(id).value === "" ? "" : "1";
    if (id === "gruppen") $("weiter").dataset.hand = "";
    formAktualisieren(id === "gruppen");
  });
}
$("saetze").addEventListener("change", () => formAktualisieren(false));
window.addEventListener("popstate", route);
document.addEventListener("click", (e) => {
  const a = e.target.closest("a.heim");
  if (a && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    history.pushState(null, "", "/");
    route();
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && zustand.id && zustand.offen === null) neuLaden();
});

route();
