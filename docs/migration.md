# Migration vers un dépôt Grist Factory

Ce document est pour le dépôt de développement (il n'est pas dans le paquet). Il dit ce qui part, comment le paquet se construit, ce qui dépend de l'adresse actuelle et la marche à suivre pour publier.

## En deux phrases

Le dépôt de développement (`lombre33/grist-widget-PermissionsPlus`) garde les essais et les outils. Un script en tire un **paquet** (le widget, le kit copié, les tutoriels, les documents) que le porteur pousse depuis sa machine dans un dépôt de l'organisation `grist-factory`. Rien n'est poussé dans cette organisation depuis le cloud (consigne des dépôts publiés de Grist Factory).

## Le paquet

```sh
node outils/paquet/construire.mjs                       # construit dans un dossier temporaire, contrôle, résume
node outils/paquet/construire.mjs --liste               # dit entrée par entrée ce qui part et ce qui reste, avec la raison
node outils/paquet/construire.mjs --depot grist-factory/<nom>   # change les adresses pour un autre nom de dépôt
node outils/paquet/construire.mjs --branche release     # range le paquet en un commit de la branche locale « release »
node outils/paquet/construire.mjs --branche release --pousser   # et la pousse vers origin (sans force)
```

- **Le manifeste** (`outils/paquet/manifeste.json`) classe chaque fichier du dépôt : « inclus » ou « exclus », avec la raison. Un fichier qu'aucune entrée ne couvre (ou que deux couvrent) **fait échouer** la construction : un fichier ajouté plus tard ne part pas, et ne reste pas, par oubli. `test/paquet.test.mjs` le vérifie à chaque proposition de changement.
- **La branche `release`** est reconstruite par GitHub (`.github/workflows/paquet.yml`) à chaque fusion dans `main` : un commit par paquet qui a changé (signé `grist-factory`, avec l'adresse « noreply » du compte de l'organisation, message sans nom de dépôt), une histoire linéaire (on ne la réécrit jamais), donc le dépôt Grist Factory se met à jour par un simple `push`. Le contenu de la branche est le paquet, rien d'autre.
- **Le kit** est un sous-module dans le dépôt de développement. Dans le paquet, le script copie, **sans les changer**, les seuls fichiers du kit que la page charge (11 fichiers et sa licence, calculés en suivant les imports), avec `kit/SOURCE.md` (version, commit). C'est ce que fait déjà Grist BI dans l'organisation : un dépôt publié sans sous-module à initialiser, que GitHub Pages sert tel quel. Pour avancer le kit : avancer le sous-module dans le dépôt de développement, puis reconstruire.

### Ce que le script réécrit (et ce qu'il refuse)

| Quoi | Règle |
|---|---|
| Blocs `<!-- dev:debut --> … <!-- dev:fin -->` dans un `.md` | Retirés (cloner, lancer les essais : sans objet dans le paquet). Un bloc mal fermé fait échouer. |
| Adresses | `https://lombre33.github.io/grist-widget-PermissionsPlus` → `https://<propriétaire>.github.io/<nom>` ; `https://github.com/lombre33/grist-widget-PermissionsPlus` → celle du dépôt publié ; le nom `lombre33/grist-widget-PermissionsPlus` aussi. |
| Prénom du porteur | Remplacé par « le porteur du projet » (consigne : aucun prénom dans le code publié, commentaires compris). |
| Phrases du manifeste | Dependabot / sous-module (GFS-ETAT.md, architecture.md), script de captures (pages d'accueil des tutoriels) : remplacées ; une phrase qui change dans le dépôt fait échouer la construction, pour qu'on relise la règle. |
| Bandeau | Les cinq documents qui citent des essais (`docs/fonctionnalites.md`, `limites.md`, `securite.md`, `architecture.md`, `GFS-ETAT.md`) reçoivent, sous leur titre, « les essais et scripts nommés ici ne sont pas dans ce dépôt : ils servent au développement du widget et ne sont pas publiés » (sans lien : le paquet ne nomme pas le dépôt de développement). |

Contrôles du paquet construit (la construction s'arrête au premier qui échoue, rien n'est rangé) : fichiers requis (page, README, licence, `SECURITY.md`, `.nojekyll`…) ; **aucun lien ni image cassé** dans les pages, feuilles, modules et `.md` ; aucun prénom ; aucune ancienne adresse (sauf la provenance du kit) ; ni `test/`, ni `outils/`, ni `.github/` cités dans un document sans bandeau ; aucun `console.log` ; aucun nom de fichier que GitHub Pages ne sert pas (commençant par `_` ou `.`) ; aucune clé ni aucun jeton.

## Ce qui est dans le paquet, ce qui reste

État du 03/12/2026 (les nombres de fichiers bougent ; `node outils/paquet/construire.mjs --liste` donne l'état courant) :

### Dans le paquet

| Chemin | Fichiers | Pourquoi |
|---|---|---|
| `index.html` | 1 | La page du widget : c'est l'adresse qu'on colle dans Grist. |
| `css/` | 2 | Les feuilles de style de la page. |
| `js/` | 124 | Le code exécuté, en modules ES chargés tels quels (aucune étape de construction). |
| `partage/` | 2 | La page isolée (cadre en bac à sable) qui lit si le document est public, et son script : le widget la charge. |
| `tuto/` | 60 | Le site des tutoriels français et anglais (pages, feuille, script, captures et animations) : le widget y renvoie par des liens relatifs. |
| `README.md` | 1 | La présentation, en français. |
| `README.en.md` | 0 | La présentation, en anglais. |
| `docs/img/` | 0 | Les captures du README. |
| `docs/fonctionnalites.md` | 1 | Le détail des fonctions, avec ce qui a été mesuré dans un vrai Grist (lu par un auditeur). |
| `docs/limites.md` | 1 | Les limites connues, que le README annonce. |
| `docs/securite.md` | 1 | La politique de sécurité du contenu et ce que le widget lit et écrit. |
| `docs/architecture.md` | 1 | Le plan commenté du code, pour qui le relit. |
| `GFS-ETAT.md` | 1 | L'état pour Grist Factory Suite : adresses appelées, règles de sécurité S1 à S9, données lues et écrites. |
| `SECURITY.md` | 1 | Où signaler une faille, en privé. |
| `CHANGELOG.md` | 1 | Ce que chaque version apporte, en clair. |
| `LICENSE` | 1 | Le texte officiel de la GNU GPL 3.0. |
| `.nojekyll` | 1 | Sans lui GitHub Pages passe les .md dans Jekyll et peut laisser le site sur l'ancienne version. |
| `kit/` | 12 | Le kit commun est un sous-module du dépôt de développement. Dans le paquet il est copié, sans le modifier, pour les seuls fichiers que la page charge (comme Grist BI dans l'organisation) : un dépôt publié sans sous-module à initialiser, que GitHub Pages sert tel quel. |

### Laissés dans le dépôt de développement

| Chemin | Fichiers | Pourquoi |
|---|---|---|
| `test/` | 101 | Les essais (moteur, page, vrai Grist) : ils restent dans le dépôt de développement. |
| `outils/` | 5 | Le lanceur d'essais, les scripts de captures et celui qui construit ce paquet : outillage de développement. |
| `.github/` | 2 | La CI des essais et Dependabot (qui suit le sous-module du kit) : sans essais ni sous-module dans le paquet, ils n'ont plus d'objet. |
| `package.json` | 1 | Ne sert qu'à lancer les essais : le widget n'a ni dépendance ni étape de construction. |
| `eslint.config.mjs` | 1 | Réglage de l'outil de contrôle des essais. |
| `.prettierrc.json` | 1 | Réglage de la mise en forme du code des essais et du dépôt de développement. |
| `.editorconfig` | 1 | Réglage d'éditeur du dépôt de développement. |
| `.gitmodules` | 1 | Le kit est copié dans le paquet : plus de sous-module. |
| `docs/tutoriels.md` | 1 | Explique comment refaire les captures avec les scripts de outils/ : document de développement. |
| `docs/developpement.md` | 0 | Cloner, lancer les essais : document de développement (lié seulement depuis un bloc « dev » du README). |
| `docs/migration.md` | 0 | Mode d'emploi de ce paquet : il parle du dépôt de développement. |

## Ce qui dépend de l'adresse actuelle

Inventaire fait le 03/12/2026 (recherche de `lombre33`, `github.io`, `PermissionsPlus` dans tout le dépôt) :

| Où | Quoi | À la migration |
|---|---|---|
| `README.md`, `README.en.md` | L'adresse du widget à coller dans Grist, des liens vers le dépôt et les tutoriels | **Changé par le script** (`--depot`). |
| `tuto/widget.html`, `tuto/en/widget.html` | L'adresse à coller (« URL personnalisée ») | **Changé par le script.** |
| Le code du widget (`js/`) | **Aucune adresse écrite en dur.** Le widget se retrouve lui-même (sa page, sa section) en comparant l'adresse d'où il tourne (`location`) à celle que le document garde pour sa section (`js/grist/port.js`, `js/app/actions/page-tidy.js`, `js/app/pages/pages-tree.js`) | Rien à changer : cela marche à toute adresse, à condition que le document ait la même adresse que celle d'où le widget est servi. |
| Les documents où le widget est déjà posé | Gardent **l'ancienne adresse** dans leur widget personnalisé (« Construire un widget personnalisé ») | Ils continuent de marcher tant que l'ancien site reste en ligne ; pour passer à la nouvelle adresse, la coller à la place de l'ancienne (la section et ses réglages restent). **Ne pas supprimer ni rendre privé le dépôt de développement avant d'avoir basculé les documents utiles.** |
| Navigateur : `localStorage` (`pp_theme`, `pp_lang`) | Propre à chaque origine : le thème et la langue choisis sur `lombre33.github.io` ne suivent pas sur `grist-factory.github.io` | La personne retrouve le thème et la langue par défaut une fois. Sur la nouvelle origine, **tous les dépôts de l'organisation partagent le même stockage** : les clés du widget sont préfixées (`pp_`, `pp.`), celles des autres widgets ont les leurs. |
| `partage/` | La page isolée lit seulement une liste fermée de serveurs Grist (`grist.numerique.gouv.fr`, `grist.incubateur.anct.gouv.fr`, `*.getgrist.com`, `*.lasuite.coop`) | Rien : ce sont les adresses des instances Grist, pas celle du widget. |
| `index.html` : politique de sécurité | `'self'` partout, le script d'API `https://docs.getgrist.com/grist-plugin-api.js` | Rien. |
| `SECURITY.md` | « onglet Security du dépôt » | Activer **Private vulnerability reporting** dans les réglages du nouveau dépôt (lui seul peut le faire). |
| `.gitmodules`, `package.json` (nom), `.github/` | Le dépôt de développement | Restent là : exclus du paquet. |
| Hors dépôt | Le catalogue `contexte/05-widgets.md` du kit de communication, le modèle d'annonce du forum (`widgets/annonce-forum/`) | À mettre à jour par le porteur avec la nouvelle adresse (« URL à intégrer dans Grist » : `https://grist-factory.github.io/<nom>/`). |

## Marche à suivre (depuis la machine du porteur)

1. Choisir le nom du dépôt dans l'organisation. Le paquet est construit pour `grist-factory/grsit-widget-permissions-plus` ; un autre nom : `node outils/paquet/construire.mjs --depot grist-factory/<nom> --branche release` (un commit de plus sur `release`, avec les adresses de ce nom).
2. Créer le dépôt **vide** (sans README, sans licence) dans l'organisation, public.
3. Pousser le paquet :

   ```sh
   git clone --recurse-submodules https://github.com/lombre33/grist-widget-PermissionsPlus.git && cd grist-widget-PermissionsPlus
   git fetch origin release
   git push https://github.com/grist-factory/<nom>.git origin/release:refs/heads/main
   ```

4. Dans le nouveau dépôt : *Settings → Pages → Build and deployment → Deploy from a branch → `main`, dossier `/ (root)`*, puis *Security → Private vulnerability reporting → Enable*.
5. Attendre que l'exécution « pages build and deployment » soit verte **avant** d'ouvrir l'adresse (le CDN de Pages garde un 404 quelques minutes si on sonde trop tôt) ; ouvrir `https://grist-factory.github.io/<nom>/` dans un widget personnalisé à accès **Complet**, et `…/tuto/` pour les tutoriels.
6. Les mises à jour : `git fetch origin release` puis le même `push` (l'histoire de `release` est linéaire : pas besoin de force).

## Vérifications faites sur le paquet

- Construit sans erreur et contrôlé (voir plus haut) ; `test/paquet.test.mjs` passe.
- **Le widget tourne depuis le paquet seul dans un vrai Grist** (Grist 1.7.23 en Docker, le 03/12/2026) : les 96 essais « vrai Grist » (`test/reel/`, 56 fichiers) rejoués en servant le dossier du paquet à la place du dépôt (`PP_PAQUET=<dossier> GRIST_URL=http://localhost:8484 node --test test/reel/*.test.mjs`) : 96 réussis. Seules les sondes des essais (`test/reel/sonde/`) restent lues dans le dépôt. Un essai prouve que le paquet est bien celui qui est servi : sans un fichier du kit, la page ne démarre pas et l'essai échoue.
- **Non fait, faute de pouvoir** : lire le site en ligne (GitHub Pages, depuis le cloud), pousser dans l'organisation, l'essayer sur l'instance de la DINUM.
