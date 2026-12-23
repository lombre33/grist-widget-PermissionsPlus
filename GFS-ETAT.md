# État pour GFS (Grist Factory Suite)

> Les essais et scripts nommés ici (`test/…`, `outils/…`) ne sont pas dans ce dépôt : ils servent au développement du widget et ne sont pas publiés.

Widget autonome pour l'instant ; son intégration à GFS viendra plus tard.

## Questions pour GFS
- Audit de l'interface du 23/12/2026, fait avec la grille de GFS (ce widget n'a pas de dossier de consignes) : les composants communs demandés ci-dessous arriveront-ils par le kit, que ce widget charge déjà (`kit/css/`), et sous quelle référence ? La réponse peut passer par le porteur.

## Demandes à GFS
Ce que l'audit de l'interface du 23/12/2026 attend d'un composant commun. Le porteur a voulu ne pas attendre : ces quatre points sont réglés dans le widget depuis le 23/12/2026 (`css/app.css`, `js/ui/parts/basics.js`), avec les mesures ci-dessous comme point de départ. Le composant commun les remplacera quand il existera. Ce que le widget règle seul (ses barres, ses menus, ses textes, ses parcours) n'est pas dans cette liste.
- composant commun · bouton · trois tailles (24 px dans une ligne, 26 px dans une barre, 30 px dans une fenêtre ou un panneau), un arrondi, une graisse, un rendu plein et un rendu neutre · mesuré ici : 97 boutons d'action en 15 formes, 6 hauteurs de 26 à 36 px
- composant commun · rendu éteint · bord en pointillé, texte `--text-muted`, opacité 1, raison en info-bulle · mesuré ici : 6 rendus, 188 textes éteints sur 190 sous le contraste 4,5 (de 2,09 à 2,75 en clair, de 2,09 à 3,81 en sombre)
- composant commun · écran vide · icône, titre, phrase, bouton · mesuré ici : 6 formes, 4 phrases qui écrivent un chemin sans bouton
- composant commun · titre de section et bouton « Fermer » d'un panneau · mesuré ici : 9 tailles de titre, « Fermer » en 3 formes

## Adresses que l'app appelle
- https://docs.getgrist.com/grist-plugin-api.js · script · le script d'API des widgets de Grist (aucune donnée n'est envoyée à cette adresse) · envoie des données de la personne : non
- **le serveur Grist du document** (adresse lue dans le jeton d'accès de Grist, jamais le jeton) · une seule requête `GET /api/docs/{id}`, **sans clé ni cookie**, faite par la page `partage/` dans un cadre en bac à sable (seule page dont la politique a un `connect-src` autre que `'self'`, limité à `https://grist.numerique.gouv.fr`, `https://grist.incubateur.anct.gouv.fr`, `https://*.getgrist.com` et `https://*.lasuite.coop` ; la page du widget garde `connect-src 'self'`) · lit seulement si le document est public et à quel niveau (le visiteur sans compte le voit ; trouvé dans le dépôt GCTMT, vérifié ici) · envoie des données de la personne : non (l'identifiant du document est dans l'adresse, rien d'autre) · à défaut de lecture, la personne l'indique elle-même
- une adresse **en https lue dans le document**, dans un cadre isolé, seulement sur un clic (le widget personnalisé de la page regardée : voir « Formulaires et widgets personnalisés du document ») · `frame-src 'self' https:` (`'self'` : la page `partage/`)
- aucune autre : `connect-src 'self'`, `img-src 'self' data:`

## Sécurité
- S1 · tenue · politique dans une balise `<meta>` de `index.html`
- S2 · tenue · `default-src 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`
- S3 · tenue sauf une exception décidée · `connect-src 'self'`, `worker-src 'none'` sur la page du widget ; `frame-src 'self' https:` pour les widgets exécutés (exception ci-dessous) ; la page `partage/` a un `connect-src` limité à quatre hôtes (liste fermée, voir le README), `default-src 'none'`, `script-src 'self'`
- S4 · tenue · `script-src 'self' 'unsafe-eval' https://docs.getgrist.com/grist-plugin-api.js` (le `'unsafe-eval'` est celui que le script d'API exige)
- S5 · tenue · aucune bibliothèque externe
- S6 · tenue (gardes dans `test/securite.test.mjs`) · rien ne quitte le document ; les sauvegardes restent dans une table réservée aux propriétaires, mais cette réserve ne tient que structure fermée (voir le README)
- S7 · tenue · rien à suivre dans ce dépôt : aucune bibliothèque tierce, et le kit commun y est copié sans changement (`kit/SOURCE.md` dit sa version) ; le dépôt de développement le suit avec Dependabot
- S8 · en cours · relais des appels bloqués vers GFS pas encore branché
- S9 · tenue · `SECURITY.md`

## Tutoriels (`tuto/`, pages statiques, sans Grist)
- Chaque page a sa propre politique de sécurité, plus stricte que celle du widget : `default-src 'none'`, `script-src 'self'`, `style-src 'self'`, `img-src 'self' data:`, `connect-src 'none'`, `frame-src 'none'`. Aucun script ni style en ligne, aucune bibliothèque, aucun appel sortant, aucune vidéo intégrée.
- Liens qui sortent (navigation seulement, `rel="noopener noreferrer"`, jamais chargés par la page) : la vidéo de la DINUM `https://tube.numerique.gouv.fr/w/3u3QfzMv66euFsa4zQDMhm` la documentation de Grist `https://support.getgrist.com/access-rules/` (ancres lues sur la page le 29/11/2026) et celle des widgets personnalisés `https://support.getgrist.com/widget-custom` (le lien de l'écran « Custom widget (not configured) » que Grist montre pour un widget sans adresse, recopié tel quel). Envoie des données de la personne : non.
- Stockage du navigateur : `localStorage` `pp_theme` seulement (le thème, par le kit commun), rien dans `sessionStorage`.
- Deux langues : `tuto/` (français) et `tuto/en/` (anglais), mêmes règles de sécurité, même script (`tuto/tuto.js` choisit ses textes d'après `<html lang>`). Le lien « English » / « Français » est un lien de navigation interne, sans requête.
- Liens depuis le widget (`js/ui/parts/basics.js`) : adresses relatives `tuto/…`, `target="_blank"` et `rel="noopener noreferrer"` (le cadre d'un widget personnalisé de Grist n'a pas d'attribut `sandbox`, vérifié dans un vrai Grist : l'onglet s'ouvre, sans `window.opener`). Aucune requête du widget, aucun nouveau stockage.
- Gardé par `test/tuto.test.mjs` (politique, absence de style/script en ligne, liens sortants nommés, ressources et ancres, images et tailles, parité français / anglais, ancres visées par le widget, page ouverte dans un vrai navigateur sans requête hors du dépôt) et `test/reel/aide.test.mjs` (les liens d'aide dans un vrai Grist).

## Données du document
- Lit : `_grist_Tables`, `_grist_Tables_column`, `_grist_Views`, `_grist_Views_section`, `_grist_Views_section_field`, `_grist_Pages`, `_grist_Shares` (pour savoir si un formulaire est publié), `_grist_ACLResources`, `_grist_ACLRules`, la table des personnes, les tables de groupes, et les tables du document (lignes, pour la simulation).
- Écrit : `_grist_ACLResources` et `_grist_ACLRules` (déclaré : c'est l'objet du widget, propriétaires seulement), la table `PermissionsPlus` (créée avec l'accord de la personne), et, à la demande de la personne, les tables de personnes et de groupes.

## Formulaires et widgets personnalisés du document
- L'aperçu **dessine** un formulaire d'après le document (mise en page et options des champs) et montre, pour un widget personnalisé, son adresse, son niveau d'accès et ses colonnes associées. Le texte lu (titres, questions, adresse) est affiché comme du texte, jamais comme du HTML ; aucun lien, cadre ni image n'est créé (`test/securite.test.mjs`, texte hostile).
- **Exception à la consigne « aucun code chargé depuis une adresse lue dans le document »** — décidée par le porteur du projet le 29/11/2026, pour tester un widget avec les règles de chaque type d'utilisateur : le widget personnalisé d'une page s'exécute dans l'aperçu. Ce qui la borne (gardes dans `test/securite.test.mjs`, comportement dans `test/widgets.test.mjs` et `test/reel/widgets-faux.test.mjs`) :
  - un **geste** (bouton « Exécuter ce widget ») ; rien ne tourne à l'ouverture, et le widget s'arrête quand on quitte la page ;
  - **https seulement** (`javascript:`, `data:`, `http:`, adresses relatives refusées) ; l'adresse est affichée avant le clic ;
  - un cadre `sandbox="allow-scripts"` **sans `allow-same-origin`** : le widget n'atteint ni les données, ni le stockage, ni le DOM de Permissions+, ne peut ni ouvrir de fenêtre, ni envoyer de formulaire, ni naviguer la page ; `referrerpolicy="no-referrer"` ;
  - un **seul écouteur de messages**, qui ne lit que ceux de la fenêtre d'un cadre créé par l'hôte (`event.source`) ; il ne répond qu'à cette fenêtre ;
  - **aucune écriture dans le document** (les écritures du widget sont jugées d'après les règles, dites, jetées) et **aucun jeton d'accès** (`getAccessToken` refusé) ;
  - le widget reçoit **les données simulées de la personne regardée**, pas une de plus (lignes et colonnes cachées retirées, cellules censurées) ; avec « lit cette table », aucune autre table.
  - **Non garanti** : comme dans Grist, le widget peut envoyer ces données où son code le décide (`connect-src` du cadre est celui du widget, pas le nôtre). D'où le geste, le https et l'adresse affichée. Un widget malveillant déjà présent dans le document ne l'est pas plus ici que dans Grist, mais l'aperçu le fait tourner pour des types d'utilisateurs qui ne le verraient pas forcément.
- Le texte lu dans le document (titres, questions, adresse) reste affiché comme du texte, jamais comme du HTML.

## Stockage du navigateur
- `sessionStorage` (onglet, effacé à la fermeture) : le brouillon et les réglages de l'aperçu, par document (`pp.<document>.draft`, `pp.<document>.view`), avec des adresses e-mail et des valeurs de cellules citées par des conditions ; la vérification en attente (`pp.verify`). Décidé par le porteur du projet le 29/11/2026 : aucun brouillon dans `localStorage` (celui d'une page GitHub Pages est lisible par tout le domaine ; guide Grist.Gouv : « aucun stockage de données de la personne hors de Grist »). Gardé par `test/securite.test.mjs` et `test/navigateur.test.mjs`.
- `localStorage` : le thème et la langue seulement (kit commun).
- **Structure (décidé par le porteur du projet le 29/11/2026)** : le widget lit l'état du droit de changer la structure dans les règles du document et le dit aux gens ; il propose la règle `user.Access != OWNER` → `-S` sur tout le document (choix du brouillon, validé comme les autres). Tant qu'elle n'est pas posée, la réserve de la table `PermissionsPlus` aux propriétaires ne tient pas contre un éditeur.
