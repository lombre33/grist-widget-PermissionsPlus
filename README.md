# Permissions+

Widget Grist (Grist Factory) pour concevoir les **règles d'accès avancées** d'un document sans écrire de formule, et **voir tout de suite ce que chaque personne voit**.

Adresse du widget : `https://lombre33.github.io/grist-widget-PermissionsPlus/` (GitHub Pages, branche `main`, dossier racine).

## L'ajouter à un document

1. Ajoutez un widget **Personnalisé** à une page.
2. Dans « Construire un widget personnalisé », collez l'adresse ci-dessus et choisissez l'accès **Complet** (il lit et pose les règles d'accès).
3. Il faut être **propriétaire** du document : Grist ne laisse lire et changer les règles qu'aux propriétaires.

## Ce que fait le widget

- **Le parcours en trois gestes** : 1) en haut, « Voir en tant que » : le type d'utilisateur (les rôles Owner, Editor et Viewer de Grist, les visiteurs sans compte, vos groupes, et une personne précise) ; 2) le centre montre le document comme ce type d'utilisateur le voit, dans un **faux Grist** (le volet des pages à gauche comme Grist le montre, pages imbriquées comprises ; au centre, la page choisie) ; 3) des **icônes qui s'ouvrent au survol** (au toucher ou au clic sur un écran tactile) posent les règles pour ce type d'utilisateur, **en un clic**, et la vue change aussitôt (un deuxième clic annule).
- **Quatre icônes par niveau** : *Cacher* (œil), *Pas d'ajout* (plus), *Pas de modification* (crayon), *Pas de suppression* (corbeille) : sur une **table** (les quatre, aussi dans le volet de gauche), une **colonne** (cacher, modifier) et une **ligne** (cacher, modifier, supprimer, au survol du numéro de ligne). Un clic sur une **cellule** vise toutes les lignes qui lui ressemblent (« les lignes où Statut est égal à Secret », avec leur nombre). Les rôles Owner (jamais bloqué) et Viewer (lecture seule d'office) ont leurs icônes verrouillées.
- **Clic droit** : sur une table, un en-tête de colonne, un numéro de ligne, une cellule ou la puce d'une table du volet, il ouvre les quatre icônes à la souris, pour l'objet cliqué (Échap ou un clic ailleurs referme), en plus du survol.
- **Le volet de gauche est celui de Grist** : les pages dans leur ordre et leur retrait (une page imbriquée se replie), et « Données source » sous « Outils ». Sous chaque page, une **puce de table** dit de quelle table elle vient : la survoler ouvre la même barre d'icônes et entoure la table dans la page. Les tables cachées à ce type d'utilisateur restent dans une liste en pointillés, avec « Rétablir ».
- **Formulaires et widgets personnalisés tels que Grist les montre** : un formulaire est dessiné d'après sa mise en page (titre, sections, colonnes, champs selon leur type, bouton d'envoi) ; pour le type d'utilisateur regardé, les champs des colonnes qu'il ne voit pas disparaissent, un Viewer le voit grisé, et une note dit ce que ses droits changent à l'envoi : **un formulaire publié reçoit des lignes par son lien public sans tenir compte des règles du document** (mesuré dans un vrai Grist), un formulaire non publié y est soumis. Un widget personnalisé est montré dans son cadre (son adresse, son niveau d'accès) avec ce que Grist lui remet : les colonnes et lignes que cette personne lit, pas une de plus ; avec l'accès complet, il lit aussi les autres tables qu'elle lit. **Le widget lui-même n'est pas exécuté** : charger du code depuis une adresse lue dans le document est interdit par les consignes de sécurité, on montre donc ce qu'il reçoit, pas son dessin.
- **Ce qui est caché ou limité reste visible** : une bande en pointillés sous chaque table nomme les colonnes et lignes cachées ou limitées pour ce type d'utilisateur ; chaque pastille (et « Tout rétablir ») remet la règle. Les tables cachées sont listées à gauche, avec « Rétablir ».
- **Colonnes et données à la demande** : par défaut, les tables et leurs colonnes (« Colonnes » est cochée), sans les lignes. La case « Données » montre aussi les lignes ; « Données » n'est jamais retenue d'une ouverture à l'autre et charge les lignes seulement des tables montrées (un gros document ralentirait sinon).
- **Les références se disent avec leur vraie valeur** : « Toutes les lignes où Structure est égal à « RH » », pas « 2 » ; le formulaire de condition propose la liste des valeurs. La formule posée dans Grist garde le numéro de la fiche, seule chose que Grist évalue dans une règle.
- **La structure du document, lue et dite** : le bouton « Structure : ouverte aux éditeurs » (ou « réservée aux propriétaires ») lit le droit de changer tables, colonnes, formules et pages dans les règles du document, et son volet dit ce que ça change pour les gens. Mesuré dans un vrai Grist : tant que la structure est ouverte, **un éditeur ajoute une colonne de formule et lit ainsi ce que vos règles lui cachent** ; verrouillée (règle `user.Access != OWNER` avec `-S`), il ne peut plus ajouter de colonne ni de formule, renommer, changer un type, ajouter ou supprimer une table, créer une page, mais une formule déjà posée reste lisible. Le volet propose de réserver la structure aux propriétaires (ou de la rouvrir) comme un choix du brouillon, annulable ; une bannière prévient aussi, pour la personne regardée, qu'une formule contournerait ce qu'on lui cache.
- **Types d'utilisateurs** : un panneau dit comment le widget reconnaît les groupes (une table du document, la création d'une table de personnes et d'une table de groupes, ou aucun groupe) et permet d'ajouter des groupes et des personnes.
- **Panneau « Règles d'accès » qui se déplie** (même disposition que la page des règles avancées de Grist) : les propriétés de l'utilisateur, puis un bloc par table avec colonnes, condition en couleurs, explication, droits **R U C D** (vert : autorisé ; barré rouge : refusé ; pointillé : non défini) et état **Nouveau**, **Existant**, **Modifié** ou **Supprimé**. Les droits d'une règle existante se changent par un clic sur sa pastille (état « Modifié ») ; rien ne change dans le document avant « Valider ».
- **Annuler, Rétablir** (dans la barre du bas) sur chaque changement du brouillon.
- **Validation sûre** : contrôle avant (formules valides, règles cassées, propriétaires jamais exclus), **sauvegarde** des règles actuelles, application en un seul lot, relecture de ce que Grist a rangé, retour en arrière en un clic (onglet « Sauvegardes et modèles »).
- **Règles existantes** : lues, dites avec des mots, simulées avec le reste, retirables ou modifiables (les règles posées à la main sont gardées tant que vous ne les retirez pas).
- **Modèles** : enregistrez un brouillon comme modèle de règles, réappliquez-le plus tard (dans ce document ou un autre qui a les mêmes tables).

## Tutoriels

`tuto/` : deux tutoriels pour des personnes qui découvrent les règles d'accès, en français, avec captures et animations (`tuto/index.html` à l'adresse `https://lombre33.github.io/grist-widget-PermissionsPlus/tuto/`) :

- `tuto/widget.html` : ajouter le widget, choisir qui regarder, cacher une colonne, cacher des lignes, relire et valider, vérifier, revenir en arrière ;
- `tuto/permissions.html` : les rôles, activer les permissions avancées, lire et écrire une règle, « Voir en tant que », trois recettes, les pièges (propriétaires non exemptés, formulaire publié, structure), et un **lien** vers le webinaire de la DINUM (`tube.numerique.gouv.fr`).

Ces pages suivent les consignes de sécurité du widget (politique fermée, aucun script ni style en ligne, rien chargé hors du dépôt) : la vidéo de la DINUM est un lien, pas une intégration ; les animations (GIF) ne se chargent qu'au clic sur « Lancer l'animation » et ont toutes une image fixe et un lien direct. Elles ne gardent dans le navigateur que le thème (`pp_theme`, comme le widget). Les captures et animations sont **produites dans un vrai Grist** par `outils/tuto/captures.mjs` (document fictif de `outils/tuto/monde.mjs`, personnes en `example.com`) : `GRIST_URL=http://localhost:8484 node outils/tuto/captures.mjs [--only nom,nom]`, avec Playwright et ffmpeg ; à relancer quand l'interface change, puis mettre à jour les `data-size` des animations si `test/tuto.test.mjs` le demande. Les recettes de règles du tutoriel sont essayées dans un vrai Grist par `test/reel/tuto-cas.test.mjs`. Version anglaise : à venir.

## Pourquoi l'accès Complet, ce qui est lu et écrit

Le widget lit et pose les **règles d'accès**, qui sont dans des tables système de Grist (`_grist_ACLRules`, `_grist_ACLResources`) : Grist n'y donne accès qu'avec le niveau **Complet**, et qu'à un propriétaire. Il lit aussi la structure (tables, colonnes, pages), la table des personnes et les lignes des tables que vous montrez (case « Données »). Il écrit les règles, la table `PermissionsPlus` (sauvegardes et modèles, créée avec votre accord) et, si vous le demandez, les tables de personnes et de groupes. La liste détaillée est dans `GFS-ETAT.md`. **Rien ne quitte le document** : aucun appel sortant, aucun service tiers.

La table `PermissionsPlus` est réservée aux propriétaires par une règle d'accès, mais cette règle ne tient que si la **structure du document est fermée** : tant qu'un éditeur peut changer la structure, il peut supprimer cette table ou lire ses lignes par une colonne à formule. Elle contient la carte de ce qui est protégé : à garder en tête.

## Ce que le widget garde dans le navigateur (`sessionStorage`, `localStorage`)

- **`sessionStorage`** (propre à l'onglet, effacé à sa fermeture), clés `pp.<nom du document>.draft` et `pp.<nom du document>.view` : le **brouillon** (choix de règles, avec les adresses e-mail et les valeurs de cellules qu'une condition cite) et les réglages de l'aperçu (type d'utilisateur regardé, y compris une adresse saisie ; jamais la case « Données »). Il survit au rechargement que Grist impose après un changement de règles, mais pas à la fermeture de l'onglet : validez ou notez vos règles avant de fermer. Rien de personnel ne reste dans le navigateur ni n'est lisible par un autre widget du même domaine. La clé `pp.verify` (dix minutes) garde la vérification en attente après l'application.
- **`localStorage`**, par le kit commun, le thème (`pp_theme`) et la langue (`pp_lang`) seulement : des choix d'affichage.
- Chaque accès est sous `try/catch` : si le stockage est refusé, le widget marche sans (le brouillon ne survit alors pas au rechargement).

## Limites connues

- Le widget ne peut pas lister les membres du document ni leur rôle : « Voir en tant que » se fait sur les personnes de la table des personnes (ou une adresse saisie), avec le rôle que vous indiquez.
- Le nom du profil d'une personne (`user.Name`) n'est pas connu : la colonne « Nom » de la table des personnes, sinon la partie locale de l'adresse, en tient lieu.
- Les règles qui suivent des liens de partage (`user.LinkKey`) ne sont pas simulées.
- Un formulaire et un widget personnalisé sont dessinés d'après le document, pas exécutés : le dessin d'un widget personnalisé n'est pas montré, seulement ce qu'il reçoit.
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
