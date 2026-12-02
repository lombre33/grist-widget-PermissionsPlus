// Le panneau « Types d'utilisateurs » : qui sont-ils dans ce document ? Trois étapes, dans l'ordre où on les fait : 1. où sont les personnes (une table du document, ou la
// créer, ou pas de groupes), 2. les groupes reconnus, avec leurs effectifs, de quoi en ajouter, et les personnes elles-mêmes, 3. les types à montrer dans la barre (les rôles
// de Grist, quelques autres, une personne précise) et, à part, le partage public du document.
import { h } from '../../kit/js/dom.js';
import { btn } from './button.js';
import { helpLink } from './help.js';
import { groupsColumn } from './users-groups.js';
import { sourceColumn } from './users-source.js';
import { publicColumn, typesColumn } from './users-types.js';

export function renderUsersPanel(store, actions) {
  return h(
    'section',
    { class: 'up', 'aria-label': "Types d'utilisateurs" },
    h(
      'div',
      { class: 'uph' },
      h('h3', {}, "Types d'utilisateurs : qui sont-ils dans ce document ?"),
      helpLink('Aide', 'widget.html#qui', { title: "Tutoriel : choisir qui regarder (s'ouvre dans un nouvel onglet)" }),
      btn('Fermer', () => store.set({ usersOpen: false }), 'lk'),
    ),
    h(
      'div',
      { class: 'ucols' },
      sourceColumn(store, actions),
      groupsColumn(store, actions),
      typesColumn(store),
      publicColumn(store, actions),
    ),
  );
}
