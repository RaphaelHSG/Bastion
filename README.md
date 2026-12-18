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

## L'app : terminal Bastion

Terminal sombre « institutional » (fond #101310, demand #83B58D, supply #C77D78, liquidity #D6B46E, FVG #819BC5).
Barre latérale : Overview, Market Scanner, Chart Intelligence, Level Matrix, Zone Memory, Watchlist, Settings.
Barre du haut : sessions (US, EU, CH, JP, hors jours fériés), source de données, recherche, unité de temps, dernier scan.
L'actif sélectionné est partagé par toutes les vues ; le panneau de droite montre l'analyse de l'actif ou de la zone cliquée.

- **Overview** : Top 10 IA du jour avec sparklines, entonnoir « scan thousands, reveal few », positions, alertes.
- **Market Scanner** : tableau dense (sparkline 90 j avec la zone, prix, variation 1J, structure, QD Score, demand et
  supply les plus proches, distance, statut), filtres marché / statut / confluence multi-TF / score / favoris, tri.
  Un clic met à jour le graphique et le panneau.
- **Chart Intelligence** : chandeliers + volume (TradingView Lightweight Charts) en 1D, 4H, 1H, 15M, avec demand
  (vert), supply (rouge), liquidity pools (ambre, avec sweeps), order blocks (contour), FVG (bleu), supports,
  résistances, MM200, invalidation (tirets). Libellés sur l'axe des prix, regroupés quand ils se chevauchent. Chaque
  zone est cliquable : identification, score, alignement de tendance, confluences, historique des réactions,
  interprétation, invalidation, création d'alerte.
- **Level Matrix** : les niveaux des 4 unités de temps sur une même échelle de prix, avec un indicateur de confluence.
- **Zone Memory** : chaque zone clé détectée, ses statuts successifs et la réaction du prix après l'entrée en zone.
- **Watchlist** : favoris, positions et Top 10 avec sparklines et niveau le plus proche.

Aucune donnée inventée ni de démonstration. Pas de temps réel : clôtures Yahoo différées (1D sur 5 ans, 1H sur 2 ans,
4H agrégé depuis 1H, 15M sur 60 jours), recalculées chaque soir. Le site (`docs/data`) n'est pas versionné : il est
régénéré à chaque passage et déployé directement sur Pages.

Les niveaux (`qdip/levels.py`) suivent des règles fixes : demand/supply = zones critiques ; liquidity = au moins deux
plus hauts ou plus bas quasi égaux non pris ; order block = dernière bougie opposée avant un déplacement ≥ 1,5 ATR qui
casse le dernier pivot ; FVG = écart entre les mèches des bougies 1 et 3 (0,25 à 3 ATR), non comblé ; confluence =
chevauchement à ±0,3 % avec une autre unité de temps. Ce sont des heuristiques, pas des prédictions.

### Alertes perso

Dans le panneau de droite, « Créer une alerte » ouvre une issue GitHub pré-remplie (`[ALERTE] NKE sous 61.2`).
Chaque soir, le workflow compare la clôture, t'envoie une notification ntfy et ferme l'issue.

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
