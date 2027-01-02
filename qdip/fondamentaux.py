"""Critères 6 à 8 (rentabilité, dette, prix) calculés depuis les comptes publiés par Yahoo Finance, sans IA ni recherche web.
Une donnée absente donne `ok: None` : on ne remplace jamais par une valeur inventée."""
import statistics
import time
from urllib.parse import quote

from . import net

CHAMPS = ("TotalDebt", "CashCashEquivalentsAndShortTermInvestments", "NormalizedEBITDA", "FreeCashFlow", "InvestedCapital",
          "EBIT", "TaxRateForCalcs", "NetIncomeCommonStockholders", "CommonStockEquity", "OperatingRevenue", "OperatingIncome", "PeRatio")
PERIODES = ("annual", "quarterly", "trailing")
ROIC_MIN, DETTE_MAX, MARGE_TOLERANCE = 15.0, 3.0, 3.0  # %, fois l'EBITDA, points de marge


def lire(ticker):
    """{type: [(date, valeur)]} trié par date ; {} si Yahoo ne répond pas."""
    url = f"https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{quote(ticker, safe='-.^=')}"
    params = {"symbol": ticker, "type": ",".join(p + c for c in CHAMPS for p in PERIODES),
              "period1": int(time.time()) - 6 * 365 * 86400, "period2": int(time.time())}
    for essai in range(3):
        try:
            r = net._session.get(url, params=params, headers={"User-Agent": net.UA}, timeout=25)
            r.raise_for_status()
            out = {}
            for x in r.json()["timeseries"]["result"]:
                k = x["meta"]["type"][0]
                v = sorted((a["asOfDate"], a["reportedValue"]["raw"]) for a in x.get(k) or [] if a)
                if v:
                    out[k] = v
            return out
        except Exception:
            time.sleep(1 + 2 * essai)
    return {}


def dernier(s, champ, periodes=("trailing", "annual")):
    """Valeur la plus récente parmi les périodes demandées."""
    pts = [s[p + champ][-1] for p in periodes if s.get(p + champ)]
    return max(pts)[1] if pts else None


def rentabilite(s):
    fcf = dernier(s, "FreeCashFlow")
    ebit, capital = dernier(s, "EBIT"), dernier(s, "InvestedCapital", ("quarterly", "annual"))
    if ebit is None:  # sociétés financières : pas d'EBIT publié, on regarde le ROE
        rn, fp = dernier(s, "NetIncomeCommonStockholders"), dernier(s, "CommonStockEquity", ("quarterly", "annual"))
        if rn is None or not fp or fp <= 0:
            return None, "ROIC and ROE not available"
        roe = rn / fp * 100
        return roe >= ROIC_MIN, f"ROE {roe:.0f}% (Yahoo Finance accounts)"
    if capital is None or fcf is None:
        return None, "ROIC or free cash flow not available"
    impot = dernier(s, "TaxRateForCalcs")
    nopat = ebit * (1 - (impot if impot is not None and 0 <= impot < 0.5 else 0.25))
    operant = capital - (dernier(s, "CashCashEquivalentsAndShortTermInvestments", ("quarterly", "annual")) or 0)  # hors trésorerie
    roic = nopat / operant * 100 if operant > 0 else None
    bon = nopat > 0 if roic is None else roic >= ROIC_MIN
    txt = f"ROIC excluding cash {roic:.0f}%" if roic is not None else "More cash than invested capital"
    marges = [o / r * 100 for (d, o), (d2, r) in zip(s.get("annualOperatingIncome", []), s.get("annualOperatingRevenue", [])) if d == d2 and r]
    o, r = dernier(s, "OperatingIncome"), dernier(s, "OperatingRevenue")
    stable = True
    if len(marges) >= 3 and o is not None and r:
        m, moy = o / r * 100, statistics.mean(marges)
        stable = m >= moy - MARGE_TOLERANCE
        txt += f", operating margin {m:.0f}% vs {moy:.0f}% average since {s['annualOperatingIncome'][0][0][:4]}"
    txt += f", free cash flow {'positive' if fcf > 0 else 'negative'} (Yahoo Finance accounts)"
    return bon and stable and fcf > 0, txt


def dette(s):
    if dernier(s, "EBIT") is None:
        return None, "Financial company: check the capital ratio (CET1) instead"
    b = ("quarterly", "annual")
    dt, cash, e = dernier(s, "TotalDebt", b), dernier(s, "CashCashEquivalentsAndShortTermInvestments", b), dernier(s, "NormalizedEBITDA")
    if dt is None or cash is None or e is None:
        return None, "Net debt or EBITDA not available"
    if dt <= cash:
        return True, "Net cash (Yahoo Finance accounts)"
    if e <= 0:
        return False, "Net debt with negative EBITDA (Yahoo Finance accounts)"
    return (dt - cash) / e < DETTE_MAX, f"Net debt / EBITDA {(dt - cash) / e:.1f}x (Yahoo Finance accounts)"


def prix(s, barres):
    """Multiple de bénéfices actuel contre sa médiane mensuelle. Avec le P/E publié, le bénéfice par action de chaque date
    vaut cours / P/E (donc dans la bonne devise). Sans P/E (beaucoup de titres européens), on suit cours / bénéfice net :
    le nombre d'actions et la devise, supposés stables, s'annulent dans la comparaison."""
    pe = {d: v for d, v in s.get("annualPeRatio", []) + s.get("quarterlyPeRatio", []) if v and v > 0}
    bpa = []
    for d in sorted(pe):
        avant = [b for b in barres if b["date"] <= d]
        if avant:
            bpa.append((d, avant[-1]["raw_close"] / pe[d]))
    limite = time.strftime("%Y-%m-%d", time.gmtime(time.time() - 300 * 86400))
    publie = bool(bpa) and bpa[-1][0] >= limite
    if not publie:
        rn = s.get("annualNetIncomeCommonStockholders", []) + s.get("trailingNetIncomeCommonStockholders", [])
        bpa = sorted({d: v for d, v in rn if v and v > 0}.items())
        if not bpa or bpa[-1][0] < limite or bpa[-1][0] < max(d for d, _ in rn):  # vieux, ou dernière période en perte
            return None, "P/E history not available"
    mois = {}
    for b in barres:
        connus = [e for d, e in bpa if d <= b["date"]]
        if connus:
            mois[b["date"][:7]] = b["raw_close"] / connus[-1]
    if len(mois) < 30:
        return None, "P/E history too short"
    actuel, med = barres[-1]["raw_close"] / bpa[-1][1], statistics.median(mois.values())
    ans = f"{len(mois) / 12:.0f} years"
    if publie:
        return actuel < med, f"Trailing P/E {actuel:.1f} vs {med:.1f} median over {ans} (Yahoo Finance)"
    return actuel < med, f"Price to earnings {abs(actuel / med - 1) * 100:.0f}% {'below' if actuel < med else 'above'} its median over {ans} (estimate from Yahoo Finance accounts)"


def criteres(ticker):
    s = lire(ticker)
    _, barres = net.yahoo(ticker, "5y", "1d")
    res = {"High profitability": rentabilite(s), "Manageable debt": dette(s), "Reasonable price": prix(s, barres)}
    return {k: {"ok": None if ok is None else bool(ok), "detail": d} for k, (ok, d) in res.items()}


def completer(listes, calcules):
    """Remplit, dans les fiches de Claude, les critères 6 à 8 laissés sans réponse alors que le code les a calculés."""
    for k in ("passe", "tres_proche"):
        for x in listes.get(k, []):
            calc = calcules.get(x.get("ticker")) or {}
            crit = x.setdefault("criteres", [])
            for nom, v in calc.items():
                c = next((c for c in crit if c.get("critere") == nom), None)
                if c is None:
                    crit.append(dict(v, critere=nom))
                elif c.get("ok") is None and v["ok"] is not None:
                    c.update(v)
