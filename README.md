# Permissions+

Widget Grist (Grist Factory) pour concevoir les **règles d'accès avancées** d'un document sans écrire de formule, et **voir tout de suite ce que chaque personne voit**.

Adresse du widget : `https://lombre33.github.io/grist-widget-PermissionsPlus/` (GitHub Pages, branche `main`, dossier racine).

## L'ajouter à un document

1. Ajoutez un widget **Personnalisé** à une page.
2. Dans « Construire un widget personnalisé », collez l'adresse ci-dessus et choisissez l'accès **Complet** (il lit et pose les règles d'accès).
3. Il faut être **propriétaire** du document : Grist ne laisse lire et changer les règles qu'aux propriétaires.

## Ce qu'il fait

- **Le parcours en trois gestes** : 1) en haut, « Voir en tant que » : le type d'utilisateur (tout le monde, non connecté, connecté mais absent de la table des personnes, un groupe, les éditeurs ou les lecteurs, une personne précise) ; 2) le centre montre le document comme cette personne le voit, comme un vrai Grist ; 3) des **icônes à chaque niveau** posent les règles pour ce type d'utilisateur, en **un clic**, et la vue change aussitôt (un deuxième clic annule).
- **Un faux Grist au centre** : le volet des pages à gauche (comme Grist), les pages et leurs vues (tableau, fiche, formulaire, graphique, widget personnalisé) ou les données brutes ; par défaut les tables seulement, les cases « Colonnes » et « Données » montrent plus ; « Montrer ce qui est masqué » garde en pointillés ce que la personne ne voit pas.
- **Quatre icônes par niveau** : *masquer* (œil), *empêcher d'ajouter* (plus), *empêcher de modifier* (crayon), *empêcher de supprimer* (corbeille) : sur une **table** (les quatre), une **colonne** (masquer, modifier) et une **ligne** (masquer, modifier, supprimer, au survol du numéro de ligne). Un clic sur une **cellule** vise toutes les lignes qui lui ressemblent (« les lignes où Statut est égal à Secret »). Une icône allumée dit que la personne regardée est bloquée ; en pointillés, c'est une règle déjà dans le document.
- **Voir en tant que** (dans le widget, sans passer par « enregistrer » et « relancer » dans Grist) : les règles **existantes** comptent dans la simulation.
- **Brouillon, enregistré tout seul** : vos choix sont dits avec des mots, traduits en règles Grist (formule visible si besoin), simulés en direct, et gardés **dans le navigateur** (par document) : vous pouvez fermer et revenir. Rien ne change dans le document avant « Valider et appliquer ».
- **Validation sûre** : contrôle avant (formules valides, règles cassées, propriétaires jamais exclus), **sauvegarde** des règles actuelles, application en un seul lot, relecture de ce que Grist a rangé, retour en arrière en un clic.
- **Règles existantes** : lues, dites avec des mots, retirables (les règles posées à la main sont gardées tant que vous ne les retirez pas).
- **Personnes et groupes** : un assistant crée la table des personnes (ou relie la vôtre), les groupes (liste de choix ou références vers une table de groupes) et les personnes, et fait l'appairage adresse e-mail → règles.
- **Modèles** : enregistrez un brouillon comme modèle de règles, réappliquez-le plus tard (dans ce document ou un autre qui a les mêmes tables).

Les sauvegardes et modèles sont rangés dans une table `PermissionsPlus` du document, **réservée aux propriétaires** par une règle d'accès posée dans le même lot que sa création ; elle n'est créée qu'avec votre accord.

## Limites connues

- Le widget ne peut pas lister les membres du document ni leur rôle : « Voir en tant que » se fait sur les personnes de la table des personnes (ou une adresse saisie), avec le rôle que vous indiquez.
- Le nom du profil d'une personne (`user.Name`) n'est pas connu : la colonne « Nom » de la table des personnes, sinon la partie locale de l'adresse, en tient lieu.
- Les règles qui suivent des liens de partage (`user.LinkKey`) ne sont pas simulées.
- Les colonnes de formule et les cellules de pièces jointes sont traitées comme les autres colonnes.
- Après un changement de règles, Grist recharge le document : le widget reprend votre brouillon et vérifie ce que Grist a rangé.
- Interface en français ; l'anglais et le mode sombre fin viennent ensuite (le kit Grist Factory les porte déjà pour les jetons).

## Développer

```sh
git submodule update --init          # le kit Grist Factory (kit/)
node outils/essais.mjs                # tous les essais (ceux d'un vrai Grist sont sautés sans GRIST_URL)
node outils/essais.mjs --changes      # seulement les essais des fonctions touchées par vos fichiers
node outils/essais.mjs --feature simulation
node outils/essais.mjs --orphelins    # fichiers de js/ qu'aucune fonction ne nomme
```

`test/features.json` relie chaque fonction du widget à ses fichiers et à ses essais : toute fonction nouvelle y ajoute sa ligne dans le même commit. Les essais de `test/reel/` et `test/navigateur.test.mjs` tournent dans un **vrai Grist** (voir `test/reel/LISEZ-MOI.md`) : le moteur est comparé à ce que Grist rend vraiment, pour des règles posées par le widget et pour des règles écrites à la main.

Sans framework, sans dépendance, sans étape de construction : HTML, CSS et modules ES. Le kit commun Grist Factory est en sous-module (`kit/`).

## Sécurité

Politique de sécurité du contenu stricte (`index.html`) : aucun appel sortant (`connect-src 'self'`), aucun script hors du dépôt et du script d'API de Grist (adresse exacte, avec `'unsafe-eval'` que ce fichier exige), aucun `innerHTML`, valeurs d'un document insérées comme texte seulement, formules fabriquées avec des constantes échappées. Rien ne quitte le document. Voir `GFS-ETAT.md` et `SECURITY.md`.

Licence : GPL 3.0.
