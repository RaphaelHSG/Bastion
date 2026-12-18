"""Cours Yahoo Finance (endpoint chart, sans clé) et notification ntfy."""
import time
from urllib.parse import quote

import requests

UA = "Mozilla/5.0 (Bastion research tool)"
_session = requests.Session()
_cache = {}


def yahoo(ticker, rng="5y", interval="1d"):
    """Renvoie (meta, barres). Barres = liste de dicts date/open/high/low/close/volume triée par date, ajustée des
    splits et dividendes. ([], {}) si Yahoo ne répond pas : on ne remplace jamais par des valeurs inventées."""
    key = (ticker, rng, interval)
    if key in _cache:
        return _cache[key]
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{quote(ticker, safe='-.^=')}?range={rng}&interval={interval}&events=split,div"
    meta, out = {}, []
    for attempt in range(3):
        try:
            r = _session.get(url, headers={"User-Agent": UA}, timeout=25)
            if r.status_code == 404:
                break
            r.raise_for_status()
            res = r.json()["chart"]["result"][0]
            meta = res.get("meta") or {}
            ts = res.get("timestamp") or []
            q = res["indicators"]["quote"][0]
            adj = (res["indicators"].get("adjclose") or [{}])[0].get("adjclose") or q["close"]
            for i, t in enumerate(ts):
                o, c, a = q["open"][i], q["close"][i], adj[i]
                hi, lo = q["high"][i], q["low"][i]
                if None in (o, c, a, hi, lo) or c <= 0:
                    continue
                f = a / c
                out.append({"date": time.strftime("%Y-%m-%d", time.gmtime(t + meta.get("gmtoffset", 0))), "t": t,
                            "open": o * f, "high": hi * f, "low": lo * f, "close": a, "raw_close": c,
                            "volume": (q.get("volume") or [0] * len(ts))[i] or 0})
            break
        except Exception:
            time.sleep(2 + attempt * 3)
    # dédoublonne (Yahoo renvoie parfois la séance du jour deux fois)
    seen, bars = set(), []
    daily = interval in ("1d", "1wk", "1mo")
    for b in out:
        k = b["date"] if daily else b["t"]
        if k not in seen:
            seen.add(k)
            bars.append(b)
    _cache[key] = (meta, bars)
    return meta, bars


def ntfy(topic, title, body, url=None, priority="default", tags="chart_with_downwards_trend"):
    headers = {"Title": title.encode("utf-8"), "Priority": priority, "Tags": tags}
    if url:
        headers["Click"] = url
    r = requests.post(f"https://ntfy.sh/{topic}", data=body.encode("utf-8"), headers=headers, timeout=20)
    r.raise_for_status()
