// Bastion : affiche le dernier rapport « top », le suivi des zones critiques et les positions.
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pct = x => x == null ? "n/d" : (x > 0 ? "+" : "") + x.toFixed(1) + " %";
const num = x => x == null ? "n/d" : (x >= 1000 ? x.toFixed(0) : x.toFixed(2));
let D = {top: null, suivi: null, hist: []}, vue = localStorage.vue || "rapport";

function md(src) {
  // Markdown minimal et sûr : tout est échappé avant mise en forme.
  const inline = t => esc(t)
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|\W)\*([^*\n]+)\*/g, "$1<i>$2</i>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
  const out = []; let list = null, table = null;
  const flush = () => { if (list) { out.push(`<${list.t}>${list.items.join("")}</${list.t}>`); list = null; }
                        if (table) { out.push("<table>" + table.join("") + "</table>"); table = null; } };
  for (const raw of src.split("\n")) {
    const l = raw.trimEnd(); let m;
    if (/^\s*\|/.test(l)) { if (/^\s*\|[\s:|-]+\|\s*$/.test(l)) continue; if (list) flush();
      table = table || []; table.push("<tr>" + l.trim().replace(/^\||\|$/g, "").split("|").map(c => `<td>${inline(c.trim())}</td>`).join("") + "</tr>"); continue; }
    if (table) flush();
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { flush(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); }
    else if ((m = l.match(/^\s*[-*•]\s+(.*)/))) { if (!list || list.t !== "ul") { flush(); list = {t: "ul", items: []}; } list.items.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (!list || list.t !== "ol") { flush(); list = {t: "ol", items: []}; } list.items.push(`<li>${inline(m[1])}</li>`); }
    else if (/^-{3,}$/.test(l)) { flush(); out.push("<hr>"); }
    else if (!l.trim()) flush();
    else { flush(); out.push(`<p>${inline(l)}</p>`); }
  }
  flush(); return out.join("\n");
}

function zoneTxt(z) {
  if (!z) return "aucune zone valable sous le cours";
  return `${num(z.bas)}–${num(z.haut)} · ${z.touches} touches${z.touches_hebdo ? ` (${z.touches_hebdo} hebdo)` : ""} · ${esc(z.role)}${z.mm200 ? " · MM200" : ""}`;
}

function carteTitre(t, d) {
  if (!d) return `<div class="card"><div class="big">${esc(t.nom || t.ticker)}</div><div class="mut">${esc(t.erreur || "pas de données")}</div></div>`;
  const s = d.signal || {}, dist = d.distance_zone_sous_cours_pct;
  const prox = dist == null ? 0 : Math.max(0, Math.min(100, 100 - dist * 10));
  const tags = [
    s.stabilise_dans_zone ? '<span class="tag ok">stabilisé en zone</span>' : "",
    s.creux_plus_haut ? '<span class="tag ok">creux plus haut</span>' : "",
    s.cassure_resistance_locale ? '<span class="tag ok">cassure résistance</span>' : "",
  ].join(" ");
  return `<div class="card">
    <div class="row"><div class="big">${esc(t.nom || d.ticker)}</div><span class="tag ${t.liste === "passe" ? "ok" : "w"}">${t.liste === "passe" ? "passe" : t.liste === "tres_proche" ? "très proche" : esc(t.liste || "")}</span></div>
    <div class="row mut"><span>${esc(d.ticker)} · ${num(d.cours)} ${esc(d.devise || "")}</span><span>${esc(d.date_cours)}</span></div>
    <div class="row mut"><span>Baisse au creux ${pct(d.baisse_au_creux_pct)}</span><span>S&P ${pct(d.sp500_meme_periode_pct)} · secteur ${pct(d.secteur_meme_periode_pct)}</span></div>
    <div style="margin-top:8px">Zone sous le cours : <b>${zoneTxt(d.zone_sous_cours)}</b></div>
    <div class="mut">Distance : ${dist == null ? "n/d" : dist.toFixed(1) + " %"}${t.prochains_resultats ? ` · résultats ${esc(t.prochains_resultats)}` : ""}</div>
    <div class="bar"><i style="width:${prox}%"></i></div>
    <div style="margin-top:8px">${tags || '<span class="mut">pas de signal de rebond</span>'}</div>
    ${(t.alertes || []).map(a => `<div class="alert">${esc(a)}</div>`).join("")}
    <details style="margin-top:8px"><summary class="mut">Toutes les zones (${d.nb_zones})</summary>
      ${(d.zones_critiques || []).map(z => `<div class="zone">${zoneTxt(z)} · ${esc(z.position)}${z.cassee ? ' · <span style="color:var(--bad)">cassée</span>' : ""}<br><span class="mut">${z.dates.join(", ")}</span></div>`).join("")}
    </details>
  </div>`;
}

function vRapport() {
  const t = D.top;
  if (!t) return '<div class="empty">Pas encore de rapport. Lance « top » depuis GitHub : Actions → Bastion → Run workflow.</div>';
  const opts = D.hist.slice().reverse().map(h => `<option ${h.date === t.date ? "selected" : ""}>${h.date}</option>`).join("");
  return `<div class="row mut"><span>Rapport du ${esc(t.date)} · ${t.nb_candidats}/${t.nb_univers} titres en baisse examinés</span>
    ${D.hist.length > 1 ? `<select id="hist">${opts}</select>` : ""}</div>
    <div class="md card">${md(t.rapport || "")}</div>
    <p class="mut">Recherche uniquement. Bastion n'achète rien. Ce n'est pas un conseil financier.</p>`;
}

function vSuivi() {
  const s = D.suivi;
  if (!s || !s.titres.length) return '<div class="empty">Aucun titre suivi pour l\'instant. La liste se remplit après le premier rapport « top ».</div>';
  const al = s.titres.filter(t => (t.alertes || []).length);
  return `<div class="mut">Contrôle du ${esc(s.date)} · ${al.length} titre(s) avec alerte</div>` +
    s.titres.slice().sort((a, b) => (a.dossier?.distance_zone_sous_cours_pct ?? 99) - (b.dossier?.distance_zone_sous_cours_pct ?? 99))
      .map(t => carteTitre(t, t.dossier)).join("");
}

function vPositions() {
  const p = D.suivi?.positions || [];
  if (!p.length) return `<div class="empty">Aucune position. Pour en ajouter une, édite <b>data/positions.json</b> dans GitHub
    (ticker, date_entree, prix_entree, zone_entree [bas, haut], investi_chf). Bastion surveillera alors la sortie (3 clôtures hebdo sous la zone),
    les renforcements possibles et le retour vers le plus haut.</div>`;
  const total = p.reduce((a, x) => a + (x.investi_chf || 0), 0);
  return `<div class="mut">Total investi : ${total} CHF · plafond 2000 CHF par ligne et 15 % du portefeuille</div>` + p.map(x => {
    const d = x.dossier, q = d?.position || {};
    const perf = d && x.prix_entree ? (d.cours / x.prix_entree - 1) * 100 : null;
    return `<div class="card"><div class="row"><div class="big">${esc(x.ticker)}</div><span class="tag ${perf >= 0 ? "ok" : "b"}">${pct(perf)}</span></div>
      <div class="mut">Entrée ${esc(x.date_entree || "")} à ${num(x.prix_entree)} · ${x.investi_chf || 0} CHF${x.investi_chf >= 2000 ? " (plafond atteint)" : ""}</div>
      ${d ? `<div class="mut">Cours ${num(d.cours)} · zone d'entrée ${x.zone_entree ? num(x.zone_entree[0]) + "–" + num(x.zone_entree[1]) : "n/d"} · ${q.semaines_sous_zone_entree || 0}/3 semaines sous la zone</div>
      <div class="mut">Plus haut d'avant baisse ${num(d.plus_haut_52s)} (${pct(d.distance_plus_haut_avant_baisse_pct)})</div>` : `<div class="mut">${esc(x.erreur || "")}</div>`}
      ${(x.alertes || []).map(a => `<div class="alert">${esc(a)}</div>`).join("")}</div>`;
  }).join("");
}

function render() {
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("on", b.dataset.v === vue));
  $("#app").innerHTML = {rapport: vRapport, suivi: vSuivi, positions: vPositions}[vue]();
  const h = $("#hist");
  if (h) h.onchange = async () => {
    try { const r = await fetch(`data/rapports/${h.value}.json?t=${Date.now()}`); if (r.ok) { D.top = await r.json(); render(); } } catch (e) {}
  };
  $("#sub").textContent = D.suivi ? `Suivi du ${D.suivi.date}` : "Quality Dip";
}

document.querySelectorAll("nav button").forEach(b => b.onclick = () => { vue = localStorage.vue = b.dataset.v; render(); scrollTo(0, 0); });

async function get(p) { try { const r = await fetch(p + "?t=" + Date.now()); return r.ok ? r.json() : null; } catch (e) { return null; } }
(async () => {
  [D.top, D.suivi, D.hist] = await Promise.all([get("data/top.json"), get("data/suivi.json"), get("data/historique.json")]);
  D.hist = D.hist || [];
  render();
})();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
