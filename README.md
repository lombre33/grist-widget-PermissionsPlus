# Permissions+

Widget Grist (Grist Factory) pour concevoir les **règles d'accès avancées** d'un document sans écrire de formule, et **voir tout de suite ce que chaque personne voit**.

Adresse du widget : `https://lombre33.github.io/grist-widget-PermissionsPlus/` (GitHub Pages, branche `main`, dossier racine).

## L'ajouter à un document

1. Ajoutez un widget **Personnalisé** à une page.
2. Dans « Construire un widget personnalisé », collez l'adresse ci-dessus et choisissez l'accès **Complet** (il lit et pose les règles d'accès).
3. Il faut être **propriétaire** du document : Grist ne laisse lire et changer les règles qu'aux propriétaires.

## Ce que fait le widget

- **Le parcours en trois gestes** : 1) en haut, « Voir en tant que » : le type d'utilisateur (les rôles Owner, Editor et Viewer de Grist, les visiteurs sans compte, vos groupes, et une personne précise) ; 2) le centre montre le document comme ce type d'utilisateur le voit, dans un **faux Grist** (volet des pages et des tables à gauche, tables au centre) ; 3) des **icônes qui s'ouvrent au survol** (au toucher ou au clic sur un écran tactile) posent les règles pour ce type d'utilisateur, **en un clic**, et la vue change aussitôt (un deuxième clic annule).
- **Quatre icônes par niveau** : *Cacher* (œil), *Pas d'ajout* (plus), *Pas de modification* (crayon), *Pas de suppression* (corbeille) : sur une **table** (les quatre, aussi dans le volet de gauche), une **colonne** (cacher, modifier) et une **ligne** (cacher, modifier, supprimer, au survol du numéro de ligne). Un clic sur une **cellule** vise toutes les lignes qui lui ressemblent (« les lignes où Statut est égal à Secret », avec leur nombre). Les rôles Owner (jamais bloqué) et Viewer (lecture seule d'office) ont leurs icônes verrouillées.
- **Ce qui est caché ou limité reste visible** : une bande en pointillés sous chaque table nomme les colonnes et lignes cachées ou limitées pour ce type d'utilisateur ; chaque pastille (et « Tout rétablir ») remet la règle. Les tables cachées sont listées à gauche, avec « Rétablir ».
- **Colonnes et données à la demande** : par défaut, les tables seulement. Les cases « Colonnes » et « Données » montrent plus ; « Données » n'est jamais retenue d'une ouverture à l'autre et charge les lignes seulement des tables montrées (un gros document ralentirait sinon).
- **Types d'utilisateurs** : un panneau dit comment le widget reconnaît les groupes (une table du document, la création d'une table de personnes et d'une table de groupes, ou aucun groupe) et permet d'ajouter des groupes et des personnes.
- **Panneau « Règles d'accès » qui se déplie** (même disposition que la page des règles avancées de Grist) : les propriétés de l'utilisateur, puis un bloc par table avec colonnes, condition en couleurs, explication, droits **R U C D** (vert : autorisé ; barré rouge : refusé ; pointillé : non défini) et état **Nouveau**, **Existant**, **Modifié** ou **Supprimé**. Les droits d'une règle existante se changent par un clic sur sa pastille (état « Modifié ») ; rien ne change dans le document avant « Valider ».
- **Annuler, Rétablir** (dans la barre du bas) sur chaque changement du brouillon.
- **Validation sûre** : contrôle avant (formules valides, règles cassées, propriétaires jamais exclus), **sauvegarde** des règles actuelles, application en un seul lot, relecture de ce que Grist a rangé, retour en arrière en un clic (onglet « Sauvegardes et modèles »).
- **Règles existantes** : lues, dites avec des mots, simulées avec le reste, retirables ou modifiables (les règles posées à la main sont gardées tant que vous ne les retirez pas).
- **Modèles** : enregistrez un brouillon comme modèle de règles, réappliquez-le plus tard (dans ce document ou un autre qui a les mêmes tables).

## Pourquoi l'accès Complet, ce qui est lu et écrit

Le widget lit et pose les **règles d'accès**, qui sont dans des tables système de Grist (`_grist_ACLRules`, `_grist_ACLResources`) : Grist n'y donne accès qu'avec le niveau **Complet**, et qu'à un propriétaire. Il lit aussi la structure (tables, colonnes, pages), la table des personnes et les lignes des tables que vous montrez (case « Données »). Il écrit les règles, la table `PermissionsPlus` (sauvegardes et modèles, créée avec votre accord) et, si vous le demandez, les tables de personnes et de groupes. La liste détaillée est dans `GFS-ETAT.md`. **Rien ne quitte le document** : aucun appel sortant, aucun service tiers.

La table `PermissionsPlus` est réservée aux propriétaires par une règle d'accès, mais cette règle ne tient que si la **structure du document est fermée** : tant qu'un éditeur peut changer la structure, il peut supprimer cette table ou lire ses lignes par une colonne à formule. Elle contient la carte de ce qui est protégé : à garder en tête.

## Ce que le widget garde dans le navigateur (`localStorage`)

- **`localStorage`**, clés `pp.<nom du document>.draft` et `pp.<nom du document>.view` : le **brouillon** (choix de règles, avec les adresses e-mail et les valeurs de cellules qu'une condition cite) et les réglages de l'aperçu (type d'utilisateur regardé, y compris une adresse saisie ; jamais la case « Données »). Cela permet de fermer l'onglet et de reprendre. C'est le `localStorage` de **tout le domaine** qui sert le widget (`lombre33.github.io`) : un autre widget servi par ce domaine pourrait le lire. L'emplacement du brouillon est donc une décision à prendre (voir `GFS-ETAT.md`) ; pour un usage sensible, hébergez le widget sur votre propre domaine.
- **`localStorage`** aussi, par le kit commun : le thème (`pp_theme`) et la langue (`pp_lang`).
- **`sessionStorage`** (clé `pp.verify`, dix minutes) : la vérification en attente après le rechargement que Grist impose.
- Chaque accès est sous `try/catch` : si le stockage est refusé, le widget marche sans (le brouillon ne survit alors pas au rechargement).

## Limites connues

- Le widget ne peut pas lister les membres du document ni leur rôle : « Voir en tant que » se fait sur les personnes de la table des personnes (ou une adresse saisie), avec le rôle que vous indiquez.
- Le nom du profil d'une personne (`user.Name`) n'est pas connu : la colonne « Nom » de la table des personnes, sinon la partie locale de l'adresse, en tient lieu.
- Les règles qui suivent des liens de partage (`user.LinkKey`) ne sont pas simulées.
- Les colonnes de formule et les cellules de pièces jointes sont traitées comme les autres colonnes.
- Après un changement de règles, Grist recharge le document : le widget reprend votre brouillon et vérifie ce que Grist a rangé.
- Interface en français ; l'anglais vient ensuite. Le mode sombre est porté par les jetons du kit Grist Factory.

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

Politique de sécurité du contenu stricte (`index.html`) : aucun appel sortant (`connect-src 'self'`), aucun script hors du dépôt et du script d'API de Grist (adresse exacte, avec `'unsafe-eval'` que ce fichier exige), aucun style en ligne, aucun `innerHTML`, valeurs d'un document insérées comme texte seulement, formules fabriquées avec des constantes échappées. Rien ne quitte le document.

Ce qui est contrôlé : `test/securite.test.mjs` garde la forme de la politique, l'absence de HTML inséré, d'appel sortant, d'évaluation, de `console.log`, le stockage refusé et les adresses dites dans `GFS-ETAT.md`. Ce qui ne l'est pas : la politique est **appliquée par le navigateur** (une alerte informe, elle ne protège pas) ; la page n'a pas été essayée sur l'instance de la DINUM ; ce n'est ni un audit externe ni une homologation. Le relais des appels bloqués vers GFS (S8) viendra avec l'intégration à GFS. Voir `GFS-ETAT.md` et `SECURITY.md`.

Licence : GPL 3.0.
