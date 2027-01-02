"""Bastion : analyste « Quality Dip ».

  python run.py top     balayage complet + rapport Claude (mot-code « top »)
  python run.py suivi   contrôle quotidien des titres suivis et des positions, sans IA, avec alertes ntfy

Recherche uniquement : aucun ordre n'est passé. Ce n'est pas un conseil financier."""
import json
import os
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from qdip import alertes as AL
from qdip import levels, technique
from qdip.net import ntfy, yahoo

ROOT = Path(__file__).resolve().parent
DATA, DOCS = ROOT / "data", ROOT / "docs" / "data"
APP_URL = os.environ.get("APP_URL", "https://raphaelhsg.github.io/Bastion/")
POTENTIEL_MIN = float(os.environ.get("POTENTIEL_MIN", "15"))  # % jusqu'au plus haut 52 sem. (frais bancaires)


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


def compact(d, pire):
    """Dossier réduit à ce qui sert à la stratégie (le dossier complet coûtait ~9 000 caractères par titre)."""
    z, r = d.get("zone_sous_cours") or {}, d.get("zone_resistance_au_dessus") or {}
    zone = {k: z.get(k) for k in ("bas", "haut", "touches", "touches_hebdo", "role", "mm200", "invalidation")} if z else None
    return {"ticker": d["ticker"], "nom": d["nom"], "bourse": d.get("bourse"), "devise": d.get("devise"),
            "cours": d["cours"], "date_cours": d.get("date_cours"), "plus_haut_52s": d.get("plus_haut_52s"),
            "date_plus_haut": d.get("date_plus_haut"), "creux": d.get("creux_depuis"), "date_creux": d.get("date_creux"),
            "baisse_au_creux_pct": d["baisse_au_creux_pct"], "baisse_actuelle_pct": d.get("baisse_actuelle_pct"),
            "potentiel_plus_haut_pct": d.get("distance_plus_haut_avant_baisse_pct"),
            "sp500_meme_periode_pct": d.get("sp500_meme_periode_pct"), "secteur_etf": d.get("secteur_etf"),
            "secteur_meme_periode_pct": d.get("secteur_meme_periode_pct"), "baisse_plus_forte_que_sp_et_secteur": pire,
            "mm200": d.get("mm200"), "cours_vs_mm200_pct": d.get("cours_vs_mm200_pct"),
            "support_sous_le_cours": zone, "distance_support_pct": d.get("distance_zone_sous_cours_pct"),
            "resistance_au_dessus": [r.get("bas"), r.get("haut")] if r else None,
            "signal_rebond": d.get("signal"), "statut_zone": d.get("statut"),
            "prochains_resultats_yahoo": d.get("prochains_resultats"), "criteres_calcules": d.get("criteres_calcules")}


def page_classer(listes, compacts):
    """Évalue chaque finaliste avec Page, puis trie « passe » et « très proche » chacun par P(A) décroissante.
    Un échec sur un titre le laisse à sa place, sans note."""
    from qdip import page
    usage = []
    for k in ("passe", "tres_proche"):
        for x in listes.get(k, []):
            if motif_rejet(x):
                continue  # sera écarté par page_decide : inutile de payer Page
            try:
                x["page"] = page.evaluer(x, compacts.get(x.get("ticker")))
                usage += x["page"].pop("usage", [])
                print(f"page: {x.get('ticker')} P(A)={x['page']['p_a']:.0%} écart={x['page']['ecart']}"
                      + (f" ({len(x['page']['problemes'])} réponses refaites ou écartées)" if x["page"].get("problemes") else ""))
            except Exception as e:
                print(f"page: {x.get('ticker')} non évalué ({e})")
    listes = page_decide(listes)
    tot = {"appels": len(usage), "in": sum(u["in"] for u in usage), "out": sum(u["out"] for u in usage),
           "usd": round(page.cout_usd(usage), 3)}
    return listes, tot


PAGE_SEUIL = float(os.environ.get("PAGE_SEUIL", "0.60"))
# Critères revus le 01.01.2027 : ce qui peut casser l'entreprise bloque, la solidité et le prix tolèrent un raté
BLOQUANTS = ("Durable advantage", "Pricing power", "Temporary problem", "Results and guidance", "Estimates holding")
TOLERES = ("High profitability", "Manageable debt", "Reasonable price")
ANCIENS_BLOQUANTS = ("No real bad news",)  # rapports d'avant la révision


def motif_rejet(x):
    """Raison d'écarter le titre avant Page, ou None."""
    rates = [c.get("critere") for c in x.get("criteres") or [] if c.get("ok") is False]
    durs = [c for c in rates if c in BLOQUANTS + ANCIENS_BLOQUANTS]
    if durs:
        return "Fails a blocking rule: " + ", ".join(durs)
    mous = [c for c in rates if c in TOLERES]
    return "Fails two or more rules: " + ", ".join(mous) if len(mous) >= 2 else None


def non_verifies(x):
    """Critères sans réponse qui empêchent le Pass : tout bloquant, et les tolérés dès que deux sont ratés ou sans réponse. Vide pour un rapport d'avant la révision."""
    vus = {c.get("critere"): c.get("ok") for c in x.get("criteres") or []}
    if not any(n in vus for n in ("Durable advantage", "Results and guidance", "Estimates holding") + TOLERES):
        return []
    flous = [n for n in TOLERES if vus.get(n) is None]
    rates = [n for n in TOLERES if vus.get(n) is False]
    return [n for n in BLOQUANTS if vus.get(n) is None] + (flous if len(flous) + len(rates) >= 2 else [])


def page_decide(listes):
    """Demande de Raphael (29.12) : l'agent Claude fait le sourcing (finalistes = « passe » + « très proche » de
    Claude, après la règle des +15 %), puis c'est Page qui décide : Pass si P(A) >= PAGE_SEUIL, sinon Close.
    Un critère bloquant non vérifié empêche aussi le Pass.
    Un titre sans résultat de Page reste Close (« not judged by Page »). Le verdict de Claude est gardé à part."""
    tous = []
    for k in ("passe", "tres_proche"):
        for x in listes.get(k, []):
            motif = motif_rejet(x)
            if motif:  # filet de sécurité : ces critères écartent le titre, même si Claude l'a laissé en finaliste
                listes.setdefault("ecartes", []).append({"ticker": x.get("ticker"), "nom": x.get("nom"),
                                                         "raison": motif})
                continue
            x["non_verifies"] = non_verifies(x)
            x.setdefault("verdict_claude", "passe" if k == "passe" else "très proche")
            tous.append(x)
    pa = lambda x: (x.get("page") or {}).get("p_a")
    tous.sort(key=lambda x: -(pa(x) or 0))
    listes["passe"] = [x for x in tous if pa(x) is not None and pa(x) >= PAGE_SEUIL and not x["non_verifies"]]
    listes["tres_proche"] = [x for x in tous if x not in listes["passe"]]
    listes["page_seuil"] = PAGE_SEUIL
    return listes


def cmd_page_rerun():
    """Refait Page sur les finalistes du dernier rapport qui n'ont pas de résultat (sans refaire le scan Claude)."""
    reps = sorted((DATA / "rapports").glob("*.json"))
    rec = load(reps[-1], {})
    L = rec.get("listes") or {}
    compacts = {d["ticker"]: compact(d, None) for d in rec.get("dossiers", [])}
    manque = {k: [x for x in L.get(k, []) if not x.get("page")] for k in ("passe", "tres_proche")}
    _, u = page_classer(manque, compacts)
    print("page_rerun:", u)
    rec["usage"] = dict(rec.get("usage") or {}, page_rerun=u)
    save(reps[-1], rec)
    cmd_page_seuil()
    cmd_build()


def cmd_page_seuil():
    """Applique la décision de Page au dernier rapport déjà fait (aucun appel à Claude), puis republie le site."""
    reps = sorted((DATA / "rapports").glob("*.json"))
    rec = load(reps[-1], {})
    from qdip import page
    for k in ("passe", "tres_proche"):
        for x in (rec.get("listes") or {}).get(k, []):
            if x.get("page") and page.recalculer(x["page"]) is None:
                x.pop("page")
    L = page_decide(rec.get("listes") or {})
    mv = {x.get("ticker"): x.get("mouvement") for x in L.get("top10", [])}
    L["top10"] = [dict(x, rang=i + 1, verdict=v, mouvement=mv.get(x.get("ticker"), "=")) for i, (v, x) in enumerate(
        [("passe", x) for x in L["passe"]] + [("très proche", x) for x in L["tres_proche"]])]
    save(reps[-1], rec)
    w = load(DATA / "watchlist.json", {})
    if w.get("date") == rec.get("date"):
        save(DATA / "watchlist.json", {"date": rec["date"], **{k: L.get(k, []) for k in ("top10", "passe", "tres_proche", "ecartes")}})


def cmd_page_en():
    """Met en anglais les textes de Page du dernier rapport (sans rien recalculer), puis republie le site."""
    from qdip import page
    reps = sorted((DATA / "rapports").glob("*.json"))
    if not reps:
        return
    rec = load(reps[-1], {})
    for k in ("passe", "tres_proche", "top10"):
        for x in (rec.get("listes") or {}).get(k, []):
            if x.get("page"):
                x["page"] = page.traduire(x["page"])
                print(f"page_en: {x.get('ticker')} ({k})")
    save(reps[-1], rec)
    w = load(DATA / "watchlist.json", {})
    if w.get("date") == rec.get("date"):
        save(DATA / "watchlist.json", {"date": rec["date"], **{k: rec["listes"].get(k, []) for k in ("top10", "passe", "tres_proche", "ecartes")}})
    cmd_build()


def cmd_top():
    """Scan complet (comme suivi), puis Claude classe le Top 10 du jour et écrit le rapport."""
    from qdip import analyste, fondamentaux
    today = date.today().isoformat()
    dossiers = cmd_suivi()
    prec = load(DATA / "watchlist.json", {})
    positions = load(DATA / "positions.json", {"lignes": []})["lignes"]
    # Révision du 01.01 : un seul filtre de prix, +15 % jusqu'au plus haut 52 sem. (frais bancaires), ce qui impose déjà
    # une baisse d'au moins 13 %. D'abord les titres posés sur une vraie zone de rebond (≥ 3 touches), par distance.
    def pire_que_marche(d):
        b, sp, sec = d["baisse_au_creux_pct"], d.get("sp500_meme_periode_pct"), d.get("secteur_meme_periode_pct")
        return (sp is None or b < sp) and (sec is None or b < sec)
    def potentiel(d):
        return (d["plus_haut_52s"] / d["cours"] - 1) * 100 if d.get("plus_haut_52s") and d.get("cours") else None
    def ordre(d):
        z, dist = d.get("zone_sous_cours") or {}, d.get("distance_zone_sous_cours_pct")
        return (0, dist) if (z.get("touches") or 0) >= 3 and dist is not None else (1, d["baisse_au_creux_pct"])
    admis = [d for d in dossiers.values() if not d["ticker"].endswith(".MI")]
    trop_proches = [d for d in admis if potentiel(d) is not None and potentiel(d) < POTENTIEL_MIN]
    candidats = sorted([d for d in admis if d not in trop_proches], key=ordre)
    ecartes = [{"ticker": d["ticker"], "nom": d["nom"], "raison": f"potentiel jusqu'au plus haut 52 sem. de {potentiel(d):.1f} % seulement (< {POTENTIEL_MIN:.0f} %)"}
               for d in trop_proches]
    scan = load(DOCS / "scan.json", {})
    for d in candidats:  # critères 6 à 8 : calculés, donc aucune recherche web à dépenser dessus
        try:
            d["criteres_calcules"] = fondamentaux.criteres(d["ticker"])
        except Exception as e:
            print("fondamentaux", d["ticker"], e)
    payload = {"date": today, "precedents": {k: [x.get("ticker") for x in prec.get(k, [])] for k in ("passe", "tres_proche")},
               "positions": positions, "candidats": [compact(d, pire_que_marche(d)) for d in candidats],
               "ecartes_technique": ecartes, "cours_indisponibles": scan.get("indisponibles", [])}
    rapport, listes, usage = analyste.top(payload)
    fondamentaux.completer(listes, {d["ticker"]: d.get("criteres_calcules") for d in candidats})
    # Page (27.12, demande de Raphael) : la « dette d'hypothèses » départage les finalistes, sans jamais repêcher
    # un titre écarté par les règles. Méthode en test ; PAGE=0 la coupe.
    if listes and os.environ.get("PAGE", "1") != "0":
        listes, usage_page = page_classer(listes, {d["ticker"]: compact(d, pire_que_marche(d)) for d in candidats})
        usage = dict(usage or {}, page=usage_page)
    # liste affichée dans l'app = « passe » puis « très proche », sans remplissage (comme le prompt)
    avant = set(payload["precedents"]["passe"]) | set(payload["precedents"]["tres_proche"])
    if listes:
        listes["top10"] = [dict(x, rang=i + 1, verdict=v, mouvement="=" if x.get("ticker") in avant else "nouveau")
                           for i, (v, x) in enumerate([("passe", x) for x in listes.get("passe", [])] +
                                                      [("très proche", x) for x in listes.get("tres_proche", [])])]
    rec = {"date": today, "genere_le": now(), "rapport": rapport, "listes": listes, "usage": usage,
           "nb_univers": len(dossiers), "nb_candidats": len(candidats), "cours_indisponibles": scan.get("indisponibles", [])}
    save(DATA / "rapports" / f"{today}.json", dict(rec, dossiers=candidats))
    (DATA / "rapports" / f"{today}.md").write_text(rapport, "utf-8")
    if listes:
        save(DATA / "watchlist.json", {"date": today, **{k: listes.get(k, []) for k in ("top10", "passe", "tres_proche", "ecartes")}})
        # met à jour les étiquettes du scan du jour avec les nouvelles listes
        lst = {x["ticker"]: k for k in ("passe", "tres_proche") for x in listes.get(k, [])}
        rang = {x["ticker"]: x.get("rang") for x in listes.get("top10", [])}
        for r in scan.get("lignes", []):
            r["liste"], r["rang_top10"] = lst.get(r["ticker"]), rang.get(r["ticker"])
        save(DOCS / "scan.json", scan)
    publier_rapports()
    topic = os.environ.get("NTFY_TOPIC")
    if topic and listes:
        body = "\n".join([f"Passe : {x.get('nom') or x['ticker']}" for x in listes.get("passe", [])] +
                          [f"Très proche : {x.get('nom') or x['ticker']}" for x in listes.get("tres_proche", [])]) \
            or "Aucun Quality Dip ne passe aujourd'hui."
        try:
            ntfy(topic, "Bastion · top du jour", body, APP_URL, tags="trophy")
        except Exception as e:
            print("notification top", e)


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


def region(t):
    t = t.upper()
    if t.endswith(".SW"):
        return "Suisse"
    if t.endswith(".T"):
        return "Japon"
    if any(t.endswith(x) for x in (".PA", ".AS", ".DE", ".CO", ".MC", ".L", ".BR", ".ST", ".HE", ".OL", ".VI", ".LS", ".IR")):
        return "Europe"
    return "US"


def maj_memoire(mem, d, today):
    """Garde la trace de la zone clé de chaque titre : apparition, statuts successifs, entrée en zone, résultat."""
    from qdip.net import yahoo
    t, z = d["ticker"], d.get("zone_sous_cours")
    zones = mem.setdefault("zones", [])
    actives = [m for m in zones if m["ticker"] == t and m["etat"] == "active"]
    cur = None
    if z:
        for m in actives:
            if m["bas"] <= z["haut"] * 1.01 and z["bas"] <= m["haut"] * 1.01:
                cur = m
                break
        if not cur:
            cur = {"id": f"{t}-{today.strftime('%y%m%d')}-{len([m for m in zones if m['ticker'] == t]) + 1}", "ticker": t,
                   "nom": d.get("nom"), "premiere_detection": today.isoformat(), "etat": "active", "historique": [],
                   "entree": None, "perf": {}}
            zones.append(cur)
        cur.update(bas=z["bas"], haut=z["haut"], touches=z["touches"], role=z["role"], invalidation=z["invalidation"],
                   derniere_vue=today.isoformat(), statut=d["statut"], score=d["score"])
        h = cur["historique"]
        if not h or h[-1][1] != d["statut"] or abs(h[-1][2] - d["score"]) >= 10:
            h.append([today.isoformat(), d["statut"], d["score"], d["cours"]])
        if d["statut"] == "In Zone" and not cur["entree"]:
            cur["entree"] = {"date": d["date_cours"], "cours": d["cours"]}
    for m in actives:
        if m is cur:
            continue
        m["etat"] = "invalidée" if d["cours"] < m["invalidation"] else "inactive"
        m["fin"] = today.isoformat()
        m["historique"].append([today.isoformat(), "Invalidated" if m["etat"] == "invalidée" else "Inactive", m.get("score", 0), d["cours"]])
    # résultat mesuré après l'entrée en zone (5, 21, 63 séances), sur les cours réels
    _, daily = yahoo(t, "5y", "1d")
    idx = {b["date"]: i for i, b in enumerate(daily)}
    for m in [m for m in zones if m["ticker"] == t and m["entree"]]:
        i = idx.get(m["entree"]["date"])
        if i is None:
            continue
        p0, perf = m["entree"]["cours"], {}
        for n in (5, 21, 63):
            if i + n < len(daily):
                perf[f"j{n}"] = round((daily[i + n]["close"] / p0 - 1) * 100, 1)
        after = daily[i + 1:i + 64]
        if after:
            perf["pire_63j"] = round((min(b["low"] for b in after) / p0 - 1) * 100, 1)
            perf["meilleur_63j"] = round((max(b["high"] for b in after) / p0 - 1) * 100, 1)
        m["perf"] = perf


def cmd_suivi(notify=True):
    today = date.today()
    etat = load(DATA / "etat.json", {"envoyees": {}, "statuts": {}})
    etat.setdefault("statuts", {})
    u = {x["ticker"]: x for x in univers()}
    watch = {s["ticker"]: s for s in suivis()}
    positions = load(DATA / "positions.json", {"lignes": []})["lignes"]
    tickers = list(dict.fromkeys(list(u) + list(watch) + [p["ticker"] for p in positions]))
    mem = load(DATA / "memoire.json", {"zones": []})
    lignes, dossiers, erreurs, toutes, tfstat = [], {}, [], [], {}
    for t in tickers:
        info = u.get(t) or {}
        d = technique.dossier(t, info.get("secteur") or (watch.get(t) or {}).get("secteur"))
        if "erreur" in d:
            erreurs.append({"ticker": t, "nom": info.get("nom") or (watch.get(t) or {}).get("nom") or t, "erreur": d["erreur"]})
            continue
        d["nom"] = info.get("nom") or (watch.get(t) or {}).get("nom") or t
        technique.enrichir(d)
        d["region"] = region(t)
        d["liste"] = (watch.get(t) or {}).get("liste")
        d["rang_top10"] = next((x.get("rang") for x in load(DATA / "watchlist.json", {}).get("top10", []) if x["ticker"] == t), None)
        d["prochains_resultats"] = (watch.get(t) or {}).get("prochains_resultats")
        dossiers[t] = d
        maj_memoire(mem, d, today)
        try:
            lv = levels.analyse(t, d)
        except Exception as e:
            print("niveaux", t, e)
            lv = {"tfs": {}, "bougies": {"1D": technique.bougies(t)}}
        for tf_, r_ in lv["tfs"].items():
            tfstat[tf_] = tfstat.get(tf_, 0) + 1
            for v_ in r_["niveaux"]:
                tfstat[v_["type"]] = tfstat.get(v_["type"], 0) + 1
        _, dl = yahoo(t, "5y", "1d")
        d["variation_1j_pct"] = round((dl[-1]["close"] / dl[-2]["close"] - 1) * 100, 2) if len(dl) > 1 else None
        d["variation_1j"] = round(dl[-1]["close"] - dl[-2]["close"], 4) if len(dl) > 1 else None
        d["haut_1j"], d["bas_1j"] = (round(dl[-1]["high"], 4), round(dl[-1]["low"], 4)) if dl else (None, None)
        d["structure"] = (lv["tfs"].get("1D") or {}).get("structure")
        save(DOCS / "actifs" / f"{t}.json", dict(d, niveaux=lv["tfs"], bougies=lv["bougies"]))
        lignes.append({k: d.get(k) for k in ("ticker", "nom", "region", "secteur_etf", "cours", "devise", "date_cours", "score", "statut",
                                              "configuration", "distance_zone_sous_cours_pct", "baisse_au_creux_pct", "baisse_actuelle_pct",
                                              "nb_zones", "liste", "rang_top10", "prochains_resultats", "volume_relatif",
                                              "variation_1j_pct", "variation_1j", "haut_1j", "bas_1j", "structure", "plus_haut_52s")})
        lignes[-1]["spark"] = [round(b["close"], 3) for b in dl[-90:]]
        zk = d.get("zone_sous_cours")
        m1 = [v for v in (lv["tfs"].get("1D") or {}).get("niveaux", []) if zk and v["type"] == "demand" and abs(v["bas"] - zk["bas"]) < 1e-6]
        lignes[-1]["zone_cle_confluence"] = m1[0].get("confluence", []) if m1 else []
        sup = d.get("zone_resistance_au_dessus") or {}
        lignes[-1].update(supply_bas=sup.get("bas"), supply_haut=sup.get("haut"), distance_supply_pct=d.get("distance_resistance_pct"))
        z = d.get("zone_sous_cours") or {}
        lignes[-1].update(zone_bas=z.get("bas"), zone_haut=z.get("haut"), touches=z.get("touches"), touches_hebdo=z.get("touches_hebdo"),
                          mm200=z.get("mm200"), role=z.get("role"), invalidation=z.get("invalidation"))
        if t in watch:
            toutes += [(t, d["nom"]) + x for x in alertes_titre(d, watch[t], today)]
        # alertes de statut (titres au score suffisant)
        prev = etat["statuts"].get(t)
        mins = int(os.environ.get("NOTIFY_MIN_SCORE", "60"))
        if prev and d["score"] >= mins:
            if d["statut"] != prev["statut"] and d["statut"] in ("In Zone", "Near Zone"):
                toutes.append((t, d["nom"], "statut_" + d["statut"], "default",
                               f"{d['statut']} · score {d['score']} · zone {d['zone_sous_cours']['bas']:.2f}-{d['zone_sous_cours']['haut']:.2f}"))
            elif abs(d["score"] - prev["score"]) >= 15:
                toutes.append((t, d["nom"], "score", "low" if d["score"] < prev["score"] else "default",
                               f"Score {prev['score']} → {d['score']} ({d['statut']})"))
        if prev and prev["statut"] not in ("Invalidated", "No zone") and d["statut"] == "Invalidated" and prev["score"] >= mins:
            toutes.append((t, d["nom"], "invalidee", "high", "Zone clé cassée nettement à la clôture : configuration invalidée."))
        etat["statuts"][t] = {"statut": d["statut"], "score": d["score"]}
        print(f"{t:10} {d['statut']:12} score {d['score']:>3}  creux {d['baisse_au_creux_pct']:>6}%")
    lignes.sort(key=lambda x: -x["score"])
    scan = {"date": today.isoformat(), "genere_le": now(), "score_version": technique.SCORE_VERSION,
            "nb_marches": len(tickers), "nb_analyses": len(lignes),
            "nb_dips": sum(1 for x in lignes if x["baisse_au_creux_pct"] <= -15),
            "nb_zones": sum(x["nb_zones"] for x in lignes),
            "nb_pertinents": sum(1 for x in lignes if x["score"] >= 60),
            "nb_prioritaires": sum(1 for x in lignes if x["score"] >= 75 and x["statut"] in ("In Zone", "Near Zone")),
            "lignes": lignes, "indisponibles": erreurs}
    save(DOCS / "scan.json", scan)
    pos_out = []
    for p in positions:
        d = technique.suivi_position(p["ticker"], p)
        if "erreur" in d:
            pos_out.append({**p, "erreur": d["erreur"]})
            continue
        a = alertes_position(d, p)
        pos_out.append({**p, "cours": d["cours"], "devise": d["devise"], "position": d["position"],
                        "plus_haut_52s": d["plus_haut_52s"], "alertes": [x[2] for x in a]})
        toutes += [(p["ticker"], p["ticker"]) + x for x in a]
    save(DOCS / "positions.json", {"date": today.isoformat(), "lignes": pos_out})
    mem["zones"] = mem["zones"][-3000:]
    save(DATA / "memoire.json", mem)
    save(DOCS / "memoire.json", mem)
    log = ([{"date": today.isoformat(), "ticker": a[0], "nom": a[1], "type": a[2], "texte": a[4]} for a in toutes]
           + [x for x in load(DATA / "alertes_log.json", []) if x["date"] != today.isoformat()])[:300]
    save(DATA / "alertes_log.json", log)
    save(DOCS / "alertes.json", log)
    topic = os.environ.get("NTFY_TOPIC")
    perso = AL.lire()
    if perso:
        cours = {t: (d["cours"], d["date_cours"]) for t, d in dossiers.items()}
        for a in perso:
            if a["ticker"] not in cours:
                dd = technique.dossier(a["ticker"])
                if "erreur" not in dd:
                    cours[a["ticker"]] = (dd["cours"], dd["date_cours"])
        notif = (lambda ti, tx: ntfy(topic, ti, tx, APP_URL, priority="high", tags="bell")) if (notify and topic) else (lambda ti, tx: None)
        perso = AL.verifier(perso, cours, notif) if notify else perso
    save(DOCS / "alertes_perso.json", perso)
    if notify and topic:
        limite = (today - timedelta(days=5)).isoformat()
        for t, nom, kind, prio, txt in toutes:
            if prio == "low":
                continue
            key = f"{t}:{kind}"
            if etat["envoyees"].get(key, "") >= limite:
                continue
            try:
                ntfy(topic, f"Bastion · {nom}", txt, APP_URL + f"#a/{t}", priority=prio)
                etat["envoyees"][key] = today.isoformat()
            except Exception as e:
                print("notification", t, e)
    save(DATA / "etat.json", etat)
    print(f"scan : {len(lignes)} analysés, {len(erreurs)} sans cours, {len(pos_out)} positions, {len(toutes)} alertes")
    print("niveaux par unité / type :", tfstat)
    publier_rapports()
    return dossiers


def publier_rapports():
    """Le site (docs/data) n'est pas versionné : on y recopie à chaque passage les rapports gardés dans data/."""
    reps = sorted((DATA / "rapports").glob("*.json"))
    hist = []
    for r in reps[-120:]:
        x = load(r, {})
        x.pop("dossiers", None)
        save(DOCS / "rapports" / r.name, x)
        hist.append({"date": r.stem, "top10": [y["ticker"] for y in (x.get("listes") or {}).get("top10", [])]})
    if reps:
        save(DOCS / "top.json", load(DOCS / "rapports" / reps[-1].name, {}))
    save(DOCS / "historique.json", hist)


def cmd_build():
    """Reconstruit tout le site sans IA ni notification (après un changement de code)."""
    cmd_suivi(notify=False)


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "suivi"
    # un seul scan payant par soir : si un scan « top » a réussi il y a moins de 12 h (lancé à la main par ex.),
    # le scan planifié (souvent parti en retard) ne refait que le scan gratuit
    if mode == "top" and os.environ.get("GITHUB_EVENT_NAME") == "schedule":
        reps = sorted((DATA / "rapports").glob("*.json"))
        g = load(reps[-1], {}).get("genere_le") if reps else None
        if g and datetime.now(timezone.utc) - datetime.fromisoformat(g) < timedelta(hours=12):
            print(f"Scan top déjà fait à {g} : le scan planifié se limite au scan gratuit.")
            mode = "build"
    if mode == "top" and not os.environ.get("ANTHROPIC_API_KEY"):
        print("Pas de clé ANTHROPIC_API_KEY / CLAUDE_API : scan sans IA uniquement (pas de Top 10).")
        mode = "suivi"
    {"top": cmd_top, "suivi": cmd_suivi, "build": cmd_build, "page_en": cmd_page_en, "page_seuil": cmd_page_seuil, "page_rerun": cmd_page_rerun}[mode]()
