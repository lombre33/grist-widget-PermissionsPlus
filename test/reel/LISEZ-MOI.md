# Essais dans un vrai Grist

```sh
docker run -d --name grist -p 8484:8484 -e GRIST_IN_SERVICE=true -e GRIST_TEST_LOGIN=1 -e GRIST_SINGLE_ORG=docs \
  -e GRIST_FORCE_LOGIN=true -e APP_HOME_URL=http://localhost:8484 -e GRIST_SANDBOX_FLAVOR=unsandboxed \
  -e GRIST_SESSION_SECRET=x gristlabs/grist:latest
GRIST_URL=http://localhost:8484 node outils/essais.mjs
```

`lab.mjs` crée des personnes de test (connexion de test de Grist), un document, ses tables, et lit le document comme chaque personne, y compris sans connexion. Les essais posent des règles avec les actions du widget, puis comparent ce que Grist rend vraiment à la simulation du widget.

Ce que ces essais ont déjà montré : `username` de `/test/login` est l'adresse complète ; une personne absente de la table des personnes reçoit une fiche vide dont toute colonne vaut `None` (`js/acl/people.js`).

## Formulaires et widgets personnalisés

- `formulaires.test.mjs` : un formulaire publié reçoit une ligne par son lien public malgré une règle `-C` du document, un éditeur qui l'envoie depuis le document est refusé (403), le lien ne lit ni les autres tables ni les lignes de la table du formulaire, et dépublié il ne reçoit plus rien. La **clé du lien public** est tirée au hasard par Grist : elle est lue dans la base du serveur de test par `docker exec grist python3 …` (le conteneur doit s'appeler `grist`). Sans Docker, la partie « lien public » est sautée et le dit en message de l'essai ; le reste tourne.
- `widgets.test.mjs` : une **sonde** (`sonde/index.html`) est placée dans une page, ouverte par un propriétaire et par un éditeur dans un vrai navigateur (Playwright, comme `test/navigateur.test.mjs`), aux accès « lit cette table » et « accès complet ». Elle note les lignes et colonnes reçues et si elle lit une autre table ; l'essai les compare à la simulation (colonne cachée, ligne cachée, table cachée). La sonde n'est pas le widget : elle ne sert qu'aux essais.
- `widgets-faux.test.mjs` : la même sonde, **exécutée dans le faux Grist** (Permissions+ ouvert par le propriétaire, qui regarde comme chaque type d'utilisateur) puis ouverte **par les vraies personnes dans le vrai Grist** : propriétaire, éditeur du groupe Stagiaires, éditeur du groupe RH, lecteur, éditeur connecté absent de la table des personnes, et visiteur sans compte. Lignes, colonnes, lecture d'une autre table (« lit cette table » / accès complet) et réponse à une écriture doivent être pareilles. Il vérifie aussi : accès refusé (la page ne donne pas ce que le widget demande), rien d'écrit dans le document, le cadre ne se recharge pas quand la page se redessine, le widget relit quand on change de type d'utilisateur, il disparaît quand on quitte la page. Le widget est servi en https par un faux hôte (`sonde.test`, Playwright), le seul code exécuté est la sonde du dépôt.
  - **Visiteur sans compte** : le Grist de test ci-dessus force la connexion (`GRIST_FORCE_LOGIN`), un navigateur sans compte est alors renvoyé vers la connexion ; l'essai compare le visiteur à ce que l'API lui rend. Pour l'ouvrir vraiment dans un navigateur, lancez un second Grist **sans** `GRIST_FORCE_LOGIN` (`docker run -d --name grist-anon -p 8485:8484 -e GRIST_IN_SERVICE=true -e GRIST_TEST_LOGIN=1 -e GRIST_SINGLE_ORG=docs -e APP_HOME_URL=http://localhost:8485 -e GRIST_SANDBOX_FLAVOR=unsandboxed -e GRIST_SESSION_SECRET=x gristlabs/grist:latest`) et lancez l'essai avec `GRIST_URL=http://localhost:8485` : l'essai le détecte tout seul.
- `partage-public.test.mjs` : privé, public en lecture, public en modification, dans un vrai Grist. Un visiteur sans compte est refusé sur un document privé, lit selon les règles sur un document public, écrit seulement si le public est éditeur (et une règle « pas d'ajout » pour les visiteurs tient). La page `partage/` (cadre en bac à sable, dans un vrai navigateur) rend 403, puis « viewers », puis « editors », comme Grist ; le serveur d'essai (`serveur.mjs`) ajoute l'origine du Grist d'essai (en http) à la politique de cette page.
- Mesures dites par ces essais : une colonne en lecture seule ou cachée **ne bloque pas** l'ajout d'une ligne (l'ajout se joue sur la table) ; le lien public d'un formulaire lit `[]` sur la table du formulaire et reçoit un refus (403) sur les autres.

## Structure

- `structure.test.mjs` : le widget lit « ouverte aux éditeurs » dans un document sans règle, pose la règle `user.Access != OWNER` → `-S` (brouillon, validation), la relit et la retire. Entre-temps, un éditeur est mis à l'épreuve par l'API : colonne de formule (qui lit une colonne cachée), colonne, type, renommage, table, page. Mesure dite : une colonne de formule posée avant le verrou reste lisible.

