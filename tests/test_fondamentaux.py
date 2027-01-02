import time
import unittest

from qdip import fondamentaux as F

J = lambda n: time.strftime("%Y-%m-%d", time.gmtime(time.time() - n * 86400))
BASE = {"trailingEBIT": [(J(90), 200)], "trailingTaxRateForCalcs": [(J(90), 0.2)], "annualInvestedCapital": [(J(200), 1000)],
        "quarterlyCashCashEquivalentsAndShortTermInvestments": [(J(90), 200)], "trailingFreeCashFlow": [(J(90), 50)],
        "quarterlyTotalDebt": [(J(90), 800)], "trailingNormalizedEBITDA": [(J(90), 250)]}


class TestFondamentaux(unittest.TestCase):
    def test_rentabilite(self):
        self.assertTrue(F.rentabilite(BASE)[0])  # 160 / 800 = 20 %
        self.assertFalse(F.rentabilite(dict(BASE, trailingFreeCashFlow=[(J(90), -1)]))[0])
        marges = {"annualOperatingIncome": [(J(1400 - 365 * i), 30) for i in range(3)], "annualOperatingRevenue": [(J(1400 - 365 * i), 100) for i in range(3)],
                  "trailingOperatingIncome": [(J(90), 20)], "trailingOperatingRevenue": [(J(90), 100)]}
        self.assertFalse(F.rentabilite(dict(BASE, **marges))[0])  # marge de 30 % à 20 %
        self.assertIsNone(F.rentabilite({})[0])

    def test_dette(self):
        self.assertTrue(F.dette(BASE)[0])  # 600 / 250 = 2,4x
        self.assertFalse(F.dette(dict(BASE, trailingNormalizedEBITDA=[(J(90), 100)]))[0])
        self.assertIsNone(F.dette({})[0])

    def test_prix_avec_et_sans_pe_publie(self):
        barres = [{"date": J(n), "raw_close": 100 if n > 60 else 70} for n in range(1500, -1, -1)]
        self.assertTrue(F.prix({"annualPeRatio": [(J(1400), 20)], "quarterlyPeRatio": [(J(90), 20)]}, barres)[0])
        self.assertTrue(F.prix({"annualNetIncomeCommonStockholders": [(J(1400), 5)], "trailingNetIncomeCommonStockholders": [(J(90), 5)]}, barres)[0])
        self.assertIsNone(F.prix({"annualNetIncomeCommonStockholders": [(J(1400), 5)], "trailingNetIncomeCommonStockholders": [(J(90), -5)]}, barres)[0])
        self.assertIsNone(F.prix({}, barres)[0])

    def test_completer_ne_touche_pas_aux_reponses(self):
        L = {"passe": [{"ticker": "X", "criteres": [{"critere": "Manageable debt", "ok": None}, {"critere": "Reasonable price", "ok": False}]}]}
        F.completer(L, {"X": {"Manageable debt": {"ok": True, "detail": "d"}, "Reasonable price": {"ok": True, "detail": "d"}, "High profitability": {"ok": True, "detail": "d"}}})
        self.assertEqual([(c["critere"], c["ok"]) for c in L["passe"][0]["criteres"]],
                         [("Manageable debt", True), ("Reasonable price", False), ("High profitability", True)])
