import json
import math
import unittest

from qdip import page

FICHE = {"ticker": "AXP", "nom": "American Express", "pourquoi_baisse": "Credit worries.",
         "criteres": [{"critere": "Quality", "ok": True, "detail": "Strong brand"}],
         "signal": {"declenche": False, "detail": "no reversal yet"}, "prochains_resultats": "2027-01-23",
         "niveaux": {"invalidation": 240}}
DOS = {"cours": 280.0, "devise": "USD", "date_cours": "2026-12-24", "plus_haut_52s": 350,
       "support_sous_le_cours": {"bas": 250, "haut": 262, "touches": 4, "touches_hebdo": 2}}


class TestPage(unittest.TestCase):
    def test_formule_et_bornes(self):
        self.assertAlmostEqual(page.p_a(0), 0.5)
        self.assertAlmostEqual(page.p_a(4), 1 / (1 + math.exp(-0.6)))
        self.assertEqual(page.p_a(50), 0.8)
        self.assertEqual(page.p_a(-50), 0.2)

    def test_question_et_faits(self):
        a, b = page.question("AXP", "American Express", 280.0, 250, "USD")
        self.assertIn("322.0", a)
        self.assertIn("3 consecutive weekly closes below", a)
        fx = page.faits(FICHE, DOS)
        self.assertTrue(fx[0].startswith("1. Last close 280.0"))
        self.assertTrue(any("Quality: met" in f for f in fx))

    def test_lire_refuse_invention_sans_note(self):
        with self.assertRaises(ValueError):
            page.lire(json.dumps({"affirmations": [{"texte": "abcd", "type": "H", "invraisemblance": 0}]}))
        with self.assertRaises(ValueError):  # réponse cassée du 29.12
            page.lire(json.dumps({"affirmations": [{"texte": "x", "type": "F", "invraisemblance": 0}]}))

    def test_evaluer_avec_faux_appels(self):
        def call(model, system, user, schema=None):
            u = {"in": 100, "out": 50, "model": model}
            if schema is None:  # narrateur : on renvoie un récit marqué par l'issue
                return ("story-" + ("A" if "outcome A happened" in system else "B") + " word" * 45, u)
            # vérificateur : le récit A a 1 invention banale, le B 2 inventions fortes
            h = [1, 0, 0] if "story-A" in user else [3, 3, 0]
            return json.dumps({"affirmations": [{"texte": f"claim {i}", "type": "H" if v else "F", "invraisemblance": v, "justification": ""}
                                                for i, v in enumerate(h)]}), u
        r = page.evaluer(FICHE, DOS, call=call, n=3, seed=1)
        self.assertEqual((r["dette_a"], r["dette_b"], r["ecart"]), (1.0, 6.0, 5.0))
        self.assertAlmostEqual(r["p_a"], round(1 / (1 + math.exp(-0.75)), 4))
        self.assertTrue(r["meme_sens"])
        self.assertEqual(len(r["usage"]), 12)
        self.assertLess(page.cout_usd(r["usage"]), 0.05)


if __name__ == "__main__":
    unittest.main()


class TestTraduire(unittest.TestCase):
    def test_garde_les_chiffres(self):
        res = {"recits": [{"texte": "Le titre monte", "affirmations": [{"texte": "Le titre monte", "type": "H", "invraisemblance": 2}]}],
               "inventions_a": ["Le titre monte"], "inventions_b": [], "p_a": 0.6, "ecart": 2.0}
        call = lambda m, s, u, sc=None: (json.dumps({"en": ["The stock rises"]}), {})
        r = page.traduire(res, call=call)
        self.assertEqual(r["recits"][0]["affirmations"][0]["texte"], "The stock rises")
        self.assertEqual(r["inventions_a"], ["The stock rises"])
        self.assertEqual((r["p_a"], r["ecart"]), (0.6, 2.0))


class TestBloquants(unittest.TestCase):
    def test_critere_bloquant_ecarte(self):
        import run
        L = {"passe": [{"ticker": "ISRG", "criteres": [{"critere": "No real bad news", "ok": False}], "page": {"p_a": 0.7}}],
             "tres_proche": [{"ticker": "AXP", "criteres": [{"critere": "Pricing power", "ok": True}], "page": {"p_a": 0.65}},
                             {"ticker": "MSFT", "criteres": [{"critere": "Temporary problem", "ok": False}]}]}
        L = run.page_decide(L)
        self.assertEqual([x["ticker"] for x in L["passe"]], ["AXP"])
        self.assertEqual(L["tres_proche"], [])
        self.assertEqual({e["ticker"] for e in L["ecartes"]}, {"ISRG", "MSFT"})

    def test_criteres_revises(self):
        import run
        def fiche(t, **ko):
            noms = run.BLOQUANTS + run.TOLERES
            return {"ticker": t, "page": {"p_a": 0.7}, "criteres": [{"critere": n, "ok": ko.get(n.replace(" ", "_"), True)} for n in noms]}
        L = run.page_decide({"passe": [
            fiche("OK"), fiche("UN", Manageable_debt=False),
            fiche("DEUX", Manageable_debt=False, Reasonable_price=False),
            fiche("DUR", Estimates_holding=False), fiche("NV", Results_and_guidance=None)], "tres_proche": []})
        self.assertEqual({x["ticker"] for x in L["passe"]}, {"OK", "UN"})
        self.assertEqual([x["ticker"] for x in L["tres_proche"]], ["NV"])
        self.assertEqual({e["ticker"] for e in L["ecartes"]}, {"DEUX", "DUR"})

    def test_noms_des_criteres_dans_le_prompt(self):
        import run
        prompt = (run.ROOT / "prompts" / "machine.md").read_text("utf-8")
        for n in run.BLOQUANTS + run.TOLERES:
            self.assertIn(n, prompt)

    def test_deux_toleres_flous_empechent_le_pass(self):
        import run
        f = lambda *flous: {"criteres": [{"critere": n, "ok": None if n in flous else True} for n in run.BLOQUANTS + run.TOLERES]}
        self.assertEqual(run.non_verifies(f("Manageable debt")), [])
        self.assertEqual(run.non_verifies(f("Manageable debt", "Reasonable price")), ["Manageable debt", "Reasonable price"])
