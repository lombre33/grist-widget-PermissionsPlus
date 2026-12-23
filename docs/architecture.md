# Architecture : où est quoi

> Les essais et scripts nommés ici (`test/…`, `outils/…`) ne sont pas dans ce dépôt : ils servent au développement du widget et ne sont pas publiés.

Sans framework, sans dépendance, sans étape de construction : HTML, CSS et modules ES chargés tels quels. **Ce qu'on lit dans le dépôt est ce qui tourne** : pas de fichier généré, pas de paquet tiers (le kit commun Grist Factory est copié sans changement dans le dossier `kit/` : `kit/SOURCE.md` dit sa version).

## Les couches

```
js/main.js, js/boot.js      assemblent le tout
js/ui/                      l'écran (connaît acl, app et le kit)
js/app/                     l'état et les gestes, sans DOM (connaît acl et grist)
js/acl/                     la logique des règles, sans écran ni Grist (ne connaît que elle-même)
js/grist/                   le seul dialogue avec Grist (ne connaît que lui-même)
```

Le sens des dépendances, l'absence de cycle, la taille des fichiers (de 20 à 300 lignes), celle des fonctions (80 lignes au plus) et le rangement (12 fichiers au plus par dossier) sont **gardés par `test/code.test.mjs`** : un changement qui les casse échoue avant d'arriver à une relecture. La première ligne de chaque fichier dit en une phrase ce qu'il fait.

## Les dossiers

| Dossier | Ce qu'il contient |
|---|---|
| `js/main.js, js/boot.js` | Assemblent le tout : `main.js` démarre le widget et dessine la page ; `boot.js` (script classique) dit clairement qu'un fichier ne s'est pas chargé. |
| `js/grist/` | **Le seul endroit qui parle à Grist** : `port.js` (accès Complet : lire, appliquer), `schema.js` (la structure du document), `role-probe.js` (qui est la personne, sans rien écrire). |
| `js/acl/rules/` | Les règles comme des données : lire celles de Grist (`model.js`, `permissions.js`, `structure.js`), poser un brouillon (`draft.js`), le traduire en actions (`diff.js`), « rien sauf ça » (`only.js`), la personne vue par les règles (`people.js`). |
| `js/acl/formula/` | Lire et évaluer une formule de règle comme Grist le fait : `formula-parse.js`, `formula-eval.js`, les motifs qu'on reconnaît (`formula-patterns.js`), le texte des formules de colonne (`python-tokens.js`, `column-reads.js` : ce qu'elles lisent), les conditions du formulaire (`condition.js`), les références dites par leur valeur (`ref-labels.js`). |
| `js/acl/simulate/` | Ce que chaque personne voit : `ruler.js` (le simulateur), `shadow.js` (règle masquée par celle du dessus), `access-snapshot.js`, `impact.js` (avant/après, « Qui voit quoi »), `impact-lines.js` (les phrases de ce qui change pour une table), `impact-causes.js` (les règles en cause, les tables dont on ne compte pas les lignes), `rules-applied.js` (ce qui est caché ou limité, par table). |
| `js/acl/words/` | Dire les règles avec des mots : `phrase.js` (une phrase par règle, avec `phrase-who.js` et `phrase-rights.js`), `rules-view.js` et `rules-who.js` (le panneau « Règles d'accès »), `wording.js` (les petits mots communs), `details.js` (un message en deux temps : l'essentiel, puis « Détails »). |
| `js/acl/review/` | La relecture de sécurité : `lint.js` (les règles une à une), `lint-document.js` (propriétaires, personnes, sauvegardes, public), `lint-context.js` (la règle en cause, ce qu'elle cache ; la forme d'un point : titre, phrase `head`, `lead`, titre court `short`, `meta`, pour qui, pourquoi, à faire, `look` pour le voir comme la personne ; la famille d'un point), et les colonnes calculées qui montrent ce qui est fermé : `formula-sources.js` (ce que lit chaque colonne), `formula-leaks.js` (pour une personne), `lint-formulas.js` (les points), `formula-words.js` (les mots, la formule de chaque colonne rangée par source, `markFormula`). L'écran : `js/ui/review/lint-panel.js` (la liste), `lint-detail.js` (le point), `lint-flow.js` (le chemin d'une colonne calculée). |
| `js/app/pages/` | Les pages du document sans écran : celles que la personne voit, dans l'ordre et avec leur retrait (`pages-tree.js`), la disposition de leurs widgets comme Grist la range, rangées, colonnes et widgets réduits (`page-layout.js`). |
| `js/app/views/` | Ce que chaque vue qui n'est pas un tableau dessine, sans écran : les champs d'une fiche et leur disposition (`card-model.js`), les séries d'un graphique (`chart-model.js`) et leurs échelles comme Plotly les choisit (`chart-scale.js`), les événements d'un calendrier et ses jours (`calendar-model.js`). |
| `js/app/state/` | L'état du widget, sans écran : `store.js` et ses morceaux (`store-load.js`, `store-impact.js`, `store-lint.js`), le type d'utilisateur regardé (`persona.js`, `persona-chips.js`), les personnes (`people-view.js`), le rôle (`role.js`), la simulation (`simulation.js`), et ce qui se calcule une fois tant que rien ne change (`memo.js` : la simulation et la relecture ne se recalculent pas à chaque dessin). |
| `js/app/boot/` | Le démarrage et ce qui survit au rechargement : les erreurs de démarrage dites à la personne (`boot-errors.js`), ce que le widget garde dans l'onglet (`persist.js`) et la reprise du brouillon (`resume.js`). |
| `js/app/actions/` | Les gestes : `actions.js` et `ui-actions.js`, le brouillon (`draft-actions.js`), valider et sauvegarder (`apply.js`, `storage.js`, `backups.js` pour la description et les changements gardés avec une sauvegarde, `changes.js`, `effects.js`, `impact-report.js`), créer les tables de personnes (`people-setup.js`), ranger les pages (`page-tidy.js`), lire le partage public (`public-probe.js`). |
| `js/ui/nav/` | Le volet de gauche du faux Grist : l'arbre des pages (`nav.js`) et ce que Grist n'y montre pas (`nav-tables.js` : poignée des droits, tables sans page, pages et tables cachées ; `nav-zones.js` : le titre repliable de chaque zone ; `nav-reopen.js` : « Rétablir » une page cachée, avec la fenêtre qui dit les tables rouvertes). |
| `js/ui/bars/` | Les deux barres : celle du haut (`topbar.js` : outils, « Voir en tant que », menu « Plus »), celle du bas (`bottombar.js` : compte des changements, boutons des panneaux, « Valider », bulle des messages) et ce qui les garde sur une rangée (`bar-fit.js` : mesure ce qui tient, replie le reste). |
| `js/ui/stage/` | Le faux Grist : vues d'une page (`pages-view.js`), centre (`stage.js`, `grid.js`, `cell.js`), pastilles (`strip.js`), bandeaux (`banners.js`), thème de Grist (`grist-theme.js`), clavier et place (`grid-keys.js`, `screen-memory.js`). |
| `js/ui/views/` | Les vues d'une page qui ne sont pas des tableaux, dessinées comme Grist 1.7 : fiche et liste de fiches (`card-view.js`), formulaire (`form-view.js`), graphique (`chart-view.js`, `chart-xy.js` pour les barres, courbes, aires et nuages, `chart-pie.js` pour les secteurs et anneaux), calendrier (`calendar-view.js`). |
| `js/ui/float/` | La barre d'icônes qui s'ouvre au survol et le formulaire d'une condition : `float.js`, `float-content.js`, `float-place.js`, `tools.js`, `choice-form.js`, `audience.js`. |
| `js/ui/widget/` | L'exécution d'un widget personnalisé dans l'aperçu, isolée : `widget-host.js` (le cadre en bac à sable), `widget-rpc.js` (le protocole de Grist), `widget-data.js`, `widget-backend.js`, `widget-frame.js`. |
| `js/ui/panels/` | Les panneaux de droite : règles d'accès (`rules-panel.js`, `rules-blocks.js`, `rule-line.js`), structure du document (`structure-panel.js`), sauvegardes et modèles (`storage-tab.js`). |
| `js/ui/users/` | Le panneau « Types d'utilisateurs » : `users-panel.js`, `users-source.js` (où sont les personnes), `users-groups.js`, `users-types.js`. |
| `js/ui/review/` | Avant de valider : l'impact (`impact-panel.js`, `impact-entries.js`), « Qui voit quoi » (`matrix-panel.js`, `matrix-grid.js`, `matrix-columns.js` : menu « Colonnes » et glisser-déposer des en-têtes), les points à vérifier en plein écran (`lint-panel.js` : la pastille, la liste et le cadre ; `lint-detail.js` : le point choisi), le repère des colonnes calculées qui montrent ce qui est fermé (`leaks.js`). |
| `js/ui/parts/` | Les petits éléments partagés : `basics.js`, `export-menu.js`, `icons.js`, `tips.js`, `window.js`. |
| `css/app.css` | La feuille de style de la page (aucun style en ligne : la politique de sécurité les refuse). |
| `css/vues.css` | Celle des vues qui ne sont pas des tableaux (fiche, graphique, calendrier, cadre du widget personnalisé), avec la palette des graphiques de Grist. |
| `partage/` | La petite page isolée qui lit le partage public (`sonde.js`), la seule à faire une requête (voir [securite.md](securite.md)). |
| `kit/` | Le kit commun Grist Factory (les fichiers que la page charge, copiés sans changement). |
| `tuto/`, `outils/tuto/` | Les tutoriels et le script qui refait leurs captures dans un vrai Grist (voir `docs/tutoriels.md` du dépôt de développement). |
| `test/`, `outils/essais.mjs` | Les essais et leur lanceur. |

## Les essais

- `test/*.test.mjs` : essais sans Grist (le moteur, les phrases, la relecture, l'état, la sécurité de la page…), rapides.
- `test/reel/*.test.mjs` : essais dans un **vrai Grist** (voir `test/reel/LISEZ-MOI.md`) : le moteur est comparé à ce que Grist rend, pour des règles posées par le widget et pour des règles écrites à la main. Sans `GRIST_URL`, ils sont sautés et le résumé le dit.
- `test/features.json` relie chaque fonction du widget à ses fichiers et à ses essais ; `node outils/essais.mjs --orphelins` échoue si un fichier de `js/` n'y est nommé nulle part.
- `test/code.test.mjs` garde la forme du code (ci-dessus).
- `.github/workflows/essais.yml` rejoue à chaque proposition de changement, sans Grist : Prettier, ESLint (`eslint.config.mjs`), le registre des fonctions et tous les essais qui n'ont pas besoin de Grist. Les outils sont posés dans un dossier temporaire du lanceur, jamais dans le dépôt.

## Ajouter une fonction

1. Mettre la logique dans `js/acl/` si elle ne dépend ni de Grist ni de l'écran, l'état et les gestes dans `js/app/`, le dessin dans `js/ui/`.
2. Ajouter sa ligne dans `test/features.json` (fichiers et essais) dans le même commit.
3. Écrire l'essai sans Grist, puis, si la fonction dépend de ce que Grist fait vraiment, l'essai dans un vrai Grist.
4. `node outils/essais.mjs --changes` avant de pousser, puis la suite complète.

La mise en forme est celle de Prettier 3.3.3 (`.prettierrc.json` : 140 colonnes, guillemets simples ; `.editorconfig`). Prettier n'est pas une dépendance du dépôt : `npx prettier@3.3.3 --check js test outils`.
