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
- **Formulaires et widgets personnalisés tels que Grist les montre** : un formulaire est dessiné d'après sa mise en page (titre, sections, colonnes, champs selon leur type, bouton d'envoi) ; pour le type d'utilisateur regardé, les champs des colonnes qu'il ne voit pas disparaissent, un Viewer le voit grisé, et une note dit ce que ses droits changent à l'envoi : **un formulaire publié reçoit des lignes par son lien public sans tenir compte des règles du document** (mesuré dans un vrai Grist), un formulaire non publié y est soumis. Un widget personnalisé est montré dans son cadre (son adresse, son niveau d'accès) avec ce que Grist lui remet : les colonnes et lignes que cette personne lit, pas une de plus ; avec l'accès complet, il lit aussi les autres tables qu'elle lit. **Le widget peut s'exécuter, sur un clic** (voir le point suivant) : sans ce clic, on montre ce qu'il reçoit, pas son dessin.
- **Un widget personnalisé s'exécute dans l'aperçu, pour tester avec les règles de chaque type d'utilisateur** (décidé par Antoine le 29/11/2026) : le bouton « Exécuter ce widget » charge le widget par l'adresse écrite dans le document, dans un cadre isolé, et lui remet par le protocole de Grist les lignes et colonnes que **ce type d'utilisateur** lit : propriétaire, éditeur, lecteur, groupe, personne précise, **visiteur sans compte** ou **connecté absent de la table des personnes**. Changer de type d'utilisateur, poser ou retirer une règle fait relire le widget. Avec l'accès « lit cette table » il ne lit aucune autre table ; avec l'accès complet il lit les autres tables que la personne lit. Ses écritures sont **jugées d'après les règles** (« Blocked by table create access rules », « No write access » pour un lecteur ou un visiteur, « Blocked by full structure access rules ») et listées, **jamais écrites dans le document** ; aucun jeton d'accès ne lui est donné. Mesuré dans un vrai Grist, personne par personne (`test/reel/widgets-faux.test.mjs`) : la sonde reçoit dans l'aperçu exactement ce qu'elle reçoit dans Grist, lignes, colonnes, autre table, réponse à une écriture.
  - **Garde-fous** : un geste est nécessaire (rien ne tourne à l'ouverture) ; seules les adresses **https** sont chargées ; le cadre est en bac à sable avec le seul droit d'exécuter des scripts (pas d'accès à l'origine de Permissions+, ni à son stockage, ni de fenêtre, de formulaire ou de navigation) ; un seul écouteur de messages, qui ne lit que ceux de ce cadre.
  - **Ce que ça ne garantit pas** : comme dans Grist, le widget reçoit les données simulées et peut les envoyer où son code le décide. N'exécutez que des widgets en qui vous avez confiance. Les widgets qui ont besoin d'une origine propre (stockage du navigateur, cookies) peuvent se dégrader dans ce cadre.
- **Ce qui est caché ou limité reste visible** : une bande en pointillés sous chaque table nomme les colonnes et lignes cachées ou limitées pour ce type d'utilisateur ; chaque pastille (et « Tout rétablir ») remet la règle. Les tables cachées sont listées à gauche, avec « Rétablir ».
- **Colonnes et données à la demande** : par défaut, les tables et leurs colonnes (« Colonnes » est cochée), sans les lignes. La case « Données » montre aussi les lignes ; « Colonnes » et « Données » ne sont jamais retenues d'une ouverture à l'autre (on rouvre toujours sur les tables et leurs colonnes) ; « Données » charge les lignes seulement des tables montrées (un gros document ralentirait sinon).
- **Les références se disent avec leur vraie valeur** : « Toutes les lignes où Structure est égal à « RH » », pas « 2 » ; le formulaire de condition propose la liste des valeurs. La formule posée dans Grist garde le numéro de la fiche, seule chose que Grist évalue dans une règle.
- **La structure du document, lue et dite** : le bouton « Structure : ouverte aux éditeurs » (ou « réservée aux propriétaires ») lit le droit de changer tables, colonnes, formules et pages dans les règles du document, et son volet dit ce que ça change pour les gens. Mesuré dans un vrai Grist : tant que la structure est ouverte, **un éditeur ajoute une colonne de formule et lit ainsi ce que vos règles lui cachent** ; verrouillée (règle `user.Access != OWNER` avec `-S`), il ne peut plus ajouter de colonne ni de formule, renommer, changer un type, ajouter ou supprimer une table, créer une page, mais une formule déjà posée reste lisible. Le volet propose de réserver la structure aux propriétaires (ou de la rouvrir) comme un choix du brouillon, annulable ; une bannière prévient aussi, pour la personne regardée, qu'une formule contournerait ce qu'on lui cache.
- **Partage public du document, lu ou dit** : une personne sans compte n'existe que si le document est public. Le widget le **lit tout seul** comme le verrait un visiteur sans compte : une requête `GET /api/docs/{id}` sans clé ni cookie rend 200 avec « viewers » ou « editors » si le document est public, 403 sinon (piste trouvée dans le dépôt GCTMT, vérifiée sur un vrai Grist : `test/reel/partage-public.test.mjs`). La requête part d'une page à part (`partage/`, cadre en bac à sable), la seule dont la politique ouvre `https:` en sortie : la page du widget garde `connect-src 'self'`. Si la lecture est impossible, vous l'indiquez (privé, public en lecture, public en modification) dans « Types d'utilisateurs ». La pastille « Visiteurs » n'apparaît que si le document est public, avec son niveau ; « Connectés » (absents de la table, puis présents : groupes et personnes) n'apparaît que si une table de personnes est reliée. Ce n'est qu'une **indication** : le panneau et l'infobulle de la pastille disent en toutes lettres qu'elle ne règle rien dans Grist et ne change pas le document (le partage se règle dans Grist, bouton « Partager »).
- **Se tromper de table des personnes** : dans « Types d'utilisateurs », « Ce n'est pas la bonne table ? Changer » rouvre le choix de la table et de la colonne e-mail (table reliée présélectionnée). Si le lien est déjà écrit dans les règles du document, c'est la ligne « Propriétés de l'utilisateur » qui est changée (même nom, même rang, état « Modifié » avec l'ancienne table), seulement à la validation du brouillon, et le panneau dit combien de règles s'en servent ; « Revenir » ou « Annuler » remettent la table du document. « Retirer » une propriété dans le panneau des règles la supprime vraiment du brouillon (auparavant l'état « Supprimé » s'affichait sans effet).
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
- Un formulaire est dessiné d'après le document, pas exécuté. Un widget personnalisé tourne seulement sur un clic, en https, dans un cadre isolé : les widgets qui ont besoin de leur propre origine (stockage, cookies) peuvent s'y dégrader, et la commande `getAccessToken` est refusée.
- Dans un Grist qui force la connexion (`GRIST_FORCE_LOGIN`), un visiteur sans compte ne peut pas ouvrir le document dans un navigateur : l'essai compare alors le visiteur à ce que l'API lui rend (voir `test/reel/LISEZ-MOI.md`).
- Juste après une mise en ligne sur GitHub Pages, un fichier du widget peut être servi en HTML pendant quelques secondes (la console dit « type MIME interdit ») et le navigateur garde cette réponse jusqu'à dix minutes. La page le dit alors, avec un bouton « Recharger » ; un rechargement sans cache (Ctrl+Maj+R) règle tout. `test/securite.test.mjs` vérifie que chaque fichier importé existe bien dans le dépôt.
- Dans la console, deux refus de style (« style-src 'self' », `grist-plugin-api.js`) viennent du script d'API de Grist lui-même, qui pose sa feuille de thème en ligne : connus et sans effet (consignes de sécurité 3.4). La politique de la page ne les autorise pas exprès.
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
