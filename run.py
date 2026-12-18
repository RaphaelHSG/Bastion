"""Bastion : analyste « Quality Dip ».

  python run.py top     balayage complet + rapport Claude (mot-code « top »)
  python run.py suivi   contrôle quotidien des titres suivis et des positions, sans IA, avec alertes ntfy

Recherche uniquement : aucun ordre n'est passé. Ce n'est pas un conseil financier."""
import json
import os
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from qdip import technique
from qdip.net import ntfy

ROOT = Path(__file__).resolve().parent
DATA, DOCS = ROOT / "data", ROOT / "docs" / "data"
APP_URL = os.environ.get("APP_URL", "https://raphaelhsg.github.io/Bastion/")
SEUIL_BAISSE = float(os.environ.get("SEUIL_PREFILTRE", "-12"))  # marge sous le repère de -15 %, l'IA tranche


def load(p, default):
    try:
        return json.loads(Path(p).read_text("utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def save(p, obj):
    p = Path(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=1), "utf-8")


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def univers():
    u = load(DATA / "univers.json", {"titres": []})["titres"]
    return [x for x in u if not x["ticker"].upper().endswith(".MI")]


def suivis():
    w = load(DATA / "watchlist.json", {})
    return [dict(x, liste=k) for k in ("passe", "tres_proche") for x in w.get(k, [])]


def cmd_top():
    from qdip import analyste
    today = date.today().isoformat()
    u = univers()
    secteur = {x["ticker"]: x.get("secteur") for x in u}
    noms = {x["ticker"]: x["nom"] for x in u}
    prec = load(DATA / "watchlist.json", {})
    garder = {x["ticker"] for x in suivis()}
    positions = load(DATA / "positions.json", {"lignes": []})["lignes"]
    garder |= {p["ticker"] for p in positions}
    for t in garder:
        noms.setdefault(t, t)
    candidats, ecartes, erreurs = [], [], []
    for t in list(noms):
        d = technique.dossier(t, secteur.get(t))
        if "erreur" in d:
            erreurs.append({"ticker": t, "nom": noms[t], "erreur": d["erreur"]})
            continue
        d["nom"] = noms[t]
        if d["baisse_au_creux_pct"] <= SEUIL_BAISSE or t in garder:
            candidats.append(d)
        else:
            ecartes.append({"ticker": t, "nom": noms[t], "baisse_au_creux_pct": d["baisse_au_creux_pct"]})
        print(f"{t:10} creux {d['baisse_au_creux_pct']:>6}%  zones {d['nb_zones']}")
    candidats.sort(key=lambda d: d["baisse_au_creux_pct"])
    payload = {"date": today, "precedents": {k: prec.get(k, []) for k in ("passe", "tres_proche")},
               "positions": positions, "candidats": candidats,
               "ecartes_technique": ecartes, "cours_indisponibles": erreurs}
    rapport, listes, usage = analyste.top(payload)
    rec = {"date": today, "genere_le": now(), "rapport": rapport, "listes": listes, "usage": usage,
           "nb_univers": len(noms), "nb_candidats": len(candidats), "cours_indisponibles": erreurs}
    save(DATA / "rapports" / f"{today}.json", dict(rec, dossiers=candidats))
    (DATA / "rapports" / f"{today}.md").write_text(rapport, "utf-8")
    if listes:
        save(DATA / "watchlist.json", {"date": today, **{k: listes.get(k, []) for k in ("passe", "tres_proche", "ecartes")}})
    save(DOCS / "top.json", dict(rec, dossiers={d["ticker"]: d for d in candidats}))
    save(DOCS / "rapports" / f"{today}.json", rec)
    hist = load(DOCS / "historique.json", [])
    hist = [h for h in hist if h["date"] != today] + [{"date": today, "passe": [x["ticker"] for x in listes.get("passe", [])],
                                                      "tres_proche": [x["ticker"] for x in listes.get("tres_proche", [])]}]
    save(DOCS / "historique.json", hist[-60:])
    topic = os.environ.get("NTFY_TOPIC")
    if topic:
        p = ", ".join(x.get("nom") or x["ticker"] for x in listes.get("passe", [])) or "aucune"
        tp = ", ".join(x.get("nom") or x["ticker"] for x in listes.get("tres_proche", [])) or "aucune"
        ntfy(topic, "Bastion · rapport top prêt", f"Passe : {p}\nTrès proche : {tp}", APP_URL, tags="mag")
    cmd_suivi(notify=False)


def alertes_titre(d, s, today):
    out = []
    z, dist = d.get("zone_sous_cours"), d.get("distance_zone_sous_cours_pct")
    sig = d["signal"]
    res = s.get("prochains_resultats")
    blackout = False
    if res:
        try:
            blackout = 0 <= (date.fromisoformat(res) - today).days <= 14
        except ValueError:
            pass
    if z and z["touches"] >= 3 and dist is not None:
        if dist <= 1 and sig["stabilise_dans_zone"] and (sig["creux_plus_haut"] or sig["cassure_resistance_locale"]):
            txt = (f"Dans la zone {z['bas']:.2f}-{z['haut']:.2f} ({z['touches']} touches), stabilisé, "
                   + ("creux plus haut" if sig["creux_plus_haut"] else "cassure de résistance locale"))
            if blackout:
                out.append(("entree_bloquee", "info", txt + f". Mais résultats le {res} : pas d'achat avant."))
            else:
                out.append(("entree", "high", txt + ". Conditions techniques d'entrée (200 CHF) réunies : vérifie le reste."))
        elif dist <= 1:
            out.append(("dans_zone", "default", f"Arrivé dans la zone {z['bas']:.2f}-{z['haut']:.2f} ({z['touches']} touches). Pas encore de signal de rebond."))
        elif dist <= 3:
            out.append(("approche", "low", f"À {dist} % de la zone {z['bas']:.2f}-{z['haut']:.2f} ({z['touches']} touches)."))
    return out


def alertes_position(d, p):
    out, q = [], d.get("position", {})
    if q.get("sortie_zone"):
        out.append(("sortie", "urgent", f"{q['semaines_sous_zone_entree']} clôtures hebdo sous la zone d'entrée : condition de sortie complète."))
    if q.get("renforcement_technique_ok"):
        out.append(("renfort", "default", "Au-dessus de ton prix d'entrée avec un creux plus haut : renforcement technique possible "
                                          "(paliers 600 et 800 CHF : seulement après une nouvelle publication conforme)."))
    if q.get("proche_plus_haut"):
        out.append(("plus_haut", "high", f"Revient vers son plus haut d'avant la baisse ({d['plus_haut_52s']})."))
    if q.get("proche_resistance"):
        z = d["zone_resistance_au_dessus"]
        out.append(("resistance", "high", f"Proche d'une résistance majeure {z['bas']:.2f}-{z['haut']:.2f} ({z['touches']} touches)."))
    return out


def cmd_suivi(notify=True):
    today = date.today()
    etat = load(DATA / "etat.json", {"envoyees": {}})
    lignes, toutes = [], []
    for s in suivis():
        d = technique.dossier(s["ticker"], s.get("secteur"))
        if "erreur" in d:
            lignes.append({"ticker": s["ticker"], "nom": s.get("nom"), "liste": s["liste"], "erreur": d["erreur"]})
            continue
        a = alertes_titre(d, s, today)
        lignes.append({"ticker": s["ticker"], "nom": s.get("nom"), "liste": s["liste"], "prochains_resultats": s.get("prochains_resultats"),
                       "dossier": d, "alertes": [x[2] for x in a]})
        toutes += [(s["ticker"], s.get("nom") or s["ticker"]) + x for x in a]
    pos_out = []
    for p in load(DATA / "positions.json", {"lignes": []})["lignes"]:
        d = technique.suivi_position(p["ticker"], p)
        if "erreur" in d:
            pos_out.append({**p, "erreur": d["erreur"]})
            continue
        a = alertes_position(d, p)
        pos_out.append({**p, "dossier": d, "alertes": [x[2] for x in a]})
        toutes += [(p["ticker"], p["ticker"]) + x for x in a]
    save(DOCS / "suivi.json", {"date": today.isoformat(), "genere_le": now(), "titres": lignes, "positions": pos_out})
    topic = os.environ.get("NTFY_TOPIC")
    if notify and topic:
        limite = (today - timedelta(days=5)).isoformat()
        for t, nom, kind, prio, txt in toutes:
            if prio == "low":
                continue
            key = f"{t}:{kind}"
            if etat["envoyees"].get(key, "") >= limite:
                continue
            try:
                ntfy(topic, f"Bastion · {nom}", txt, APP_URL, priority=prio)
                etat["envoyees"][key] = today.isoformat()
            except Exception as e:
                print("notification", t, e)
        save(DATA / "etat.json", etat)
    print(f"suivi : {len(lignes)} titres, {len(pos_out)} positions, {len(toutes)} alertes")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "suivi"
    {"top": cmd_top, "suivi": cmd_suivi}[mode]()
