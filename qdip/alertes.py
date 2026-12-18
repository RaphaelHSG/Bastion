"""Alertes personnelles créées depuis l'app : une issue GitHub ouverte dont le titre commence par [ALERTE].
Format du titre : « [ALERTE] NKE sous 61.2 » ou « [ALERTE] NESN.SW au-dessus 82,5 ».
Chaque soir, le workflow lit les issues ouvertes, compare au dernier cours de clôture, notifie via ntfy, commente
et ferme l'issue quand l'alerte est déclenchée."""
import os
import re

import requests

RX = re.compile(r"^\[ALERTE\]\s*(\S+)\s+(sous|au-dessus|dessus)\s+([\d'.,]+)", re.I)


def _api(path, method="GET", **kw):
    tok, repo = os.environ.get("GITHUB_TOKEN"), os.environ.get("GITHUB_REPOSITORY")
    if not tok or not repo:
        return None
    r = requests.request(method, f"https://api.github.com/repos/{repo}{path}", timeout=20,
                         headers={"Authorization": f"Bearer {tok}", "Accept": "application/vnd.github+json"}, **kw)
    r.raise_for_status()
    return r.json() if r.text else {}


def lire():
    try:
        issues = _api("/issues?state=open&per_page=100") or []
    except Exception as e:
        print("alertes : lecture impossible", e)
        return []
    out = []
    for it in issues:
        if "pull_request" in it:
            continue
        m = RX.match(it.get("title", "").strip())
        if not m:
            continue
        prix = float(m.group(3).replace("'", "").replace(",", "."))
        out.append({"numero": it["number"], "ticker": m.group(1).upper(), "sens": "sous" if m.group(2).lower() == "sous" else "au-dessus",
                    "prix": prix, "url": it["html_url"], "cree": it["created_at"][:10], "note": (it.get("body") or "")[:300]})
    return out


def verifier(alertes, cours, notifier):
    """cours = {ticker: (prix, date)}. Renvoie la liste des alertes restantes (non déclenchées)."""
    restent = []
    for a in alertes:
        c = cours.get(a["ticker"])
        if not c:
            a["etat"] = "cours indisponible"
            restent.append(a)
            continue
        px, d = c
        hit = px < a["prix"] if a["sens"] == "sous" else px > a["prix"]
        a["dernier_cours"] = px
        if not hit:
            restent.append(a)
            continue
        txt = f"{a['ticker']} a clôturé à {px:.2f} le {d}, {a['sens']} de ton seuil {a['prix']:.2f}."
        try:
            notifier(f"Bastion · alerte {a['ticker']}", txt)
            _api(f"/issues/{a['numero']}/comments", "POST", json={"body": "Alerte déclenchée : " + txt})
            _api(f"/issues/{a['numero']}", "PATCH", json={"state": "closed"})
        except Exception as e:
            print("alerte", a["numero"], e)
            restent.append(a)
    return restent
