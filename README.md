# Permissions+

Widget Grist (Grist Factory) pour concevoir les **règles d'accès avancées** d'un document sans écrire de formule, et **voir tout de suite ce que chaque personne voit**.

Adresse du widget : `https://lombre33.github.io/grist-widget-PermissionsPlus/` (GitHub Pages, branche `main`, dossier racine).

## L'ajouter à un document

1. Ajoutez un widget **Personnalisé** à une page.
2. Dans « Construire un widget personnalisé », collez l'adresse ci-dessus et choisissez l'accès **Complet** (il lit et pose les règles d'accès).
3. Il faut être **propriétaire** du document : Grist ne laisse lire et changer les règles qu'aux propriétaires.

## Ce qu'il fait

- **Aperçu au centre** : les tables du document ; la case « + Colonnes » montre les colonnes ; « + Données » montre les lignes ; « Pages » montre les pages et leurs vues (tableau, fiche, formulaire, widget personnalisé) et ce que la personne en voit.
- **Voir en tant que** (dans le widget, sans passer par « enregistrer » et « relancer » dans Grist) : vous, une personne de la table des personnes, une personne **non connectée**, une personne **connectée mais absente de la table**, ou une autre adresse ; avec son rôle (éditeur ou lecteur). Les règles **existantes** comptent dans la simulation.
- **Un clic pour masquer** : sur une table, une colonne, ou une cellule (pour masquer les lignes qui lui ressemblent, par une condition en mots). Le widget propose déjà le bon public (le groupe de la personne simulée). Il y a aussi « lecture seule ».
- **Brouillon** : vos choix sont dits avec des mots, traduits en règles Grist (formule visible si besoin), simulés en direct. Rien n'est appliqué avant « Valider et appliquer ».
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
