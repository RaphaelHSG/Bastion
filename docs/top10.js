"use strict";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const fx = (x, d = 2) => x == null || isNaN(x) ? "–" : Number(x).toLocaleString("fr-CH", {minimumFractionDigits: d, maximumFractionDigits: d});
const pc = (x, d = 1) => x == null ? "–" : (x > 0 ? "+" : "") + fx(x, d) + " %";
const ST = {"In Zone": "in", "Near Zone": "near", "Emerging": "em", "Invalidated": "inv"};
async function get(p) { try { const r = await fetch(p + "?t=" + Date.now()); return r.ok ? await r.json() : null; } catch (e) { return null; } }

function technique(scan) {
  // en attendant l'IA : les 10 meilleurs scores techniques parmi les vraies baisses proches de leur zone
  const ok = scan.lignes.filter(r => r.baisse_au_creux_pct <= -15 && ["In Zone", "Near Zone"].includes(r.statut));
  const rest = scan.lignes.filter(r => !ok.includes(r) && r.baisse_au_creux_pct <= -15);
  return [...ok.sort((a, b) => b.score - a.score), ...rest.sort((a, b) => b.score - a.score)].slice(0, 10)
    .map((r, i) => ({rang: i + 1, ticker: r.ticker, nom: r.nom, pourquoi: `${r.configuration} · baisse au creux ${pc(r.baisse_au_creux_pct)} · zone touchée ${r.touches} fois.`}));
}

function rowHTML(x, r) {
  return `<a class="row" href="#t/${encodeURIComponent(x.ticker)}" style="text-decoration:none">
    <span class="rk">${x.rang}</span>
    <span><span class="nm">${esc(x.nom || r?.nom || x.ticker)}</span> <span class="tk">${esc(x.ticker)}</span>${x.mouvement && x.mouvement !== "=" ? ` <span class="mv">${esc(x.mouvement)}</span>` : ""}</span>
    <span style="text-align:right"><span class="px">${fx(r?.cours)}</span> <span class="ch ${r?.variation_1j_pct >= 0 ? "up" : "dn"}">${pc(r?.variation_1j_pct, 2)}</span></span>
    <span class="go">›</span>
    <span class="l2">${r?.statut ? `<span class="st ${ST[r.statut] || ""}">${esc(r.statut)}</span>` : ""}
      <span class="score">QD <b>${r?.score ?? "–"}</b><i><b style="width:${r?.score || 0}%"></b></i></span>
      <span>Distance zone <b>${r?.distance_zone_sous_cours_pct == null ? "–" : fx(r.distance_zone_sous_cours_pct, 1) + " %"}</b></span>
      <span>Baisse <b>${pc(r?.baisse_au_creux_pct)}</b></span></span>
  </a>`;
}

function detailHTML(x, r) {
  return `<a class="back" href="#">‹ Top 10</a><section class="card detail">
    <div class="top"><span class="rk">${x.rang}</span><span class="nm">${esc(x.nom || r?.nom || x.ticker)}</span><span class="tk">${esc(x.ticker)}</span>
      <span class="px">${fx(r?.cours)} <span class="tk">${esc(r?.devise || "")}</span></span><span class="ch ${r?.variation_1j_pct >= 0 ? "up" : "dn"}">${pc(r?.variation_1j_pct, 2)}</span></div>
    <div class="meta">${r?.statut ? `<span class="st ${ST[r.statut] || ""}">${esc(r.statut)}</span>` : ""}
      <span class="score">QD <b>${r?.score ?? "–"}</b><i><b style="width:${r?.score || 0}%"></b></i></span>
      <span>Support d'achat <b>${r?.zone_bas != null ? `${fx(r.zone_bas)}–${fx(r.zone_haut)}` : "–"}</b></span>
      <span>Distance <b>${r?.distance_zone_sous_cours_pct == null ? "–" : fx(r.distance_zone_sous_cours_pct, 1) + " %"}</b></span>
      <span>Baisse <b>${pc(r?.baisse_au_creux_pct)}</b></span>
      <span>Invalidation <b class="dn">${r?.invalidation != null ? fx(r.invalidation) : "–"}</b></span>${r?.prochains_resultats ? `<span>Résultats <b>${esc(r.prochains_resultats)}</b></span>` : ""}</div>
    <div class="chart" data-t="${esc(x.ticker)}"></div>
    ${x.pourquoi ? `<div class="why">${esc(x.pourquoi)}</div>` : ""}
    <div class="meta"><a href="terminal.html#a/${encodeURIComponent(x.ticker)}">Analyse détaillée dans le terminal ›</a></div>
  </section>`;
}

function estSupport(z) {
  const t = z.types || [], nb = t.filter(k => k === "bas").length;
  return nb >= 2 && (nb >= t.length - nb || t[t.length - 1] === "bas");
}

async function drawChart(el, row) {
  const a = await get(`data/actifs/${encodeURIComponent(el.dataset.t)}.json`);
  const bars = (a?.bougies?.["1D"] || []).slice(-250);
  if (!bars.length || !window.LightweightCharts) { el.innerHTML = '<div class="empty" style="padding:20px">Pas de cours.</div>'; return; }
  const C = LightweightCharts;
  const ch = C.createChart(el, {width: el.clientWidth, height: el.clientHeight,
    layout: {background: {color: "#101310"}, textColor: "#929A90", fontSize: 10, attributionLogo: false},
    grid: {vertLines: {visible: false}, horzLines: {color: "#181d18"}}, rightPriceScale: {borderVisible: false, scaleMargins: {top: .08, bottom: .12}},
    timeScale: {borderVisible: false}, crosshair: {mode: C.CrosshairMode.Magnet}});
  const s = ch.addCandlestickSeries({upColor: "#83B58D", downColor: "#C77D78", borderVisible: false, wickUpColor: "#83B58D", wickDownColor: "#C77D78", priceLineColor: "#E5E9E1"});
  s.setData(bars.map(b => ({time: b[0], open: b[1], high: b[2], low: b[3], close: b[4]})));
  // supports d'achat : zones sous le cours qui ont rebondi au moins 2 fois sur des plus bas (2 au maximum)
  const sup = (a.zones_critiques || []).filter(z => !z.cassee && z.bas <= a.cours && estSupport(z))
    .sort((x, y) => y.haut - x.haut).slice(0, 2);
  const z = sup[0];
  if (z) s.createPriceLine({price: z.invalidation, color: "#C77D78", lineWidth: 1, lineStyle: C.LineStyle.Dashed, axisLabelVisible: true, title: "invalidation"});
  if (sup.length) {
    const lo = Math.min(...sup.map(x => x.invalidation)), hi = Math.max(...sup.map(x => x.haut));
    s.applyOptions({autoscaleInfoProvider: orig => { const r = orig(); if (!r) return r;
      r.priceRange.minValue = Math.min(r.priceRange.minValue, lo * 0.995); r.priceRange.maxValue = Math.max(r.priceRange.maxValue, hi); return r; }});
    const bands = sup.map((x, i) => { const d = document.createElement("div"); d.className = "zone" + (i ? " z2" : "");
      d.innerHTML = `<span>Support ${i ? "suivant" : "d'achat"} · ${(x.types || []).filter(k => k === "bas").length} rebonds</span>`; el.appendChild(d); return [d, x]; });
    // recalé à chaque image : la bande suit le zoom, le glissement au doigt et l'échelle de prix
    let last = "";
    const place = () => {
      if (!el.isConnected) return;
      const W = el.clientWidth - ch.priceScale("right").width(), H = el.clientHeight - ch.timeScale().height();
      const pos = bands.map(([d, x]) => [s.priceToCoordinate(x.haut), s.priceToCoordinate(x.bas)]);
      const key = W + "," + H + "," + pos.flat().join(",");
      if (key !== last) {
        last = key;
        bands.forEach(([d], i) => { const [y1, y2] = pos[i];
          if (y1 == null || y2 == null) { d.style.display = "none"; return; }
          const top = Math.max(0, y1), bot = Math.min(H, y2);
          if (bot <= top) { d.style.display = "none"; return; }
          Object.assign(d.style, {display: "", top: top + "px", height: Math.max(2, bot - top) + "px", width: W + "px"});
          d.firstChild.style.display = y1 < 14 ? "none" : ""; });
      }
      requestAnimationFrame(place);
    };
    requestAnimationFrame(place);
    new ResizeObserver(() => ch.applyOptions({width: el.clientWidth})).observe(el);
  } else new ResizeObserver(() => ch.applyOptions({width: el.clientWidth})).observe(el);
  ch.timeScale().fitContent();
}

let LIST = [], BYT = {};
function render() {
  const h = decodeURIComponent(location.hash.slice(1));
  const m = h.match(/^t\/(.+)$/), el = document.getElementById("list");
  const x = m && LIST.find(y => y.ticker === m[1]);
  document.getElementById("note").style.display = x ? "none" : "";
  if (x) { el.innerHTML = detailHTML(x, BYT[x.ticker]); drawChart(el.querySelector(".chart"), BYT[x.ticker]); }
  else el.innerHTML = LIST.map(y => rowHTML(y, BYT[y.ticker])).join("");
  scrollTo(0, 0);
}
addEventListener("hashchange", render);
(async () => {
  const [scan, top] = await Promise.all([get("data/scan.json"), get("data/top.json")]);
  if (!scan) { document.getElementById("list").innerHTML = '<div class="empty">Pas encore de données.</div>'; return; }
  BYT = Object.fromEntries(scan.lignes.map(r => [r.ticker, r]));
  const ia = top?.listes?.top10 || [];
  LIST = ia.length ? ia : technique(scan);
  const when = new Date(scan.genere_le).toLocaleString("fr-CH", {weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});
  document.getElementById("when").innerHTML = `${esc(when)}<br><span class="hide-s">${scan.nb_analyses} marchés · ${scan.nb_dips} dips</span>`;
  document.getElementById("note").innerHTML = ia.length
    ? `Classement de Claude du ${esc(top.date)}, à partir des zones critiques et d'une vérification des fondamentaux sur le web.`
    : `<b>Classement technique provisoire</b> : le Top 10 de Claude apparaîtra dès que la clé API sera ajoutée aux secrets du repo. En attendant, ce sont les 10 meilleurs scores parmi les baisses de 15 % ou plus proches de leur zone.`;
  render();
})();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
