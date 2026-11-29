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
- Mesures dites par ces essais : une colonne en lecture seule ou cachée **ne bloque pas** l'ajout d'une ligne (l'ajout se joue sur la table) ; le lien public d'un formulaire lit `[]` sur la table du formulaire et reçoit un refus (403) sur les autres.

## Structure

- `structure.test.mjs` : le widget lit « ouverte aux éditeurs » dans un document sans règle, pose la règle `user.Access != OWNER` → `-S` (brouillon, validation), la relit et la retire. Entre-temps, un éditeur est mis à l'épreuve par l'API : colonne de formule (qui lit une colonne cachée), colonne, type, renommage, table, page. Mesure dite : une colonne de formule posée avant le verrou reste lisible.

