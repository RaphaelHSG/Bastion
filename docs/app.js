// Bastion : Scanner, Zone Intelligence, Zone DNA, Memory, Settings. Données réelles uniquement (docs/data/*),
// produites chaque soir par GitHub Actions à partir des cours Yahoo. Aucune donnée de démonstration.
"use strict";
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const n2 = x => x == null ? "–" : Number(x).toLocaleString("fr-CH", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const pc = (x, s = true) => x == null ? "–" : (s && x > 0 ? "+" : "") + Number(x).toLocaleString("fr-CH", {maximumFractionDigits: 1}) + " %";
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const ST = {"In Zone": "in", "Near Zone": "near", "Emerging": "em", "Invalidated": "inv", "No zone": "no"};
const pill = s => `<span class="pill ${ST[s] || ""}">${esc(s)}</span>`;
const meter = (v, acc) => `<span class="meter ${acc ? "acc" : ""}"><i style="width:${Math.max(0, Math.min(100, v))}%"></i></span>`;

const P = JSON.parse(localStorage.bastion || "{}");
const pref = (k, d) => (k in P ? P[k] : d);
const setPref = (k, v) => { P[k] = v; localStorage.bastion = JSON.stringify(P); };
const favs = () => new Set(pref("favs", []));
const toggleFav = t => { const f = favs(); f.has(t) ? f.delete(t) : f.add(t); setPref("favs", [...f]); };

const D = {};
async function get(p) { try { const r = await fetch(p + "?t=" + Date.now()); return r.ok ? await r.json() : null; } catch (e) { return null; } }

function md(src) {
  const inline = t => esc(t)
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<i>$2</i>").replace(/`([^`]+)`/g, "<code>$1</code>");
  const out = []; let list = null, table = null;
  const flush = () => { if (list) { out.push(`<${list.t}>${list.i.join("")}</${list.t}>`); list = null; } if (table) { out.push("<table>" + table.join("") + "</table>"); table = null; } };
  for (const raw of String(src || "").split("\n")) {
    const l = raw.trimEnd(); let m;
    if (/^\s*\|/.test(l)) { if (/^\s*\|[\s:|-]+\|\s*$/.test(l)) continue; if (list) flush(); table = table || [];
      table.push("<tr>" + l.trim().replace(/^\||\|$/g, "").split("|").map(c => `<td>${inline(c.trim())}</td>`).join("") + "</tr>"); continue; }
    if (table) flush();
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { flush(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); }
    else if ((m = l.match(/^\s*[-*•]\s+(.*)/))) { if (!list || list.t !== "ul") { flush(); list = {t: "ul", i: []}; } list.i.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (!list || list.t !== "ol") { flush(); list = {t: "ol", i: []}; } list.i.push(`<li>${inline(m[1])}</li>`); }
    else if (/^-{3,}$/.test(l)) { flush(); out.push("<hr>"); }
    else if (!l.trim()) flush();
    else { flush(); out.push(`<p>${inline(l)}</p>`); }
  }
  flush(); return out.join("\n");
}

// Extrait du rapport « top » la section qui parle d'un titre (titre de section contenant le ticker ou le nom).
function sectionIA(ticker, nom) {
  const r = D.top?.rapport; if (!r) return null;
  const lines = r.split("\n"), keys = [ticker, ticker.split(".")[0], nom].filter(Boolean).map(k => k.toLowerCase());
  let start = -1, lvl = 0;
  lines.forEach((l, i) => { const m = l.match(/^(#{1,4})\s+(.*)/); if (start < 0 && m && keys.some(k => m[2].toLowerCase().includes(k))) { start = i; lvl = m[1].length; } });
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) { const m = lines[i].match(/^(#{1,4})\s/); if (m && m[1].length <= lvl) { end = i; break; } }
  return lines.slice(start, end).join("\n");
}

// ------------------------------------------------------------------------------------------------ Scanner
function vScanner() {
  const s = D.scan;
  if (!s) return `<h1>Scanner</h1><div class="empty">Pas encore de données réelles. Le premier scan tourne sur GitHub
    (Actions → Bastion). Bastion n'affiche jamais de données inventées : la page se remplira toute seule.</div>`;
  const minS = pref("minScore", 0), region = pref("region", "Tous"), stat = pref("statut", "Tous"), onlyFav = pref("onlyFav", false);
  const q = (pref("q", "") || "").toLowerCase(), sort = pref("sort", "score"), f = favs();
  let rows = s.lignes.filter(r => r.score >= minS && (region === "Tous" || r.region === region) && (stat === "Tous" || r.statut === stat)
    && (!onlyFav || f.has(r.ticker)) && (!q || (r.nom + " " + r.ticker).toLowerCase().includes(q)));
  const key = {score: r => -r.score, distance: r => r.distance_zone_sous_cours_pct ?? 999, baisse: r => r.baisse_au_creux_pct, nom: r => r.nom}[sort];
  rows.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  const when = new Date(s.genere_le).toLocaleString("fr-CH", {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});
  const seuil = pref("minScore", 0) || 60;
  const pert = s.lignes.filter(r => r.score >= seuil).length;
  const chips = (k, vals, cur) => `<div class="chips">${vals.map(v => `<button class="chip ${v === cur ? "on" : ""}" data-k="${k}" data-v="${esc(v)}">${esc(v)}</button>`).join("")}</div>`;
  const pos = D.positions?.lignes || [];
  return `<h1>Scanner</h1><div class="muted">Scan thousands. Reveal few.</div>
  <div class="stats">
    <div class="stat"><b>${s.nb_analyses}</b><span>marchés analysés</span></div>
    <div class="stat"><b>${s.nb_dips}</b><span>Quality Dips (−15 % ou plus)</span></div>
    <div class="stat"><b>${s.nb_zones}</b><span>zones clés (3 touches ou plus)</span></div>
    <div class="stat"><b class="when">${esc(when)}</b><span>dernière analyse (clôture)</span></div>
  </div>
  <div class="funnel"><i>${s.nb_analyses}</i>&nbsp;marchés<em>→</em><i>${s.nb_dips}</i>&nbsp;corrections<em>→</em><i>${pert}</i>&nbsp;configurations ≥ ${seuil}<em>→</em><i>${s.nb_prioritaires}</i>&nbsp;prioritaires (≥ 75, près ou dans la zone)</div>
  ${top10Block(s)}
  ${pos.length ? `<h2>Mes positions</h2><table class="list"><tbody>${pos.map(p => {
      const perf = p.cours && p.prix_entree ? (p.cours / p.prix_entree - 1) * 100 : null;
      return `<tr class="row" data-t="${esc(p.ticker)}"><td class="name"><b>${esc(p.ticker)}</b><small>${p.investi_chf || 0} CHF · entrée ${n2(p.prix_entree)}</small></td>
      <td class="r">${n2(p.cours)}</td><td class="r" style="white-space:nowrap">${pc(perf)}</td><td class="small">${(p.alertes || []).map(esc).join("<br>") || '<span class="muted">rien à signaler</span>'}</td></tr>`; }).join("")}</tbody></table>` : ""}
  <div class="controls">
    <input type="search" id="q" placeholder="Rechercher un actif" value="${esc(pref("q", ""))}">
    ${chips("region", ["Tous", "Suisse", "Europe", "US", "Japon"], region)}
  </div>
  <div class="controls" style="margin-top:0">
    ${chips("statut", ["Tous", "In Zone", "Near Zone", "Emerging", "Invalidated"], stat)}
    <label class="small muted">Score min <input type="range" id="minS" min="0" max="90" step="5" value="${minS}"> <b id="minSv">${minS}</b></label>
    <label class="small muted"><input type="checkbox" id="fav" ${onlyFav ? "checked" : ""}> Favoris</label>
  </div>
  <table class="list"><thead><tr>
    <th></th><th data-s="nom">Actif</th><th class="r">Prix</th><th data-s="score">Quality Score ${sort === "score" ? "↓" : ""}</th>
    <th class="hide-m">Configuration</th><th class="r" data-s="distance">Distance zone ${sort === "distance" ? "↑" : ""}</th><th class="r hide-m" data-s="baisse">Baisse ${sort === "baisse" ? "↑" : ""}</th><th>Statut</th>
  </tr></thead><tbody>
  ${rows.map(r => `<tr class="row" data-t="${esc(r.ticker)}">
    <td><button class="star ${f.has(r.ticker) ? "on" : ""}" data-f="${esc(r.ticker)}">★</button></td>
    <td class="name"><b>${esc(r.nom)}</b>${r.rang_top10 ? `<span class="tagtop">n° ${r.rang_top10}</span>` : r.liste ? `<span class="tagtop">${r.liste === "passe" ? "passe" : "très proche"}</span>` : ""}<small>${esc(r.ticker)} · ${esc(r.region)}</small></td>
    <td class="r">${n2(r.cours)} <span class="muted small">${esc(r.devise || "")}</span></td>
    <td><div class="score"><b>${r.score}</b>${meter(r.score)}</div></td>
    <td class="hide-m small">${esc(r.configuration)}</td>
    <td class="r">${r.distance_zone_sous_cours_pct == null ? "–" : pc(r.distance_zone_sous_cours_pct, false)}</td>
    <td class="r hide-m">${pc(r.baisse_au_creux_pct)}</td>
    <td>${pill(r.statut)}</td></tr>`).join("")}
  </tbody></table>
  ${rows.length ? "" : '<p class="muted pad">Aucun actif ne correspond aux filtres.</p>'}
  ${s.indisponibles?.length ? `<p class="note">Cours indisponibles : ${s.indisponibles.map(x => esc(x.nom)).join(", ")}.</p>` : ""}`;
}

function top10Block(s) {
  const t = D.top, l = t?.listes?.top10 || [];
  if (!t) return `<h2>Top 10 du jour</h2><p class="note">Le Top 10 IA apparaîtra après le premier passage de Claude (chaque soir de semaine après la clôture US).
    Il faut la clé API dans les secrets du repo.</p>`;
  const byT = Object.fromEntries((s.lignes || []).map(r => [r.ticker, r]));
  return `<h2>Top 10 du jour · ${esc(t.date)}</h2>
  ${l.length ? `<table class="list"><tbody>${l.map((x, i) => { const r = byT[x.ticker] || {};
    return `<tr class="row" data-t="${esc(x.ticker)}"><td style="width:34px;font-size:20px;font-weight:300">${x.rang || i + 1}</td>
      <td class="name"><b>${esc(x.nom || r.nom || x.ticker)}</b>${x.mouvement && x.mouvement !== "=" ? ` <span class="tagtop">${esc(x.mouvement)}</span>` : ""}<small>${esc(x.pourquoi || "")}</small></td>
      <td class="r hide-m">${n2(r.cours)}</td><td class="hide-m"><div class="score"><b>${r.score ?? "–"}</b>${meter(r.score || 0)}</div></td>
      <td>${r.statut ? pill(r.statut) : ""}</td></tr>`; }).join("")}</tbody></table>`
    : '<p class="note">Claude n\'a retenu aucun titre aujourd\'hui.</p>'}
  <p class="small" style="margin-top:12px"><a href="#rapport">Lire l'analyse complète</a>
    · passe : ${(t.listes?.passe || []).map(x => `<a href="#a/${encodeURIComponent(x.ticker)}">${esc(x.nom || x.ticker)}</a>`).join(", ") || "aucune"}
    · très proche : ${(t.listes?.tres_proche || []).map(x => `<a href="#a/${encodeURIComponent(x.ticker)}">${esc(x.nom || x.ticker)}</a>`).join(", ") || "aucune"}</p>
  <h2>Tous les marchés</h2>`;
}

function bindScanner() {
  document.querySelectorAll(".chip").forEach(b => b.onclick = () => { setPref(b.dataset.k, b.dataset.v); render(); });
  const q = $("#q"); if (q) q.oninput = () => { setPref("q", q.value); clearTimeout(q._t); q._t = setTimeout(() => { render(); const n = $("#q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  const m = $("#minS"); if (m) { m.oninput = () => { $("#minSv").textContent = m.value; }; m.onchange = () => { setPref("minScore", +m.value); render(); }; }
  const fv = $("#fav"); if (fv) fv.onchange = () => { setPref("onlyFav", fv.checked); render(); };
  document.querySelectorAll("th[data-s]").forEach(th => th.onclick = () => { setPref("sort", th.dataset.s); render(); });
  document.querySelectorAll(".star").forEach(b => b.onclick = e => { e.stopPropagation(); toggleFav(b.dataset.f); render(); });
  document.querySelectorAll("tr.row").forEach(tr => tr.onclick = () => { location.hash = "a/" + encodeURIComponent(tr.dataset.t); });
}

// ------------------------------------------------------------------------------------------------ Zone Intelligence + DNA
function zoneDNA(a, z, i, key) {
  const r = z.reactions || [];
  const up = r.map(x => x.hausse_21j), dn = r.map(x => x.baisse_21j);
  const mx = Math.max(1, ...up.map(Math.abs), ...dn.map(Math.abs));
  const tf = z.touches_hebdo ? `Journalier + hebdo (${z.touches_hebdo} touche${z.touches_hebdo > 1 ? "s" : ""} hebdo)` : "Journalier";
  return `<div class="card">
    <h3><span>Zone ${esc(a.ticker)}-${i + 1}${key ? " · zone clé" : ""}</span>${z.cassee ? pill("Invalidated") : key ? pill(a.statut) : `<span class="pill">${esc(z.position)}</span>`}</h3>
    <div class="kv">
      <div><span>Prix inférieur / supérieur</span>${n2(z.bas)} – ${n2(z.haut)}</div>
      <div><span>${key ? "Quality Score (titre)" : "Solidité de la zone"}</span>${key ? a.score + " / 100" : z.solidite}</div>
      <div><span>Timeframe</span>${tf}</div>
      <div><span>Réactions précédentes</span>${z.touches} touches sur ${Math.round(z.etalement_mois)} mois</div>
      <div><span>Rôle</span>${esc(z.role)}</div>
      <div><span>Confluence MM200</span>${z.mm200 ? "oui" : "non"}</div>
      <div><span>Profondeur du retracement</span>${pc(a.baisse_au_creux_pct)}</div>
      <div><span>Volume relatif (20 j / 100 j)</span>${a.volume_relatif == null ? "–" : a.volume_relatif.toLocaleString("fr-CH") + "×"}</div>
      <div><span>Invalidation (clôture hebdo sous)</span>${n2(z.invalidation)}</div>
      <div><span>Comportement historique (21 séances)</span>${r.length ? `hausse moy. ${pc(avg(up))} · baisse moy. ${pc(avg(dn))}` : "–"}</div>
    </div>
    ${r.length ? `<div class="dist" title="Hausse max sur 21 séances après chaque touche">${up.map(v => `<i style="height:${Math.abs(v) / mx * 100}%"></i>`).join("")}</div>
      <div class="small muted">Hausse max 21 séances après chaque touche · ${r.map(x => esc(x.date)).join(", ")}</div>` : ""}
  </div>`;
}

function lectureRegles(a) {
  const z = a.zone_sous_cours;
  if (!z) return "Aucune zone valable à 3 touches ou plus sous le cours : pas de point d'entrée défini.";
  const up = (z.reactions || []).map(x => x.hausse_21j);
  const parts = [`Le cours a touché ${n2(z.bas)}–${n2(z.haut)} ${z.touches} fois en ${Math.round(z.etalement_mois)} mois${z.touches_hebdo ? `, dont ${z.touches_hebdo} visibles en hebdomadaire` : ""}.`];
  if (z.role.includes("devenue")) parts.push("C'est une ancienne résistance devenue support, ce qui renforce la zone.");
  if (z.mm200) parts.push("Elle coïncide avec la moyenne mobile 200 jours.");
  if (up.length) parts.push(`Après chaque touche, le cours a monté en moyenne de ${pc(avg(up))} au plus haut sur 21 séances (pire réaction : ${pc(Math.min(...up))}).`);
  parts.push(`Baisse au creux : ${pc(a.baisse_au_creux_pct)} depuis le plus haut 52 semaines, contre ${pc(a.sp500_meme_periode_pct)} pour le S&P 500${a.secteur_meme_periode_pct != null ? ` et ${pc(a.secteur_meme_periode_pct)} pour le secteur (${esc(a.secteur_etf)})` : ""} sur la même période.`);
  const s = a.signal || {};
  parts.push(s.creux_plus_haut || s.cassure_resistance_locale ? `Signal de rebond : ${[s.creux_plus_haut && "creux plus haut", s.cassure_resistance_locale && "cassure d'une résistance locale"].filter(Boolean).join(" et ")}.` : "Pas encore de signal de rebond (creux plus haut ou cassure de résistance locale).");
  parts.push(`Invalidation : clôture hebdomadaire sous ${n2(z.invalidation)}.`);
  return parts.join(" ");
}

let chart = null;
function vAsset(t) {
  const a = D.asset;
  if (!a) return `<a class="back" href="#scanner">← Scanner</a><div class="empty">Pas de données pour ${esc(t)}.</div>`;
  const z = a.zone_sous_cours, sd = a.score_detail || {};
  const ia = sectionIA(a.ticker, a.nom);
  const labels = {zone: ["Solidité de la zone", 30], retracement: ["Profondeur du retracement", 20], baisse_relative: ["Baisse vs S&P et secteur", 15],
    proximite: ["Proximité de la zone", 15], price_action: ["Price action (rebond)", 10], multi_timeframe: ["Multi-timeframe", 5], mm200: ["Confluence MM200", 5]};
  return `<a class="back" href="#scanner">← Scanner</a>
  <div class="ahead"><div><h1>${esc(a.nom)}</h1><div class="muted">${esc(a.ticker)} · ${esc(a.bourse || "")} · ${esc(a.configuration)}</div></div>
    <div style="text-align:right"><div class="big">${n2(a.cours)} <span class="muted small">${esc(a.devise || "")}</span></div><div>${pill(a.statut)} <span class="small muted">clôture du ${esc(a.date_cours)}</span></div></div></div>
  <div class="kv">
    <div><span>Quality Score</span><div class="score"><b>${a.score}</b>${meter(a.score, true)}</div></div>
    <div><span>Zone clé</span>${z ? `${n2(z.bas)} – ${n2(z.haut)}` : "aucune"}</div>
    <div><span>Distance à la zone</span>${a.distance_zone_sous_cours_pct == null ? "–" : pc(a.distance_zone_sous_cours_pct, false)}</div>
    <div><span>Plus haut 52 s.</span>${n2(a.plus_haut_52s)} (${esc(a.date_plus_haut)})</div>
    <div><span>Baisse au creux</span>${pc(a.baisse_au_creux_pct)}</div>
    <div><span>S&P / secteur même période</span>${pc(a.sp500_meme_periode_pct)} / ${pc(a.secteur_meme_periode_pct)}</div>
    <div><span>Résistance au-dessus</span>${a.zone_resistance_au_dessus ? `${n2(a.zone_resistance_au_dessus.bas)} (${pc(a.distance_resistance_pct)})` : "–"}</div>
    <div><span>Prochains résultats</span>${esc(a.prochains_resultats || "voir rapport top")}</div>
  </div>
  <div id="chart"></div>
  <div class="legend"><span><i style="background:rgba(185,215,139,.45)"></i>Key Demand Zone</span><span><i style="background:rgba(146,146,139,.22)"></i>Key Supply Zone</span>
    <span><i style="border:1px solid #92928B"></i>Historical Reaction Zones</span><span><i style="border-top:1px dashed #C2553F;height:0"></i>Invalidation</span>
    <span>▼ plus haut 52 s. · ▲ creux (Quality Dip)</span></div>
  <h2>Interprétation</h2>
  ${ia ? `<div class="ai">${md(ia)}<p class="small muted">Analyse IA tirée du <a href="#rapport">rapport top du ${esc(D.top.date)}</a>.</p></div>` : ""}
  <div class="ai"><p>${lectureRegles(a)}</p><p class="small muted">Lecture automatique à partir des cours (règles fixes, pas d'IA). ${ia ? "" : "Ce titre n'apparaît pas dans le dernier rapport top."}</p></div>
  <h2>Quality Score · détail</h2>
  <div class="bars">${Object.entries(labels).map(([k, [l, m]]) => `<div><span>${l}</span>${meter((sd[k] || 0) / m * 100, true)}<span class="muted">${sd[k] ?? 0}/${m}</span></div>`).join("")}</div>
  <p class="note">Pondérations fixées à l'avance (${esc(a.score_version)}), pas encore calibrées sur l'historique. Ce n'est pas une probabilité de réussite. Plafonné à 40 sans baisse d'au moins 10 % et à 20 sans zone valable.</p>
  <h2>Zone DNA</h2>
  <div class="dna">${(a.zones_critiques || []).map((x, i) => zoneDNA(a, x, i, z && x.bas === z.bas && x.haut === z.haut)).join("") || '<p class="muted">Aucune zone à 3 touches ou plus.</p>'}</div>`;
}

function drawChart() {
  const a = D.asset, el = $("#chart");
  if (!a || !el || !window.LightweightCharts) return;
  if (chart) { chart.remove(); chart = null; }
  const C = LightweightCharts;
  chart = C.createChart(el, {height: el.clientHeight, layout: {background: {color: "#F1F0EB"}, textColor: "#92928B", fontFamily: getComputedStyle(document.body).fontFamily},
    grid: {vertLines: {visible: false}, horzLines: {color: "#E3E1DA"}}, rightPriceScale: {borderVisible: false}, timeScale: {borderVisible: false},
    crosshair: {mode: C.CrosshairMode.Normal}});
  const s = chart.addCandlestickSeries({upColor: "#171717", downColor: "#F1F0EB", borderUpColor: "#171717", borderDownColor: "#171717", wickUpColor: "#171717", wickDownColor: "#171717"});
  const bars = (a.bougies || []).map(b => ({time: b[0], open: b[1], high: b[2], low: b[3], close: b[4]}));
  s.setData(bars);
  const v = chart.addHistogramSeries({priceFormat: {type: "volume"}, priceScaleId: "", color: "rgba(146,146,139,.25)"});
  v.priceScale().applyOptions({scaleMargins: {top: .86, bottom: 0}});
  v.setData((a.bougies || []).map(b => ({time: b[0], value: b[5]})));
  const first = bars[0]?.time;
  const mk = [];
  if (a.date_plus_haut >= first) mk.push({time: a.date_plus_haut, position: "aboveBar", color: "#171717", shape: "arrowDown", text: "52s"});
  if (a.date_creux >= first) mk.push({time: a.date_creux, position: "belowBar", color: "#7FA34A", shape: "arrowUp", text: "creux " + pc(a.baisse_au_creux_pct)});
  s.setMarkers(mk.sort((x, y) => (x.time < y.time ? -1 : 1)));
  const z = a.zone_sous_cours;
  if (z) s.createPriceLine({price: z.invalidation, color: "#C2553F", lineWidth: 1, lineStyle: C.LineStyle.Dashed, axisLabelVisible: true, title: "invalidation"});
  // zones : rectangles transparents dessinés par-dessus le graphique, de la première touche à aujourd'hui
  const boxes = [];
  const add = (zz, kind) => { const d = document.createElement("div"); d.className = "zbox"; el.appendChild(d); boxes.push({d, z: zz, kind}); };
  (a.zones_critiques || []).forEach(zz => {
    const kind = z && zz.bas === z.bas ? "demand" : (a.zone_resistance_au_dessus && zz.bas === a.zone_resistance_au_dessus.bas) ? "supply" : "hist";
    if (!zz.cassee || kind !== "hist") add(zz, kind);
  });
  const ts = chart.timeScale();
  const place = () => {
    const w = el.clientWidth - (chart.priceScale("right").width() || 0);
    boxes.forEach(({d, z: zz, kind}) => {
      const y1 = s.priceToCoordinate(zz.haut), y2 = s.priceToCoordinate(zz.bas);
      const t0 = zz.dates[0] < first ? first : zz.dates[0];
      let x1 = ts.timeToCoordinate(t0); if (x1 == null) x1 = 0;
      if (y1 == null || y2 == null) { d.style.display = "none"; return; }
      Object.assign(d.style, {display: "block", left: Math.max(0, x1) + "px", width: Math.max(0, w - Math.max(0, x1)) + "px", top: y1 + "px", height: Math.max(2, y2 - y1) + "px",
        background: kind === "demand" ? "rgba(185,215,139,.40)" : kind === "supply" ? "rgba(146,146,139,.18)" : "transparent",
        border: kind === "hist" ? "1px solid rgba(146,146,139,.45)" : "none"});
    });
  };
  ts.subscribeVisibleLogicalRangeChange(() => requestAnimationFrame(place));
  chart.subscribeCrosshairMove(() => requestAnimationFrame(place));
  new ResizeObserver(() => { chart.applyOptions({width: el.clientWidth}); requestAnimationFrame(place); }).observe(el);
  ts.fitContent(); setTimeout(place, 50);
}

// ------------------------------------------------------------------------------------------------ Zones
function vZones() {
  const s = D.scan;
  if (!s) return `<h1>Zones</h1><div class="empty">Pas encore de données réelles.</div>`;
  const rows = s.lignes.filter(r => r.zone_bas != null).sort((a, b) => b.score - a.score);
  return `<h1>Zones</h1><div class="muted">Zone clé de chaque actif : la zone valable la plus proche sous le cours, à 3 touches ou plus.</div>
  <table class="list" style="margin-top:26px"><thead><tr><th>Zone</th><th class="r">Bas – haut</th><th class="r hide-m">Touches</th><th class="hide-m">Rôle</th><th class="hide-m">MTF / MM200</th><th class="r">Distance</th><th>Score</th><th>Statut</th></tr></thead><tbody>
  ${rows.map(r => `<tr class="row" data-t="${esc(r.ticker)}"><td class="name"><b>${esc(r.nom)}</b><small>${esc(r.ticker)}</small></td>
    <td class="r">${n2(r.zone_bas)} – ${n2(r.zone_haut)}</td><td class="r hide-m">${r.touches}${r.touches_hebdo ? ` <span class="muted small">(${r.touches_hebdo} h)</span>` : ""}</td>
    <td class="hide-m small">${esc(r.role)}</td><td class="hide-m small">${r.touches_hebdo >= 2 ? "hebdo ✓" : "–"} · ${r.mm200 ? "MM200 ✓" : "–"}</td>
    <td class="r">${pc(r.distance_zone_sous_cours_pct, false)}</td><td><div class="score"><b>${r.score}</b>${meter(r.score)}</div></td><td>${pill(r.statut)}</td></tr>`).join("")}
  </tbody></table>`;
}

// ------------------------------------------------------------------------------------------------ Memory
function vMemory() {
  const m = D.mem?.zones || [];
  if (!m.length) return `<h1>Memory</h1><div class="empty">La mémoire se remplit à chaque scan : chaque zone clé est gardée avec ses statuts successifs,
    son entrée en zone et ce que le cours a fait ensuite (5, 21 et 63 séances). Ces résultats serviront à calibrer le Quality Score.</div>`;
  const ent = m.filter(z => z.entree), j21 = ent.map(z => z.perf?.j21).filter(x => x != null), j63 = ent.map(z => z.perf?.j63).filter(x => x != null);
  const groups = {};
  ent.forEach(z => { const k = `${z.role} · ${z.touches >= 5 ? "5+ touches" : z.touches + " touches"}`; (groups[k] = groups[k] || []).push(z); });
  const f = pref("memEtat", "Toutes");
  const list = m.filter(z => f === "Toutes" || (f === "Entrées en zone" ? z.entree : z.etat === f)).slice().reverse();
  return `<h1>Memory</h1><div class="muted">Toutes les zones clés détectées depuis le ${esc(m[0].premiere_detection)}.</div>
  <div class="stats"><div class="stat"><b>${m.length}</b><span>zones mémorisées</span></div><div class="stat"><b>${ent.length}</b><span>entrées en zone</span></div>
    <div class="stat"><b>${j21.length ? pc(avg(j21)) : "–"}</b><span>moyenne 21 séances après entrée (${j21.length})</span></div>
    <div class="stat"><b>${j63.length ? pc(avg(j63)) : "–"}</b><span>moyenne 63 séances (${j63.length}${j63.length ? `, ${Math.round(j63.filter(x => x > 0).length / j63.length * 100)} % positives` : ""})</span></div></div>
  ${Object.keys(groups).length ? `<h2>Configurations récurrentes</h2><table class="list"><thead><tr><th>Structure</th><th class="r">Entrées</th><th class="r">Moy. 21 s.</th><th class="r">Moy. 63 s.</th><th class="r">Pire moy. 63 s.</th></tr></thead><tbody>
    ${Object.entries(groups).map(([k, g]) => { const a = x => avg(g.map(z => z.perf?.[x]).filter(v => v != null)); return `<tr><td>${esc(k)}</td><td class="r">${g.length}</td><td class="r">${pc(a("j21"))}</td><td class="r">${pc(a("j63"))}</td><td class="r">${pc(a("pire_63j"))}</td></tr>`; }).join("")}</tbody></table>` : ""}
  <h2>Bibliothèque</h2>
  <div class="chips">${["Toutes", "active", "Entrées en zone", "inactive", "invalidée"].map(v => `<button class="chip ${v === f ? "on" : ""}" data-m="${v}">${v}</button>`).join("")}</div>
  <table class="list" style="margin-top:12px"><thead><tr><th>Zone</th><th class="r hide-m">Bas – haut</th><th class="hide-m">Détectée</th><th>Évolution</th><th class="r">Après entrée</th></tr></thead><tbody>
  ${list.slice(0, 300).map(z => `<tr class="row" data-t="${esc(z.ticker)}"><td class="name"><b>${esc(z.nom || z.ticker)}</b><small>${esc(z.id)} · ${esc(z.etat)}</small></td>
    <td class="r hide-m">${n2(z.bas)} – ${n2(z.haut)}</td><td class="hide-m small">${esc(z.premiere_detection)}</td>
    <td><div class="timeline">${z.historique.slice(-5).map(h => `<span title="${esc(h[0])} · score ${h[2]} · ${n2(h[3])}">${pill(h[1])}</span>`).join("")}</div></td>
    <td class="r small">${z.entree ? `${esc(z.entree.date)} à ${n2(z.entree.cours)}<br>5 s. ${pc(z.perf?.j5)} · 21 s. ${pc(z.perf?.j21)} · 63 s. ${pc(z.perf?.j63)}` : '<span class="muted">pas encore entrée</span>'}</td></tr>`).join("")}
  </tbody></table>`;
}

// ------------------------------------------------------------------------------------------------ Settings
function vSettings() {
  const al = D.alertes || [];
  return `<h1>Settings</h1>
  <div class="set">
    <h2>Affichage</h2>
    <label>Seuil minimum de qualité dans le Scanner <span><input type="number" id="setMin" min="0" max="100" step="5" value="${pref("minScore", 0)}"></span></label>
    <label>Marché par défaut <select id="setReg">${["Tous", "Suisse", "Europe", "US", "Japon"].map(v => `<option ${v === pref("region", "Tous") ? "selected" : ""}>${v}</option>`).join("")}</select></label>
    <label>Afficher seulement mes favoris <input type="checkbox" id="setFav" ${pref("onlyFav", false) ? "checked" : ""}></label>
    <h2>Alertes (notifications ntfy)</h2>
    <p class="note">Les alertes partent de GitHub chaque soir de semaine, après la clôture US. Elles couvrent : entrée dans une zone avec signal de rebond,
      approche ou entrée en zone (titres au score ≥ seuil), zone invalidée, score qui bouge de 15 points ou plus, et pour tes positions :
      sortie (3 clôtures hebdo sous la zone d'entrée), renforcement possible, retour vers le plus haut ou une résistance majeure.</p>
    <p class="note">Réglages sur GitHub : secret <code>NTFY_TOPIC</code> (ton sujet ntfy) et variable <code>NOTIFY_MIN_SCORE</code> (60 par défaut),
      dans <a href="https://github.com/RaphaelHSG/Bastion/settings/secrets/actions" target="_blank" rel="noopener">Settings → Secrets and variables → Actions</a>.</p>
    <h2>Paramètres de scan</h2>
    <p class="note">Univers : <a href="https://github.com/RaphaelHSG/Bastion/edit/main/data/univers.json" target="_blank" rel="noopener">data/univers.json</a> (${D.scan?.nb_marches ?? "–"} marques, jamais Milan).
      Positions : <a href="https://github.com/RaphaelHSG/Bastion/edit/main/data/positions.json" target="_blank" rel="noopener">data/positions.json</a>.
      Règles de la stratégie : <a href="https://github.com/RaphaelHSG/Bastion/edit/main/prompts/strategie.md" target="_blank" rel="noopener">prompts/strategie.md</a>.
      Lancer un rapport « top » maintenant : <a href="https://github.com/RaphaelHSG/Bastion/actions/workflows/bastion.yml" target="_blank" rel="noopener">Actions → Bastion → Run workflow</a>.</p>
    <p class="note">Zones : plus bas et plus hauts locaux sur 5 ans (journalier, fenêtre ±5 séances, réaction ≥ 3 %), regroupés à 1,5 % près, 3 touches minimum,
      confirmées en hebdomadaire, MM200, cassure = clôture hebdo à plus de 2 % sous la zone. Score ${esc(D.scan?.score_version || "")} : pondérations fixées à l'avance,
      à calibrer avec la page Memory. Aucune donnée en temps réel : clôtures du jour via Yahoo Finance.</p>
    <h2>Dernières alertes</h2>
    ${al.length ? al.slice(0, 40).map(x => `<div class="alertline"><span class="muted small">${esc(x.date)}</span> · <a href="#a/${encodeURIComponent(x.ticker)}">${esc(x.nom)}</a> · ${esc(x.texte)}</div>`).join("") : '<p class="muted">Aucune alerte pour l\'instant.</p>'}
  </div>`;
}

function vRapport() {
  const t = D.top;
  if (!t) return `<a class="back" href="#scanner">← Scanner</a><div class="empty">Pas encore de rapport « top ». Il tourne chaque soir de semaine, ou à la demande depuis Actions → Bastion → Run workflow (mode top).</div>`;
  return `<a class="back" href="#scanner">← Scanner</a><h1>Analyse IA du jour</h1><div class="muted">${esc(t.date)} · ${t.nb_candidats} titres en baisse examinés sur ${t.nb_univers}</div>
    <div class="md" style="margin-top:26px">${md(t.rapport)}</div>`;
}

// ------------------------------------------------------------------------------------------------ Router
async function render() {
  const h = decodeURIComponent(location.hash.slice(1)) || "scanner";
  const [r, arg] = h.split("/");
  document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("on", a.dataset.r === (r === "a" || r === "rapport" ? "scanner" : r)));
  if (chart && r !== "a") { chart.remove(); chart = null; }
  let html;
  if (r === "a") {
    if (!D.asset || D.asset.ticker !== arg) D.asset = await get(`data/actifs/${encodeURIComponent(arg)}.json`);
    html = vAsset(arg);
  } else html = ({scanner: vScanner, zones: vZones, memory: vMemory, settings: vSettings, rapport: vRapport}[r] || vScanner)();
  $("#app").innerHTML = html;
  if (r === "a") drawChart();
  bindScanner();
  document.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { setPref("memEtat", b.dataset.m); render(); });
  const sm = $("#setMin"); if (sm) sm.onchange = () => setPref("minScore", +sm.value || 0);
  const sr = $("#setReg"); if (sr) sr.onchange = () => setPref("region", sr.value);
  const sf = $("#setFav"); if (sf) sf.onchange = () => setPref("onlyFav", sf.checked);
}
addEventListener("hashchange", () => { render(); scrollTo(0, 0); });
(async () => {
  [D.scan, D.top, D.mem, D.positions, D.alertes] = await Promise.all(["scan", "top", "memoire", "positions", "alertes"].map(f => get(`data/${f}.json`)));
  render();
})();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
