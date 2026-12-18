// BASTION · terminal. État partagé : actif sélectionné, unité de temps, niveau sélectionné.
// Données réelles uniquement (docs/data, générées par GitHub Actions à partir des cours Yahoo, différés).
"use strict";
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const fx = (x, d = 2) => x == null || isNaN(x) ? "–" : Number(x).toLocaleString("fr-CH", {minimumFractionDigits: d, maximumFractionDigits: d});
const pc = (x, s = true, d = 1) => x == null ? "–" : (s && x > 0 ? "+" : "") + fx(x, d) + "%";
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const REPO = "RaphaelHSG/Bastion";
const COL = {demand: "#83B58D", supply: "#C77D78", liquidity: "#D6B46E", fvg: "#819BC5", ob: "#E5E9E1", support: "#A4AAA1", resistance: "#A4AAA1", neutre: "#A4AAA1"};
const TYPE = {demand: "Demand", supply: "Supply", liquidity: "Liquidity", fvg: "FVG", ob: "Order Block", support: "Support", resistance: "Résistance", neutre: "Niveau"};
const ST = {"In Zone": "in", "Near Zone": "near", "Emerging": "em", "Invalidated": "inv", "No zone": "no"};
const stb = s => `<span class="st ${ST[s] || ""}">${esc(s)}</span>`;
const TFS = ["1D", "4H", "1H", "15M"];

const P = JSON.parse(localStorage.bastion3 || "{}");
const pref = (k, d) => (k in P ? P[k] : d);
const setPref = (k, v) => { P[k] = v; localStorage.bastion3 = JSON.stringify(P); };
const favs = () => new Set(pref("favs", []));
const toggleFav = t => { const f = favs(); f.has(t) ? f.delete(t) : f.add(t); setPref("favs", [...f]); };

const S = {route: "overview", ticker: pref("ticker", null), tf: pref("tf", "1D"), level: null, asset: null};
const D = {};
const cache = {};
async function get(p) { try { const r = await fetch(p + "?t=" + Date.now()); return r.ok ? await r.json() : null; } catch (e) { return null; } }
async function loadAsset(t) { if (!t) return null; if (!cache[t]) cache[t] = await get(`data/actifs/${encodeURIComponent(t)}.json`); return cache[t]; }
const row = t => (D.scan?.lignes || []).find(r => r.ticker === t);

// ------------------------------------------------------------------ petits graphiques SVG
function spark(vals, w = 110, h = 26, band = null) {
  if (!vals || vals.length < 2) return `<svg width="${w}" height="${h}"></svg>`;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (band) { lo = Math.min(lo, band[0]); hi = Math.max(hi, band[1]); }
  const y = v => h - 2 - (v - lo) / ((hi - lo) || 1) * (h - 4), x = i => i / (vals.length - 1) * w;
  const up = vals[vals.length - 1] >= vals[0];
  const b = band ? `<rect x="0" y="${y(band[1])}" width="${w}" height="${Math.max(1.5, y(band[0]) - y(band[1]))}" fill="#83B58D" opacity=".28"/>` : "";
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${b}<polyline fill="none" stroke="${up ? "#A4AAA1" : "#C77D78"}" stroke-width="1.2" points="${vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}"/></svg>`;
}
function bars(vals, w = 120, h = 30) {
  if (!vals.length) return "";
  const m = Math.max(1, ...vals.map(Math.abs)), bw = w / vals.length;
  return `<svg width="${w}" height="${h}"><line x1="0" x2="${w}" y1="${h / 2}" y2="${h / 2}" stroke="#303830"/>${vals.map((v, i) => {
    const hh = Math.abs(v) / m * (h / 2 - 1); return `<rect x="${i * bw + 1}" y="${v >= 0 ? h / 2 - hh : h / 2}" width="${Math.max(1, bw - 2)}" height="${Math.max(1, hh)}" fill="${v >= 0 ? "#83B58D" : "#C77D78"}"/>`;
  }).join("")}</svg>`;
}
function zoneGlyph(lv, price, w = 300, h = 54) {
  // représentation des bornes de la zone par rapport au cours
  const lo = Math.min(lv.bas, price) * 0.995, hi = Math.max(lv.haut, price) * 1.005;
  const y = v => h - (v - lo) / (hi - lo) * h;
  return `<svg width="100%" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <rect x="0" y="${y(lv.haut)}" width="${w}" height="${Math.max(2, y(lv.bas) - y(lv.haut))}" fill="${COL[lv.type]}" opacity="${lv.type === "ob" ? .12 : .3}" stroke="${COL[lv.type]}" stroke-width="${lv.type === "ob" ? 1 : 0}"/>
    <line x1="0" x2="${w}" y1="${y(lv.mid)}" y2="${y(lv.mid)}" stroke="${COL[lv.type]}" stroke-dasharray="2 3" opacity=".8"/>
    <line x1="0" x2="${w}" y1="${y(price)}" y2="${y(price)}" stroke="#E5E9E1" stroke-width="1"/>
    <text x="${w - 4}" y="${Math.max(10, y(price) - 3)}" fill="#E5E9E1" font-size="10" text-anchor="end" font-family="monospace">cours ${fx(price)}</text></svg>`;
}
function md(src) {
  const inline = t => esc(t).replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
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
    else if (!l.trim()) flush(); else { flush(); out.push(`<p>${inline(l)}</p>`); }
  }
  flush(); return out.join("");
}
function sectionIA(ticker, nom) {
  const r = D.top?.rapport; if (!r) return null;
  const lines = r.split("\n"), keys = [ticker, ticker.split(".")[0], nom].filter(Boolean).map(k => k.toLowerCase());
  let s = -1, lvl = 0;
  lines.forEach((l, i) => { const m = l.match(/^(#{1,4})\s+(.*)/); if (s < 0 && m && keys.some(k => m[2].toLowerCase().includes(k))) { s = i; lvl = m[1].length; } });
  if (s < 0) return null;
  let e = lines.length;
  for (let i = s + 1; i < lines.length; i++) { const m = lines[i].match(/^(#{1,4})\s/); if (m && m[1].length <= lvl) { e = i; break; } }
  return lines.slice(s, e).join("\n");
}

// ------------------------------------------------------------------ barre du haut
const MARKETS = [["US", "America/New_York", 570, 960], ["EU", "Europe/Paris", 540, 1050], ["CH", "Europe/Zurich", 540, 1050], ["JP", "Asia/Tokyo", 540, 930]];
function session(tz, o, c) {
  const p = new Intl.DateTimeFormat("en-GB", {timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false}).formatToParts(new Date());
  const g = k => p.find(x => x.type === k).value, wd = g("weekday"), m = +g("hour") * 60 + +g("minute");
  if (wd === "Sat" || wd === "Sun") return "closed";
  return m >= o && m < c ? "open" : m >= o - 60 && m < o ? "pre" : "closed";
}
function renderBar() {
  const s = D.scan, when = s ? new Date(s.genere_le).toLocaleString("fr-CH", {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"}) : "–";
  const ms = MARKETS.map(([n, tz, o, c]) => { const st = session(tz, o, c); return `<span title="${n} : ${st === "open" ? "ouvert" : st === "pre" ? "pré-ouverture" : "fermé"} (hors jours fériés)"><span class="dot ${st === "open" ? "on" : st === "pre" ? "pre" : ""}"></span> ${n}</span>`; }).join(" ");
  const nOpen = MARKETS.filter(([n, tz, o, c]) => session(tz, o, c) === "open").length;
  $("#bar").innerHTML = `
    <div class="grp"><span class="lbl">Sessions</span>${ms}</div>
    <div class="grp hide-s"><span class="lbl">Marchés</span><span class="mono">${nOpen ? nOpen + " ouverts" : "tous fermés"}</span></div>
    <div class="grp hide-s"><span class="lbl">Données</span><span class="dot ${s ? "on" : ""}"></span><span>${s ? "Yahoo · clôtures différées" : "aucune"}</span></div>
    <div class="grp"><input id="q" placeholder="Rechercher un actif…" value="${esc(pref("q", ""))}" list="assets" autocomplete="off">
      <datalist id="assets">${(s?.lignes || []).map(r => `<option value="${esc(r.ticker)}">${esc(r.nom)}</option>`).join("")}</datalist></div>
    <div class="grp"><span class="lbl hide-s">TF</span><div class="tfs">${TFS.map(t => `<button data-tf="${t}" class="${t === S.tf ? "on" : ""}">${t}</button>`).join("")}</div></div>
    <div class="grp"><span class="lbl hide-s">Dernier scan</span><span class="mono">${esc(when)}</span></div>
    <button class="btn mob" id="openpanel">Panneau</button>`;
  $("#q").oninput = e => { setPref("q", e.target.value); const r = row(e.target.value.toUpperCase()); if (r) { select(r.ticker); setPref("q", ""); e.target.value = ""; } else if (S.route === "scanner") renderCenter(); };
  $$("[data-tf]").forEach(b => b.onclick = () => { S.tf = b.dataset.tf; setPref("tf", S.tf); S.level = null; renderBar(); renderCenter(); renderPanel(); });
  const op = $("#openpanel"); if (op) op.onclick = () => $("#shell").classList.toggle("withpanel");
}

// ------------------------------------------------------------------ sélection partagée
async function select(t, lvlId = null) {
  S.ticker = t; setPref("ticker", t); S.asset = await loadAsset(t);
  S.level = lvlId ? allLevels().find(l => l.id === lvlId) || null : null;
  if (!["scanner", "chart", "matrix"].includes(S.route)) { location.hash = "chart"; return; }
  renderCenter(); renderPanel();
  $$("tr.r").forEach(tr => tr.classList.toggle("sel", tr.dataset.t === t));
}
function allLevels() { const n = S.asset?.niveaux || {}; return Object.values(n).flatMap(x => x.niveaux || []); }
function tfLevels(tf) { return (S.asset?.niveaux?.[tf]?.niveaux || []); }
function selectLevel(l) { S.level = l; if (l && l.tf !== S.tf) { S.tf = l.tf; setPref("tf", S.tf); renderBar(); renderCenter(); } else drawOverlay(); renderPanel(); }

// ------------------------------------------------------------------ graphique principal
let chart = null, series = null, ro = null, lines = [];
function chartHTML() {
  const a = S.asset, r = row(S.ticker);
  if (!a) return `<div class="empty">Choisis un actif dans le Market Scanner.</div>`;
  const show = pref("show", {demand: 1, supply: 1, liquidity: 1, ob: 1, fvg: 1, sr: 1});
  const st = a.niveaux?.[S.tf]?.structure;
  return `<div class="ahead"><span class="nm">${esc(a.nom)}</span><span class="chip">${esc(a.ticker)}</span>
     <span class="px">${fx(a.cours)}</span><span class="mono ${a.variation_1j_pct >= 0 ? "up" : "dn"}">${pc(a.variation_1j_pct, true, 2)} 1J</span>
     <span class="mut">${esc(a.devise || "")} · clôture ${esc(a.date_cours)}</span>${stb(a.statut)}
     <span class="mut">Structure ${S.tf} : <b style="color:var(--tx);font-weight:500">${esc(st || "–")}</b></span>
     <span class="mut">QD Score <b class="mono" style="color:var(--tx)">${a.score}</b></span></div>
   <div class="chartbar"><div class="tfs">${TFS.map(t => `<button data-ctf="${t}" class="${t === S.tf ? "on" : ""}" ${a.bougies?.[t]?.length ? "" : "disabled"}>${t}</button>`).join("")}</div>
     ${[["demand", "Demand"], ["supply", "Supply"], ["liquidity", "Liquidity"], ["ob", "Order blocks"], ["fvg", "FVG"], ["sr", "S/R & MM200"]].map(([k, l]) =>
       `<label><input type="checkbox" data-show="${k}" ${show[k] ? "checked" : ""}><i style="display:inline-block;width:9px;height:9px;background:${k === "sr" ? "#A4AAA1" : COL[k]};opacity:.8"></i>${l}</label>`).join("")}
     <span class="mut" style="margin-left:auto">Clique une zone pour l'analyser${S.tf !== "1D" ? " · heures UTC" : ""}</span></div>
   <div id="chart"><canvas id="ov"></canvas></div>`;
}
function visibleLevels() {
  const show = pref("show", {demand: 1, supply: 1, liquidity: 1, ob: 1, fvg: 1, sr: 1});
  return tfLevels(S.tf).filter(l => (["support", "resistance", "neutre"].includes(l.type) ? show.sr : show[l.type]) && l.statut !== "invalidée");
}
function mountChart() {
  if (chart) { chart.remove(); chart = null; }
  if (ro) { ro.disconnect(); ro = null; }
  const el = $("#chart"), a = S.asset;
  if (!el || !a || !window.LightweightCharts) return;
  $$("[data-ctf]").forEach(b => b.onclick = () => { S.tf = b.dataset.ctf; setPref("tf", S.tf); S.level = null; renderBar(); renderCenter(); renderPanel(); });
  $$("[data-show]").forEach(c => c.onchange = () => { const s = pref("show", {demand: 1, supply: 1, liquidity: 1, ob: 1, fvg: 1, sr: 1}); s[c.dataset.show] = c.checked ? 1 : 0; setPref("show", s); mountChart(); });
  const C = LightweightCharts;
  chart = C.createChart(el, {width: el.clientWidth, height: el.clientHeight,
    layout: {background: {color: "#101310"}, textColor: "#929A90", fontFamily: "Geist Mono, JetBrains Mono, SF Mono, Menlo, monospace", fontSize: 11},
    grid: {vertLines: {color: "#171c17"}, horzLines: {color: "#1a1f1a"}}, rightPriceScale: {borderColor: "#303830"},
    timeScale: {borderColor: "#303830", timeVisible: S.tf !== "1D", secondsVisible: false}, crosshair: {mode: C.CrosshairMode.Normal}});
  series = chart.addCandlestickSeries({upColor: "#83B58D", downColor: "#C77D78", borderVisible: false, wickUpColor: "#83B58D", wickDownColor: "#C77D78", priceLineColor: "#E5E9E1"});
  const raw = a.bougies?.[S.tf] || [];
  series.setData(raw.map(b => ({time: b[0], open: b[1], high: b[2], low: b[3], close: b[4]})));
  const vol = chart.addHistogramSeries({priceFormat: {type: "volume"}, priceScaleId: "vol"});
  vol.priceScale().applyOptions({scaleMargins: {top: .85, bottom: 0}});
  vol.setData(raw.map(b => ({time: b[0], value: b[5], color: b[4] >= b[1] ? "rgba(131,181,141,.18)" : "rgba(199,125,120,.18)"})));
  if (S.tf === "1D") {
    const mk = [];
    const first = raw[0]?.[0];
    if (a.date_plus_haut >= first) mk.push({time: a.date_plus_haut, position: "aboveBar", color: "#E5E9E1", shape: "arrowDown", text: "52W"});
    if (a.date_creux >= first) mk.push({time: a.date_creux, position: "belowBar", color: "#83B58D", shape: "arrowUp", text: "DIP " + pc(a.baisse_au_creux_pct)});
    series.setMarkers(mk.sort((x, y) => (x.time < y.time ? -1 : 1)));
  }
  axisLabels();
  chart.timeScale().fitContent();
  if (S.tf !== "1D") chart.timeScale().setVisibleLogicalRange({from: Math.max(0, raw.length - 160), to: raw.length + 5});
  chart.timeScale().subscribeVisibleLogicalRangeChange(() => requestAnimationFrame(drawOverlay));
  chart.subscribeCrosshairMove(() => requestAnimationFrame(drawOverlay));
  chart.subscribeClick(p => {
    if (!p.point) return;
    const price = series.coordinateToPrice(p.point.y); if (price == null) return;
    const tol = (a.niveaux?.[S.tf]?.atr || price * 0.005) * 0.15;
    const hits = visibleLevels().filter(l => price >= l.bas - tol && price <= l.haut + tol).sort((x, y) => (x.haut - x.bas) - (y.haut - y.bas));
    selectLevel(hits[0] || null);
  });
  ro = new ResizeObserver(() => { if (chart) { chart.applyOptions({width: el.clientWidth, height: el.clientHeight}); requestAnimationFrame(drawOverlay); } });
  ro.observe(el);
  setTimeout(drawOverlay, 30);
}
function axisLabels() {
  lines.forEach(l => series.removePriceLine(l)); lines = [];
  const C = LightweightCharts, a = S.asset, lv = visibleLevels();
  // un libellé par niveau important, regroupés quand ils se chevauchent (moins de 0,6 % d'écart)
  const imp = lv.filter(l => ["support", "resistance", "neutre"].includes(l.type) || (l.score || 0) >= 55 || l === S.level)
    .map(l => ({p: l.mid, t: l.label || `${{demand: "DEM", supply: "SUP", liquidity: "LIQ", ob: "OB", fvg: "FVG"}[l.type] || l.type}`, c: COL[l.type], line: ["support", "resistance", "neutre"].includes(l.type)}))
    .sort((x, y) => x.p - y.p);
  const groups = [];
  imp.forEach(x => { const g = groups[groups.length - 1]; if (g && Math.abs(x.p - g.p) / g.p < 0.006) { g.t.push(x.t); g.n++; g.p = (g.p * (g.n - 1) + x.p) / g.n; g.line = g.line || x.line; } else groups.push({p: x.p, t: [x.t], c: x.c, n: 1, line: x.line}); });
  groups.forEach(g => lines.push(series.createPriceLine({price: g.p, color: g.c, lineWidth: 1, lineStyle: C.LineStyle.Solid, lineVisible: g.line, axisLabelVisible: true, title: [...new Set(g.t)].join("+")})));
  const key = tfLevels(S.tf).find(l => l.type === "demand" && l.invalidation && l.statut !== "invalidée" && l.haut <= a.cours * 1.005);
  if (key) lines.push(series.createPriceLine({price: key.invalidation, color: "#C77D78", lineWidth: 1, lineStyle: C.LineStyle.Dashed, axisLabelVisible: true, title: "INV"}));
}
function drawOverlay() {
  const cv = $("#ov"), el = $("#chart");
  if (!cv || !chart || !series) return;
  const dpr = window.devicePixelRatio || 1, W = el.clientWidth, H = el.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px";
  const g = cv.getContext("2d"); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
  const ts = chart.timeScale(), right = W - chart.priceScale("right").width();
  const raw = S.asset.bougies?.[S.tf] || [], first = raw[0]?.[0];
  g.save(); g.beginPath(); g.rect(0, 0, right, H - 26); g.clip();
  for (const l of visibleLevels()) {
    if (["support", "resistance", "neutre"].includes(l.type)) continue;
    const y1 = series.priceToCoordinate(l.haut), y2 = series.priceToCoordinate(l.bas);
    if (y1 == null || y2 == null) continue;
    let t0 = l.cree == null || l.cree < first ? first : l.cree;
    let x1 = ts.timeToCoordinate(t0); if (x1 == null) x1 = 0;
    const h = Math.max(l.type === "liquidity" ? 2 : 3, y2 - y1), sel = S.level && S.level.id === l.id;
    const c = COL[l.type];
    g.globalAlpha = 1;
    if (l.type === "ob") { g.strokeStyle = c; g.globalAlpha = sel ? .95 : .55; g.lineWidth = 1; g.strokeRect(x1 + .5, y1 + .5, right - x1, h); g.globalAlpha = sel ? .9 : .6;
      g.fillStyle = c; g.font = "10px monospace"; g.fillText("OB " + l.tf, x1 + 4, y1 + 11); }
    else { g.fillStyle = c; g.globalAlpha = l.type === "liquidity" ? (sel ? .9 : .55) : (sel ? .38 : l.type === "fvg" ? .12 : .2); g.fillRect(x1, y1, right - x1, h);
      if (sel) { g.globalAlpha = .95; g.strokeStyle = c; g.strokeRect(x1 + .5, y1 + .5, right - x1, h); } }
    if (l.type === "liquidity" && l.sweep) { const xs = ts.timeToCoordinate(l.sweep); if (xs != null) { g.globalAlpha = .9; g.fillStyle = c; g.font = "10px monospace"; g.fillText("sweep", xs - 14, y1 - 3); } }
  }
  g.restore();
}

// ------------------------------------------------------------------ panneau intelligence
function trendAlign(l, st) {
  if (!st) return ["–", 0];
  const bull = /Haussi|CHoCH haussier/.test(st), bear = /Baissi|CHoCH baissier/.test(st);
  const want = ["demand", "support"].includes(l.type) || l.sens === "haussier" || l.cote === "sell-side";
  if (want && bull || !want && bear) return ["aligné (" + st + ")", 1];
  if (st === "Range") return ["neutre (range)", .5];
  return ["contre-tendance (" + st + ")", 0];
}
function explain(l, a) {
  const tfn = {"1D": "journalier", "4H": "4 heures", "1H": "1 heure", "15M": "15 minutes"}[l.tf];
  if (l.type === "demand" || l.type === "supply") {
    const up = (l.reactions || []).map(x => x.hausse_21j), dn = (l.reactions || []).map(x => x.baisse_21j);
    return `Le prix a réagi ${l.tests} fois entre ${fx(l.bas)} et ${fx(l.haut)} en ${tfn} (${esc(l.role)})${l.touches_hebdo ? `, dont ${l.touches_hebdo} touches visibles en hebdomadaire` : ""}${l.mm200 ? ", au niveau de la MM200" : ""}.`
      + (up.length ? ` Après chaque touche : ${l.type === "demand" ? `hausse moyenne ${pc(avg(up))}` : `baisse moyenne ${pc(avg(dn))}`} sur la fenêtre suivante.` : "");
  }
  if (l.type === "liquidity") return `${l.tests} ${l.cote === "buy-side" ? "plus hauts" : "plus bas"} quasi égaux en ${tfn} : des ordres stop s'y accumulent probablement. ${l.statut === "balayée" ? "Le niveau vient d'être balayé (mèche au-delà, clôture revenue), signe possible d'absorption." : "Le niveau n'a pas encore été pris."}`;
  if (l.type === "ob") return `Dernière bougie ${l.sens === "haussier" ? "baissière avant un départ haussier" : "haussière avant un départ baissier"} d'au moins 1,5 ATR qui a cassé la structure en ${tfn}. Aucune clôture ne l'a traversé depuis ; ${l.tests ? `retesté ${l.tests} fois.` : "pas encore retesté."}`;
  if (l.type === "fvg") return `Déséquilibre ${l.sens} de 3 bougies en ${tfn} : le prix a sauté ${fx(l.bas)}–${fx(l.haut)} sans échange. ${l.statut === "ouvert" ? "Encore ouvert." : "Partiellement comblé."}`;
  return `${esc(l.label || TYPE[l.type])} à ${fx(l.mid)}.`;
}
function invalid(l) {
  if (l.type === "demand") return `Clôture hebdomadaire sous ${fx(l.invalidation ?? l.bas * 0.98)} (bas de zone −2 %).`;
  if (l.type === "supply") return `Clôtures nettes au-dessus de ${fx(l.haut * 1.02)}.`;
  if (l.type === "ob") return l.sens === "haussier" ? `Clôture sous ${fx(l.bas)}.` : `Clôture au-dessus de ${fx(l.haut)}.`;
  if (l.type === "fvg") return l.sens === "haussier" ? `Comblement complet : passage sous ${fx(l.bas)}.` : `Comblement complet : passage au-dessus de ${fx(l.haut)}.`;
  if (l.type === "liquidity") return `Clôture au-delà de ${fx(l.cote === "buy-side" ? l.bas : l.haut)} (liquidité prise).`;
  return "–";
}
function levelPanel(l, a) {
  const st = a.niveaux?.[l.tf]?.structure, [ta, tav] = trendAlign(l, st);
  const liqConf = allLevels().some(w => w !== l && w.type === "liquidity" && w.bas <= l.haut * 1.003 && l.bas <= w.haut * 1.003);
  const up = (l.reactions || []).map(x => l.type === "supply" ? x.baisse_21j : x.hausse_21j);
  const crit = [["Score du niveau", (l.score || 0) / 100, `${l.score ?? "–"}`], ["Volume relatif (actif)", Math.min(1, (a.volume_relatif || 0) / 2), a.volume_relatif ? fx(a.volume_relatif) + "×" : "–"],
    ["Alignement tendance", tav, tav === 1 ? "oui" : tav ? "neutre" : "non"], ["Confluence liquidité", liqConf ? 1 : 0, liqConf ? "oui" : "non"],
    ["Similarité historique", Math.min(1, up.length / 6), up.length ? `${up.length} réactions` : "–"], ["Accord multi-TF", (l.confluence || []).length / 3, (l.confluence || []).join(" ") || "aucun"]];
  const ia = sectionIA(a.ticker, a.nom);
  return `<div class="sec"><h3>Identification <button class="btn" id="back">← actif</button></h3>
    <div class="kv"><span>Zone ID</span><b>${esc(l.id)}</b><span>Actif</span><b>${esc(a.ticker)}</b><span>Type</span><b style="color:${COL[l.type]}">${esc(TYPE[l.type])}${l.sens ? " " + esc(l.sens) : ""}${l.cote ? " " + esc(l.cote) : ""}</b>
      <span>Timeframe</span><b>${l.tf}</b><span>Borne haute</span><b>${fx(l.haut)}</b><span>Milieu</span><b>${fx(l.mid)}</b><span>Borne basse</span><b>${fx(l.bas)}</b>
      <span>Force</span><b>${esc(l.force || "–")}</b><span>Statut</span><b>${esc(l.statut)}</b></div>
    <div style="margin-top:8px">${zoneGlyph(l, a.cours)}</div></div>
  <div class="sec"><h3>Analyse qualité <span class="mono" style="color:var(--tx);font-size:16px">${l.score ?? "–"}<span class="mut" style="font-size:11px">/100</span></span></h3>
    <div class="gauge"><b style="width:${l.score || 0}%"></b></div>
    <div class="crit">${crit.map(([n, v, t]) => `<div><span class="mut">${n}</span><i><b style="width:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%"></b></i><span class="mono">${esc(t)}</span></div>`).join("")}</div>
    <p class="note">Tendance ${l.tf} : ${esc(ta)}. Score = règle fixe (solidité, confluence), pas une probabilité.</p></div>
  <div class="sec"><h3>Historique de la zone</h3>
    <div class="kv"><span>Détectée depuis</span><b>${typeof l.cree === "number" ? new Date(l.cree * 1000).toISOString().slice(0, 16).replace("T", " ") : esc(l.cree || "–")}</b>
      <span>Tests précédents</span><b>${l.tests ?? "–"}</b><span>Toujours valide</span><b>${l.statut === "invalidée" ? "non" : "oui"}</b></div>
    ${up.length ? `<div style="margin-top:8px">${bars(up, 300, 40)}</div><div class="note">${l.type === "supply" ? "Baisse" : "Hausse"} max après chaque test (${l.tf === "1D" ? "21 séances" : "fenêtre courte"}) · moyenne ${pc(avg(up))}</div>` : ""}</div>
  <div class="sec"><h3>Interprétation</h3><div class="ai"><p>${explain(l, a)}</p>${ia ? `<div style="border-top:1px solid var(--bd);padding-top:8px">${md(ia)}<p class="note">Analyse IA du ${esc(D.top.date)}.</p></div>` : ""}</div></div>
  <div class="sec"><h3>Invalidation</h3><div class="ai">${invalid(l)}</div></div>
  ${alertForm(a, l)}`;
}
function alertForm(a, l) {
  const pxv = l ? (l.type === "demand" ? l.haut : l.mid) : a.zone_sous_cours?.haut || a.cours;
  return `<div class="sec"><h3>Créer une alerte</h3>
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><select id="asens" class="inp" style="width:auto"><option value="sous">sous</option><option value="au-dessus">au-dessus</option></select>
      <input id="aprix" class="inp" value="${pxv ? (+pxv).toFixed(2) : ""}"><button class="btn pri" id="acreate">Créer</button></div>
    <p class="note">Ouvre une issue GitHub pré-remplie : valide-la. Chaque soir, Bastion compare la clôture et t'envoie une notification ntfy, puis ferme l'issue.</p></div>`;
}
function bindAlert(a) {
  const b = $("#acreate"); if (!b) return;
  b.onclick = () => {
    const prix = ($("#aprix").value || "").replace(",", "."), sens = $("#asens").value;
    if (!prix || isNaN(+prix)) return;
    const title = `[ALERTE] ${a.ticker} ${sens} ${prix}`;
    const body = `Alerte créée depuis Bastion.\n\n${a.nom} (${a.ticker}) : notification quand la clôture passe ${sens} ${prix}.${S.level ? `\nNiveau : ${S.level.id} (${S.level.bas}–${S.level.haut})` : ""}`;
    window.open(`https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`, "_blank");
  };
}
function assetPanel(a) {
  const sd = a.score_detail || {}, r = row(a.ticker) || {};
  const labels = {zone: ["Solidité zone", 30], retracement: ["Retracement", 20], baisse_relative: ["Baisse vs marché", 15], proximite: ["Proximité", 15], price_action: ["Price action", 10], multi_timeframe: ["Multi-timeframe", 5], mm200: ["MM200", 5]};
  const near = TFS.map(tf => { const lv = tfLevels(tf).filter(l => l.statut !== "invalidée" && !["support", "resistance", "neutre"].includes(l.type));
    const below = lv.filter(l => l.haut <= a.cours * 1.002).sort((x, y) => y.haut - x.haut)[0], above = lv.filter(l => l.bas >= a.cours * 0.998).sort((x, y) => x.bas - y.bas)[0];
    return {tf, st: a.niveaux?.[tf]?.structure, below, above}; });
  const ia = sectionIA(a.ticker, a.nom);
  const z = a.zone_sous_cours;
  return `<div class="sec"><h3>${esc(a.nom)} <button class="star ${favs().has(a.ticker) ? "on" : ""}" id="pfav">★</button></h3>
    <div class="kv"><span>Cours</span><b>${fx(a.cours)} ${esc(a.devise || "")}</b><span>Variation 1J</span><b class="${a.variation_1j_pct >= 0 ? "up" : "dn"}">${pc(a.variation_1j_pct, true, 2)}</b>
      <span>Plus haut 52 s.</span><b>${fx(a.plus_haut_52s)}</b><span>Baisse au creux</span><b>${pc(a.baisse_au_creux_pct)}</b>
      <span>S&P / secteur (même période)</span><b>${pc(a.sp500_meme_periode_pct)} / ${pc(a.secteur_meme_periode_pct)}</b>
      <span>Statut</span><b>${stb(a.statut)}</b>${r.rang_top10 ? `<span>Top 10 IA</span><b>n° ${r.rang_top10}</b>` : ""}</div></div>
  <div class="sec"><h3>Quality Dip Score <span class="mono" style="color:var(--tx);font-size:16px">${a.score}<span class="mut" style="font-size:11px">/100</span></span></h3>
    <div class="gauge"><b style="width:${a.score}%"></b></div>
    <div class="crit">${Object.entries(labels).map(([k, [l, m]]) => `<div><span class="mut">${l}</span><i><b style="width:${(sd[k] || 0) / m * 100}%"></b></i><span class="mono">${sd[k] ?? 0}/${m}</span></div>`).join("")}</div>
    <p class="note">Critères mesurables, pondérations fixées à l'avance (${esc(a.score_version)}). Ce n'est pas une probabilité de réussite.</p></div>
  <div class="sec"><h3>Accord multi-timeframe</h3>
    <table class="t"><thead><tr><th>TF</th><th>Structure</th><th class="n">Sous</th><th class="n">Dessus</th></tr></thead><tbody>
    ${near.map(n => `<tr class="r" data-lv="${n.below?.id || ""}"><td class="mono">${n.tf}</td><td>${esc(n.st || "–")}</td>
      <td class="n" style="color:${n.below ? COL[n.below.type] : ""}">${n.below ? fx(n.below.haut) : "–"}</td><td class="n" style="color:${n.above ? COL[n.above.type] : ""}">${n.above ? fx(n.above.bas) : "–"}</td></tr>`).join("")}</tbody></table></div>
  <div class="sec"><h3>Confluence & invalidation</h3><div class="kv">
    <span>Zone clé (1D)</span><b>${z ? `${fx(z.bas)}–${fx(z.haut)}` : "aucune"}</b><span>Touches</span><b>${z ? `${z.touches} (${z.touches_hebdo} hebdo)` : "–"}</b>
    <span>Distance</span><b>${pc(a.distance_zone_sous_cours_pct, false)}</b><span>Confluence TF</span><b>${esc((r.zone_cle_confluence || []).join(" ") || "–")}</b>
    <span>Volume relatif 20/100 j</span><b>${a.volume_relatif ? fx(a.volume_relatif) + "×" : "–"}</b><span>Invalidation</span><b class="dn">${z ? fx(z.invalidation) : "–"}</b></div></div>
  <div class="sec"><h3>Interprétation IA</h3><div class="ai">${ia ? md(ia) + `<p class="note">Rapport du ${esc(D.top.date)}.</p>` : `<p class="mut">Pas dans le dernier rapport IA. Clique une zone du graphique pour sa lecture détaillée.</p>`}</div></div>
  ${alertForm(a, null)}`;
}
function renderPanel() {
  const el = $("#panel"), a = S.asset;
  if (!a) { el.innerHTML = `<div class="sec"><h3>Intelligence</h3><p class="mut">Sélectionne un actif.</p></div>`; return; }
  el.innerHTML = S.level ? levelPanel(S.level, a) : assetPanel(a);
  const b = $("#back"); if (b) b.onclick = () => { S.level = null; drawOverlay(); renderPanel(); };
  const f = $("#pfav"); if (f) f.onclick = () => { toggleFav(a.ticker); renderPanel(); };
  $$("#panel tr[data-lv]").forEach(tr => tr.onclick = () => { const l = allLevels().find(x => x.id === tr.dataset.lv); if (l) selectLevel(l); });
  bindAlert(a);
}

// ------------------------------------------------------------------ vues
function scannerTable(rows, compact) {
  const f = favs(), sort = pref("sort", "score");
  const th = (k, l, cls = "") => `<th class="${cls}" data-s="${k}">${l}${sort === k ? " ▾" : ""}</th>`;
  return `<table class="t"><thead><tr><th></th>${th("nom", "Actif")}<th class="hm">90 j</th>${th("cours", "Prix", "n")}${th("var", "1J", "n")}<th class="hm">Structure</th>
    ${th("score", "QD Score")}<th class="n hm">Demand</th><th class="n hm">Supply</th>${th("distance", "Dist.", "n")}<th>Statut</th></tr></thead><tbody>
  ${rows.map(r => `<tr class="r ${r.ticker === S.ticker ? "sel" : ""}" data-t="${esc(r.ticker)}">
    <td><button class="star ${f.has(r.ticker) ? "on" : ""}" data-f="${esc(r.ticker)}">★</button></td>
    <td class="nm"><b>${esc(r.nom)}</b><small>${esc(r.ticker)}</small>${r.rang_top10 ? ` <span class="chip" style="color:var(--liq)">#${r.rang_top10}</span>` : ""}</td>
    <td class="hm">${spark(r.spark, 96, 22, r.zone_bas != null ? [r.zone_bas, r.zone_haut] : null)}</td>
    <td class="n">${fx(r.cours)}</td><td class="n ${r.variation_1j_pct >= 0 ? "up" : "dn"}">${pc(r.variation_1j_pct, true, 2)}</td>
    <td class="hm">${esc(r.structure || "–")}</td>
    <td><div class="qs"><i><b style="width:${r.score}%"></b></i>${r.score}</div></td>
    <td class="n hm" style="color:var(--dem)">${r.zone_bas != null ? `${fx(r.zone_bas)}–${fx(r.zone_haut)}` : "–"}</td>
    <td class="n hm" style="color:var(--sup)">${r.supply_bas != null ? `${fx(r.supply_bas)}–${fx(r.supply_haut)}` : "–"}</td>
    <td class="n">${r.distance_zone_sous_cours_pct == null ? "–" : fx(r.distance_zone_sous_cours_pct, 1) + "%"}</td><td>${stb(r.statut)}</td></tr>`).join("")}
  </tbody></table>${rows.length ? "" : '<p class="empty">Aucun actif ne correspond.</p>'}`;
}
function filteredRows() {
  const s = D.scan; if (!s) return [];
  const minS = pref("minScore", 0), reg = pref("region", "Tous"), stat = pref("statut", "Tous"), mtf = pref("mtf", 0), onlyFav = pref("onlyFav", false);
  const q = (pref("q", "") || "").toLowerCase(), f = favs(), sort = pref("sort", "score");
  let rows = s.lignes.filter(r => r.score >= minS && (reg === "Tous" || r.region === reg) && (stat === "Tous" || r.statut === stat)
    && (!mtf || (r.zone_cle_confluence || []).length + 1 >= mtf) && (!onlyFav || f.has(r.ticker)) && (!q || (r.nom + " " + r.ticker).toLowerCase().includes(q)));
  const key = {score: r => -r.score, distance: r => r.distance_zone_sous_cours_pct ?? 999, nom: r => r.nom, cours: r => -r.cours, var: r => r.variation_1j_pct ?? 0}[sort] || (r => -r.score);
  return rows.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}
function vScanner() {
  if (!D.scan) return `<div class="empty">Aucune donnée : le premier scan n'a pas encore tourné.</div>`;
  const seg = (k, vals, cur) => `<div class="seg">${vals.map(v => `<button data-k="${k}" data-v="${esc(v[0])}" class="${String(v[0]) === String(cur) ? "on" : ""}">${esc(v[1])}</button>`).join("")}</div>`;
  const rows = filteredRows();
  return `<div class="split"><div class="top">
    <div class="filters">${seg("region", [["Tous", "Tous"], ["Suisse", "CH"], ["Europe", "EU"], ["US", "US"], ["Japon", "JP"]], pref("region", "Tous"))}
      ${seg("statut", [["Tous", "Tous statuts"], ["In Zone", "In Zone"], ["Near Zone", "Near"], ["Emerging", "Emerging"], ["Invalidated", "Invalidated"]], pref("statut", "Tous"))}
      ${seg("mtf", [[0, "Toutes TF"], [2, "≥2 TF"], [3, "≥3 TF"]], pref("mtf", 0))}
      <label class="mut">Score ≥ <input type="range" id="minS" min="0" max="90" step="5" value="${pref("minScore", 0)}"> <span class="mono" id="minSv">${pref("minScore", 0)}</span></label>
      <label class="mut"><input type="checkbox" id="fav" ${pref("onlyFav", false) ? "checked" : ""}> Favoris</label>
      <span class="mut mono" style="margin-left:auto">${rows.length}/${D.scan.lignes.length}</span></div>
    ${scannerTable(rows)}</div>
    <div class="chartwrap">${chartHTML()}</div></div>`;
}
function vChart() { return `<div class="chartwrap" style="flex:1">${chartHTML()}</div>`; }
function vMatrix() {
  const a = S.asset;
  if (!a) return `<div class="empty">Choisis un actif.</div>`;
  const price = a.cours, lv = TFS.map(tf => ({tf, l: tfLevels(tf).filter(l => l.statut !== "invalidée" && !["support", "resistance", "neutre"].includes(l.type))}));
  const all = lv.flatMap(x => x.l).filter(l => Math.abs(l.mid / price - 1) < 0.2);
  if (!all.length) return `<div class="empty">Pas de niveaux multi-timeframe pour cet actif.</div>${`<div class="chartwrap">${chartHTML()}</div>`}`;
  let lo = Math.min(price, ...all.map(l => l.bas)) * 0.995, hi = Math.max(price, ...all.map(l => l.haut)) * 1.005;
  const W = 900, H = 420, L = 70, cw = (W - L - 140) / 4, y = v => 10 + (hi - v) / (hi - lo) * (H - 20);
  // confluence : nombre de TF couvrant chaque tranche de prix
  const N = 70, buckets = [...Array(N)].map((_, i) => { const p0 = lo + (hi - lo) * i / N, p1 = lo + (hi - lo) * (i + 1) / N;
    return {p0, p1, n: new Set(all.filter(l => l.bas <= p1 && l.haut >= p0).map(l => l.tf)).size}; });
  let svg = `<svg class="mx" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" font-family="Geist Mono, monospace" font-size="10">`;
  for (let i = 0; i <= 6; i++) { const v = lo + (hi - lo) * i / 6; svg += `<line x1="${L}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" stroke="#1c221c"/><text x="${L - 6}" y="${y(v) + 3}" fill="#929A90" text-anchor="end">${fx(v)}</text>`; }
  lv.forEach(({tf, l}, k) => {
    const x = L + k * cw + 6;
    svg += `<text x="${x + cw / 2 - 6}" y="${H - 1}" fill="${tf === S.tf ? "#E5E9E1" : "#929A90"}" text-anchor="middle" data-mtf="${tf}" style="cursor:pointer">${tf}</text>`;
    svg += `<rect x="${x}" y="8" width="${cw - 12}" height="${H - 24}" fill="${tf === S.tf ? "#151915" : "transparent"}" stroke="#222922" data-mtf="${tf}" style="cursor:pointer"/>`;
    l.filter(z => z.haut >= lo && z.bas <= hi).forEach(z => {
      const y1 = y(z.haut), h = Math.max(2.5, y(z.bas) - y1), conf = (z.confluence || []).length, sel = S.level?.id === z.id;
      svg += `<rect data-lid="${esc(z.id)}" x="${x + 2}" y="${y1}" width="${cw - 16}" height="${h}" fill="${COL[z.type]}" fill-opacity="${z.type === "ob" ? .08 : .22 + conf * .12}"
        stroke="${COL[z.type]}" stroke-opacity="${sel ? 1 : z.type === "ob" ? .7 : .35}" stroke-width="${sel ? 1.5 : 1}" style="cursor:pointer"><title>${esc(z.id)} · ${TYPE[z.type]} ${fx(z.bas)}–${fx(z.haut)} · score ${z.score ?? "–"} · TF confluents : ${(z.confluence || []).join(" ") || "aucun"}</title></rect>`;
      if (conf) svg += `<circle cx="${x + cw - 20}" cy="${y1 + h / 2}" r="${2 + conf}" fill="${COL[z.type]}" pointer-events="none"/>`;
    });
  });
  const cx = L + 4 * cw + 14;
  svg += `<text x="${cx + 50}" y="${H - 1}" fill="#929A90" text-anchor="middle">confluence</text>`;
  buckets.forEach(b => { if (b.n) svg += `<rect x="${cx}" y="${y(b.p1)}" width="${b.n * 28}" height="${Math.max(1, y(b.p0) - y(b.p1))}" fill="${b.n >= 3 ? "#83B58D" : b.n === 2 ? "#D6B46E" : "#303830"}" opacity=".85"/>`; });
  svg += `<line x1="${L}" x2="${W - 10}" y1="${y(price)}" y2="${y(price)}" stroke="#E5E9E1" stroke-dasharray="4 3"/><text x="${W - 12}" y="${y(price) - 4}" fill="#E5E9E1" text-anchor="end">cours ${fx(price)}</text></svg>`;
  const iso = all.filter(z => !(z.confluence || []).length).length, multi = all.filter(z => (z.confluence || []).length >= 1).length;
  const close = all.filter(z => Math.abs(z.mid / price - 1) < 0.02).length;
  return `<div class="ahead"><span class="nm">${esc(a.nom)}</span><span class="chip">${esc(a.ticker)}</span><span class="lbl">Level Matrix</span>
      <span class="mut">${multi} niveaux confluents · ${iso} isolés · ${close} à moins de 2 % du cours</span>
      <span class="legend" style="margin-left:auto"><span><i style="background:#83B58D"></i>3+ TF</span><span><i style="background:#D6B46E"></i>2 TF</span><span><i style="background:#303830"></i>1 TF</span></span></div>
    <div class="mxwrap">${svg}</div><div class="chartwrap">${chartHTML()}</div>`;
}
function vOverview() {
  const s = D.scan;
  if (!s) return `<div class="empty">Aucune donnée : le premier scan n'a pas encore tourné.</div>`;
  const t = D.top, l = t?.listes?.top10 || [], byT = Object.fromEntries(s.lignes.map(r => [r.ticker, r]));
  const pert = s.lignes.filter(r => r.score >= 60).length, f = [s.nb_analyses, s.nb_dips, pert, s.nb_prioritaires];
  const pos = D.positions?.lignes || [], al = D.alertes || [], perso = D.perso || [];
  return `<div class="tiles">
    <div class="tile"><div class="lbl">Marchés analysés</div><div class="v">${s.nb_analyses}</div></div>
    <div class="tile"><div class="lbl">Quality Dips</div><div class="v">${s.nb_dips}</div></div>
    <div class="tile"><div class="lbl">Configurations ≥ 60</div><div class="v">${pert}</div></div>
    <div class="tile"><div class="lbl">Prioritaires</div><div class="v">${s.nb_prioritaires}</div></div>
    <div class="tile"><div class="lbl">Scan thousands, reveal few</div><div class="funnel">${f.map(v => `<div style="height:100%"><b style="height:${v / f[0] * 100}%"></b></div>`).join("")}</div></div></div>
  <div class="sec" style="background:var(--bg2)"><h3>Top 10 du jour ${t ? `· IA · ${esc(t.date)} <a href="#rapport" class="btn">Rapport complet</a>` : ""}</h3>
    ${l.length ? `<table class="t"><thead><tr><th>#</th><th>Actif</th><th class="hm">90 j · zone</th><th class="n">Prix</th><th class="n">1J</th><th>QD</th><th class="n">Dist.</th><th>Statut</th><th class="hm">Pourquoi</th></tr></thead><tbody>
      ${l.map((x, i) => { const r = byT[x.ticker] || {}; return `<tr class="r" data-t="${esc(x.ticker)}"><td class="mono">${x.rang || i + 1}${x.mouvement && x.mouvement !== "=" ? ` <span class="mut">${esc(x.mouvement)}</span>` : ""}</td>
        <td class="nm"><b>${esc(x.nom || r.nom || x.ticker)}</b><small>${esc(x.ticker)}</small></td><td class="hm">${spark(r.spark, 110, 24, r.zone_bas != null ? [r.zone_bas, r.zone_haut] : null)}</td>
        <td class="n">${fx(r.cours)}</td><td class="n ${r.variation_1j_pct >= 0 ? "up" : "dn"}">${pc(r.variation_1j_pct, true, 2)}</td><td><div class="qs"><i><b style="width:${r.score || 0}%"></b></i>${r.score ?? "–"}</div></td>
        <td class="n">${r.distance_zone_sous_cours_pct == null ? "–" : fx(r.distance_zone_sous_cours_pct, 1) + "%"}</td><td>${r.statut ? stb(r.statut) : ""}</td><td class="hm mut" style="white-space:normal;max-width:360px">${esc(x.pourquoi || "")}</td></tr>`; }).join("")}</tbody></table>`
      : `<p class="note">${t ? "Claude n'a retenu aucun titre." : "Le Top 10 IA apparaît après le premier passage de Claude (chaque soir de semaine, 23h30). Il faut la clé API dans les secrets du repo."}</p>`}</div>
  <div class="grid2">
    <div class="sec" style="border-right:1px solid var(--bd)"><h3>Positions</h3>${pos.length ? `<table class="t"><tbody>${pos.map(p => { const pr = p.cours && p.prix_entree ? (p.cours / p.prix_entree - 1) * 100 : null;
      return `<tr class="r" data-t="${esc(p.ticker)}"><td class="nm"><b>${esc(p.ticker)}</b><small>${p.investi_chf || 0} CHF</small></td><td class="n">${fx(p.cours)}</td><td class="n ${pr >= 0 ? "up" : "dn"}">${pc(pr)}</td><td class="mut" style="white-space:normal">${(p.alertes || []).map(esc).join("<br>")}</td></tr>`; }).join("")}</tbody></table>`
      : `<p class="note">Aucune position. Ajoute-les dans <a style="color:var(--fvg)" href="https://github.com/${REPO}/edit/main/data/positions.json" target="_blank">data/positions.json</a>.</p>`}</div>
    <div class="sec"><h3>Alertes</h3>${perso.length ? perso.map(x => `<div class="note"><span class="mono" style="color:var(--liq)">●</span> ${esc(x.ticker)} ${esc(x.sens)} ${fx(x.prix)} · dernier ${fx(x.dernier_cours)} · <a href="${esc(x.url)}" target="_blank">#${x.numero}</a></div>`).join("") : ""}
      ${al.slice(0, 12).map(x => `<div class="note"><span class="mono">${esc(x.date.slice(5))}</span> · <a href="#" data-t="${esc(x.ticker)}" style="color:var(--tx)">${esc(x.nom)}</a> · ${esc(x.texte)}</div>`).join("") || '<p class="note">Aucune alerte récente.</p>'}</div></div>`;
}
function vWatchlist() {
  const f = favs(), s = D.scan;
  const top = (D.top?.listes?.top10 || []).map(x => x.ticker), pos = (D.positions?.lignes || []).map(p => p.ticker);
  const set = [...new Set([...f, ...pos, ...top])];
  if (!s) return `<div class="empty">Aucune donnée.</div>`;
  const rows = set.map(t => row(t)).filter(Boolean);
  return `<div class="sec" style="background:var(--bg2)"><h3>Watchlist · favoris, positions et Top 10</h3><p class="note">Ajoute un favori avec ★ dans le scanner. Les favoris sont gardés sur cet appareil.</p></div>
  <table class="t"><thead><tr><th></th><th>Actif</th><th>90 j</th><th class="n">Prix</th><th class="n">1J</th><th>Niveau le plus proche</th><th class="n">Dist.</th><th>QD</th><th>Statut</th></tr></thead><tbody>
  ${rows.map(r => { const d = r.distance_zone_sous_cours_pct, w = d == null ? 0 : Math.max(4, 100 - d * 10);
    return `<tr class="r" data-t="${esc(r.ticker)}"><td><button class="star ${f.has(r.ticker) ? "on" : ""}" data-f="${esc(r.ticker)}">★</button></td>
    <td class="nm"><b>${esc(r.nom)}</b><small>${esc(r.ticker)}${pos.includes(r.ticker) ? " · position" : ""}${r.rang_top10 ? " · #" + r.rang_top10 : ""}</small></td>
    <td>${spark(r.spark, 120, 26, r.zone_bas != null ? [r.zone_bas, r.zone_haut] : null)}</td><td class="n">${fx(r.cours)}</td><td class="n ${r.variation_1j_pct >= 0 ? "up" : "dn"}">${pc(r.variation_1j_pct, true, 2)}</td>
    <td><span style="color:var(--dem)" class="mono">${r.zone_bas != null ? `${fx(r.zone_bas)}–${fx(r.zone_haut)}` : "–"}</span> <span class="qs" style="display:inline-flex"><i><b style="width:${w}%"></b></i></span></td>
    <td class="n">${d == null ? "–" : fx(d, 1) + "%"}</td><td class="mono">${r.score}</td><td>${stb(r.statut)}</td></tr>`; }).join("")}</tbody></table>
  ${rows.length ? "" : '<p class="empty">Watchlist vide.</p>'}`;
}
function vMemory() {
  const m = D.mem?.zones || [];
  if (!m.length) return `<div class="empty">La mémoire se remplit à chaque scan.</div>`;
  const ent = m.filter(z => z.entree), j21 = ent.map(z => z.perf?.j21).filter(x => x != null), j63 = ent.map(z => z.perf?.j63).filter(x => x != null);
  const fe = pref("memEtat", "Toutes");
  const list = m.filter(z => fe === "Toutes" || (fe === "Entrées" ? z.entree : z.etat === fe)).slice().reverse().slice(0, 250);
  const groups = {};
  ent.forEach(z => { const k = `${z.role} · ${z.touches >= 5 ? "5+" : z.touches} touches`; (groups[k] = groups[k] || []).push(z); });
  return `<div class="tiles"><div class="tile"><div class="lbl">Zones mémorisées</div><div class="v">${m.length}</div></div>
    <div class="tile"><div class="lbl">Entrées en zone</div><div class="v">${ent.length}</div></div>
    <div class="tile"><div class="lbl">Moy. 21 séances</div><div class="v">${j21.length ? pc(avg(j21)) : "–"}</div></div>
    <div class="tile"><div class="lbl">Moy. 63 séances</div><div class="v">${j63.length ? pc(avg(j63)) : "–"}</div></div>
    <div class="tile"><div class="lbl">Positives à 63 s.</div><div class="v">${j63.length ? Math.round(j63.filter(x => x > 0).length / j63.length * 100) + "%" : "–"}</div></div></div>
  ${Object.keys(groups).length ? `<div class="sec"><h3>Configurations récurrentes</h3><table class="t"><thead><tr><th>Structure</th><th class="n">N</th><th>Réaction moyenne</th><th class="n">21 s.</th><th class="n">63 s.</th><th class="n">Pire 63 s.</th></tr></thead><tbody>
    ${Object.entries(groups).map(([k, g]) => { const a = x => avg(g.map(z => z.perf?.[x]).filter(v => v != null));
      return `<tr><td>${esc(k)}</td><td class="n">${g.length}</td><td>${bars([a("j5") || 0, a("j21") || 0, a("j63") || 0], 90, 26)}</td><td class="n">${pc(a("j21"))}</td><td class="n">${pc(a("j63"))}</td><td class="n dn">${pc(a("pire_63j"))}</td></tr>`; }).join("")}</tbody></table></div>` : ""}
  <div class="filters"><div class="seg">${["Toutes", "active", "Entrées", "inactive", "invalidée"].map(v => `<button data-m="${v}" class="${v === fe ? "on" : ""}">${v}</button>`).join("")}</div>
    <span class="note">Chaque zone clé est gardée avec ses statuts successifs et la réaction du prix après son entrée en zone. Sert à calibrer le score.</span></div>
  <table class="t"><thead><tr><th>Zone</th><th class="n">Bas–haut</th><th class="hm">Détectée</th><th>Évolution</th><th>Réaction après entrée</th><th class="n">5 / 21 / 63 s.</th></tr></thead><tbody>
  ${list.map(z => `<tr class="r" data-t="${esc(z.ticker)}"><td class="nm"><b>${esc(z.nom || z.ticker)}</b><small>${esc(z.id)} · ${esc(z.etat)}</small></td>
    <td class="n">${fx(z.bas)}–${fx(z.haut)}</td><td class="hm mono">${esc(z.premiere_detection)}</td>
    <td>${z.historique.slice(-5).map(h => `<span title="${esc(h[0])} · score ${h[2]}">${stb(h[1])}</span>`).join(" ")}</td>
    <td>${z.entree ? spark([0, z.perf?.j5 ?? 0, z.perf?.j21 ?? z.perf?.j5 ?? 0, z.perf?.j63 ?? z.perf?.j21 ?? z.perf?.j5 ?? 0], 90, 22) : '<span class="mut">pas encore entrée</span>'}</td>
    <td class="n">${z.entree ? `${pc(z.perf?.j5)} / ${pc(z.perf?.j21)} / ${pc(z.perf?.j63)}` : "–"}</td></tr>`).join("")}</tbody></table>`;
}
function vSettings() {
  return `<div class="md"><h1>Settings</h1>
  <h3>Affichage</h3><p>Score minimum par défaut : <input class="inp" id="setMin" type="number" min="0" max="100" step="5" value="${pref("minScore", 0)}"> ·
    Marché : <select class="inp" style="width:auto" id="setReg">${["Tous", "Suisse", "Europe", "US", "Japon"].map(v => `<option ${v === pref("region", "Tous") ? "selected" : ""}>${v}</option>`).join("")}</select></p>
  <h3>Alertes</h3><p>Automatiques chaque soir de semaine (ntfy) : entrée en zone avec rebond, approche, invalidation, score qui bouge de 15 points, positions (sortie, renfort, plus haut).
    Alertes de prix perso : bouton « Créer une alerte » du panneau de droite. Réglages : secret <code>NTFY_TOPIC</code>, variable <code>NOTIFY_MIN_SCORE</code>
    (<a href="https://github.com/${REPO}/settings/secrets/actions" target="_blank">GitHub → Secrets and variables</a>).</p>
  <h3>Scan</h3><p>Univers : <a href="https://github.com/${REPO}/edit/main/data/univers.json" target="_blank">data/univers.json</a> · positions : <a href="https://github.com/${REPO}/edit/main/data/positions.json" target="_blank">data/positions.json</a> ·
    règles : <a href="https://github.com/${REPO}/edit/main/prompts/strategie.md" target="_blank">prompts/strategie.md</a> · lancer maintenant : <a href="https://github.com/${REPO}/actions/workflows/bastion.yml" target="_blank">Actions → Run workflow</a>.</p>
  <h3>Méthode des niveaux</h3><ul>
    <li><b>Demand / Supply</b> : pivots respectés regroupés en fourchettes, 3 touches minimum (1D : ±1,5 %, réaction ≥ 3 % ; intraday : tolérances plus fines). Invalidée après une clôture nette sous la zone.</li>
    <li><b>Liquidity</b> : au moins 2 plus hauts ou plus bas quasi égaux, pas encore pris ; sweep = mèche au-delà puis clôture revenue.</li>
    <li><b>Order block</b> : dernière bougie opposée avant un déplacement ≥ 1,5 ATR qui casse le dernier pivot ; valable tant qu'aucune clôture ne la traverse.</li>
    <li><b>FVG</b> : écart entre les mèches des bougies 1 et 3 (≥ 0,25 ATR), non comblé.</li>
    <li><b>Confluence</b> : niveau qui chevauche (±0,3 %) un niveau d'une autre unité de temps.</li></ul>
  <p class="note">Données : Yahoo Finance, clôtures différées (1D 5 ans, 1H 2 ans, 4H agrégé depuis 1H, 15M 60 jours), recalculées chaque soir. Pas de temps réel.
    Ce sont des règles fixes, pas des prédictions. Bastion n'achète rien. Ce n'est pas un conseil financier.</p></div>`;
}
function vRapport() {
  const t = D.top;
  if (!t) return `<div class="empty">Pas encore de rapport IA.</div>`;
  return `<div class="md"><h1>Analyse IA · ${esc(t.date)}</h1><p class="note">${t.nb_candidats} dossiers examinés sur ${t.nb_univers}.</p>${md(t.rapport)}</div>`;
}

// ------------------------------------------------------------------ rendu et routage
function renderCenter() {
  const v = {overview: vOverview, scanner: vScanner, chart: vChart, matrix: vMatrix, memory: vMemory, watchlist: vWatchlist, settings: vSettings, rapport: vRapport}[S.route] || vOverview;
  if (chart) { chart.remove(); chart = null; series = null; }
  $("#center").innerHTML = v();
  if ($("#chart")) mountChart();
  $$("#center tr.r[data-t], #center a[data-t]").forEach(tr => tr.onclick = e => { e.preventDefault(); select(tr.dataset.t); });
  $$("#center .star").forEach(b => b.onclick = e => { e.stopPropagation(); toggleFav(b.dataset.f); renderCenter(); });
  $$("#center [data-k]").forEach(b => b.onclick = () => { setPref(b.dataset.k, isNaN(+b.dataset.v) ? b.dataset.v : +b.dataset.v); renderCenter(); });
  $$("#center th[data-s]").forEach(th => th.onclick = () => { setPref("sort", th.dataset.s); renderCenter(); });
  $$("#center [data-m]").forEach(b => b.onclick = () => { setPref("memEtat", b.dataset.m); renderCenter(); });
  $$("#center [data-lid]").forEach(r => r.onclick = () => { const l = allLevels().find(x => x.id === r.dataset.lid); if (l) { selectLevel(l); renderCenter(); } });
  $$("#center [data-mtf]").forEach(r => r.onclick = () => { S.tf = r.dataset.mtf; setPref("tf", S.tf); renderBar(); renderCenter(); });
  const m = $("#minS"); if (m) { m.oninput = () => { $("#minSv").textContent = m.value; }; m.onchange = () => { setPref("minScore", +m.value); renderCenter(); }; }
  const fv = $("#fav"); if (fv) fv.onchange = () => { setPref("onlyFav", fv.checked); renderCenter(); };
  const sm = $("#setMin"); if (sm) sm.onchange = () => setPref("minScore", +sm.value || 0);
  const sr = $("#setReg"); if (sr) sr.onchange = () => setPref("region", sr.value);
}
async function route() {
  const h = decodeURIComponent(location.hash.slice(1)) || "overview";
  const [r, arg] = h.split("/");
  S.route = r === "a" ? "chart" : r;
  $$("#nav a, .sidefoot>a").forEach(a => a.classList.toggle("on", a.dataset.r === (S.route === "rapport" ? "overview" : S.route)));
  if (r === "a" && arg) { S.ticker = arg; setPref("ticker", arg); S.level = null; }
  if (!S.ticker && D.scan?.lignes?.length) S.ticker = (D.top?.listes?.top10?.[0]?.ticker) || D.scan.lignes[0].ticker;
  S.asset = await loadAsset(S.ticker);
  renderBar(); renderCenter(); renderPanel();
}
addEventListener("hashchange", route);
(async () => {
  [D.scan, D.top, D.mem, D.positions, D.alertes, D.perso] = await Promise.all(["scan", "top", "memoire", "positions", "alertes", "alertes_perso"].map(f => get(`data/${f}.json`)));
  route();
  setInterval(renderBar, 60000);
})();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
