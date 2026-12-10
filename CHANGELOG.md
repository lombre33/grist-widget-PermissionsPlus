# Journal des versions

Ce que chaque version apporte, en clair. Le détail de chaque fonction est dans [docs/fonctionnalites.md](docs/fonctionnalites.md), ce qui reste à faire dans [docs/limites.md](docs/limites.md).

## À venir

- **Rattacher des personnes à un groupe depuis le groupe** : dans « Types d'utilisateurs » (étape 2), chaque groupe a son bouton « Personnes… » (« Ajouter des personnes » tant qu'il est vide), et le message qui suit la création d'un groupe le propose aussi. La fenêtre liste les personnes de la table, cochées quand elles sont déjà dans le groupe (avec une recherche dès huit personnes) ; « Enregistrer » ajoute ou retire le groupe sur les lignes touchées et dit combien. Elle suit la façon dont la colonne des groupes est rangée : avec un choix multiple ou des références multiples, les autres groupes de la personne sont gardés ; avec un choix simple ou une référence simple, la personne change de groupe, et la fenêtre le dit avant d'enregistrer (« Quitte « Stagiaires » »). Une adresse en double ne peut pas recevoir le groupe (Grist ne lit que la première ligne) et la fenêtre dit pourquoi ; une table sans personne propose d'en ajouter une, déjà dans le groupe ; un refus de Grist reste à l'écran.
- **Zones du volet de gauche repliables** : « Tables sans page », « Pages cachées » et « Tables cachées » se replient d'un clic sur leur titre (flèche comme celle des pages de Grist, au clavier aussi). Le compte reste visible zone repliée, le pli est gardé dans l'onglet (il survit au rechargement que Grist fait après « Valider »), et pendant une recherche toutes les zones restent ouvertes (la flèche est éteinte et le dit).
- **« Rétablir » une page cachée** : chaque page de « Pages cachées » a son bouton. Une fenêtre dit d'abord quelles tables seront rouvertes (la règle du document qui les ferme, retirée à « Valider », ou le choix du brouillon, avec pour qui elle valait) et quelles autres pages reparaissent avec (la branche, les pages qui montrent la même table) ; « Annuler » ne change rien, « Rétablir la page » ouvre la page au centre en un seul geste, qu'un seul « Annuler le dernier » défait. Quand une règle de toutes les tables, une règle à condition ou le rôle ferme encore la table, la fenêtre le dit et mène à la règle (« Voir les règles de « … » »). Dans un vrai Grist, après « Valider », l'éditeur lit la table et retrouve les pages dans son volet.
- **Sauvegardes décrites** : « Décrire ce changement » dans le volet « ce qui change pour qui » (comme le message d'un commit) titre la sauvegarde ; chaque sauvegarde se déplie sur ce qui a changé.
- **Simuler une sauvegarde** sans rien appliquer (« Simuler », puis « Revenir à ces règles » ou « Abandonner la simulation »), à la place de « Revenir à celle-ci ».
- **Correctif** : revenir à la toute première sauvegarde rouvrait la table des sauvegardes aux éditeurs et aux lecteurs ; elle reste réservée aux propriétaires.
- **Correctif** : « Valider » ne reste plus éteint sans rien dire. Quand un obstacle l'empêche (une règle du document vise une table ou une colonne qui n'existe plus, des règles fermeraient une table aux propriétaires, une formule invalide, un rôle sans droit d'appliquer), la barre du bas dit la raison et propose le geste (« Réparer », « Annuler le dernier »), et un clic sur le bouton la redit. Si la table des sauvegardes (« PermissionsPlus ») a été supprimée à la main, la règle qui la protégeait, restée dans le document, est retirée avec le premier changement et dite avant d'appliquer ; Grist refusait auparavant tout changement de règles.
- **Correctif** : le lien vers la table des personnes dont la table ou la colonne des e-mails a été supprimée faisait aussi refuser à Grist tout changement de règles, sans un mot à l'écran. « Valider » dit maintenant lequel des deux manque, et « Réparer » retire ce lien avec vos changements (il suffit ensuite de relier la bonne table dans « Types d'utilisateurs »).
- **Correctif** : plus aucun blocage silencieux. Un refus de Grist (création des tables des personnes, ajout d'une personne ou d'un groupe, enregistrement d'un modèle) reste à l'écran avec ce qui n'a pas été fait, sans message de réussite par-dessus. Si « Personnes » existe déjà, la table créée porte un autre nom (« Personnes2 »), dit avant de créer, et c'est elle qui est reliée. Une adresse déjà présente dans la table des personnes est refusée en le disant. Les boutons éteints disent pourquoi (barre flottante, « Seulement », modèle, annuler/rétablir, colonnes de la grille) ; un éditeur lit pourquoi il ne voit pas les sauvegardes, et les lignes de sauvegarde abîmées sont comptées. Le message en cours se lit aussi dans la relecture plein écran ; une page ouverte hors de Grist, un document long à charger et un widget qui ne répond pas le disent, avec « Recharger ».

## 0.1.0 — Alpha (décembre 2026)

Première version publiée. **Essayez-la d'abord sur une copie de votre document** : une sauvegarde est faite avant chaque application et se rétablit en un clic, mais un outil qui pose des règles d'accès mérite cette prudence.

### Ce qu'on peut faire

- **Regarder le document comme une autre personne** : un rôle de Grist (propriétaire, éditeur, lecture seule), les visiteurs sans compte, un groupe ou une personne de la table des personnes, une adresse e-mail quelconque. Un faux Grist redessine le document tel qu'elle le voit : pages, tables, colonnes, lignes, fiches, formulaires, graphiques, calendriers et widgets personnalisés.
- **Poser des règles par des clics** : survoler une table, une colonne, une ligne ou une cellule, puis cliquer une icône (cacher, interdire de modifier, interdire de supprimer) ; un deuxième clic annule. « Rien sauf ça » garde un seul droit.
- **Des conditions de lignes sans écrire de formule** : « Statut est égal à Secret », « Responsable est l'adresse de la personne connectée » et son contraire (« chacun ne voit que ses lignes »), avec « Et » / « Ou », des groupes, et le nombre de lignes concernées.
- **Des règles dites avec des mots** : le panneau « Règles d'accès » reprend le tableau de Grist et dit chaque règle en une phrase ; les règles déjà dans le document se lisent et se modifient.
- **Une relecture de sécurité** qui signale les pièges (un éditeur qui peut modifier la table des personnes, une colonne calculée qui montre ce qu'une règle ferme, une règle qui en masque une autre) et propose un correctif.
- **« Qui voit quoi »** : tous les types d'utilisateurs, toutes les tables et les pages dans une seule grille ; on coche les colonnes à comparer (menu « Colonnes ») et on les range côte à côte (glisser un en-tête, ou les flèches du menu).
- **Valider sans risque** : « ce qui change pour qui » avant d'appliquer (accès élargis à relire, accès réduits, la règle en cause sous chaque ligne, types d'utilisateurs et personnes touchés), un rapport à copier, une sauvegarde avant chaque application et des modèles de règles réutilisables.
- **Des tutoriels** en français et en anglais, avec captures et animations, ouverts depuis le widget.

### Ce qu'il faut savoir

- L'interface est en français ; l'anglais vient ensuite.
- Le widget lit au plus les 2000 premières lignes de chaque table ; une table plus longue le dit là où elle donne un nombre de lignes.
- Il ne peut pas lister les membres du document : on regarde les personnes de la table des personnes, avec le rôle qu'on indique.
- Les règles qui suivent des liens de partage ne sont pas simulées.

Le widget est un fichier statique sans dépendance, publié sur GitHub Pages, sous licence GPL-3.0.
