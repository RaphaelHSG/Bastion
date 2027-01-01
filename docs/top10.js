"use strict";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const fx = (x, d = 2) => x == null || isNaN(x) ? "–" : Number(x).toLocaleString("de-CH", {minimumFractionDigits: d, maximumFractionDigits: d});
const pc = (x, d = 1) => x == null ? "–" : (x > 0 ? "+" : "") + fx(x, d) + " %";
const STL = {"In Zone": "In Zone", "Near Zone": "Near Zone", "Emerging": "Emerging", "Invalidated": "Invalidated", "No zone": "No zone"};
const ST = {"In Zone": "in", "Near Zone": "near", "Emerging": "em", "Invalidated": "inv"};
async function get(p) { try { const r = await fetch(p + "?t=" + Date.now()); return r.ok ? await r.json() : null; } catch (e) { return null; } }

function technique(scan) {
  // en attendant l'IA : les 10 meilleurs scores techniques parmi les vraies baisses proches de leur zone
  const ok = scan.lignes.filter(r => r.baisse_au_creux_pct <= -15 && ["In Zone", "Near Zone"].includes(r.statut));
  const rest = scan.lignes.filter(r => !ok.includes(r) && r.baisse_au_creux_pct <= -15);
  return [...ok.sort((a, b) => b.score - a.score), ...rest.sort((a, b) => b.score - a.score)].slice(0, 10)
    .map((r, i) => ({rang: i + 1, ticker: r.ticker, nom: r.nom, pourquoi: `Drawdown at trough ${pc(r.baisse_au_creux_pct)} · support touched ${r.touches} times.`}));
}

function spark(r) {
  const v = r?.spark || [];
  if (v.length < 2) return "";
  const W = 140, H = 34, zb = r.zone_bas, zh = r.zone_haut;
  let lo = Math.min(...v), hi = Math.max(...v);
  if (zb != null) { lo = Math.min(lo, zb); hi = Math.max(hi, zh); }
  const y = p => (H - 2 - (p - lo) / ((hi - lo) || 1) * (H - 4)).toFixed(1);
  const pts = v.map((p, i) => `${(i / (v.length - 1) * W).toFixed(1)},${y(p)}`).join(" ");
  const col = v[v.length - 1] >= v[0] ? "#4FD17A" : "#F0544F";
  const band = zb != null ? `<rect x="0" y="${y(zh)}" width="${W}" height="${Math.max(1.5, y(zb) - y(zh))}" fill="rgba(79,209,122,.22)"/>` : "";
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${band}<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
}

// distance du cours actuel jusqu'au plus haut 52 semaines (hausse nécessaire pour y revenir)
function versHaut(r) {
  if (r?.plus_haut_52s && r?.cours) return (r.plus_haut_52s / r.cours - 1) * 100;
  const b = r?.baisse_actuelle_pct;
  return b == null || b <= -100 ? null : (1 / (1 + b / 100) - 1) * 100;
}

const VD = {"passe": "Pass", "très proche": "Close", "surveiller": "Watch"};
const vd = x => x.verdict ? `<span class="v ${x.verdict.startsWith("passe") ? "ok" : x.verdict.startsWith("très") ? "pr" : ""}">${esc(VD[x.verdict] || x.verdict)}</span>` : "";
const MV = m => m === "nouveau" ? "new" : m;

function rowHTML(x, r) {
  const v = r?.variation_1j_pct, cls = v == null ? "" : v >= 0 ? "up" : "dn";
  const sg = n => n == null ? "–" : (n > 0 ? "+" : "") + fx(n, Math.abs(n) >= 1000 ? 0 : 2);
  const d = r?.date_cours ? r.date_cours.slice(8, 10) + "/" + r.date_cours.slice(5, 7) : "–";
  const bar = Math.min(100, Math.abs(v || 0) / 3 * 100);
  return `<tr onclick="location.hash='t/${encodeURIComponent(x.ticker)}'">
    <td class="nm">${(() => { const full = r?.nom || x.nom || x.ticker, m = full.match(/^(.*?)\s*\((.+)\)$/);
      return `<span class="rk">${x.rang})</span> ${esc(m ? m[1] : full)}${x.mouvement && x.mouvement !== "=" ? ` <span class="mv hide-s">${esc(MV(x.mouvement))}</span>` : ""}${m ? `<span class="ds">${esc(m[2])}</span>` : ""}`; })()}</td>
    <td class="tk hide-s">${esc(x.ticker)}</td>
    <td class="sp hide-s">${spark(r)}</td>
    <td class="n">${fx(r?.cours)}</td>
    <td class="n ${cls} hide-s">${sg(r?.variation_1j)}</td>
    <td class="n dt hide-m hide-l">${d}</td>
    <td class="n hide-m">${fx(r?.haut_1j)}</td>
    <td class="n hide-m">${fx(r?.bas_1j)}</td>
    <td class="bar hide-s hide-l"><i class="${cls}" style="height:${Math.max(8, bar)}%"></i></td>
    <td class="n ${cls}">${v == null ? "–" : (v > 0 ? "+" : "") + fx(v, 2) + "%"}</td>
    <td class="n vh">${versHaut(r) == null ? "–" : "+" + fx(versHaut(r), 1) + "%"}</td>
    <td class="vd hide-s">${vd(x)}${x.page ? ` <span class="pa" title="Page: P(A), method in test">${Math.round(x.page.p_a * 100)}%</span>` : (TOP?.listes?.page_seuil != null ? ` <span class="pa" title="Not judged by Page">n/j</span>` : "")}${x.resultats_14j ? ` <span class="v rs" title="Earnings within 2 weeks: no buying before">earnings</span>` : ""}</td>
    <td class="n st2 ${ST[r?.statut] || ""} hide-s hide-l">${esc(r?.statut || "")}</td>
  </tr>`;
}

function listHTML(list) {
  const head = `<thead><tr><th>Quality Dips</th><th class="hide-s"></th><th class="hide-s">3M</th><th class="n">Last</th><th class="n hide-s">Net Chg</th>
      <th class="n hide-m hide-l">Date</th><th class="n hide-m">High</th><th class="n hide-m">Low</th><th class="hide-s hide-l"></th><th class="n">%Chg</th><th class="n">→ 52w High</th><th class="hide-s">Verdict</th><th class="n hide-s hide-l">Zone</th></tr></thead>`;
  const grp = (n, title, rows, empty) => `<tr class="grp"><td colspan="13"><span>${n})</span> ${title}</td></tr>` +
    (rows.length ? rows.map(y => rowHTML(y, BYT[y.ticker])).join("") : `<tr class="none"><td colspan="13">${empty}</td></tr>`);
  const pass = list.filter(x => (x.verdict || "").startsWith("passe")), close = list.filter(x => (x.verdict || "").startsWith("très"));
  const tech = list.filter(x => !x.verdict);
  const body = tech.length ? tech.map(y => rowHTML(y, BYT[y.ticker])).join("")
    : grp(1, "Pass", pass, "No finalist reaches Page's threshold today.") + grp(2, "Close", close, "None.");
  const rej = (TOP?.listes?.ecartes || []);
  return `<div class="wl"><table>${head}<tbody>${body}</tbody></table></div>
    ${rej.length ? `<details class="rej"><summary><span class="amb">3)</span> Rejected · ${rej.length}</summary>
      ${rej.map(e => `<div><b>${esc(e.nom || e.ticker)}</b> <span class="tk">${esc(e.ticker || "")}</span> ${esc(e.raison || "")}</div>`).join("")}</details>` : ""}
    ${(TOP?.listes?.sources || []).length ? `<details class="rej"><summary><span class="amb">4)</span> Sources · ${TOP.listes.sources.length}</summary>
      ${TOP.listes.sources.map(x => `<div><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.titre || x.url)}</a></div>`).join("")}</details>` : ""}`;
}

// décision (29.12) : Claude source et vérifie, Page décide Pass (P(A) >= seuil) ou Close ; Pass ne veut pas dire « acheter maintenant »
function decisionHTML(x) {
  const p = x.page, th = Math.round((TOP?.listes?.page_seuil ?? 0.6) * 100);
  const fails = (x.criteres || []).filter(c => c.ok === false).map(c => c.critere);
  const sig = x.signal ? (x.signal.declenche ? `<b class="up">entry signal triggered</b>` : `<b class="dn">entry signal not triggered yet</b>`) : "";
  const ear = x.pas_achat_des ? ` · no buying from ${esc(x.pas_achat_des)} (2 weeks before earnings)` : x.resultats_14j ? ` · <b class="dn">earnings within 2 weeks: no buying</b>` : "";
  const nv = x.non_verifies || [];
  const head = !p ? `<b>Close</b> · not judged by Page, so it cannot be a Pass`
    : `<b class="amb">${(x.verdict || "").startsWith("passe") ? "Pass" : "Close"}</b> · Page P(A) ${Math.round(p.p_a * 100)}% ${p.p_a >= th / 100 ? "≥" : "<"} ${th}% threshold`;
  return `<div class="why"><span class="amb">Decision</span> ${head}
    ${nv.length ? `<br>Blocking rule not verified, so it cannot be a Pass: ${esc(nv.join(", "))}` : ""}
    ${fails.length ? `<br><b class="dn">Strategy rule not met: ${esc(fails.join(", "))}</b>` : ""}
    ${sig || ear ? `<br>${sig}${ear}. Pass does not mean buy now.` : ""}</div>`;
}

// Page : « dette d'hypothèses » (méthode en test, 0.15 pas encore calibré)
function pageHTML(p) {
  if (!p) return "";
  const li = a => a.length ? `<ul>${a.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : " none";
  return `<div class="why page"><span class="amb">Page · in test</span>
    <b class="amb">P(A) ${Math.round(p.p_a * 100)}%</b> · debt A ${fx(p.dette_a, 1)} · debt B ${fx(p.dette_b, 1)} · gap ${p.ecart > 0 ? "+" : ""}${fx(p.ecart, 1)} ·
    ${p.meme_sens ? "the 3 draws agree" : "the 3 draws disagree, low confidence"}
    <div class="q">${esc(p.question?.A || "")} · <a href="#">watch Page reason</a></div>
    <details><summary>Strongest inventions and facts</summary>
      <div><span class="amb">If A</span>${li(p.inventions_a || [])}</div>
      <div><span class="amb">If B</span>${li(p.inventions_b || [])}</div>
      <div class="q">P(A) = 1/(1+e^(−0.15×gap)), kept between 20% and 80%. Computed from the stories' invented assumptions, not guessed. 0.15 is a starting value, not yet calibrated on real outcomes.</div>
      <ol class="fx">${(p.faits || []).map(f => `<li>${esc(f.replace(/^\d+\.\s*/, ""))}</li>`).join("")}</ol>
    </details></div>`;
}

function detailHTML(x, r) {
  const v = r?.variation_1j_pct, cls = v == null ? "" : v >= 0 ? "up" : "dn";
  const kv = (k, val, c = "") => `<div class="kv"><span>${k}</span><i></i><b class="${c}">${val}</b></div>`;
  const tkb = String(x.ticker).replace(/\.[A-Z]+$/, ""), mk = (String(x.ticker).match(/\.([A-Z]+)$/) || [, "US"])[1];
  return `<section class="sec">
    <div class="secbar"><a class="back" href="#list">‹ List</a><span class="amb">${x.rang})</span> <span class="amb">${esc(tkb)} ${esc(mk)} Equity</span>
      <span class="secnm">${esc(x.nom || r?.nom || x.ticker)}</span>
      ${vd(x)}${x.resultats_14j ? ` <span class="v rs">earnings</span>` : ""}</div>
    <div class="quote"><span class="last">${fx(r?.cours)}</span><span class="ch ${cls}">${v == null ? "–" : (v > 0 ? "+" : "") + fx(r?.variation_1j, 2) + "  " + (v > 0 ? "+" : "") + fx(v, 2) + "%"}</span>
      <span class="cur">${esc(r?.devise || "")} · close ${esc(r?.date_cours ? r.date_cours.slice(8, 10) + "/" + r.date_cours.slice(5, 7) : "")}</span>
      <span class="rng">${["3M", "6M", "1Y", "2Y"].map(k => `<button data-r="${k}"${k === "1Y" ? ' class="on"' : ""}>${k}</button>`).join("")}</span></div>
    <div class="chart big" data-t="${esc(x.ticker)}"></div>
    <div class="grid">
      ${kv("Buy support", r?.zone_bas != null ? `${fx(r.zone_bas)}–${fx(r.zone_haut)}` : "–", "up")}
      ${kv("Distance to support", r?.distance_zone_sous_cours_pct == null ? "–" : fx(r.distance_zone_sous_cours_pct, 1) + " %")}
      ${kv("Invalidation", r?.invalidation != null ? fx(r.invalidation) : "–", "dn")}
      ${kv("Status", esc(r?.statut || "–"), ST[r?.statut] === "in" ? "up" : "")}
      ${kv("Drawdown at trough", pc(r?.baisse_au_creux_pct))}
      ${kv("Upside to 52w high", versHaut(r) == null ? "–" : "+" + fx(versHaut(r), 1) + " %" + (r?.plus_haut_52s ? ` (${fx(r.plus_haut_52s)})` : ""), "amb")}
      ${kv("Quality Score", r?.score ?? "–", "amb")}
      ${kv("Day high / low", `${fx(r?.haut_1j)} / ${fx(r?.bas_1j)}`)}
      ${kv("Next earnings", esc(r?.prochains_resultats || "–"))}
    </div>
    ${x.pourquoi_baisse ? `<div class="why"><span class="amb">Why it dropped</span> ${esc(x.pourquoi_baisse)}</div>` : ""}
    ${(x.criteres || []).length ? `<div class="crit"><div class="ct amb">Criteria</div>${x.criteres.map(c =>
      `<div class="cr"><i class="${c.ok === true ? "up" : c.ok === false ? "dn" : "amb"}">${c.ok === true ? "✓" : c.ok === false ? "✗" : "?"}</i><b>${esc(c.critere)}</b><span>${esc(c.detail || (c.ok == null ? "not found" : ""))}</span></div>`).join("")}</div>` : ""}
    ${decisionHTML(x)}
    ${pageHTML(x.page)}
    ${x.bloque ? `<div class="why"><span class="amb">Blocking</span> ${esc(x.bloque)}</div>` : ""}
    ${x.signal ? `<div class="why"><span class="amb">Entry signal</span> <b class="${x.signal.declenche ? "up" : "dn"}">${x.signal.declenche ? "Triggered" : "Not yet"}</b> · ${esc(x.signal.detail || "")}</div>` : ""}
    ${x.niveaux && (x.niveaux.declencheur != null || x.niveaux.support) ? `<div class="why"><span class="amb">Key levels</span>
      ${x.niveaux.support ? `support ${fx(x.niveaux.support[0])}–${fx(x.niveaux.support[1])}` : ""}${x.niveaux.declencheur != null ? ` · trigger ${fx(x.niveaux.declencheur)}` : ""}${x.niveaux.invalidation != null ? ` · invalidation ${fx(x.niveaux.invalidation)}` : ""}</div>` : ""}
    ${x.prochains_resultats ? `<div class="why"><span class="amb">Earnings</span> ${esc(x.prochains_resultats)}${x.pas_achat_des ? ` · <b class="dn">no buying from ${esc(x.pas_achat_des)}</b>` : ""}</div>` : ""}
    ${x.pourquoi && !x.criteres ? `<div class="why"><span class="amb">Analysis</span> ${esc(x.pourquoi)}</div>` : ""}
  </section>`;
}

class SupportBand {
  constructor(z, label) { this.z = z; this.label = label; }
  attached({series}) { this.s = series; }
  detached() { this.s = null; }
  updateAllViews() {}
  paneViews() {
    const self = this;
    const view = (z, label) => ({zOrder: () => z, renderer: () => ({draw(target) {
      if (!self.s) return;
      const y1 = self.s.priceToCoordinate(self.z.haut), y2 = self.s.priceToCoordinate(self.z.bas);
      if (y1 == null || y2 == null) return;
      target.useBitmapCoordinateSpace(({context: c, bitmapSize: B, verticalPixelRatio: v, horizontalPixelRatio: h}) => {
        const top = Math.round(Math.min(y1, y2) * v), bot = Math.round(Math.max(y1, y2) * v), lw = Math.max(1, Math.round(v));
        if (!label) {   // la bande, sous les bougies
          c.fillStyle = "rgba(79,209,122,.16)"; c.fillRect(0, top, B.width, Math.max(2, bot - top));
          c.fillStyle = "rgba(79,209,122,.75)"; c.fillRect(0, top, B.width, lw); c.fillRect(0, bot, B.width, lw);
          return;
        }
        if (top < 22 * v) return;   // l'étiquette, au-dessus des bougies
        c.font = `${Math.round(11.5 * v)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        const tw = c.measureText(self.label).width, x0 = 8 * h, pad = 5 * h;
        c.fillStyle = "#000"; c.fillRect(x0 - pad, top - 19 * v, tw + 2 * pad, 16 * v);
        c.fillStyle = "#4FD17A"; c.fillText(self.label, x0, top - 6 * v);
      });
    }})});
    return [view("bottom", false), view("top", true)];
  }
}

function estSupport(z) {
  const t = z.types || [], nb = t.filter(k => k === "bas").length;
  return nb >= 2 && (nb >= t.length - nb || t[t.length - 1] === "bas");
}

async function drawChart(el, row) {
  const a = await get(`data/actifs/${encodeURIComponent(el.dataset.t)}.json`);
  const all = a?.bougies?.["1D"] || [];
  if (!all.length || !window.LightweightCharts) { el.innerHTML = '<div class="empty" style="padding:20px">No price data.</div>'; return; }
  const C = LightweightCharts;
  const ch = C.createChart(el, {width: el.clientWidth, height: el.clientHeight,
    layout: {background: {color: "#000000"}, textColor: "#8B9095", fontSize: 11, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", attributionLogo: false},
    grid: {vertLines: {visible: false}, horzLines: {visible: false}},
    rightPriceScale: {borderVisible: false, scaleMargins: {top: .06, bottom: .06}},
    timeScale: {borderVisible: false, rightOffset: 3, fixLeftEdge: true},
    crosshair: {mode: C.CrosshairMode.Normal,
      vertLine: {color: "#3a3f44", width: 1, style: C.LineStyle.Solid, labelBackgroundColor: "#22262a"},
      horzLine: {color: "#3a3f44", width: 1, style: C.LineStyle.Solid, labelBackgroundColor: "#22262a"}},
    kineticScroll: {touch: true, mouse: true},
    // glisser à l'horizontale = graphique, à la verticale = la page : pas de conflit au doigt
    handleScroll: {mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false},
    handleScale: {pinch: true, mouseWheel: true, axisPressedMouseMove: true, axisDoubleClickReset: true}});
  const s = ch.addCandlestickSeries({upColor: "#4FD17A", downColor: "#F0544F", borderVisible: false, wickUpColor: "#4FD17A", wickDownColor: "#F0544F",
    priceLineVisible: false, lastValueVisible: true});
  s.setData(all.map(b => ({time: b[0], open: b[1], high: b[2], low: b[3], close: b[4]})));
  // un seul support d'achat : la zone sous le cours qui a vraiment servi de support (rebonds sur des plus bas)
  const z = (a.zones_critiques || []).filter(z => !z.cassee && z.bas <= a.cours && estSupport(z))
    .sort((x, y) => y.haut - x.haut)[0];
  if (z) {
    s.createPriceLine({price: z.invalidation, color: "#F0544F", lineWidth: 1, lineStyle: C.LineStyle.Dashed, axisLabelVisible: true, title: "invalidation"});
    s.attachPrimitive(new SupportBand(z, `BUY SUPPORT · ${z.types.filter(k => k === "bas").length} BOUNCES`));
  }
  // échelle de prix : la vue englobe le support, puis zoom vertical réglable (molette, trackpad, doigt sur l'échelle)
  let k = 1;
  const prov = orig => { const r = orig(); if (!r) return r;
    let lo = r.priceRange.minValue, hi = r.priceRange.maxValue;
    if (z) { lo = Math.min(lo, z.invalidation * 0.995); hi = Math.max(hi, z.haut); }
    if (k === 1) { r.priceRange = {minValue: lo, maxValue: hi}; return r; }
    const c = all[all.length - 1][4];   // zoom centré sur le dernier cours, comme TradingView
    r.priceRange = {minValue: c - (c - lo) * k, maxValue: c + (hi - c) * k}; return r; };
  const rescale = f => { k = f == null ? 1 : Math.min(6, Math.max(0.2, k * f));
    ch.priceScale("right").applyOptions({autoScale: true}); s.applyOptions({autoscaleInfoProvider: prov}); };
  s.applyOptions({autoscaleInfoProvider: prov});
  const pz = document.createElement("div"); pz.className = "pz"; el.appendChild(pz);
  const fit = () => Object.assign(pz.style, {width: ch.priceScale("right").width() + "px", bottom: ch.timeScale().height() + "px"});
  requestAnimationFrame(fit); setTimeout(fit, 300);
  pz.addEventListener("wheel", e => { e.preventDefault(); rescale(Math.exp(e.deltaY * 0.0012)); }, {passive: false});
  let y0 = null, tap = 0;
  pz.addEventListener("pointerdown", e => { y0 = e.clientY; pz.setPointerCapture(e.pointerId);
    const t = Date.now(); if (t - tap < 300) rescale(null); tap = t; });
  pz.addEventListener("pointermove", e => { if (y0 == null) return; rescale(Math.exp((e.clientY - y0) * 0.006)); y0 = e.clientY; });
  const up = () => { y0 = null; }; pz.addEventListener("pointerup", up); pz.addEventListener("pointercancel", up);
  pz.addEventListener("dblclick", () => rescale(null));
  new ResizeObserver(() => { ch.applyOptions({width: el.clientWidth, height: el.clientHeight}); requestAnimationFrame(fit); }).observe(el);
  // périodes façon terminal
  const N = {"3M": 63, "6M": 126, "1Y": 252, "2Y": all.length};
  const show = k => { const n = Math.min(all.length, N[k]); ch.timeScale().setVisibleLogicalRange({from: all.length - n - .5, to: all.length + 2});
    document.querySelectorAll(".rng button").forEach(b => b.classList.toggle("on", b.dataset.r === k)); };
  document.querySelectorAll(".rng button").forEach(b => b.onclick = () => show(b.dataset.r));
  show(innerWidth < 600 ? "6M" : "1Y");
}

// onglet 2) Page : journal façon terminal (principe de l'accueil de Meridian, style propre à Page) qui rejoue
// le vrai passage de Page sur les finalistes du dernier scan. Rien n'est inventé : sans passage, l'état vide le dit.
let PG_TIMER = null;
function pageLines(x) {
  const p = x.page, L = [], t = esc(x.ticker), sgn = v => (v > 0 ? "+" : "") + fx(v, 1);
  const c = h => L.push(["c", h]), o = (h, k = "o") => L.push([k, h]);
  c(`q = question(<u class="tk" data-t="${t}">${t}</u>)  <i># ${esc(x.nom || x.ticker)} · ${esc(VD[x.verdict] || x.verdict || "")}</i>`);
  o(esc(p.question?.A || "")); o(esc(p.question?.B || ""), "o dim");
  c(`facts = scan.facts(${t})  <i># ${(p.faits || []).length} known facts, the only free claims</i>`);
  (p.faits || []).forEach(f => o(esc(f), "o dim"));
  for (const k of ["A", "B"]) (p.recits || []).filter(r => r.issue === k).forEach(r => {
    c(`story = narrate("${k}", draw=${r.tirage + 1})  <i># start from the end: ${k} happened</i>`);
    o(`“${esc(r.texte)}”`, "o q");
    c(`claims = check(story)  <i># blind: the checker does not know the outcome</i>`);
    (r.affirmations || []).forEach(a => o(a.type === "F" ? `<b class="f">fact</b> ${esc(a.texte)}${a.justification ? ` <i>(#${esc(a.justification)})</i>` : ""}` : `<b class="h">+${a.invraisemblance}</b> ${esc(a.texte)}`, a.type === "F" ? "o dim" : "o"));
    o(r.exclu ? `debt ${k}${r.tirage + 1} = <i>left out: the check of this story failed</i>` : `debt ${k}${r.tirage + 1} = <b>${fx(r.dette, 0)}</b>`);
  });
  c(`gap = mean(debt B) − mean(debt A)`);
  o(`A ${fx(p.dette_a, 1)} · B ${fx(p.dette_b, 1)} · gap <b>${sgn(p.ecart)}</b> · ${p.meme_sens ? "the draws agree" : "the draws disagree, low confidence"}${p.recits_ecartes ? ` · ${p.recits_ecartes} story left out` : ""}`);
  c(`p = 1 / (1 + exp(−0.15 × ${fx(p.ecart, 1)}))  <i># kept between 20% and 80%, never adjusted by hand</i>`);
  const th = Math.round((TOP?.listes?.page_seuil ?? 0.6) * 100);
  c(`verdict = "Pass" if p >= ${th}% else "Close"`);
  o(`<u class="tk" data-t="${t}">${t}</u> <b class="pa2">P(A) ${Math.round(p.p_a * 100)}%</b> → <b class="pa2">${p.p_a >= th / 100 ? "Pass" : "Close"}</b> · rank ${x.rang}`);
  L.push(["gap", ""]);
  return L;
}
function pgModels(ev) {
  const nm = m => String(m || "").replace(/^claude-/, "").replace(/-(\d)-(\d)$/, " $1.$2").replace(/^\w/, c => c.toUpperCase());
  const p = ev.find(x => x.page?.parametres)?.page.parametres;
  if (!p || p.verificateur === p.narrateur) return `runs on Claude ${nm(p?.narrateur || "claude-opus-5-5")}`;
  return `stories by ${nm(p.narrateur)} · checks by ${nm(p.verificateur)}${p.reprise ? `, ${nm(p.reprise)} on retry` : ""}`;
}

function pageTabHTML(list) {
  const ev = list.filter(x => x.page);
  const fin = list.length;
  const side = ev.length ? `<small>FINALISTS · tap to replay</small>` + ev.map((x, i) => `<button class="pc" data-t="${esc(x.ticker)}"><u>${String(i + 1).padStart(2, "0")}</u><strong>${esc((x.nom || x.ticker).replace(/\s*\(.*\)$/, ""))}</strong>
      <p><b>${Math.round(x.page.p_a * 100)}%</b> · ${esc(x.ticker)} · ${esc(VD[x.verdict] || "")} · gap ${(x.page.ecart > 0 ? "+" : "") + fx(x.page.ecart, 1)}</p></button>`).join("")
      + `<button class="pc" data-t=""><u>··</u><strong>Replay all</strong><p>${ev.length} finalists · scan of ${esc(TOP?.date || "")}</p></button>`
    : `<small>FINALISTS</small><div class="pc off"><u>··</u><strong>None yet</strong><p>${fin ? `${fin} finalists, not judged by Page yet` : "no finalist in the last scan"}</p></div>`;
  return `<section id="pgx">
    <div class="pg-hd"><svg class="pg-mk" viewBox="0 0 32 32"><path class="o" d="M4 26h24"/><path class="o" d="M6 20c4 0 5-12 10-12s6 12 10 12"/><circle class="dot" cx="16" cy="8" r="2.4"/></svg>
      <div><div class="pg-nm">P A G E<i>_</i></div><div class="pg-sub">decides Pass (P(A) ≥ ${Math.round((TOP?.listes?.page_seuil ?? 0.6) * 100)}%) or Close · assumption-debt agent · ${pgModels(ev)} · ${ev.length ? `<b>${ev.length}</b> finalists · scan of <b>${esc(TOP?.date || "")}</b>` : "waiting for its first run"} · method in test</div></div></div>
    <div class="pg-mid"><div class="pg-log"><div class="pg-lines" id="pglines"></div></div><div class="pg-go">${side}</div></div>
    <div class="pg-cmd"><label>page ❯</label><span class="hint">replay of the last scan, not live · Claude sources and checks every rule (pricing power and temporary problem included), Page decides Pass or Close · rejected names never reach Page</span><span class="nx">next scan: weeknights, results in the morning</span></div>
  </section>`;
}
function pageStart(el) {
  const box = el.querySelector("#pglines"); if (!box) return;
  const ev = LIST.filter(x => x.page);
  const play = (lines) => {
    clearInterval(PG_TIMER); box.innerHTML = ""; let i = 0;
    const cur = document.createElement("span"); cur.className = "pg-cur";
    const step = () => {
      if (i >= lines.length) { clearInterval(PG_TIMER); const d = box.lastElementChild || box; d.appendChild(cur); return; }
      const [k, h] = lines[i++], d = document.createElement("div"); d.className = k; d.innerHTML = h; box.appendChild(d);
      box.scrollTop = box.scrollHeight;
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { while (i < lines.length) step(); step(); return; }
    PG_TIMER = setInterval(step, 70);
  };
  const all = () => play(ev.length ? ev.flatMap(pageLines) : [
    ["c", "page.status()"], ["o", "no Page run yet: it judges the finalists at the next scan"],
    ["o dim", "nothing to replay, and no example is made up"], ["c", ""]]);
  el.querySelectorAll(".pc[data-t]").forEach(b => b.onclick = () => {
    el.querySelectorAll(".pc").forEach(z => z.classList.toggle("on", z === b));
    const x = ev.find(y => y.ticker === b.dataset.t); play(x ? pageLines(x) : ev.flatMap(pageLines)); });
  box.addEventListener("click", e => { const t = e.target.closest(".tk"); if (t) location.hash = "t/" + encodeURIComponent(t.dataset.t);
    const q = e.target.closest(".q"); if (q) q.classList.toggle("open"); });
  all();
}

let LIST = [], BYT = {}, TOP = null;
function render() {
  const h = decodeURIComponent(location.hash.slice(1));
  const m = h.match(/^t\/(.+)$/), el = document.getElementById("list");
  const x = m && LIST.find(y => y.ticker === m[1]);
  document.getElementById("note").style.display = x ? "none" : "";
  document.getElementById("tape").style.display = x ? "none" : "";
  document.body.classList.toggle("is-detail", !!x);
  const pg = !x && (h === "" || h === "page");  // 30.12 : l'app s'ouvre sur Page (journal), la liste est en 2)
  document.getElementById("nav-q")?.classList.toggle("on", !pg);
  document.getElementById("nav-p")?.classList.toggle("on", pg);
  if (pg) document.getElementById("note").style.display = "none";
  if (x) { el.innerHTML = detailHTML(x, BYT[x.ticker]); drawChart(el.querySelector(".chart"), BYT[x.ticker]); }
  else el.innerHTML = pg ? pageTabHTML(LIST) : listHTML(LIST);
  if (!pg) clearInterval(PG_TIMER); else pageStart(el);
  scrollTo(0, 0);
}
addEventListener("hashchange", render);
(async () => {
  const [scan, top] = await Promise.all([get("data/scan.json"), get("data/top.json")]);
  if (!scan) { document.getElementById("list").innerHTML = '<div class="empty">No data yet.</div>'; return; }
  BYT = Object.fromEntries(scan.lignes.map(r => [r.ticker, r]));
  TOP = top;
  const L = top?.listes || {};
  // la liste de Claude = « passe » puis « très proche » (jamais de remplissage) ; les anciens « surveiller » ne s'affichent plus
  // règle du 27.12 (frais bancaires) : au moins +15 % jusqu'au plus haut 52 semaines, sinon le titre sort de la liste
  const MIN_UP = 15, trop = [];
  const ia = (L.top10 || []).filter(x => /^(passe|très)/.test(x.verdict || "")).filter(x => {
    const u = versHaut(BYT[x.ticker]);
    if (u != null && u < MIN_UP) { trop.push({ticker: x.ticker, nom: x.nom, raison: `Only +${fx(u, 1)}% to its 52w high (minimum ${MIN_UP}% because of bank fees)`}); return false; }
    return true; }).map((x, i) => ({...x, rang: i + 1}));
  if (top && trop.length) top.listes = {...L, ecartes: [...trop, ...(L.ecartes || []).filter(e => !trop.some(t => t.ticker === e.ticker))]};
  LIST = top ? ia : technique(scan);
  const when = new Date(scan.genere_le).toLocaleString("en-GB", {weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});
  document.getElementById("when").innerHTML = `${esc(when)}<br><span class="hide-s">${scan.nb_analyses} markets · ${scan.nb_dips} dips</span>`;
  document.getElementById("note").innerHTML = top
    ? `<b>Scan of ${esc(top.date)}</b> · ${trop.length ? `15% upside rule (bank fees) applied: ${esc(trop.map(t => t.nom || t.ticker).join(", "))} removed. ` : ""}${esc(trop.length ? "" : (L.synthese || "Claude applies your Quality Dip strategy: fundamentals checked on the web, entry from the support zones."))}`
    : `<b>Provisional technical ranking</b>: Claude's scan is not available yet.`;
  tape(scan);
  render();
})();

// bandeau de tous les cours suivis (clôtures différées), qui défile en continu ; ★ = dans le Top 10
function tape(scan) {
  const rows = scan.lignes.filter(r => r.cours != null);
  if (!rows.length) return;
  const inTop = new Set(LIST.map(x => x.ticker));
  const item = r => { const v = r.variation_1j_pct, c = v == null ? "" : v >= 0 ? "up" : "dn";
    return `<span class="q${inTop.has(r.ticker) ? " t10" : ""}" data-t="${esc(r.ticker)}"><b>${esc(r.ticker)}</b>${fx(r.cours)}<i class="${c}">${v == null ? "" : (v > 0 ? "▲ +" : "▼ ") + fx(v, 2) + "%"}</i></span>`; };
  const html = rows.map(item).join("");
  const el = document.getElementById("tape");
  el.innerHTML = `<div class="trk">${html}${html}</div>`;
  const trk = el.firstChild;
  trk.style.setProperty("--dur", Math.max(60, rows.length * 2.2) + "s");
  trk.addEventListener("click", e => { const q = e.target.closest(".q.t10"); if (q) location.hash = "t/" + encodeURIComponent(q.dataset.t); });
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");

// l'app d'accueil iPad/iPhone reste en mémoire : au retour, si la page a plus de 10 minutes, on recharge les données
const PG_LOADED = Date.now();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && Date.now() - PG_LOADED > 10 * 60 * 1000) location.reload();
});
