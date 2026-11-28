# Essais dans un vrai Grist

```sh
docker run -d --name grist -p 8484:8484 -e GRIST_IN_SERVICE=true -e GRIST_TEST_LOGIN=1 -e GRIST_SINGLE_ORG=docs \
  -e GRIST_FORCE_LOGIN=true -e APP_HOME_URL=http://localhost:8484 -e GRIST_SANDBOX_FLAVOR=unsandboxed \
  -e GRIST_SESSION_SECRET=x gristlabs/grist:latest
GRIST_URL=http://localhost:8484 node outils/essais.mjs
```

`lab.mjs` crée des personnes de test (connexion de test de Grist), un document, ses tables, et lit le document comme chaque personne, y compris sans connexion. Les essais posent des règles avec les actions du widget, puis comparent ce que Grist rend vraiment à la simulation du widget.

Ce que ces essais ont déjà montré : `username` de `/test/login` est l'adresse complète ; une personne absente de la table des personnes reçoit une fiche vide dont toute colonne vaut `None` (`js/acl/people.js`).
