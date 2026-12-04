<p align="center">
  <img src="tuto/img/w-cacher-colonne.gif" width="880" alt="Animation : on survole la colonne Budget, on clique sur l'œil, la colonne disparaît pour le groupe Stagiaires, puis on la rétablit.">
</p>

# Permissions+

**Décidez qui voit quoi dans un document Grist, sans écrire une formule, et voyez le résultat avant d'appliquer.**

Permissions+ est un widget [Grist](https://www.getgrist.com/) (Grist Factory) qui rend les **permissions avancées** (les règles d'accès) accessibles à celles et ceux qui ne sont pas expertes : on choisit qui regarder, on survole une table, une colonne ou une ligne, on clique une icône, et le document se redessine tel que cette personne le voit.

[English](README.en.md) · [Tutoriels](https://lombre33.github.io/grist-widget-PermissionsPlus/tuto/) · [Toutes les fonctions](docs/fonctionnalites.md) · [Sécurité](docs/securite.md) · [Journal des versions](CHANGELOG.md)

> **Version Alpha.** Essayez-le d'abord sur une copie de votre document : une sauvegarde est faite avant chaque application et se rétablit en un clic, mais un outil qui pose des règles d'accès mérite cette prudence. Vos retours sont bienvenus dans les « Issues » du dépôt.

## Description

Trois gestes :

| 1. Choisir qui regarder | 2. Survoler et cliquer | 3. Relire, puis valider |
|---|---|---|
| Un rôle de Grist (propriétaire, éditeur, lecteur), les visiteurs sans compte, un groupe de votre table de personnes ou une personne précise. | Un faux Grist montre le document comme cette personne le voit. Une icône sur une table, une colonne, une ligne ou une cellule cache ou verrouille : la vue change aussitôt, un deuxième clic annule. | Les règles sont dites avec des mots, une relecture de sécurité signale les pièges, et « ce qui change pour qui » s'affiche avant d'appliquer. |

<p align="center">
  <img src="docs/img/r-stagiaires.webp" width="880" alt="Le widget regarde le groupe Stagiaires : la colonne Budget et les deux projets confidentiels ont disparu, une barre « Limité » le dit sous le tableau.">
  <br><sub>Le groupe Stagiaires ne voit ni la colonne Budget ni les deux projets confidentiels. Rien n'est écrit dans Grist avant « Valider ».</sub>
</p>

### Des règles dites avec des mots

Le panneau « Règles d'accès » reprend le tableau de Grist (R lire, U modifier, C créer, D supprimer) et ajoute, sous chaque condition, une phrase : « Les personnes du groupe « Stagiaires » ne voient pas la colonne « Budget » de « Projets ». »

<p align="center">
  <img src="docs/img/r-regles.webp" width="880" alt="Le panneau « Règles d'accès » : la propriété d'utilisateur, deux règles nouvelles avec leur phrase, les règles par défaut de Grist.">
</p>

### Qui voit quoi, d'un coup d'œil

Tous les types d'utilisateurs, toutes les tables et les pages dans une seule grille ; une case touchée dit ce que la personne obtient.

<p align="center">
  <img src="docs/img/r-qui-voit-quoi.webp" width="880" alt="La grille « Qui voit quoi » : une colonne par type d'utilisateur, une ligne par table et par page.">
</p>

### Une relecture qui signale les pièges

Un éditeur qui peut modifier la table des personnes choisit ses propres droits ; une colonne calculée peut montrer ce qu'une règle ferme ; une règle peut en masquer une autre. La relecture le dit avant que ce soit un problème, et propose un correctif au brouillon.

<p align="center">
  <img src="docs/img/r-relecture.webp" width="880" alt="La relecture de sécurité : la liste des points à gauche, le point choisi à droite avec son explication et son correctif.">
</p>

### Valider sans risque

Avant d'appliquer, « ce qui change pour qui » : l'accès qui se ferme, celui qui s'élargit (à relire), les personnes touchées. Une sauvegarde est faite avant ; on revient en arrière en un clic, et des modèles de règles se réutilisent.

<p align="center">
  <img src="docs/img/r-impact.webp" width="880" alt="Le volet « Avant de valider : ce qui change pour qui » : 3 changements, 1 type d'utilisateurs sur 7 et 1 personne sur 4 touchés, aucun accès élargi, et sous chaque ligne la règle en cause.">
</p>

Le détail, fonction par fonction, avec ce qui a été mesuré dans un vrai Grist : [docs/fonctionnalites.md](docs/fonctionnalites.md).

## Installation

1. Dans votre document Grist, **ajoutez une page** avec un widget **Personnalisé** (Ajouter, puis Ajouter une page, puis Personnalisée ; données source : une table du document).
2. Dans le panneau de droite, ligne « Widget » : choisissez **URL personnalisée** et collez l'adresse ci-dessous. Puis, « Niveau d'accès » : **Accès complet au document** (le widget lit et pose les règles d'accès).

   ```
   https://lombre33.github.io/grist-widget-PermissionsPlus/
   ```

   <p>
     <img src="tuto/img/w-ajouter-page.webp" width="480" alt="La fenêtre « Ajouter une page » de Grist, vue Personnalisée.">
     <img src="tuto/img/w-ajouter.webp" width="300" alt="Le panneau de droite de Grist : URL personnalisée et accès complet au document.">
   </p>

3. Il faut être **propriétaire** du document pour appliquer des règles : Grist ne laisse lire et changer les règles qu'aux propriétaires. Un éditeur ou un lecteur peut ouvrir le widget et essayer l'aperçu : un bandeau le dit tout de suite et « Valider » reste éteint.
4. À la première ouverture, une bande « Premiers pas » rappelle les trois gestes. Pour donner des droits **par groupe**, reliez votre table de personnes (bouton « Types d'utilisateurs ») : les groupes apparaissent.

   <p>
     <img src="docs/img/r-arrivee.webp" width="760" alt="Le widget à la première ouverture : types d'utilisateurs en haut, faux Grist au centre, bande « Premiers pas » avec les trois gestes.">
   </p>

Pas à pas, avec le document d'exemple « Suivi des projets » : [tutoriel du widget](https://lombre33.github.io/grist-widget-PermissionsPlus/tuto/widget.html).

## Sécurité et confidentialité

- **Pourquoi l'accès Complet.** Les règles d'accès sont dans des tables système de Grist : il les rend lisibles avec ce niveau d'accès seulement, et à un propriétaire seulement. Le widget lit ces règles, la structure du document, la table des personnes et, si vous le demandez (case « Données »), les lignes des tables que vous montrez.
- **Rien ne quitte le document.** Aucun service tiers, aucune bibliothèque externe, aucun appel sortant de la page. Un seul appel, pour savoir si le document est public : une lecture sans cookie ni clé de l'état du partage, vers l'instance du document si elle est dans une liste fermée (`grist.numerique.gouv.fr`, `grist.incubateur.anct.gouv.fr`, `*.getgrist.com`, `*.lasuite.coop`). Ailleurs, on l'indique à la main : le widget marche pareil.
- **Dans le navigateur.** Le brouillon reste dans `sessionStorage` (propre à l'onglet, effacé à sa fermeture) ; `localStorage` ne garde que le thème et la langue.
- **Politique de sécurité du contenu stricte** : ni script ni style en ligne, aucune insertion de HTML, valeurs du document insérées comme du texte. Elle est appliquée par le navigateur ; ce n'est ni un audit externe ni une homologation, et la page n'a pas été essayée sur l'instance de la DINUM.

Le détail : [docs/securite.md](docs/securite.md) et [GFS-ETAT.md](GFS-ETAT.md). Pour signaler une faille : [SECURITY.md](SECURITY.md).

## Tutoriels

Deux parcours pour celles et ceux qui n'ont jamais écrit une règle d'accès, en français et en anglais, avec captures et animations :

- [Utiliser le widget Permissions+](https://lombre33.github.io/grist-widget-PermissionsPlus/tuto/widget.html) : choisir qui regarder, cacher une colonne ou des lignes, relire, valider, revenir en arrière ;
- [Comprendre les permissions avancées de Grist](https://lombre33.github.io/grist-widget-PermissionsPlus/tuto/permissions.html) : les rôles, lire et écrire une règle, « Voir en tant que », les pièges, et un lien vers le webinaire de la DINUM ;
- [The same tutorials in English](https://lombre33.github.io/grist-widget-PermissionsPlus/tuto/en/).

## Limites connues

- Le widget ne peut pas lister les membres du document ni leur rôle : on regarde les personnes de la table des personnes, avec le rôle indiqué.
- Les règles qui suivent des liens de partage (`user.LinkKey`) ne sont pas simulées ; un formulaire est dessiné d'après le document, pas exécuté.
- L'interface est en français ; l'anglais vient ensuite.

La liste complète : [docs/limites.md](docs/limites.md).

## Licence

GPL 3.0 : voir [LICENSE](LICENSE).

<!-- dev:debut -->
## Développer

```sh
git clone --recurse-submodules <adresse du dépôt>   # le kit Grist Factory (kit/) est indispensable
node outils/essais.mjs                               # tous les essais (ceux d'un vrai Grist sont sautés sans GRIST_URL)
node outils/essais.mjs --changes                     # seulement les essais des fonctions touchées par vos fichiers
```

Sans framework, sans dépendance, sans étape de construction : HTML, CSS et modules ES. Le plan du code, les essais, la forme du code tenue par un essai et la façon de refaire les captures : [docs/developpement.md](docs/developpement.md) et [docs/architecture.md](docs/architecture.md).
<!-- dev:fin -->
