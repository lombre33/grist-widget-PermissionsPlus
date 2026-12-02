// Le panneau « Types d'utilisateurs » : qui sont-ils dans ce document ? Deux étapes, dans l'ordre où on les fait : 1. où sont les personnes (une table du document, ou la
// créer, ou pas de groupes), 2. les groupes reconnus, avec leurs effectifs, de quoi en ajouter, et les personnes elles-mêmes ; puis les types à montrer dans la barre
// (les rôles de Grist, quelques autres, une personne précise) et, à part, le partage public du document.
import { h } from '../../kit/js/dom.js';
import { Dialogs } from '../../kit/js/dialogs.js';
import { addGroupActions, addPersonActions, createPeopleActions, groupsOfCell, linkFor, setGroupsActions } from '../app/people-setup.js';
import { OTHER_CHIPS, PUBLIC_ACCESS, ROLE_CHIPS, personaChips, samePersona } from '../app/persona.js';
import { openWindow } from './window.js';
import { helpLink } from './help.js';

const SUGGESTIONS = ['Équipe', 'Direction', 'Invités'];
const EMAIL_COLUMN = /mail|courriel/i;
// Les trois réponses à « Votre document est-il public ? » : ce que dit Permissions+, jamais un réglage de Grist.
const SHARING = {
  none: { title: 'Privé', note: "Seules les personnes invitées l'ouvrent : pas de « Visiteurs » dans la barre." },
  viewers: {
    title: 'Public, en lecture',
    note: 'Toute personne qui a le lien le lit sans compte : Permissions+ ajoute « Visiteurs » dans la barre, en lecture seule.',
  },
  editors: {
    title: 'Public, en modification',
    note: "Toute personne qui a le lien le modifie sans compte : Permissions+ ajoute « Visiteurs » dans la barre, avec les droits d'un éditeur.",
  },
};
const btn = (label, onClick, cls = 'btn', extra = {}) =>
  h('button', { type: 'button', class: cls, on: { click: onClick }, ...extra }, label);
const realTables = state => [...state.schema.tables.values()].filter(t => !t.summary && !t.tableId.startsWith('PermissionsPlus'));

// ---- 3. Les types à montrer dans la barre.
function typesColumn(store, actions) {
  const { state } = store;
  const people = store.people();
  const toggle = (chip, on) => {
    const types = { ...state.types, [chip.id]: on };
    const patch = { types };
    if (!on && samePersona(state.persona, chip.persona)) {
      const left = personaChips(people, types, null, state.groupRole, state.publicAccess)[0];
      if (left) patch.persona = { ...left.persona };
    }
    store.set(patch);
  };
  const box = chip => {
    return h(
      'label',
      { class: 'rc', title: chip.desc },
      h('input', {
        type: 'checkbox',
        checked: Boolean(state.types[chip.id]),
        dataset: { type: chip.id },
        on: { change: e => toggle(chip, e.target.checked) },
      }),
      h('span', {}, h('b', {}, chip.name, chip.sub ? h('em', {}, chip.sub) : null)),
    );
  };
  const person =
    people && people.rows.length
      ? h(
          'label',
          { class: 'sel' },
          'Une personne précise',
          h(
            'select',
            {
              id: 'pp-person',
              'aria-label': 'Voir en tant que une personne précise',
              on: {
                change: e =>
                  e.target.value &&
                  store.set({
                    persona: { kind: 'person', personId: Number(e.target.value), role: state.groupRole },
                    cell: null,
                    pin: null,
                  }),
              },
            },
            h('option', { value: '' }, 'Choisir…'),
            ...people.rows.map(r =>
              h(
                'option',
                { value: String(r.id), selected: state.persona.kind === 'person' && state.persona.personId === r.id },
                String(r.values[people.lookupColId] || `#${r.id}`),
              ),
            ),
          ),
        )
      : null;
  return h(
    'div',
    {},
    h('h4', {}, '3. Types à montrer dans la barre'),
    ROLE_CHIPS.filter(c => c.id !== 'anon').map(box),
    OTHER_CHIPS.filter(c => !c.needsPeople || people).map(box),
    h(
      'label',
      { class: 'sel' },
      "Les membres d'un groupe ou une personne sont simulés comme",
      h(
        'select',
        {
          id: 'pp-role',
          'aria-label': 'Rôle simulé',
          on: {
            change: e =>
              store.set({
                groupRole: e.target.value,
                persona: ['group', 'person', 'email'].includes(state.persona.kind)
                  ? { ...state.persona, role: e.target.value }
                  : state.persona,
              }),
          },
        },
        h('option', { value: 'editors', selected: state.groupRole === 'editors' }, 'Éditeurs'),
        h('option', { value: 'viewers', selected: state.groupRole === 'viewers' }, 'Lecture seule'),
      ),
    ),
    person,
    h(
      'label',
      { class: 'sel' },
      'Ou une adresse e-mail',
      h('input', {
        type: 'email',
        id: 'pp-persona-email',
        placeholder: 'prenom.nom@exemple.fr',
        'aria-label': 'Adresse e-mail simulée',
        value: state.persona.kind === 'email' ? state.persona.email || '' : '',
        on: {
          change: e =>
            e.target.value.trim() &&
            store.set({ persona: { kind: 'email', email: e.target.value.trim(), role: state.groupRole }, cell: null, pin: null }),
        },
      }),
    ),
  );
}

// ---- Le partage public, à part : un widget ne peut pas le lire dans le document (il est dans les réglages du serveur). Permissions+ le lit comme un visiteur sans compte, ou la
// personne le dit ici. Ce n'est qu'une indication pour savoir s'il existe des visiteurs sans compte : rien n'est réglé dans Grist, et c'est écrit en toutes lettres.
function publicColumn(store, actions) {
  const { state } = store;
  return h(
    'div',
    { class: 'pubblock' },
    h('h4', {}, 'Votre document est-il public ?'),
    h(
      'p',
      {
        class: 'banner',
        id: 'pp-public-warn',
        title:
          "Le partage se règle dans Grist (bouton « Partager »). Ici, vous dites seulement à Permissions+ s'il existe des visiteurs sans compte.",
      },
      h('b', {}, 'Ne règle rien dans Grist et ne change pas votre document : '),
      'indication pour Permissions+ seulement.',
    ),
    ...Object.keys(PUBLIC_ACCESS).map(value =>
      h(
        'label',
        { class: 'rd', title: SHARING[value].note },
        h('input', {
          type: 'radio',
          name: 'pp-public',
          checked: state.publicAccess === value,
          dataset: { public: value },
          on: { change: () => store.setPublicAccess(value) },
        }),
        h('span', {}, h('b', {}, SHARING[value].title), h('small', {}, SHARING[value].note)),
      ),
    ),
    h(
      'p',
      { class: 'muted', id: 'pp-public-note' },
      state.publicNote ||
        (state.publicSource === 'lu'
          ? "Lu dans Grist, comme le ferait un visiteur sans compte. Rien n'est modifié."
          : 'Lecture impossible : indiquez-le ci-dessus.'),
      ' ',
      btn('Relire', () => actions.readSharing(), 'btn link', {
        id: 'pp-public-read',
        title:
          "Une requête sans compte ni cookie vers votre serveur Grist : elle dit seulement si le document est public, et à quel niveau. Rien n'est modifié.",
      }),
    ),
  );
}

// ---- 1. Où sont les personnes et leurs groupes.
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

function sourceColumn(store, actions) {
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
      btn('Utiliser cette table', apply, 'btn cta', { id: 'pp-change-apply' }),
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

// Créer la table « Personnes » (et « Groupes » pour des références), puis la relier : après confirmation, car le document change.
async function createPeopleTables(store, actions, mode, groupNames) {
  const names = groupNames
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const ok = await Dialogs.confirm({
    title: 'Créer la table « Personnes » ?',
    message: `Une table « Personnes » (adresse e-mail, nom, groupes)${mode === 'reflist' ? ' et une table « Groupes »' : ''} sera ajoutée au document. Les règles ne changent qu'à la validation du brouillon.`,
    confirmLabel: 'Créer',
  });
  if (!ok) return;
  await actions.data(createPeopleActions({ mode, names }), { link: linkFor() });
  store.set({
    notice: { kind: 'good', text: "Tables créées. Pensez à les cacher aux autres types d'utilisateurs (survolez-les dans « Tables »)." },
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
    { class: 'srcs' },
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
                btn('Relier cette table', () => store.setLink(linkFor(table.value, column.value)), 'btn cta'),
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
          btn('Créer la table « Personnes » et la relier', () => createPeopleTables(store, actions, mode.value, names.value), 'btn cta'),
        )
      : null,
    radio('none', 'Pas de groupes', 'Seuls les rôles Grist et les visiteurs sont proposés.'),
  );
}

// ---- 2. Les groupes reconnus, et les personnes.
function groupsColumn(store, actions) {
  const people = store.people();
  const head = h('h4', {}, '2. Quels groupes ?');
  if (!people)
    return h(
      'div',
      {},
      head,
      h(
        'p',
        { class: 'muted' },
        "Reliez ou créez d'abord la table des personnes (étape 1) : les groupes apparaîtront ici et dans la barre du haut.",
      ),
    );
  const count = g =>
    people.rows.filter(r => people.column && groupsOfCell(r.values[people.groupsColId]).some(v => String(v) === String(g.value))).length;
  const name = h('input', {
    type: 'text',
    id: 'pp-group-name',
    placeholder: 'Nom du nouveau groupe',
    maxlength: 40,
    autocomplete: 'off',
    'aria-label': 'Nom du nouveau groupe',
  });
  const add = async value => {
    const text = String(value || '')
      .trim()
      .slice(0, 40);
    if (!text) {
      store.set({ usersError: 'Saisissez un nom de groupe.' });
      return;
    }
    if (people.groups.some(g => String(g.label).toLowerCase() === text.toLowerCase())) {
      store.set({ usersError: 'Ce groupe existe déjà.' });
      return;
    }
    store.state.usersError = '';
    await actions.data(addGroupActions(people, people.column, text));
    store.set({ notice: { kind: 'good', text: `Groupe « ${text} » ajouté : il apparaît dans la barre du haut.` } });
  };
  const suggestions = SUGGESTIONS.filter(x => !people.groups.some(g => String(g.label).toLowerCase() === x.toLowerCase()));
  return h(
    'div',
    {},
    head,
    people.groups.length
      ? h(
          'ul',
          { class: 'gl' },
          people.groups.map(g => h('li', {}, h('b', {}, g.label), h('small', {}, `${count(g)} personne${count(g) > 1 ? 's' : ''}`))),
        )
      : h('p', { class: 'muted' }, "Aucun groupe pour l'instant."),
    people.column
      ? h(
          'form',
          {
            class: 'gform',
            on: {
              submit: e => {
                e.preventDefault();
                add(name.value);
              },
            },
          },
          name,
          h('button', { type: 'submit', class: 'btn' }, 'Ajouter'),
        )
      : null,
    store.state.usersError ? h('p', { class: 'err', role: 'alert' }, store.state.usersError) : null,
    people.column && suggestions.length
      ? h(
          'p',
          { class: 'muted' },
          'Suggestions : ',
          suggestions.map(x => btn(x, () => add(x), 'btn link')),
        )
      : null,
    h(
      'details',
      { class: 'people' },
      h('summary', {}, `Personnes (${people.rows.length})`),
      h(
        'ul',
        { class: 'list' },
        people.rows.map(r => personItem(store, actions, people, r)),
      ),
      btn('+ Ajouter une personne', () => addPerson(actions, people), 'btn'),
    ),
  );
}

function personItem(store, actions, ppl, row) {
  const mine = ppl.column
    ? groupsOfCell(row.values[ppl.groupsColId]).map(v => ppl.groups.find(g => String(g.value) === String(v))?.label || v)
    : [];
  return h(
    'li',
    { class: 'item' },
    h(
      'div',
      { class: 'row' },
      h(
        'span',
        {},
        String(row.values[ppl.lookupColId] || '(sans adresse)'),
        h('small', {}, mine.length ? mine.join(', ') : 'Aucun groupe'),
      ),
      ppl.column ? btn('Groupes…', () => editGroups(actions, ppl, row), 'btn link') : null,
    ),
  );
}

function groupChecks(ppl, selected) {
  const single = ppl.groupsType === 'Choice' || ppl.groupsType === 'Ref';
  const boxes = ppl.groups.map(g => ({
    g,
    input: h('input', { type: single ? 'radio' : 'checkbox', name: 'pp-g', checked: selected.some(v => String(v) === String(g.value)) }),
  }));
  return {
    node: h(
      'div',
      { class: 'pp-form' },
      boxes.map(({ g, input }) => h('label', { class: 'radio' }, input, h('span', {}, g.label))),
    ),
    read: () => boxes.filter(b => b.input.checked).map(b => b.g.value),
  };
}

async function editGroups(actions, ppl, row) {
  const checks = groupChecks(ppl, groupsOfCell(row.values[ppl.groupsColId]));
  const content = h('div', { class: 'pp-form' }, h('p', {}, String(row.values[ppl.lookupColId])), checks.node);
  const ok = await openWindow({ title: 'Groupes de cette personne', content, okLabel: 'Enregistrer' });
  if (ok) await actions.data(setGroupsActions(ppl, ppl.column, row.id, checks.read()));
}

async function addPerson(actions, ppl) {
  const email = h('input', { type: 'email', id: 'pp-person-email', placeholder: 'prenom.nom@exemple.fr', 'aria-label': 'Adresse e-mail' });
  const name = ppl.hasName ? h('input', { type: 'text', id: 'pp-person-name', 'aria-label': 'Nom' }) : null;
  const checks = ppl.column ? groupChecks(ppl, []) : null;
  const content = h(
    'div',
    { class: 'pp-form' },
    h('label', {}, 'Adresse e-mail', email),
    name && h('label', {}, 'Nom (facultatif)', name),
    checks && h('span', { class: 'label' }, 'Groupes'),
    checks && checks.node,
  );
  const ok = await openWindow({
    title: 'Ajouter une personne',
    content,
    okLabel: 'Ajouter',
    onOk() {
      return /^\S+@\S+$/.test(email.value.trim()) ? true : 'Saisissez une adresse e-mail valide.';
    },
  });
  if (ok)
    await actions.data(
      addPersonActions(ppl, ppl.column, {
        email: email.value.trim(),
        name: name ? name.value.trim() : '',
        groups: checks ? checks.read() : [],
      }),
    );
}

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
      typesColumn(store, actions),
      publicColumn(store, actions),
    ),
  );
}
