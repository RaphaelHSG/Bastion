"""Page : la méthode de la « dette d'hypothèses » appliquée aux finalistes du scan (même idée que l'agent 4 de
Meridian, adaptée au prompt de Page fourni par Raphael le 27.12).

Pour chaque finaliste (« passe » et « très proche »), on ne demande jamais une probabilité au modèle :
1. la question devient deux issues A / B avec une échéance et une règle vérifiable ;
2. les faits connus sont numérotés (dossier de cours + vérifications web du scan) ;
3. 3 récits où A s'est produit et 3 où B s'est produit, ~100 mots chacun (appels séparés, même prompt à un mot près) ;
4. un vérificateur aveugle découpe chaque récit en affirmations : fait (0) ou invention (1 banale, 2 notable, 3 forte) ;
5. le CODE calcule dette moyenne A, dette moyenne B, écart = B - A, et P(A) = 1 / (1 + exp(-0,15 × écart)) bornée à
   20-80 %. Le résultat n'est jamais corrigé.

Méthode en test : le 0,15 est une valeur de départ, pas encore calée sur de vrais résultats. Page ne repêche
aucun titre : il ne fait que départager ceux qui ont déjà passé les règles de la stratégie."""
import json
import math
import os
import random
import re
import statistics
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

VERSION = "page-v1"
PROMPTS = Path(__file__).resolve().parent.parent / "prompts" / "page"
NARRATEUR = os.environ.get("PAGE_NARRATEUR", "claude-opus-5-5")
VERIFICATEUR = os.environ.get("PAGE_VERIFICATEUR", "claude-opus-5-5")  # tout Opus depuis le 01.01 (choix de Raphael)
REPRISE = os.environ.get("PAGE_REPRISE", "claude-opus-5-5")  # vérificateur de secours si la réponse revient vide
N = int(os.environ.get("PAGE_N", "3"))
B1 = float(os.environ.get("PAGE_B1", "0.15"))
BORNES = (0.20, 0.80)
GAIN = float(os.environ.get("PAGE_GAIN_PCT", "15"))          # A : le cours gagne GAIN % ...
HORIZON = os.environ.get("PAGE_HORIZON", "12 months")        # ... dans ce délai ...
SEMAINES = int(os.environ.get("PAGE_SEMAINES", "3"))         # ... avant SEMAINES clôtures hebdo sous la zone
MAX_MOTS = 120

SCHEMA = {"type": "object", "properties": {"affirmations": {"type": "array", "items": {
    "type": "object", "properties": {"texte": {"type": "string"}, "type": {"type": "string", "enum": ["F", "H"]},
                                     "invraisemblance": {"type": "integer"}, "justification": {"type": "string"}},
    "required": ["texte", "type", "invraisemblance", "justification"], "additionalProperties": False}}},
    "required": ["affirmations"], "additionalProperties": False}
_ISSUE_RE = re.compile(r"\b(outcome a|outcome b|issue a|issue b)\b", re.I)


def question(t, nom, cours, zone_bas, devise=""):
    """Les deux issues, l'échéance et la règle vérifiable (valeurs réglables par variables d'environnement)."""
    cible = round(cours * (1 + GAIN / 100), 2)
    zone_bas = round(zone_bas, 2) if isinstance(zone_bas, (int, float)) else zone_bas
    a = (f"A: within {HORIZON} from today, {nom} ({t}) closes at or above {cible} {devise} (+{GAIN:.0f}% from {cours}) "
         f"before it has {SEMAINES} consecutive weekly closes below its support zone (below {zone_bas}).")
    b = f"B: anything else (it closes {SEMAINES} weeks in a row below {zone_bas} first, or never reaches {cible} within {HORIZON})."
    return a, b


def faits(fiche, dossier):
    """Faits connus, numérotés : uniquement ce que le scan a mesuré (cours) ou vérifié sur le web (avec source)."""
    out = []
    d = dossier or {}
    def add(x):
        if x not in (None, "", []):
            out.append(str(x))
    add(f"Last close {d.get('cours')} {d.get('devise') or ''} on {d.get('date_cours')}.")
    add(f"52-week high {d.get('plus_haut_52s')} on {d.get('date_plus_haut')}; trough {d.get('creux')} on {d.get('date_creux')}.")
    add(f"Drop at the trough {d.get('baisse_au_creux_pct')}%; S&P 500 over the same period {d.get('sp500_meme_periode_pct')}%; "
        f"sector ETF {d.get('secteur_etf')} {d.get('secteur_meme_periode_pct')}%.")
    z = d.get("support_sous_le_cours") or {}
    if z:
        r2 = lambda v: round(v, 2) if isinstance(v, (int, float)) else v
        add(f"Support zone {r2(z.get('bas'))}-{r2(z.get('haut'))}, touched {z.get('touches')} times ({z.get('touches_hebdo')} on weekly bars), "
            f"price {d.get('distance_support_pct')}% above it.")
    add(f"200-day moving average {d.get('mm200')} (price {d.get('cours_vs_mm200_pct')}% from it).")
    s = d.get("signal_rebond") or {}
    if s:
        add("Rebound signal: " + ", ".join(f"{k}={v}" for k, v in s.items() if not isinstance(v, (dict, list))) + ".")
    add(f"Why it dropped (web check): {fiche.get('pourquoi_baisse')}")
    for c in fiche.get("criteres") or []:
        ok = {True: "met", False: "not met", None: "not found"}.get(c.get("ok"), "?")
        add(f"{c.get('critere')}: {ok}. {c.get('detail') or ''}".strip())
    add(f"What blocks: {fiche.get('bloque')}" if fiche.get("bloque") else None)
    sig = fiche.get("signal") or {}
    add(f"Entry signal: {'triggered' if sig.get('declenche') else 'not triggered'}. {sig.get('detail') or ''}".strip() if sig else None)
    add(f"Next earnings: {fiche.get('prochains_resultats')}." if fiche.get("prochains_resultats") else None)
    return [f"{i + 1}. {x}" for i, x in enumerate(out)]


def p_a(ecart):
    """P(A) = 1 / (1 + exp(-0,15 × écart)), bornée à [20 %, 80 %]. Jamais corrigée à l'intuition."""
    p = 1 / (1 + math.exp(-B1 * ecart))
    return min(max(p, BORNES[0]), BORNES[1])


def dette(affs):
    return float(sum(a["invraisemblance"] for a in affs if a["type"] == "H"))


def lire(text):
    obj = json.loads(text)
    out = []
    for a in obj["affirmations"]:
        t = a.get("type")
        if t not in ("F", "H"):
            raise ValueError("type")
        inv = a.get("invraisemblance")
        if t == "H" and (isinstance(inv, bool) or not isinstance(inv, int) or not 1 <= inv <= 3):
            raise ValueError("invraisemblance")
        if len(str(a.get("texte", "")).strip()) < 2:
            continue  # le vérificateur ajoute parfois une ligne vide : ce n'est pas une affirmation, on l'ignore
        out.append({"texte": a.get("texte", ""), "type": t, "invraisemblance": inv if t == "H" else 0})
    # un récit de ~100 mots contient toujours plusieurs affirmations ; une liste de 0-2 est une réponse cassée
    # (vu le 29.12 : « x » seul, dette 0, qui gonflait P(A))
    if len(out) < 3:
        raise ValueError("trop peu d'affirmations")
    return out


def valide(r):
    affs = r.get("affirmations") or []
    return len(affs) >= 3 and all(len(str(a.get("texte", "")).strip()) >= 2 for a in affs)


def recalculer(res):
    """Recalcule dettes, écart et P(A) en écartant les récits dont la vérification est cassée (passages d'avant le 30.12)."""
    R = res.get("recits") or []
    ok = [r for r in R if valide(r)]
    dA = [r["dette"] for r in ok if r["issue"] == "A"]
    dB = [r["dette"] for r in ok if r["issue"] == "B"]
    if not dA or not dB:
        return None
    mA, mB = statistics.fmean(dA), statistics.fmean(dB)
    paires = [next(r["dette"] for r in ok if r["issue"] == "B" and r["tirage"] == k) - next(r["dette"] for r in ok if r["issue"] == "A" and r["tirage"] == k)
              for k in sorted({r["tirage"] for r in ok}) if sum(1 for r in ok if r["tirage"] == k) == 2]
    ecart = mB - mA
    res.update({"dette_a": round(mA, 2), "dette_b": round(mB, 2), "ecart": round(ecart, 2), "p_a": round(p_a(ecart), 4),
                "ecarts_par_tirage": paires, "meme_sens": bool(paires) and (all(x > 0 for x in paires) or all(x < 0 for x in paires)),
                "recits_ecartes": len(R) - len(ok)})
    for r in R:
        r["exclu"] = not valide(r)
    return res


def neutraliser(texte):
    return _ISSUE_RE.sub("[OUTCOME]", texte)


def tronquer(texte):
    w = texte.split()
    return " ".join(w[:MAX_MOTS])


PRIX = {"claude-opus-5-5": (4.0, 20.0), "claude-sonnet-5-5": (2.0, 10.0)}  # $ par million de tokens (entrée, sortie)


def cout_usd(usage):
    tot = 0.0
    for u in usage:
        pi, po = next((v for k, v in PRIX.items() if str(u.get("model", "")).startswith(k)), (4.0, 20.0))
        tot += (u["in"] * pi + u["out"] * po) / 1e6
    return tot


_client = None


def appel(model, system, user, schema=None):
    global _client
    import anthropic
    _client = _client or anthropic.Anthropic()
    oc = {"effort": "medium"}
    if schema:
        oc["format"] = {"type": "json_schema", "schema": schema}
    r = _client.beta.messages.create(model=model, max_tokens=16000, system=system, output_config=oc,
                                     betas=["server-side-fallback-2026-07-01"], fallbacks="default",
                                     messages=[{"role": "user", "content": user}])
    if r.stop_reason == "refusal":
        raise RuntimeError("refus")
    text = next((b.text for b in r.content if b.type == "text"), None)
    if text is None:
        raise RuntimeError(f"pas de texte ({r.stop_reason})")
    return text, {"in": r.usage.input_tokens, "out": r.usage.output_tokens, "model": r.model}


def evaluer(fiche, dossier, call=appel, n=None, seed=None):
    """Évalue un finaliste. Renvoie un dict prêt pour l'app ; lève une exception si un appel échoue deux fois."""
    n = n or N
    rng = random.Random(seed)
    sys_n = (PROMPTS / "narrateur.txt").read_text("utf-8")
    sys_v = (PROMPTS / "verificateur.txt").read_text("utf-8")
    d = dossier or {}
    z = (d.get("support_sous_le_cours") or {})
    a, b = question(fiche.get("ticker"), fiche.get("nom"), d.get("cours"), z.get("bas") or (fiche.get("niveaux") or {}).get("invalidation"), d.get("devise") or "")
    fx = faits(fiche, d)
    base = f"Question:\n{a}\n{b}\n\nKnown facts (numbered):\n" + "\n".join(fx)
    jobs = [(issue, k) for k in range(n) for issue in "AB"]
    rng.shuffle(jobs)
    usage = []

    raisons = []

    def narrer(j):
        issue, _ = j
        txt = ""
        for _ in range(3):  # un récit d'une poignée de mots est une réponse cassée : on le redemande
            txt, u = call(NARRATEUR, sys_n.replace("{ISSUE}", issue), base)
            usage.append(u)
            if len(txt.split()) >= 40:
                break
            raisons.append(f"narrateur {issue}: {len(txt.split())} mots")
        return tronquer(txt)

    def verifier(texte):
        user = base + "\n\nStory to check:\n" + neutraliser(texte)
        # Sonnet d'abord ; s'il renvoie une réponse vide ou cassée, on reprend avec Opus (décision de Raphael, 01.01)
        for model in (VERIFICATEUR, REPRISE, REPRISE):
            txt = ""
            try:
                txt, u = call(model, sys_v, user, SCHEMA)
                usage.append(u)
                return lire(txt)
            except (ValueError, KeyError, json.JSONDecodeError) as e:
                raisons.append(f"vérificateur {model}: {e} · réponse: {str(txt)[:160]}")
        return None  # ce récit sera écarté du calcul, pas tout le titre

    with ThreadPoolExecutor(max_workers=6) as ex:
        recits = dict(zip(jobs, ex.map(narrer, jobs)))
        ordre = list(recits)
        rng.shuffle(ordre)
        affs = dict(zip(ordre, ex.map(lambda j: verifier(recits[j]), ordre)))
    res = {"version": VERSION, "question": {"A": a, "B": b}, "faits": fx,
           "recits": [{"issue": i, "tirage": k, "texte": recits[(i, k)], "dette": dette(affs[(i, k)] or []),
                       "affirmations": affs[(i, k)] or []} for (i, k) in sorted(recits)],
           "parametres": {"b1": B1, "bornes": BORNES, "n": n, "gain_pct": GAIN, "horizon": HORIZON, "semaines": SEMAINES,
                          "narrateur": NARRATEUR, "verificateur": VERIFICATEUR, "reprise": REPRISE},
           "problemes": raisons, "usage": usage}
    ok = [r for r in res["recits"] if valide(r)]
    if sum(r["issue"] == "A" for r in ok) < 2 or sum(r["issue"] == "B" for r in ok) < 2:
        raise RuntimeError("moins de 2 récits valides d'un côté (" + "; ".join(raisons[:4]) + ")")
    recalculer(res)

    def fortes(issue, k=3):
        hs = sorted((x for r in ok if r["issue"] == issue for x in r["affirmations"] if x["type"] == "H"), key=lambda x: -x["invraisemblance"])
        out, vu = [], set()
        for x in hs:
            cle = re.sub(r"\W+", " ", x["texte"].lower()).strip()
            if cle not in vu:
                vu.add(cle)
                out.append(x["texte"])
            if len(out) == k:
                break
        return out

    res["inventions_a"], res["inventions_b"] = fortes("A"), fortes("B")
    return res


TRAD_SCHEMA = {"type": "object", "properties": {"en": {"type": "array", "items": {"type": "string"}}},
               "required": ["en"], "additionalProperties": False}


def traduire(page_res, call=appel):
    """Met en anglais les textes d'un passage déjà fait (affirmations, inventions, récits), sans rien recalculer :
    dettes, écart et P(A) restent identiques. Sert à corriger les passages écrits en français avant le 29.12."""
    textes = []
    for r in page_res.get("recits", []):
        textes.append(r["texte"])
        textes += [a["texte"] for a in r.get("affirmations", [])]
    textes += page_res.get("inventions_a", []) + page_res.get("inventions_b", [])
    uniques = list(dict.fromkeys(textes))
    if not uniques:
        return page_res
    txt, _ = call(VERIFICATEUR, "Translate each string into plain English. Keep numbers, tickers and names exactly. "
                  "If a string is already in English, return it unchanged. Return the list in the same order, same length.",
                  json.dumps(uniques, ensure_ascii=False), TRAD_SCHEMA)
    en = json.loads(txt)["en"]
    if len(en) != len(uniques):
        raise RuntimeError("traduction : longueur différente")
    m = dict(zip(uniques, en))
    for r in page_res.get("recits", []):
        r["texte"] = m.get(r["texte"], r["texte"])
        for a in r.get("affirmations", []):
            a["texte"] = m.get(a["texte"], a["texte"])
    for k in ("inventions_a", "inventions_b"):
        page_res[k] = [m.get(t, t) for t in page_res.get(k, [])]
    return page_res
