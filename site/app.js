// Oberfläche: Spieler eintragen, Plan erzeugen, Ergebnisse eintragen, Tabelle zeigen.
// Der Stand liegt nur im localStorage dieses Browsers, nichts geht an einen Server.
import { spielplan, vorschlag, spieleProSpieler, tabelle } from "./plan.js";

const SCHLUESSEL = "turnier-v1";
const MAX_SPIELER = 60;
const $ = (id) => document.getElementById(id);

let stand = laden();

function laden() {
  try {
    return JSON.parse(localStorage.getItem(SCHLUESSEL)) || null;
  } catch {
    return null;
  }
}

function speichern() {
  try {
    localStorage.setItem(SCHLUESSEL, JSON.stringify(stand));
  } catch {
    // Speicher voll oder gesperrt (privater Modus): der Plan läuft trotzdem, nur ohne Neuladen
  }
}

function namenLesen() {
  const roh = $("namen").value.split("\n").map((s) => s.trim().slice(0, 30)).filter(Boolean);
  return [...new Set(roh)];
}

function el(tag, klasse, text) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---------- Schritt 1 ----------

function infoAktualisieren(feldAuto) {
  const namen = namenLesen();
  const n = namen.length;
  const info = $("info");
  $("fehler").textContent = "";
  if (n < 4) {
    info.textContent = n === 0 ? "Mindestens 4 Spieler." : `${n} Spieler, es braucht mindestens 4.`;
    return;
  }
  const max = Math.floor(n / 4);
  if (feldAuto || !$("felder").value) $("felder").value = max;
  const { felder, rundenAlle } = vorschlag(n, Number($("felder").value) || max);
  if (feldAuto || !$("runden").value) $("runden").value = Math.min(rundenAlle, 12);
  const runden = Number($("runden").value) || 1;
  const [wenig, viel] = spieleProSpieler(n, felder, runden);
  const pause = n - felder * 4;

  const teile = [`${n} Spieler auf ${felder} ${felder === 1 ? "Feld" : "Feldern"}.`];
  teile.push(wenig === viel ? `Jeder spielt ${wenig} Spiele.` : `Jeder spielt ${wenig} oder ${viel} Spiele.`);
  teile.push(pause ? `Pro Runde ${pause === 1 ? "pausiert 1" : `pausieren ${pause}`}.` : "Niemand pausiert.");
  teile.push(
    runden >= rundenAlle
      ? "Jeder spielt mindestens einmal mit jedem."
      : `Für „jeder mit jedem“ braucht es ${rundenAlle} Runden.`,
  );
  if (Number($("felder").value) > max) teile.push(`Mehr als ${max} ${max === 1 ? "Feld" : "Felder"} gehen bei ${n} Spielern nicht.`);
  info.textContent = teile.join(" ");
}

function aufbauZeigen(namen = []) {
  $("turnier").hidden = true;
  $("aufbau").hidden = false;
  $("namen").value = namen.join("\n");
  $("felder").value = "";
  $("runden").value = "";
  infoAktualisieren(true);
}

$("namen").addEventListener("input", () => infoAktualisieren(true));
$("felder").addEventListener("input", () => {
  $("runden").value = "";
  infoAktualisieren(false);
});
$("runden").addEventListener("input", () => infoAktualisieren(false));

$("form").addEventListener("submit", (e) => {
  e.preventDefault();
  const namen = namenLesen();
  const felder = Number($("felder").value);
  const runden = Number($("runden").value);
  const fehler = $("fehler");
  if (namen.length < 4) return void (fehler.textContent = "Es braucht mindestens 4 Spieler.");
  if (namen.length > MAX_SPIELER) return void (fehler.textContent = `Höchstens ${MAX_SPIELER} Spieler.`);
  if (!Number.isInteger(felder) || felder < 1) return void (fehler.textContent = "Bitte mindestens 1 Feld angeben.");
  if (!Number.isInteger(runden) || runden < 1 || runden > 100) return void (fehler.textContent = "Bitte 1 bis 100 Runden angeben.");

  // Zufälliger Startwert: jedes Turnier bekommt einen anderen Plan
  const startwert = (Date.now() ^ (Math.random() * 2 ** 32)) >>> 0;
  const plan = spielplan(namen.length, felder, runden, startwert);
  stand = {
    namen,
    felder: plan.felder,
    runden: plan.runden.map((r) => ({
      pause: r.pause,
      spiele: r.spiele.map((s) => ({ a: s.a, b: s.b, pa: null, pb: null })),
    })),
  };
  speichern();
  turnierZeigen();
  window.scrollTo(0, 0);
});

// ---------- Schritt 2 ----------

function teamText(team) {
  return team.map((i) => stand.namen[i]).join(" & ");
}

function punkt(wert) {
  if (wert === "") return null;
  const n = Number(wert);
  return Number.isInteger(n) && n >= 0 && n <= 99 ? n : null;
}

function spielMarkieren(zeile, s) {
  const fertig = Number.isInteger(s.pa) && Number.isInteger(s.pb) && s.pa !== s.pb;
  zeile.classList.toggle("fertig", fertig);
  zeile.querySelector(".team-a").classList.toggle("sieg", fertig && s.pa > s.pb);
  zeile.querySelector(".team-b").classList.toggle("sieg", fertig && s.pb > s.pa);
}

function rundeMarkieren() {
  // Die erste Runde mit offenen Spielen ist "jetzt"
  const jetzt = stand.runden.findIndex((r) =>
    r.spiele.some((s) => !(Number.isInteger(s.pa) && Number.isInteger(s.pb) && s.pa !== s.pb)),
  );
  document.querySelectorAll(".runde").forEach((e, i) => e.classList.toggle("jetzt", i === jetzt));
}

function rundenZeichnen() {
  const ziel = $("rundenliste");
  ziel.replaceChildren();
  stand.runden.forEach((runde, r) => {
    const box = el("article", "runde");
    const kopf = el("div", "runde-kopf");
    kopf.append(el("h2", "", `Runde ${r + 1}`));
    if (runde.pause.length) kopf.append(el("p", "label pause", `Pause: ${runde.pause.map((i) => stand.namen[i]).join(", ")}`));
    box.append(kopf);

    runde.spiele.forEach((s, f) => {
      const zeile = el("div", "spiel");
      zeile.append(el("span", "label feldnr", `Feld ${f + 1}`));
      const a = el("span", "team team-a", teamText(s.a));
      const b = el("span", "team team-b", teamText(s.b));
      const eingabe = (seite, wert, wer) => {
        const i = el("input", "punkte");
        i.type = "number";
        i.inputMode = "numeric";
        i.min = "0";
        i.max = "99";
        i.value = wert ?? "";
        i.setAttribute("aria-label", `Punkte ${wer}, Runde ${r + 1}, Feld ${f + 1}`);
        i.addEventListener("input", () => {
          s[seite] = punkt(i.value);
          speichern();
          spielMarkieren(zeile, s);
          rundeMarkieren();
          tabelleZeichnen();
        });
        return i;
      };
      const stand_ = el("span", "stand");
      stand_.append(eingabe("pa", s.pa, teamText(s.a)), el("span", "trenner", ":"), eingabe("pb", s.pb, teamText(s.b)));
      zeile.append(a, stand_, b);
      spielMarkieren(zeile, s);
      box.append(zeile);
    });
    ziel.append(box);
  });
  rundeMarkieren();
}

function tabelleZeichnen() {
  const tbody = $("tabelle-zeilen");
  tbody.replaceChildren();
  tabelle(stand.namen, stand.runden).forEach((z, platz) => {
    const tr = el("tr");
    const diff = z.plus - z.minus;
    tr.append(
      el("td", "zahl", String(platz + 1)),
      el("th", "", z.name),
      el("td", "zahl", String(z.spiele)),
      el("td", "zahl", String(z.siege)),
      el("td", "zahl", diff > 0 ? `+${diff}` : String(diff)),
    );
    tr.firstChild.nextSibling.setAttribute("scope", "row");
    tbody.append(tr);
  });
}

function turnierZeigen() {
  $("aufbau").hidden = true;
  $("turnier").hidden = false;
  rundenZeichnen();
  tabelleZeichnen();
}

$("neu").addEventListener("click", () => {
  if (!confirm("Neues Turnier anfangen? Plan und Ergebnisse werden gelöscht, die Namen bleiben.")) return;
  const namen = stand.namen;
  stand = null;
  try {
    localStorage.removeItem(SCHLUESSEL);
  } catch {}
  aufbauZeigen(namen);
  window.scrollTo(0, 0);
});

// ---------- Start ----------

if (stand && Array.isArray(stand.namen) && Array.isArray(stand.runden)) turnierZeigen();
else aufbauZeigen();
