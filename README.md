# Bastion

Mon analyste pour la stratégie **Quality Dip** : des entreprises de grande qualité que je connais, en forte baisse
sans vraie raison, achetées par paliers sur une **zone critique** déjà respectée 3 à 4 fois.

**Recherche uniquement. Bastion n'achète rien. Ce n'est pas un conseil financier.**

App : https://raphaelhsg.github.io/Bastion/ (à ajouter à l'écran d'accueil : Safari → Partager → Sur l'écran d'accueil).

## Ce que ça fait

| Quand | Mode | Quoi |
|---|---|---|
| Chaque soir de semaine après la clôture US (23h30 en Suisse) | `top` | Fait le scan ci-dessous, puis Claude reprend les 25 meilleurs dossiers techniques, vérifie les fondamentaux sur le web et publie le **Top 10 du jour** des Quality Dips (avec entrées, sorties et changements de rang) et le rapport complet (listes « passe » et « très proche »). Sans clé API, seul le scan tourne. |
| À la demande, ou chaque soir si la variable `BASTION_MODE_SOIR` vaut `suivi` | `suivi` | Sans IA : scanne tout l'univers (zones, score, statut), met à jour la mémoire des zones et tes positions, et t'envoie une notification si un titre entre dans sa zone avec un signal de rebond, si une zone est invalidée, si une condition de sortie tombe, ou si le cours revient vers son plus haut. |

Lancement à la main : onglet **Actions → Bastion → Run workflow**, choisir `top` ou `suivi`.

## L'app

Design suisse, minimaliste (fond #F1F0EB, accent #B9D78B). Quatre pages :

- **Scanner** : marchés analysés, Quality Dips, zones clés, heure de la dernière analyse ; liste classée par Quality
  Score avec prix, configuration, distance à la zone et statut (In Zone ≤ 1 %, Near Zone ≤ 5 %, Emerging, Invalidated).
  Recherche, filtres par marché et statut, score minimum, favoris, tri. Un clic ouvre **Zone Intelligence** :
  graphique en chandeliers (TradingView Lightweight Charts) avec la Key Demand Zone, la Key Supply Zone, les zones de
  réaction historiques, le niveau d'invalidation et les repères du Quality Dip (plus haut 52 s., creux), puis
  l'interprétation (analyse IA du rapport top si le titre y figure, sinon lecture automatique par règles), le détail du
  score et la **Zone DNA** de chaque zone.
- **Zones** : la zone clé de chaque actif.
- **Memory** : chaque zone clé détectée est gardée avec ses statuts successifs, son entrée en zone et la performance
  5, 21 et 63 séances après. Sert à calibrer le score.
- **Settings** : seuil, marché par défaut, favoris, alertes, liens vers l'univers, les positions et les règles.

Aucune donnée inventée ni de démonstration : tout vient des clôtures Yahoo calculées par GitHub Actions. Pas de
temps réel. Pas de « liquidity areas » ni d'order blocks : ces notions ne sont pas calculées tant qu'il n'y a pas de
méthode fiable sur données journalières.

### Quality Score (v1)

Sur 100 : solidité de la zone (30), profondeur du retracement (20, plein entre −15 % et −40 %), baisse plus forte
que le S&P et le secteur (15), proximité de la zone (15), price action (creux plus haut, cassure : 10),
multi-timeframe (5), MM200 (5). Plafonné à 40 sans baisse d'au moins 10 % et à 20 sans zone valable. Pondérations
fixées à l'avance, **pas encore calibrées** : ce n'est pas une probabilité de réussite.

## Les règles

Le prompt complet de la stratégie est dans [`prompts/strategie.md`](prompts/strategie.md) : c'est lui que Claude
suit. Modifie-le directement pour changer une règle. Les consignes techniques (format, sources) sont dans
[`prompts/machine.md`](prompts/machine.md).

## Zones critiques : comment elles sont calculées

Le calcul est fait par du code ([`qdip/zones.py`](qdip/zones.py)), pas par l'IA, pour ne jamais inventer un niveau :

1. Sur 5 ans de cours journaliers Yahoo, repère les plus bas et plus hauts locaux (fenêtre ±5 séances) suivis d'une
   réaction d'au moins 3 %.
2. Regroupe ceux qui sont à moins de 1,5 % les uns des autres. Une zone = la fourchette du groupe.
3. Compte les touches (deux contacts à moins de 10 séances = une seule touche). Une zone doit avoir 3 touches ou plus.
4. Pour chaque zone : dates des touches, rôle (support, résistance, ancienne résistance devenue support), touches
   sur l'unité hebdomadaire, coïncidence avec la MM200, et cassure nette (clôture hebdo à plus de 2 % sous la zone
   après la dernière touche : la zone perd sa valeur).
5. Solidité = touches + étalement dans le temps + touches hebdo + MM200 − cassure.

Si Yahoo ne donne pas les cours d'un titre, le dossier le dit au lieu d'inventer.

## Tes positions

Édite [`data/positions.json`](data/positions.json) directement sur GitHub :

```json
{"lignes": [{"ticker": "NKE", "date_entree": "2027-01-15", "prix_entree": 61.2, "zone_entree": [58.5, 60.4], "investi_chf": 200}]}
```

Bastion surveille alors : 3 clôtures hebdo sous la zone d'entrée (sortie), cours au-dessus de l'entrée avec un creux
plus haut (renforcement technique possible ; les paliers 600 et 800 CHF demandent aussi une publication conforme),
retour vers le plus haut d'avant la baisse ou vers une résistance majeure.

## Réglages (Settings → Secrets and variables → Actions)

- Secret `ANTHROPIC_API_KEY` (ou `CLAUDE_API`, comme dans Meridian) : clé API Claude, nécessaire pour `top`.
- Secret `NTFY_TOPIC` (facultatif) : le sujet ntfy.sh où envoyer les notifications. Tu peux reprendre celui de Meridian
  ou en créer un nouveau dans l'app ntfy.
- Variables (facultatives) : `BASTION_MODEL` (défaut `claude-opus-5-5`), `BASTION_EFFORT` (défaut `high`),
  `BASTION_MAX_SEARCH` (défaut 30 recherches web par rapport, pour maîtriser le coût), `NOTIFY_MIN_SCORE` (défaut 60), `BASTION_CANDIDATS` (défaut 25 dossiers envoyés à Claude),
  `BASTION_MODE_SOIR` (`top` par défaut ; `suivi` pour couper l'IA du soir et réduire le coût).

## Fichiers

- `run.py` : point d'entrée (`python run.py top` ou `python run.py suivi`).
- `qdip/zones.py` : zones critiques. `qdip/technique.py` : baisse, comparaisons, signaux. `qdip/analyste.py` : appel Claude.
- `data/univers.json` : les marques à balayer (ajoute ou retire librement ; jamais de ticker `.MI`).
- `data/watchlist.json` : listes du dernier rapport. `data/rapports/` : tous les rapports.
- `docs/` : l'app (GitHub Pages).
- Tests : `python -m unittest discover tests`.
