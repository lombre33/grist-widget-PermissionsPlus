# Permissions+

Widget Grist (Grist Factory) pour concevoir les **règles d'accès avancées** d'un document sans écrire de formule, et **voir tout de suite ce que chaque personne voit**.

Adresse du widget : `https://lombre33.github.io/grist-widget-PermissionsPlus/` (GitHub Pages, branche `main`, dossier racine).

## Installation : l'ajouter à un document

1. Ajoutez un widget **Personnalisé** à une page.
2. Dans « Construire un widget personnalisé », collez l'adresse ci-dessus et choisissez l'accès **Complet** (il lit et pose les règles d'accès).
3. Il faut être **propriétaire** du document pour appliquer des règles : Grist ne laisse lire et changer les règles qu'aux propriétaires. Un éditeur ou un lecteur peut ouvrir le widget et essayer l'aperçu : un bandeau le dit tout de suite et « Valider » reste éteint.

## Description : ce qu'il fait

1. **Choisir qui regarder** : un rôle de Grist, les visiteurs sans compte, un groupe, une personne précise.
2. **Voir le document comme cette personne le voit**, dans un faux Grist fidèle (volet des pages, tableaux, formulaires, widgets personnalisés qu'on peut exécuter sur un clic).
3. **Poser les règles en un clic** par des icônes qui s'ouvrent au survol (cacher, pas d'ajout, pas de modification, pas de suppression ; « rien sauf ça »), sur une table, une colonne, une ligne ou une cellule.
4. **Relire** : les règles existantes dites avec des mots, la relecture de sécurité (« Points à vérifier », dont les colonnes calculées qui montrent ce qui est fermé), la grille « Qui voit quoi ».
5. **Valider sans risque** : « ce qui change pour qui » avant d'appliquer, sauvegarde automatique, retour en arrière, modèles de règles.

Le détail, fonction par fonction, avec ce qui a été mesuré dans un vrai Grist : [docs/fonctionnalites.md](docs/fonctionnalites.md). Deux tutoriels pour découvrir les règles d'accès, en français et en anglais : `tuto/` ([docs/tutoriels.md](docs/tutoriels.md)).

## Pourquoi l'accès Complet, ce que le widget lit et garde

Le widget lit et pose les **règles d'accès**, qui sont dans des tables système de Grist : Grist n'y donne accès qu'avec le niveau **Complet**, et qu'à un propriétaire. **Rien ne quitte le document** : aucun service tiers ; un seul appel, la lecture du partage public (voir « Serveurs appelés » ci-dessous). Côté navigateur, le brouillon et les réglages de l'aperçu restent dans `sessionStorage` (propre à l'onglet, effacé à sa fermeture) ; `localStorage` ne garde que le thème et la langue, par le kit. Le détail, et la politique de sécurité du contenu : [docs/securite.md](docs/securite.md).

## Limites connues

- Le widget ne peut pas lister les membres du document ni leur rôle : on regarde les personnes de la table des personnes, avec le rôle indiqué.
- Les règles qui suivent des liens de partage (`user.LinkKey`) ne sont pas simulées ; un formulaire est dessiné d'après le document, pas exécuté.
- Interface en français ; l'anglais vient ensuite.

La liste complète, avec les messages connus de la console : [docs/limites.md](docs/limites.md).

## Développer

```sh
git clone --recurse-submodules <adresse du dépôt>   # ou, après un clone simple : git submodule update --init
                                     # le kit Grist Factory (kit/) est indispensable : sans lui le widget ne démarre pas (404 sur kit/…)
node outils/essais.mjs                # tous les essais (ceux d'un vrai Grist sont sautés sans GRIST_URL)
node outils/essais.mjs --changes      # seulement les essais des fonctions touchées par vos fichiers
node outils/essais.mjs --feature simulation
node outils/essais.mjs --orphelins    # fichiers de js/ qu'aucune fonction ne nomme
```

Sans framework, sans dépendance, sans étape de construction : HTML, CSS et modules ES. Les essais de `test/reel/` tournent dans un **vrai Grist** (voir `test/reel/LISEZ-MOI.md`). `test/features.json` relie chaque fonction à ses fichiers et à ses essais. À chaque proposition de changement, GitHub rejoue sans Grist la mise en forme, ESLint (`eslint.config.mjs`) et les essais (`.github/workflows/essais.yml`) : l'auditeur peut refaire les mêmes mesures.

## Où est quoi

```
index.html, css/        la page du widget et sa feuille de style
js/main.js, js/boot.js  démarrage et dessin de la page
js/ui/                  l'écran : stage (le faux Grist), nav (son volet de gauche), float, panels, users, review, widget, parts
js/app/                 l'état (state) et les gestes (actions), sans DOM
js/acl/                 la logique des règles, sans écran ni Grist : rules, formula, simulate, words, review
js/grist/               le seul dialogue avec Grist
partage/                la page isolée qui lit le partage public
kit/                    le kit commun Grist Factory (sous-module)
tuto/  outils/tuto/     les tutoriels et le script qui refait leurs captures
test/  outils/essais.mjs  les essais et leur lanceur
docs/                   fonctionnalités, architecture, sécurité, limites, tutoriels
```

La forme du code est **tenue par un essai** (`test/code.test.mjs`) : fichiers de 20 à 300 lignes dont la première ligne dit ce qu'ils font, fonctions de 80 lignes au plus, 12 fichiers au plus par dossier, dépendances à sens unique (la logique des règles ne connaît ni Grist ni l'écran), aucun cycle. Le plan commenté : [docs/architecture.md](docs/architecture.md). La mise en forme est celle de Prettier 3.3.3 (`.prettierrc.json`, `.editorconfig`).

## Serveurs appelés

La page du widget n'appelle aucun serveur (`connect-src 'self'`) ; les seuls fichiers qu'elle charge hors du dépôt sont le script d'API de Grist, `https://docs.getgrist.com/grist-plugin-api.js` (adresse exacte, sans empreinte : Grist le met à jour avec ses versions), et, **sur un clic**, la page d'un widget personnalisé du document, en https (`frame-src 'self' https:`).

**Instances dont le partage public se lit.** Pour savoir si le document est public, la page `partage/` fait un seul `GET <serveur>/api/docs/<identifiant>`, sans cookie ni clé, vers l'une de ces instances et aucune autre (politique `connect-src` de `partage/index.html`, vérifiée aussi dans `partage/sonde.js` et `js/app/actions/public-probe.js`) :

| Instance | Hôte |
|---|---|
| Grist.gouv (DINUM) | `grist.numerique.gouv.fr` |
| Incubateur de l'ANCT | `grist.incubateur.anct.gouv.fr` |
| Grist en ligne (getgrist.com, sites d'équipe, serveurs de documents) | `*.getgrist.com` |
| LaSuite.coop | `*.lasuite.coop` |

Sur une autre instance, le widget **marche pareil** : il ne tente aucune lecture et demande d'indiquer à la main si le document est privé ou public (panneau « Types d'utilisateurs »). Pour ajouter une instance, écrire son hôte aux trois endroits ci-dessus (`test/partage.test.mjs` échoue s'ils ne sont pas identiques).

## Sécurité

Politique de sécurité du contenu stricte (`index.html`) : aucun appel sortant (`connect-src 'self'`), aucun script hors du dépôt et du script d'API de Grist, aucun style en ligne, aucun `innerHTML`, valeurs d'un document insérées comme texte seulement. Une seule page fait une requête : `partage/` (cadre en bac à sable, sans cookie ni jeton), vers une liste fermée de serveurs (ci-dessous). `test/securite.test.mjs` garde la forme de la politique. La politique est **appliquée par le navigateur** ; la page n'a pas été essayée sur l'instance de la DINUM ; ce n'est ni un audit externe ni une homologation. Pour signaler une faille : `SECURITY.md`. Pour ce que le widget lit et écrit : `GFS-ETAT.md` et [docs/securite.md](docs/securite.md).

Licence : GPL 3.0.
