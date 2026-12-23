// L'étape 1 du panneau « Types d'utilisateurs » : où sont les personnes. Une table du document déjà reliée (laquelle, où en est le lien, la colonne des groupes), une autre
// qu'on peut choisir, ou aucune : en relier une, la créer, ou renoncer aux groupes.
import { h } from '../../../kit/js/dom.js';
import { GROUPS_TABLE, PEOPLE_TABLE, createPeopleActions, freeTableId, linkFor } from '../../app/actions/people-setup.js';
import { btn } from '../parts/basics.js';
import { confirmWindow } from '../parts/window.js';
import { LINK_STEP } from './link-people.js';

const EMAIL_COLUMN = /mail|courriel/i;
const realTables = state => [...state.schema.tables.values()].filter(t => !t.summary && !t.tableId.startsWith('PermissionsPlus'));

const sourceHead = () => h('h4', {}, '1. Où sont vos personnes ?');

// Les deux listes (table, colonne e-mail). `current` : la table déjà reliée, présélectionnée quand on veut en changer.
function tablePicker(state, tables, current) {
  // Quand rien n'est relié, on propose d'abord la table qui a une colonne d'adresses e-mail (« Personnes » plutôt que la première de la liste).
  const withEmail = t => t.columns.some(c => EMAIL_COLUMN.test(c.colId));
  const wanted = current ? tables.find(t => t.tableId === current.tableId) : tables.find(withEmail);
  const table = h(
    'select',
    { id: 'pp-existing-table', 'aria-label': 'Table des personnes' },
    ...tables.map(t => h('option', { value: t.tableId, selected: Boolean(wanted) && t.tableId === wanted.tableId }, t.tableId)),
  );
  const column = h('select', { id: 'pp-existing-col', 'aria-label': 'Colonne des adresses e-mail' });
  const fill = () => {
    const t = state.schema.tables.get(table.value);
    column.replaceChildren(...(t ? t.columns : []).map(c => h('option', { value: c.colId }, c.label)));
    const email =
      current && table.value === current.tableId
        ? t.columns.find(c => c.colId === current.lookupColId)
        : t && t.columns.find(c => EMAIL_COLUMN.test(c.colId));
    if (email) column.value = email.colId;
  };
  table.addEventListener('change', fill);
  fill();
  return { table, column };
}

export function sourceColumn(store, actions) {
  const people = store.people();
  if (!people) return newLinkView(store, actions);
  return store.state.usersChange ? changeLinkView(store, people) : linkedView(store, actions, people);
}

// Se tromper de table : on peut en changer. Pour un lien déjà dans les règles du document, c'est cette ligne des règles qui change, à la validation du brouillon seulement.
function changeLinkView(store, people) {
  const { state } = store;
  const doc = state.link; // le lien écrit dans les règles du document (rien à voir avec le brouillon)
  const pending = state.draft.link;
  const attrName = pending ? pending.attrName : doc ? doc.attrName : 'Personne';
  const { table, column } = tablePicker(state, realTables(state), people);
  const used = state.model.resources.flatMap(r => r.rules).filter(r => String(r.aclFormula || '').includes(`user.${attrName}.`)).length;
  const apply = async () => {
    const wanted = linkFor(table.value, column.value, attrName);
    const same = o => Boolean(o) && o.tableId === wanted.tableId && o.lookupColId === wanted.lookupColId;
    if (same(doc))
      await store.setLink(null); // la table du document : on revient simplement à elle
    else if (!same(people)) await store.setLink(wanted);
    store.set({ usersChange: false });
  };
  return h(
    'div',
    {},
    sourceHead(),
    h('p', {}, 'Table des personnes (une ligne par personne, avec son e-mail) :'),
    doc
      ? h(
          'p',
          { class: 'banner warn' },
          `Ce lien est dans les règles du document : le changer ne le modifie qu'à « Valider ».${used ? ` ${used} règle${used > 1 ? 's' : ''} l'utilise${used > 1 ? 'nt' : ''}.` : ''}`,
        )
      : null,
    h(
      'div',
      { class: 'sel3' },
      h('label', {}, 'Table', table),
      h('label', {}, 'Colonne e-mail', column),
      btn('Utiliser cette table', apply, 'btn primary', { id: 'pp-change-apply' }),
      btn('Annuler', () => store.set({ usersChange: false }), 'btn link', { id: 'pp-change-cancel' }),
    ),
  );
}

// Une table des personnes est déjà reliée : laquelle, où en est le lien, et la colonne qui porte les groupes.
function linkedView(store, actions, people) {
  const { state } = store;
  const doc = state.link;
  const pending = state.draft.link;
  const select = h(
    'select',
    { id: 'pp-groups-col', 'aria-label': 'Colonne des groupes', on: { change: e => actions.setGroupsColumn(e.target.value) } },
    ...people.candidates.map(c => h('option', { value: c.colId, selected: c.colId === people.groupsColId }, c.label)),
  );
  return h(
    'div',
    {},
    sourceHead(),
    h('p', {}, 'Avec la table « ', h('b', {}, people.tableId), ' » (adresse e-mail : ', h('b', {}, people.lookupColId), ').'),
    pending
      ? h(
          'p',
          { class: 'ok', id: 'pp-link-note' },
          doc ? `Pas encore appliqué : le document garde « ${doc.tableId} ».` : 'Lien posé à « Valider ».',
        )
      : doc
        ? h(
            'p',
            { class: 'muted', id: 'pp-link-note', title: "Écrit dans les règles du document (« Propriétés de l'utilisateur »)" },
            'Lien déjà dans le document.',
          )
        : null,
    h(
      'p',
      {},
      btn('Changer de table', () => store.set({ usersChange: true }), 'btn', { id: 'pp-change-table' }),
      pending
        ? btn(doc ? `Revenir à « ${doc.tableId} »` : 'Ne pas relier', () => store.setLink(null), 'btn link', { id: 'pp-unlink' })
        : null,
    ),
    people.candidates.length
      ? h('label', { class: 'sel' }, 'Colonne des groupes', select)
      : h('p', { class: 'banner warn' }, 'Pas de colonne de groupes (choix ou référence) dans cette table : ajoutez-en une dans Grist.'),
  );
}

// Créer la table « Personnes » (et « Groupes » pour des références), puis la relier : après confirmation, car le document change. Si ces noms sont déjà pris, les nouvelles tables en
// portent d'autres (« Personnes2 ») : on le dit avant de créer, et c'est celle-là qu'on relie, jamais l'ancienne. Si Grist refuse (lecture seule, structure réservée), la raison reste
// à l'écran : aucun message de réussite ne la recouvre.
async function createPeopleTables(store, actions, mode, groupNames) {
  const names = groupNames
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const taken = [...store.state.schema.tables.keys()];
  const peopleTable = freeTableId(PEOPLE_TABLE, taken);
  const groupsTable = freeTableId(GROUPS_TABLE, [...taken, peopleTable]);
  const created = mode === 'reflist' ? [peopleTable, groupsTable] : [peopleTable];
  const renamed = created.filter(id => id !== PEOPLE_TABLE && id !== GROUPS_TABLE);
  const quoted = created.map(id => `« ${id} »`).join(' et ');
  const ok = await confirmWindow({
    title: `Créer la table « ${peopleTable} » ?`,
    message: renamed.length
      ? `Des tables du document portent déjà ces noms et ne sont pas touchées : on crée ${quoted} (e-mail, nom, groupes).`
      : `${created.length > 1 ? 'Les tables' : 'La table'} ${quoted} (e-mail, nom, groupes) ${created.length > 1 ? 'seront ajoutées' : 'sera ajoutée'} au document. Les règles ne changent qu'à « Valider ».`,
    okLabel: 'Créer',
  });
  if (!ok) return;
  const done = await actions.data(createPeopleActions({ mode, names, tableId: peopleTable, groupsTable }), {
    link: linkFor(peopleTable),
    failed: created.length > 1 ? "Les tables n'ont pas été créées." : "La table n'a pas été créée.",
  });
  if (!done) return;
  store.set({
    notice: {
      kind: 'good',
      text: `${created.length > 1 ? 'Tables créées' : 'Table créée'} : ${quoted}. Pensez à les cacher aux autres types d'utilisateurs (survolez-les dans « Tables »).`,
    },
  });
}

// Aucune table des personnes n'est reliée : en choisir une du document, en créer une, ou renoncer aux groupes.
function newLinkView(store, actions) {
  const { state } = store;
  const tables = realTables(state);
  const source = state.usersSource || (tables.length ? 'table' : 'create');
  const radio = (value, title, note) =>
    h(
      'label',
      { class: 'rd', title: note },
      h('input', {
        type: 'radio',
        name: 'pp-source',
        checked: source === value,
        dataset: { source: value },
        on: { change: () => store.set({ usersSource: value }) },
      }),
      h('span', {}, h('b', {}, title)),
    );
  const { table, column } = tablePicker(state, tables, null);
  const mode = h(
    'select',
    { id: 'pp-new-mode', 'aria-label': 'Façon de ranger les groupes' },
    h('option', { value: 'choice' }, 'Liste de choix (la plus simple)'),
    h('option', { value: 'reflist' }, 'Références vers une table « Groupes »'),
  );
  const names = h('input', {
    type: 'text',
    id: 'pp-new-groups',
    placeholder: 'Ex. : RH, Stagiaires, Direction',
    'aria-label': 'Groupes de départ',
  });
  return h(
    'fieldset',
    { class: 'srcs', id: LINK_STEP, tabindex: '-1' },
    h('legend', {}, 'Comment reconnaître les groupes ?'),
    sourceHead(),
    radio(
      'table',
      'Avec une table de ce document',
      'Une personne peut être dans plusieurs groupes (choix multiple ou référence multiple).',
    ),
    source === 'table'
      ? h(
          'div',
          { class: 'sel3' },
          tables.length
            ? [
                h('label', {}, 'Table', table),
                h('label', {}, 'Colonne e-mail', column),
                btn('Relier cette table', () => store.setLink(linkFor(table.value, column.value)), 'btn primary'),
              ]
            : h('p', { class: 'muted' }, 'Aucune table dans ce document : créez-en une ci-dessous.'),
        )
      : null,
    radio('create', "Je n'ai pas de table : la créer", 'Crée « Personnes » (e-mail, nom, groupes) et, au choix, « Groupes ».'),
    source === 'create'
      ? h(
          'div',
          { class: 'sel3' },
          h('label', {}, 'Groupes rangés en', mode),
          h('label', {}, 'Groupes de départ (séparés par des virgules)', names),
          // Le bouton dit le nom qu'aura la table : « Personnes2 » quand « Personnes » est déjà prise.
          btn(
            `Créer la table « ${freeTableId(PEOPLE_TABLE, [...state.schema.tables.keys()])} » et la relier`,
            () => createPeopleTables(store, actions, mode.value, names.value),
            'btn primary',
          ),
        )
      : null,
    radio('none', 'Pas de groupes', 'Seuls les rôles Grist et les visiteurs sont proposés.'),
  );
}
