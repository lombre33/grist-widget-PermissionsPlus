# Sécurité : ce que le widget lit, écrit, garde et laisse sortir

## Pourquoi l'accès Complet, ce qui est lu et écrit

Le widget lit et pose les **règles d'accès**, qui sont dans des tables système de Grist (`_grist_ACLRules`, `_grist_ACLResources`) : Grist n'y donne accès qu'avec le niveau **Complet**, et qu'à un propriétaire. Il lit aussi la structure (tables, colonnes, pages), la table des personnes et les lignes des tables que vous montrez (case « Données »). Il écrit les règles, la table `PermissionsPlus` (sauvegardes et modèles, créée avec votre accord) et, si vous le demandez, les tables de personnes et de groupes. La liste détaillée est dans `GFS-ETAT.md`. **Rien ne quitte le document** : aucun appel sortant, aucun service tiers.

La table `PermissionsPlus` est réservée aux propriétaires par une règle d'accès, mais cette règle ne tient que si la **structure du document est fermée** : tant qu'un éditeur peut changer la structure, il peut supprimer cette table ou lire ses lignes par une colonne à formule. Elle contient la carte de ce qui est protégé : à garder en tête.

## Ce que le widget garde dans le navigateur (`sessionStorage`, `localStorage`)

- **`sessionStorage`** (propre à l'onglet, effacé à sa fermeture), clés `pp.<nom du document>.draft` et `pp.<nom du document>.view` : le **brouillon** (choix de règles, avec les adresses e-mail et les valeurs de cellules qu'une condition cite) et les réglages de l'aperçu (type d'utilisateur regardé, y compris une adresse saisie ; jamais la case « Données »). Il survit au rechargement que Grist impose après un changement de règles, mais pas à la fermeture de l'onglet : validez ou notez vos règles avant de fermer. Rien de personnel ne reste dans le navigateur ni n'est lisible par un autre widget du même domaine. La clé `pp.verify` (dix minutes) garde la vérification en attente après l'application.
- **`localStorage`**, par le kit commun, le thème (`pp_theme`) et la langue (`pp_lang`) seulement : des choix d'affichage.
- Chaque accès est sous `try/catch` : si le stockage est refusé, le widget marche sans (le brouillon ne survit alors pas au rechargement).

## La politique de sécurité du contenu et la page `partage/`

Politique de sécurité du contenu stricte (`index.html`) : aucun appel sortant (`connect-src 'self'`), aucun script hors du dépôt et du script d'API de Grist (adresse exacte, avec `'unsafe-eval'` que ce fichier exige), aucun style en ligne, aucun `innerHTML`, valeurs d'un document insérées comme texte seulement, formules fabriquées avec des constantes échappées. Rien ne quitte le document.

Une seule page fait une requête : `partage/` (cadre en bac à sable, **sans cookie ni jeton**, seulement après la lecture du partage demandée par la page du widget). Elle fait un `GET` sur `<serveur Grist du document>/api/docs/<identifiant>` (https, ou http sur la machine même), l'adresse venant du jeton d'accès de Grist (sans le jeton). La page du widget lui donne cette adresse, un identifiant et sa propre origine dans l'**ancre** de l'adresse du cadre (jamais envoyée à un serveur) ; le cadre répond l'état HTTP et le niveau (« viewers » ou « editors ») **à cette origine seulement** : aucun `postMessage` vers `'*'`, et la page du widget n'accepte que la réponse de ce cadre (`event.source`, origine « null »). Sa politique (`connect-src https:`) doit rester ouverte à tout serveur https, puisque le serveur Grist n'est connu qu'à l'exécution : c'est la limite que `gwaudit` relève (C-CSP-03, C-EXFIL-02).

Ce qui est contrôlé : `test/securite.test.mjs` garde la forme de la politique, l'absence de HTML inséré, d'appel sortant, d'évaluation, de `console.log`, le stockage refusé et les adresses dites dans `GFS-ETAT.md`. Ce qui ne l'est pas : la politique est **appliquée par le navigateur** (une alerte informe, elle ne protège pas) ; la page n'a pas été essayée sur l'instance de la DINUM ; ce n'est ni un audit externe ni une homologation. Le relais des appels bloqués vers GFS (S8) viendra avec l'intégration à GFS. Voir `GFS-ETAT.md` et `SECURITY.md`.
