"""Dossier technique d'un titre : baisse, comparaison secteur et S&P, zones critiques, signaux d'entrée et de sortie.
Tout vient des cours Yahoo. Si les cours manquent, le dossier le dit (champ "erreur") au lieu d'inventer."""
from datetime import date, timedelta

from . import zones as Z
from .net import yahoo

SP500 = "^GSPC"


def _r(x, n=2):
    return None if x is None else round(x, n)


def _pct(x):
    return None if x is None else round(x * 100, 1)


def _drawdown_index(bars, start, end):
    """Baisse max d'un indice entre deux dates (clôture de départ vers plus bas de clôture)."""
    seg = [b for b in bars if start <= b["date"] <= end]
    if len(seg) < 2:
        return None
    return min(b["close"] for b in seg) / seg[0]["close"] - 1


def signaux(daily, zone):
    """Creux plus haut, cassure de résistance locale, stabilisation dans la zone."""
    recent = daily[-90:]
    piv = Z.pivots(recent, 3, reaction=0.015, reaction_bars=10)
    lows = [(i, p) for i, k, p in piv if k == "bas"]
    highs = [(i, p) for i, k, p in piv if k == "haut"]
    px = daily[-1]["close"]
    creux_plus_haut = len(lows) >= 2 and lows[-1][1] > lows[-2][1] and px > lows[-1][1]
    # cassure : clôture au-dessus du dernier plus haut local postérieur au dernier creux
    cassure = False
    if lows:
        after = [h for h in highs if h[0] > lows[-1][0] - 15 and h[0] < len(recent) - 1]
        if after:
            cassure = px > after[-1][1]
    stabilise = False
    if zone:
        last5 = [b["close"] for b in daily[-5:]]
        stabilise = all(zone["bas"] * 0.98 <= c <= zone["haut"] * 1.03 for c in last5)
    return {"creux_plus_haut": creux_plus_haut, "cassure_resistance_locale": cassure, "stabilise_dans_zone": stabilise,
            "derniers_creux": [{"date": recent[i]["date"], "prix": _r(p)} for i, p in lows[-3:]]}


def dossier(t, secteur_etf=None):
    meta, daily = yahoo(t, "5y", "1d")
    _, weekly = yahoo(t, "5y", "1wk")
    if len(daily) < 260:
        return {"ticker": t, "erreur": "cours Yahoo indisponibles ou historique trop court"}
    px = daily[-1]["close"]
    last = daily[-252:]
    i_hi = max(range(len(last)), key=lambda i: last[i]["high"])
    hi = last[i_hi]["high"]
    after = last[i_hi:]
    i_lo = min(range(len(after)), key=lambda i: after[i]["low"])
    creux = after[i_lo]["low"]
    d_hi, d_lo = last[i_hi]["date"], after[i_lo]["date"]
    closes = [b["close"] for b in daily]
    zs = Z.zones(daily, weekly, px)
    z_sous, dist = Z.zone_sous_cours(zs, px)
    z_dessus, dist_dessus = Z.zone_au_dessus(zs, px)
    _, sp = yahoo(SP500, "2y", "1d")
    sect = yahoo(secteur_etf, "2y", "1d")[1] if secteur_etf else []
    out = {
        "ticker": t, "devise": meta.get("currency"), "bourse": meta.get("fullExchangeName") or meta.get("exchangeName"),
        "date_cours": daily[-1]["date"], "cours": _r(px),
        "plus_haut_52s": _r(hi), "date_plus_haut": d_hi, "creux_depuis": _r(creux), "date_creux": d_lo,
        "baisse_au_creux_pct": _r((creux / hi - 1) * 100, 1), "baisse_actuelle_pct": _r((px / hi - 1) * 100, 1),
        "sp500_meme_periode_pct": _pct(_drawdown_index(sp, d_hi, d_lo)),
        "secteur_etf": secteur_etf,
        "secteur_meme_periode_pct": _pct(_drawdown_index(sect, d_hi, d_lo)),
        "mm200": _r(Z.sma(closes, 200)), "cours_vs_mm200_pct": _r((px / Z.sma(closes, 200) - 1) * 100, 1),
        "zones_critiques": zs[:6], "nb_zones": len(zs),
        "zone_sous_cours": z_sous, "distance_zone_sous_cours_pct": dist,
        "zone_resistance_au_dessus": z_dessus, "distance_resistance_pct": dist_dessus,
        "distance_plus_haut_avant_baisse_pct": _r((hi / px - 1) * 100, 1),
    }
    out["signal"] = signaux(daily, z_sous)
    return out


def suivi_position(t, pos):
    """Contrôles quotidiens pour une ligne détenue : sortie (3 clôtures hebdo sous la zone d'entrée),
    renforcement possible (au-dessus du prix d'entrée + creux plus haut), retour vers le plus haut d'avant baisse."""
    d = dossier(t)
    if "erreur" in d:
        return d
    _, weekly = yahoo(t, "5y", "1wk")
    zone = pos.get("zone_entree")  # [bas, haut]
    sous = 0
    if zone:
        # semaine en cours exclue tant qu'elle n'est pas finie
        today = date.today()
        wk = [w for w in weekly if date.fromisoformat(w["date"]) <= today - timedelta(days=today.weekday() + 1)] or weekly
        for w in reversed(wk):
            if w["close"] < zone[0]:
                sous += 1
            else:
                break
    pe = pos.get("prix_entree")
    d["position"] = {
        "semaines_sous_zone_entree": sous, "sortie_zone": sous >= 3,
        "au_dessus_entree": bool(pe and d["cours"] > pe),
        "renforcement_technique_ok": bool(pe and d["cours"] > pe and d["signal"]["creux_plus_haut"]),
        "proche_plus_haut": d["distance_plus_haut_avant_baisse_pct"] is not None and d["distance_plus_haut_avant_baisse_pct"] <= 3,
        "proche_resistance": d["distance_resistance_pct"] is not None and d["distance_resistance_pct"] <= 2
                             and (d["zone_resistance_au_dessus"] or {}).get("touches", 0) >= 4,
    }
    return d


# ---------------------------------------------------------------------------------------------------------------
# Score qualité /100 et statut. Pondérations fixées à l'avance (v1), PAS encore calibrées sur l'historique :
# la page Memory mesure ce que deviennent les zones pour pouvoir les ajuster plus tard. Ce n'est pas une probabilité.
SCORE_VERSION = "v1-2026-12-18"


def statut(d):
    z, dist = d.get("zone_sous_cours"), d.get("distance_zone_sous_cours_pct")
    cassees = [x for x in d.get("zones_critiques", []) if x["cassee"] and x["bas"] > d["cours"]]
    if not z:
        return "Invalidated" if cassees else "No zone"
    if dist <= 1:
        return "In Zone"
    if dist <= 5:
        return "Near Zone"
    return "Emerging"


def score(d):
    """Renvoie (score, détail). Chaque composante est bornée ; total sur 100."""
    z, dist, s = d.get("zone_sous_cours"), d.get("distance_zone_sous_cours_pct"), d["signal"]
    dd = d["baisse_au_creux_pct"]
    c = {}
    c["zone"] = min(30, round(z["solidite"] * 2, 1)) if z else 0                      # solidité de la zone
    c["retracement"] = 20 if -40 <= dd <= -15 else 12 if -15 < dd <= -10 or -55 <= dd < -40 else 0
    rel = 0
    if d.get("sp500_meme_periode_pct") is not None and dd < d["sp500_meme_periode_pct"]:
        rel += 7.5
    if d.get("secteur_meme_periode_pct") is not None and dd < d["secteur_meme_periode_pct"]:
        rel += 7.5
    c["baisse_relative"] = rel                                                          # baisse plus forte que S&P / secteur
    c["proximite"] = round(max(0, 15 - 1.5 * dist), 1) if dist is not None else 0
    c["price_action"] = (5 if s["creux_plus_haut"] else 0) + (5 if s["cassure_resistance_locale"] else 0)
    c["multi_timeframe"] = 5 if z and z["touches_hebdo"] >= 2 else 2 if z and z["touches_hebdo"] == 1 else 0
    c["mm200"] = 5 if z and z["mm200"] else 0
    total = round(sum(c.values()))
    if dd > -10:                       # pas de vraie baisse : pas un Quality Dip
        c["baisse_relative"] = 0
        total = min(round(sum(c.values())), 40)
    if statut(d) in ("Invalidated", "No zone"):
        total = min(total, 20)
    return total, c


def configuration(d):
    z = d.get("zone_sous_cours")
    if not z:
        return "Pas de zone valable"
    qd = "Quality Dip" if d["baisse_au_creux_pct"] <= -15 else "Correction" if d["baisse_au_creux_pct"] <= -8 else "Tendance"
    return f"{qd} · {z['role']}"


def volume_relatif(daily):
    v = [b.get("volume") or 0 for b in daily]
    if len(v) < 120 or not sum(v[-100:]):
        return None
    return round((sum(v[-20:]) / 20) / (sum(v[-100:]) / 100), 2)


def enrichir(d):
    """Ajoute statut, score, configuration et volume relatif à un dossier."""
    if "erreur" in d:
        return d
    _, daily = yahoo(d["ticker"], "5y", "1d")
    d["volume_relatif"] = volume_relatif(daily)
    d["statut"] = statut(d)
    d["score"], d["score_detail"] = score(d)
    d["score_version"] = SCORE_VERSION
    d["configuration"] = configuration(d)
    return d


def bougies(ticker, n=520):
    """OHLC compact pour le graphique (2 ans environ)."""
    _, daily = yahoo(ticker, "5y", "1d")
    return [[b["date"], round(b["open"], 4), round(b["high"], 4), round(b["low"], 4), round(b["close"], 4), int(b.get("volume") or 0)]
            for b in daily[-n:]]
