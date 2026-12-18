"""Zones critiques : fourchettes de prix touchées et respectées au moins 3 fois.

Méthode (fixée à l'avance, déterministe, sans IA) :
1. Pivots : un plus bas local (resp. haut) est le plus bas (resp. haut) de la fenêtre ±K barres, et il est
   « respecté » si le cours s'en écarte ensuite d'au moins REACTION en REACTION_BARS barres.
   Journalier : K=5 ; hebdomadaire : K=2.
2. Regroupement : pivots journaliers triés par prix, regroupés tant qu'ils sont à moins de TOL du centre du groupe.
3. Touches : pivots du groupe, en fusionnant ceux à moins de 10 séances d'écart (un seul contact).
4. Pour chaque zone : fourchette, touches, dates, rôle (support, résistance, ancienne résistance devenue support),
   touches hebdomadaires, coïncidence avec la MM200, cassure nette à la clôture hebdo, solidité.
"""
from datetime import date

TOL = 0.015          # 1,5 % d'écart max au centre du groupe
REACTION = 0.03      # un pivot compte s'il est suivi d'un écart d'au moins 3 %
REACTION_BARS = 20
MIN_TOUCHES = 3
BREAK = 0.02         # clôture hebdo à plus de 2 % sous la zone = cassure nette
MERGE_DAYS = 10


def sma(closes, n):
    return sum(closes[-n:]) / n if len(closes) >= n else None


def pivots(bars, k, reaction=REACTION, reaction_bars=REACTION_BARS):
    """Liste de (index, 'bas'|'haut', prix)."""
    out = []
    n = len(bars)
    for i in range(k, n - k):
        lo, hi = bars[i]["low"], bars[i]["high"]
        win = bars[i - k:i + k + 1]
        nxt = bars[i + 1:i + 1 + reaction_bars]
        if not nxt:
            continue
        if lo <= min(b["low"] for b in win) and max(b["close"] for b in nxt) >= lo * (1 + reaction):
            out.append((i, "bas", lo))
        if hi >= max(b["high"] for b in win) and min(b["close"] for b in nxt) <= hi * (1 - reaction):
            out.append((i, "haut", hi))
    return out


def _cluster(points, tol=TOL):  # noqa
    groups = []
    for p in sorted(points, key=lambda x: x[2]):
        if groups:
            g = groups[-1]
            centre = sum(x[2] for x in g) / len(g)
            if abs(p[2] - centre) / centre <= tol:
                g.append(p)
                continue
        groups.append([p])
    return groups


def _merge_touches(group, bars, merge=MERGE_DAYS):
    """Fusionne les pivots trop proches dans le temps : un contact = une touche."""
    touches = []
    for p in sorted(group, key=lambda x: x[0]):
        if touches and p[0] - touches[-1][0] < merge:
            continue
        touches.append(p)
    return touches


def _months_between(d1, d2):
    a, b = date.fromisoformat(d1), date.fromisoformat(d2)
    return (b - a).days / 30.4


def zones(daily, weekly, price=None, k=5, tol=TOL, reaction=REACTION, reaction_bars=REACTION_BARS, merge=MERGE_DAYS,
          min_bars=250, react_n=21):
    """Renvoie les zones à MIN_TOUCHES touches ou plus, de la plus solide à la moins solide.
    Paramètres par défaut = unité journalière ; les autres unités (4H, 1H, 15M) passent les leurs."""
    if len(daily) < min_bars:
        return []
    price = price if price is not None else daily[-1]["close"]
    closes = [b["close"] for b in daily]
    mm200 = sma(closes, 200)
    dpiv = pivots(daily, k, reaction=reaction, reaction_bars=reaction_bars)
    wpiv = pivots(weekly, 2, reaction=0.04, reaction_bars=8) if len(weekly) > 20 else []
    out = []
    for g in _cluster(dpiv, tol):
        touches = _merge_touches(g, daily, merge)
        if len(touches) < MIN_TOUCHES:
            continue
        prices = [t[2] for t in touches]
        centre = sum(prices) / len(prices)
        lo, hi = min(min(prices), centre * 0.995), max(max(prices), centre * 1.005)
        dates = [daily[t[0]]["date"] for t in touches]
        kinds = [t[1] for t in touches]
        wt = [p for p in wpiv if lo * (1 - tol / 2) <= p[2] <= hi * (1 + tol / 2)]
        if hi < price:
            pos = "sous le cours"
        elif lo > price:
            pos = "au-dessus du cours"
        else:
            pos = "cours dans la zone"
        if all(k == "bas" for k in kinds):
            role = "support"
        elif all(k == "haut" for k in kinds):
            role = "résistance"
        else:
            first_low = kinds.index("bas")
            role = ("ancienne résistance devenue support" if "haut" in kinds[:first_low] and kinds[-1] == "bas"
                    else "ancien support devenu résistance" if kinds[-1] == "haut" and "bas" in kinds[:-1]
                    else "support et résistance")
        # cassure nette : clôture hebdo à plus de BREAK sous la zone après la dernière touche en support
        cassee = None
        if kinds[-1] == "bas" or pos != "au-dessus du cours":
            last = dates[-1]
            if weekly:
                cassee = any(w["date"] > last and w["close"] < lo * (1 - BREAK) for w in weekly)
            else:  # unités intraday : clôtures de l'unité elle-même, après la dernière touche
                lt = touches[-1][0]
                cassee = sum(1 for b in daily[lt + 1:] if b["close"] < lo * (1 - BREAK / 2)) >= 3
            # une clôture repassée au-dessus ensuite ne compte pas comme nouvelle touche : la zone reste cassée
        span = _months_between(dates[0], dates[-1])
        # réactions historiques : après chaque touche, plus forte hausse et plus forte baisse sur 21 séances
        reac = []
        for i, k, p in touches:
            if k != kinds[-1] and kinds.count(kinds[-1]) >= 2:
                continue  # réactions du rôle actuel seulement (rebonds pour un support, rejets pour une résistance)
            nxt = daily[i + 1:i + 1 + react_n]
            if len(nxt) >= 10:
                reac.append({"date": daily[i]["date"], "type": k,
                             "hausse_21j": round((max(b["high"] for b in nxt) / p - 1) * 100, 1),
                             "baisse_21j": round((min(b["low"] for b in nxt) / p - 1) * 100, 1)})
        mm = bool(mm200 and lo * 0.99 <= mm200 <= hi * 1.01)
        solidite = round(len(touches) + min(span / 12, 3) + 0.5 * len(wt) + (1 if mm else 0) - (5 if cassee else 0), 1)
        out.append({
            "bas": round(lo, 4), "haut": round(hi, 4), "touches": len(touches), "dates": dates,
            "times": [daily[t[0]].get("t") for t in touches],
            "types": kinds, "touches_hebdo": len(wt), "role": role, "position": pos,
            "mm200": mm, "cassee": bool(cassee), "invalidation": round(lo * (1 - BREAK), 4), "reactions": reac, "etalement_mois": round(span, 1), "solidite": solidite,
        })
    out.sort(key=lambda z: -z["solidite"])
    return out


def est_support(z):
    """Zone d'achat = vrai support : au moins 2 rebonds sur des plus bas, et soit plus de rebonds que de rejets,
    soit un dernier contact qui est un rebond (ancienne résistance devenue support)."""
    t = z.get("types", [])
    nb, nh = t.count("bas"), t.count("haut")
    return nb >= 2 and (nb >= nh or t[-1] == "bas")


def zone_sous_cours(zs, price):
    """Support valable (non cassé, au moins 2 rebonds sur des plus bas) le plus proche sous le cours, ou contenant
    le cours. Distance en % (positive)."""
    best = None
    for z in zs:
        if z["cassee"] or z["bas"] > price or not est_support(z):
            continue
        d = 0.0 if z["haut"] >= price else (price - z["haut"]) / price
        if best is None or d < best[1]:
            best = (z, d)
    return (best[0], round(best[1] * 100, 2)) if best else (None, None)


def zone_au_dessus(zs, price):
    best = None
    for z in zs:
        if z["bas"] <= price:
            continue
        d = (z["bas"] - price) / price
        if best is None or d < best[1]:
            best = (z, d)
    return (best[0], round(best[1] * 100, 2)) if best else (None, None)
