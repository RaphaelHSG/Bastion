# Bastion

Mon analyste pour la stratégie **Quality Dip** : des entreprises de grande qualité que je connais, en forte baisse
sans vraie raison, achetées par paliers sur une **zone critique** déjà respectée 3 à 4 fois.

**Recherche uniquement. Bastion n'achète rien. Ce n'est pas un conseil financier.**

App : https://raphaelhsg.github.io/Bastion/ (à ajouter à l'écran d'accueil : Safari → Partager → Sur l'écran d'accueil).

## Ce que ça fait

| Quand | Mode | Quoi |
|---|---|---|
| Dimanche 18h (heure suisse) et à la demande | `top` | Balaie l'univers de marques (`data/univers.json`), calcule pour chacune la baisse, la comparaison secteur/S&P et les zones critiques, puis Claude vérifie les fondamentaux sur le web et écrit le rapport « top » (listes « passe » et « très proche »). |
| Chaque soir de semaine après la clôture US | `suivi` | Sans IA : recalcule les zones des titres suivis et de tes positions, et t'envoie une notification si un titre entre dans sa zone avec un signal de rebond, si une condition de sortie tombe, ou si le cours revient vers son plus haut. |

Lancement à la main : onglet **Actions → Bastion → Run workflow**, choisir `top` ou `suivi`.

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
  `BASTION_MAX_SEARCH` (défaut 40 recherches web par rapport, pour maîtriser le coût).

## Fichiers

- `run.py` : point d'entrée (`python run.py top` ou `python run.py suivi`).
- `qdip/zones.py` : zones critiques. `qdip/technique.py` : baisse, comparaisons, signaux. `qdip/analyste.py` : appel Claude.
- `data/univers.json` : les marques à balayer (ajoute ou retire librement ; jamais de ticker `.MI`).
- `data/watchlist.json` : listes du dernier rapport. `data/rapports/` : tous les rapports.
- `docs/` : l'app (GitHub Pages).
- Tests : `python -m unittest discover tests`.
