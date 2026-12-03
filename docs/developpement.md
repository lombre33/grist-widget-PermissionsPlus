# Développer et auditer

Ce que le [README](../README.md) laisse de côté : cloner, lancer les essais, retrouver un fichier. Le plan commenté du code est dans [architecture.md](architecture.md).

## Cloner et lancer les essais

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
docs/                   fonctionnalités, architecture, sécurité, limites, tutoriels, images du README (docs/img/), ce fichier
```

La forme du code est **tenue par un essai** (`test/code.test.mjs`) : fichiers de 20 à 300 lignes dont la première ligne dit ce qu'ils font, fonctions de 80 lignes au plus, 12 fichiers au plus par dossier, dépendances à sens unique (la logique des règles ne connaît ni Grist ni l'écran), aucun cycle. La mise en forme est celle de Prettier 3.3.3 (`.prettierrc.json`, `.editorconfig`).

## Le README et ses captures

`README.md` (français) et `README.en.md` (anglais) montrent des images des tutoriels (`tuto/img/`, `tuto/en/img/`) et cinq images propres au README, rangées dans `docs/img/` (prises `r-…` du même script, refaites avec la version française seulement : le widget n'a qu'une langue). Quand l'interface change, `GRIST_URL=http://localhost:8484 node outils/tuto/captures.mjs` (et `--lang en`) refait les images, puis `node outils/tuto/tailles.mjs` remet à jour les tailles dites. `test/readme.test.mjs` vérifie que chaque image et chaque lien du README existent et que les deux langues disent la même chose.

Pour ajouter une instance Grist à celles dont le partage public se lit, écrire son hôte aux trois endroits dits dans [securite.md](securite.md) (`test/partage.test.mjs` échoue s'ils ne sont pas identiques) et dans la liste du README.
