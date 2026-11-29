# État pour GFS (Grist Factory Suite)

Widget autonome pour l'instant ; son intégration à GFS viendra plus tard.

## Adresses que l'app appelle
- https://docs.getgrist.com/grist-plugin-api.js · script · le script d'API des widgets de Grist (aucune donnée n'est envoyée à cette adresse) · envoie des données de la personne : non
- aucune autre : `connect-src 'self'`, `frame-src 'none'`, `img-src 'self' data:`

## Sécurité
- S1 · tenue · politique dans une balise `<meta>` de `index.html`
- S2 · tenue · `default-src 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`
- S3 · tenue · `connect-src 'self'`, `frame-src 'none'`, `worker-src 'none'`
- S4 · tenue · `script-src 'self' 'unsafe-eval' https://docs.getgrist.com/grist-plugin-api.js` (le `'unsafe-eval'` est celui que le script d'API exige)
- S5 · tenue · aucune bibliothèque externe
- S6 · tenue (gardes dans `test/securite.test.mjs`) · rien ne quitte le document ; les sauvegardes restent dans une table réservée aux propriétaires, mais cette réserve ne tient que structure fermée (voir le README)
- S7 · tenue · Dependabot (sous-module du kit, actions)
- S8 · en cours · relais des appels bloqués vers GFS pas encore branché
- S9 · tenue · `SECURITY.md`

## Données du document
- Lit : `_grist_Tables`, `_grist_Tables_column`, `_grist_Views`, `_grist_Views_section`, `_grist_Views_section_field`, `_grist_Pages`, `_grist_ACLResources`, `_grist_ACLRules`, la table des personnes, les tables de groupes, et les tables du document (lignes, pour la simulation).
- Écrit : `_grist_ACLResources` et `_grist_ACLRules` (déclaré : c'est l'objet du widget, propriétaires seulement), la table `PermissionsPlus` (créée avec l'accord de la personne), et, à la demande de la personne, les tables de personnes et de groupes.

## Stockage du navigateur
- `localStorage` : le brouillon et les réglages de l'aperçu, par document (`pp.<document>.draft`, `pp.<document>.view`), avec des adresses e-mail et des valeurs de cellules citées par des conditions ; le thème et la langue (kit). `sessionStorage` : la vérification en attente (`pp.verify`).
- **À décider (Antoine)** : le `localStorage` d'une page GitHub Pages est celui de tout le domaine, et le guide Grist.Gouv demande « aucun stockage de données de la personne hors de Grist ». Pistes : `sessionStorage` seul (le brouillon survit au rechargement imposé par Grist mais pas à la fermeture de l'onglet), ou un brouillon rangé dans la table `PermissionsPlus` sur un geste « Garder mon brouillon ». Tant que ce n'est pas tranché, le README le dit.
- **À décider (Antoine)** : une option « Empêcher les éditeurs de changer la structure » (règle `user.Access != OWNER` sur la ressource `*` / `*`, droit `-S`), qui rendrait vraie la réserve de la table `PermissionsPlus`.
