// Le panneau « Types d'utilisateurs » : qui sont-ils dans ce document ? Quatre étapes, dans l'ordre où on les fait : 1. où sont les personnes (une table du document, ou la
// créer, ou pas de groupes), 2. les groupes reconnus, avec leurs effectifs, de quoi en ajouter, et les personnes elles-mêmes, 3. les types à montrer dans la barre (les rôles
// de Grist, quelques autres) avec le rôle des groupes et des personnes, 4. une personne précise à regarder ; et, à part, le partage public du document.
import { h } from '../../../kit/js/dom.js';
import { closeButton, helpLink } from '../parts/basics.js';
import { groupsColumn } from './users-groups.js';
import { sourceColumn } from './users-source.js';
import { personColumn, publicColumn, typesColumn } from './users-types.js';

export function renderUsersPanel(store, actions) {
  return h(
    'section',
    { class: 'up', 'aria-label': "Types d'utilisateurs" },
    h(
      'div',
      { class: 'uph' },
      h('h3', { title: 'Qui sont-ils dans ce document ?' }, "Types d'utilisateurs"),
      helpLink('Aide', 'widget.html#qui', { title: "Tutoriel : choisir qui regarder (s'ouvre dans un nouvel onglet)" }),
      closeButton(() => store.set({ usersOpen: false }), { what: "les types d'utilisateurs" }),
    ),
    h(
      'div',
      { class: 'ucols' },
      sourceColumn(store, actions),
      groupsColumn(store, actions),
      typesColumn(store),
      personColumn(store),
      publicColumn(store, actions),
    ),
  );
}
