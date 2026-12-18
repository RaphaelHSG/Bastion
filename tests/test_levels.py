import random
import unittest
from datetime import date, timedelta

from qdip import levels as L


def walk(n, seed=1, step=0.01):
    random.seed(seed)
    bars, c, d = [], 100.0, date(2021, 1, 4)
    for i in range(n):
        o = c
        c = max(5, c * (1 + random.gauss(0, step)))
        hi, lo = max(o, c) * (1 + abs(random.gauss(0, step / 3))), min(o, c) * (1 - abs(random.gauss(0, step / 3)))
        bars.append({"date": d.isoformat(), "t": 1_600_000_000 + i * 3600, "open": o, "high": hi, "low": lo, "close": c, "volume": 1000})
        d += timedelta(days=1)
    return bars


class LevelsTest(unittest.TestCase):
    def test_fvg_detecte_et_comble(self):
        b = walk(60)
        p = b[-1]["close"]
        # gap haussier net sur les 3 dernières bougies
        b += [{"date": "2030-01-01", "t": 1, "open": p, "high": p * 1.002, "low": p * 0.998, "close": p * 1.001, "volume": 1},
              {"date": "2030-01-02", "t": 2, "open": p * 1.01, "high": p * 1.06, "low": p * 1.01, "close": p * 1.05, "volume": 1},
              {"date": "2030-01-03", "t": 3, "open": p * 1.05, "high": p * 1.07, "low": p * 1.03, "close": p * 1.06, "volume": 1}]
        f = [x for x in L.fvg(b, "1D") if x["sens"] == "haussier"]
        self.assertTrue(any(abs(x["bas"] - p * 1.002) < 1e-6 and abs(x["haut"] - p * 1.03) < 1e-6 for x in f), f)
        b.append({"date": "2030-01-04", "t": 4, "open": p * 1.0, "high": p * 1.0, "low": p * 0.99, "close": p * 0.995, "volume": 1})
        f = [x for x in L.fvg(b, "1D") if x["sens"] == "haussier" and abs(x["bas"] - p * 1.002) < 1e-6]
        self.assertEqual(f, [])

    def test_analyse_complete(self):
        b = walk(1300, step=0.012)
        tf = L.tf_levels(b, "1D")
        self.assertIn(tf["structure"], ("Haussière", "Baissière", "Range", "CHoCH haussier", "CHoCH baissier", "Indéterminée"))
        for v in tf["niveaux"]:
            self.assertLessEqual(v["bas"], v["haut"])
            self.assertIn(v["type"], ("demand", "supply", "liquidity", "ob", "fvg"))

    def test_4h(self):
        h = walk(16)
        for i, x in enumerate(h):
            x["date"] = "2026-01-0%d" % (1 + i // 8)
        self.assertEqual(len(L._4h(h)), 4)


if __name__ == "__main__":
    unittest.main()
