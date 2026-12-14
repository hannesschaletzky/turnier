// Missbrauchsbremse: wie oft eine Adresse in einem Zeitfenster etwas darf (im Speicher, wie bei focus).
// Nach einem Neustart beginnt die Zählung von vorn; die Zählung wird nirgends gespeichert.

// Caddy hängt die echte Adresse an X-Forwarded-For an; der letzte Eintrag kommt von Caddy und ist nicht fälschbar.
export function adresse(req) {
  const f = req.headers["x-forwarded-for"];
  const liste = (Array.isArray(f) ? f.join(",") : f ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return liste.at(-1) ?? req.socket?.remoteAddress ?? "unbekannt";
}

// IPv4 einzeln, IPv6 als /64-Block (so viel bekommt ein Anschluss)
export function adressSchluessel(a) {
  const v4 = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4) return v4[1];
  if (!a.includes(":")) return a;
  const [kopf, rest = ""] = a.toLowerCase().split("::");
  const links = kopf ? kopf.split(":") : [];
  const rechts = a.includes("::") && rest ? rest.split(":") : [];
  const gruppen = a.includes("::") ? [...links, ...Array(8 - links.length - rechts.length).fill("0"), ...rechts] : links;
  return `${gruppen.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

export function begrenzer({ limit, fenster }) {
  const treffer = new Map();
  let aufgeraeumt = Date.now();
  return (schluessel) => {
    const jetzt = Date.now();
    if (jetzt - aufgeraeumt > fenster) {
      for (const [k, liste] of treffer) if (liste.at(-1) <= jetzt - fenster) treffer.delete(k);
      aufgeraeumt = jetzt;
    }
    const liste = (treffer.get(schluessel) ?? []).filter((t) => t > jetzt - fenster);
    if (liste.length >= limit) {
      treffer.set(schluessel, liste);
      return false;
    }
    liste.push(jetzt);
    treffer.set(schluessel, liste);
    return true;
  };
}
