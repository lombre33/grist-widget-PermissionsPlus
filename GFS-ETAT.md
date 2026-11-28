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
- S6 · tenue · rien ne quitte le document ; les sauvegardes restent dans une table réservée aux propriétaires
- S7 · tenue · Dependabot (sous-module du kit, actions)
- S8 · en cours · relais des appels bloqués vers GFS pas encore branché
- S9 · tenue · `SECURITY.md`

## Données du document
- Lit : `_grist_Tables`, `_grist_Tables_column`, `_grist_Views`, `_grist_Views_section`, `_grist_Views_section_field`, `_grist_Pages`, `_grist_ACLResources`, `_grist_ACLRules`, la table des personnes, les tables de groupes, et les tables du document (lignes, pour la simulation).
- Écrit : `_grist_ACLResources` et `_grist_ACLRules` (déclaré : c'est l'objet du widget, propriétaires seulement), la table `PermissionsPlus` (créée avec l'accord de la personne), et, à la demande de la personne, les tables de personnes et de groupes.
