"""Niveaux multi-timeframe (1D, 4H, 1H, 15M) à partir des cours Yahoo (différés, pas de temps réel).

Chaque type de niveau suit une règle explicite, fixée à l'avance :
- demand / supply : zones critiques (qdip.zones) sous / au-dessus du cours, 3 touches ou plus.
- liquidity : plus hauts (ou plus bas) « égaux » (au moins 2 pivots à moins de LIQ_TOL), pas encore pris.
  Un passage de mèche au-delà suivi d'une clôture revenue en deçà = sweep.
- order block (OB) : dernière bougie opposée avant un déplacement d'au moins 1,5 ATR qui casse le dernier pivot
  (cassure de structure). Valable tant qu'aucune clôture ne la traverse.
- FVG : écart entre la mèche de la bougie i-1 et celle de i+1 (au moins 0,25 ATR), pas encore comblé.
- support / résistance / neutre : plus haut 52 semaines, creux, MM200 (lignes fines).
- invalidation : bas de la zone de demande clé moins 2 % (clôture hebdo dessous).
Ce sont des heuristiques ; elles ne prédisent rien à elles seules."""
from . import zones as Z
from .net import yahoo

TFS = {
    "1D": dict(k=5, tol=0.015, reaction=0.03, reaction_bars=20, merge=10, min_bars=250, react_n=21, liq_tol=0.004),
    "4H": dict(k=5, tol=0.008, reaction=0.02, reaction_bars=15, merge=8, min_bars=200, react_n=12, liq_tol=0.003),
    "1H": dict(k=6, tol=0.006, reaction=0.012, reaction_bars=20, merge=10, min_bars=200, react_n=14, liq_tol=0.002),
    "15M": dict(k=6, tol=0.004, reaction=0.007, reaction_bars=20, merge=10, min_bars=200, react_n=16, liq_tol=0.0015),
}
CHART_BARS = {"1D": 500, "4H": 400, "1H": 400, "15M": 400}


def _4h(h1):
    """Agrège les bougies 1H en blocs de 4 au sein d'une même séance."""
    out, cur, n = [], None, 0
    for b in h1:
        if cur is None or b["date"] != cur["date"] or n == 4:
            if cur:
                out.append(cur)
            cur, n = dict(b), 0
        else:
            cur["high"], cur["low"] = max(cur["high"], b["high"]), min(cur["low"], b["low"])
            cur["close"], cur["volume"] = b["close"], cur["volume"] + b["volume"]
        n += 1
    if cur:
        out.append(cur)
    return out


def series(ticker):
    _, d = yahoo(ticker, "5y", "1d")
    _, h1 = yahoo(ticker, "730d", "1h")
    _, m15 = yahoo(ticker, "60d", "15m")
    return {"1D": d, "4H": _4h(h1), "1H": h1, "15M": m15}


def atr(bars, n=14):
    if len(bars) < n + 1:
        return None
    tr = [max(b["high"] - b["low"], abs(b["high"] - p["close"]), abs(b["low"] - p["close"])) for p, b in zip(bars[-n - 1:-1], bars[-n:])]
    return sum(tr) / n


def _time(b, tf):
    return b["date"] if tf == "1D" else b["t"]


def structure(bars):
    """Haussière (plus hauts et plus bas croissants), baissière, ou range ; avec cassure (BOS) ou changement (CHoCH)."""
    piv = Z.pivots(bars[-250:], 3, reaction=0.0, reaction_bars=3)
    hs = [p for _, k, p in piv if k == "haut"][-2:]
    ls = [p for _, k, p in piv if k == "bas"][-2:]
    if len(hs) < 2 or len(ls) < 2:
        return "Indéterminée"
    c = bars[-1]["close"]
    if hs[1] > hs[0] and ls[1] > ls[0]:
        s = "Haussière"
        if c < ls[1]:
            s = "CHoCH baissier"
    elif hs[1] < hs[0] and ls[1] < ls[0]:
        s = "Baissière"
        if c > hs[1]:
            s = "CHoCH haussier"
    else:
        s = "Range"
    return s


def _force(score):
    return "Forte" if score >= 75 else "Moyenne" if score >= 55 else "Faible"


def liquidity(bars, tf, tol):
    out = []
    piv = Z.pivots(bars, 3, reaction=0.0, reaction_bars=3)
    price = bars[-1]["close"]
    for kind in ("haut", "bas"):
        pts = sorted([(i, p) for i, k, p in piv if k == kind and i > len(bars) - 300], key=lambda x: x[1])
        groups = []
        for i, p in pts:
            if groups and abs(p - groups[-1][-1][1]) / p <= tol:
                groups[-1].append((i, p))
            else:
                groups.append([(i, p)])
        for g in groups:
            if len(g) < 2:
                continue
            lvl = max(p for _, p in g) if kind == "haut" else min(p for _, p in g)
            last = max(i for i, _ in g)
            after = bars[last + 1:]
            statut, sweep = "active", None
            for j, b in enumerate(after):
                beyond = b["high"] > lvl if kind == "haut" else b["low"] < lvl
                if beyond:
                    back = b["close"] < lvl if kind == "haut" else b["close"] > lvl
                    if back:
                        statut, sweep = "balayée", _time(b, tf)
                    else:
                        statut = "prise"
                    break
            if statut == "prise":
                continue
            if statut == "balayée" and last + 1 + j < len(bars) - 30:
                continue  # sweep ancien : plus d'intérêt
            lo, hi = (lvl, lvl * (1 + tol / 2)) if kind == "haut" else (lvl * (1 - tol / 2), lvl)
            out.append({"type": "liquidity", "cote": "buy-side" if kind == "haut" else "sell-side", "bas": lo, "haut": hi,
                        "tests": len(g), "cree": _time(bars[g[0][0]], tf), "statut": statut, "sweep": sweep,
                        "score": min(90, 35 + 12 * len(g) + (15 if statut == "balayée" else 0)),
                        "dessus": lvl > price})
    return out


def fvg(bars, tf):
    a = atr(bars) or 0
    out, n = [], len(bars)
    for i in range(max(1, n - 150), n - 1):
        p, b, q = bars[i - 1], bars[i], bars[i + 1]
        for kind, lo, hi in (("haussier", p["high"], q["low"]), ("baissier", q["high"], p["low"])):
            if hi - lo < 0.25 * a or hi <= lo or (a and hi - lo > 3 * a):
                continue
            later = bars[i + 2:]
            if kind == "haussier":
                filled = any(x["low"] <= lo for x in later)
                touched = any(x["low"] < hi for x in later)
            else:
                filled = any(x["high"] >= hi for x in later)
                touched = any(x["high"] > lo for x in later)
            if filled:
                continue
            out.append({"type": "fvg", "sens": kind, "bas": lo, "haut": hi, "cree": _time(b, tf), "tests": int(touched),
                        "statut": "partiellement comblé" if touched else "ouvert",
                        "score": min(85, 40 + round((hi - lo) / a * 15) if a else 40)})
    price = bars[-1]["close"]
    out.sort(key=lambda z: abs((z["bas"] + z["haut"]) / 2 - price))
    return out[:6]


def order_blocks(bars, tf):
    a = atr(bars) or 0
    piv = Z.pivots(bars, 3, reaction=0.0, reaction_bars=3)
    hs = [(i, p) for i, k, p in piv if k == "haut"]
    ls = [(i, p) for i, k, p in piv if k == "bas"]
    out, n = [], len(bars)
    for i in range(max(3, n - 200), n - 3):
        b = bars[i]
        nxt = bars[i + 1:i + 4]
        prev_h = [p for j, p in hs if j < i][-1:] or [None]
        prev_l = [p for j, p in ls if j < i][-1:] or [None]
        if b["close"] < b["open"] and prev_h[0]:  # OB haussier
            disp = max(x["close"] for x in nxt) - b["low"]
            if a and disp >= 1.5 * a and max(x["close"] for x in nxt) > prev_h[0]:
                if not any(x["close"] < b["low"] for x in bars[i + 1:]):
                    out.append({"type": "ob", "sens": "haussier", "bas": b["low"], "haut": max(b["open"], b["close"]),
                                "cree": _time(b, tf), "tests": sum(1 for x in bars[i + 4:] if x["low"] <= max(b["open"], b["close"])),
                                "statut": "active", "score": min(90, 50 + round(disp / a * 5))})
        if b["close"] > b["open"] and prev_l[0]:  # OB baissier
            disp = b["high"] - min(x["close"] for x in nxt)
            if a and disp >= 1.5 * a and min(x["close"] for x in nxt) < prev_l[0]:
                if not any(x["close"] > b["high"] for x in bars[i + 1:]):
                    out.append({"type": "ob", "sens": "baissier", "bas": min(b["open"], b["close"]), "haut": b["high"],
                                "cree": _time(b, tf), "tests": sum(1 for x in bars[i + 4:] if x["high"] >= min(b["open"], b["close"])),
                                "statut": "active", "score": min(90, 50 + round(disp / a * 5))})
    price = bars[-1]["close"]
    out.sort(key=lambda z: abs((z["bas"] + z["haut"]) / 2 - price))
    return out[:4]


def tf_levels(bars, tf, weekly=None):
    p = TFS[tf]
    if len(bars) < p["min_bars"]:
        return None
    price = bars[-1]["close"]
    zs = Z.zones(bars, weekly or [], price, k=p["k"], tol=p["tol"], reaction=p["reaction"], reaction_bars=p["reaction_bars"],
                 merge=p["merge"], min_bars=p["min_bars"], react_n=p["react_n"])
    lv = []
    for z in zs[:8]:
        if z["haut"] <= price * 1.005:
            if not Z.est_support(z):
                continue  # sous le cours mais jamais testée comme support : pas une zone d'achat
            typ = "demand"
        else:
            typ = "supply"
        sc = min(95, round(25 + z["solidite"] * 4.5))
        lv.append({"type": typ, "bas": z["bas"], "haut": z["haut"], "cree": z["dates"][0] if tf == "1D" else z["times"][0],
                   "tests": z["touches"], "reactions": z["reactions"], "role": z["role"], "mm200": z["mm200"],
                   "touches_hebdo": z["touches_hebdo"], "statut": "invalidée" if z["cassee"] else "active",
                   "invalidation": z["invalidation"], "score": 10 if z["cassee"] else sc})
    lv += liquidity(bars, tf, p["liq_tol"]) + order_blocks(bars, tf) + fvg(bars, tf)
    return {"structure": structure(bars), "atr": atr(bars), "niveaux": lv}


def analyse(ticker, dossier):
    """Niveaux sur les 4 unités, avec confluence, ids, scores, et bougies pour le graphique."""
    sers = series(ticker)
    _, weekly = yahoo(ticker, "5y", "1wk")
    out = {"tfs": {}, "bougies": {}}
    for tf, bars in sers.items():
        r = tf_levels(bars, tf, weekly if tf == "1D" else None)
        if r:
            out["tfs"][tf] = r
        n = CHART_BARS[tf]
        out["bougies"][tf] = [[b["date"] if tf == "1D" else b["t"], round(b["open"], 4), round(b["high"], 4), round(b["low"], 4),
                               round(b["close"], 4), int(b.get("volume") or 0)] for b in bars[-n:]]
    # lignes simples (1D) : plus haut 52 s., creux, MM200
    d = out["tfs"].get("1D")
    if d and "erreur" not in dossier:
        for typ, val, lab, cree in (("resistance", dossier["plus_haut_52s"], "Plus haut 52 s.", dossier["date_plus_haut"]),
                                    ("support", dossier["creux_depuis"], "Creux", dossier["date_creux"]),
                                    ("neutre", dossier["mm200"], "MM200", None)):
            if val:
                d["niveaux"].append({"type": typ, "bas": val, "haut": val, "cree": cree, "tests": None, "statut": "active",
                                     "score": None, "label": lab})
    # confluence : une autre unité a un niveau (demand/supply/ob/fvg/liquidity) qui chevauche à 0,3 % près
    allv = [(tf, v) for tf, r in out["tfs"].items() for v in r["niveaux"] if v["type"] not in ("support", "resistance", "neutre")]
    for tf, v in allv:
        conf = sorted({tf2 for tf2, w in allv if tf2 != tf and w["statut"] != "invalidée"
                       and w["bas"] <= v["haut"] * 1.003 and v["bas"] <= w["haut"] * 1.003})
        v["confluence"] = conf
        if v["score"] is not None and v["statut"] != "invalidée":
            v["score"] = min(100, v["score"] + 6 * len(conf))
    # ids, milieu, force, arrondis
    for tf, r in out["tfs"].items():
        cnt = {}
        for v in r["niveaux"]:
            cnt[v["type"]] = cnt.get(v["type"], 0) + 1
            v["id"] = f"{ticker}-{tf}-{v['type'][:3].upper()}{cnt[v['type']]}"
            v["tf"] = tf
            v["mid"] = round((v["bas"] + v["haut"]) / 2, 4)
            v["bas"], v["haut"] = round(v["bas"], 4), round(v["haut"], 4)
            if v.get("score") is not None:
                v["force"] = _force(v["score"])
        r["atr"] = round(r["atr"], 4) if r["atr"] else None
    return out
