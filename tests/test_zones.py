import math
import unittest
from datetime import date, timedelta

from qdip import zones as Z


def serie(n=900, seed_pts=None):
    """Cours synthétique : oscille entre ~100 (support) et ~130, avec 4 rebonds nets sur 100."""
    bars, d = [], date(2022, 1, 3)
    for i in range(n):
        c = 115 + 15 * math.sin(i / 20.0)
        bars.append({"date": d.isoformat(), "open": c, "high": c * 1.004, "low": c * 0.996, "close": c})
        d += timedelta(days=1)
    return bars


def hebdo(daily):
    return [daily[i] for i in range(0, len(daily), 7)]


class ZonesTest(unittest.TestCase):
    def test_support_repete(self):
        d = serie()
        zs = Z.zones(d, hebdo(d))
        sup = [z for z in zs if z["role"] == "support"]
        self.assertTrue(sup, zs)
        z = sup[0]
        self.assertGreaterEqual(z["touches"], 3)
        self.assertTrue(98 <= z["bas"] <= 101 and 99 <= z["haut"] <= 102, z)
        self.assertFalse(z["cassee"])

    def test_cassure(self):
        d = serie()
        # effondrement final : clôtures nettement sous la zone
        last = date.fromisoformat(d[-1]["date"])
        for i in range(1, 40):
            c = 90 - i * 0.1
            d.append({"date": (last + timedelta(days=i)).isoformat(), "open": c, "high": c, "low": c, "close": c})
        zs = Z.zones(d, hebdo(d))
        sup = [z for z in zs if 98 <= z["bas"] <= 101]
        self.assertTrue(sup and sup[0]["cassee"], sup)
        z, dist = Z.zone_sous_cours(zs, d[-1]["close"])
        self.assertIsNone(z)

    def test_distance(self):
        zs = [{"bas": 95.0, "haut": 97.0, "cassee": False, "types": ["bas"] * 3}, {"bas": 80.0, "haut": 82.0, "cassee": False, "types": ["bas"] * 3},
              {"bas": 98.0, "haut": 99.0, "cassee": False, "types": ["haut"] * 4}]
        z, dist = Z.zone_sous_cours(zs, 100.0)
        self.assertEqual(z["bas"], 95.0)
        self.assertAlmostEqual(dist, 3.0)
        z, dist = Z.zone_sous_cours(zs, 96.0)
        self.assertEqual(dist, 0.0)

    def test_historique_court(self):
        self.assertEqual(Z.zones(serie(100), []), [])


if __name__ == "__main__":
    unittest.main()


class SupportTest(unittest.TestCase):
    def test_resistance_sous_le_cours_n_est_pas_un_support(self):
        zs = [{"bas": 98.0, "haut": 99.0, "cassee": False, "types": ["haut", "haut", "haut", "bas"]}]
        self.assertEqual(Z.zone_sous_cours(zs, 100.0), (None, None))
        zs[0]["types"] = ["haut", "haut", "bas", "bas"]
        self.assertEqual(Z.zone_sous_cours(zs, 100.0)[0]["bas"], 98.0)
        # surtout des rejets récents (cas réel Alcon) : pas un support
        zs[0]["types"] = ["bas", "bas", "haut", "haut", "bas", "haut", "haut", "haut", "bas", "haut"]
        self.assertEqual(Z.zone_sous_cours(zs, 100.0), (None, None))
