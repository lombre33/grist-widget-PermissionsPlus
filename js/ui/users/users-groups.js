// L'étape 2 du panneau « Types d'utilisateurs » : les groupes reconnus avec leurs effectifs, de quoi en ajouter, et les personnes elles-mêmes (leurs groupes, une nouvelle personne).
import { h } from '../../../kit/js/dom.js';
import { addGroupActions, addPersonActions, groupsOfCell, isSingleGroup, setGroupsActions } from '../../app/actions/people-setup.js';
import { plural } from '../../acl/words/wording.js';
import { btn } from '../parts/basics.js';
import { openWindow } from '../parts/window.js';
import { editMembers } from './users-members.js';

const SUGGESTIONS = ['Équipe', 'Direction', 'Invités'];
const MAX_GROUP_NAME = 40;
const sameName = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const labelOf = (people, value) => people.groups.find(g => String(g.value) === String(value))?.label || value;

// Les groupes d'une personne, par leur nom.
const groupNames = (people, row) => (people.column ? groupsOfCell(row.values[people.groupsColId]).map(v => labelOf(people, v)) : []);

// Ce que dit la case des cases à cocher (ou à choisir, si la colonne n'admet qu'un groupe) : le nœud et la lecture des valeurs choisies.
function groupChecks(people, selected) {
  const single = isSingleGroup(people.column);
  const boxes = people.groups.map(g => ({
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

async function editGroups(actions, people, row) {
  const checks = groupChecks(people, groupsOfCell(row.values[people.groupsColId]));
  const content = h('div', { class: 'pp-form' }, h('p', {}, String(row.values[people.lookupColId])), checks.node);
  const ok = await openWindow({ title: 'Groupes de cette personne', content, okLabel: 'Enregistrer' });
  if (ok)
    await actions.data(setGroupsActions(people, people.column, row.id, checks.read()), {
      failed: "Les groupes de cette personne n'ont pas été changés.",
    });
}

// `preset` : les groupes cochés au départ (ceux du groupe d'où l'on vient).
async function addPerson(actions, people, preset = []) {
  const email = h('input', { type: 'email', id: 'pp-person-email', placeholder: 'prenom.nom@exemple.fr', 'aria-label': 'Adresse e-mail' });
  const name = people.hasName ? h('input', { type: 'text', id: 'pp-person-name', 'aria-label': 'Nom' }) : null;
  const checks = people.column ? groupChecks(people, preset) : null;
  const content = h(
    'div',
    { class: 'pp-form' },
    h('label', {}, 'Adresse e-mail', email),
    name && h('label', {}, 'Nom (facultatif)', name),
    checks && h('span', { class: 'label' }, 'Groupes'),
    checks && checks.node,
  );
  // Une adresse déjà dans la table n'est pas ajoutée une deuxième fois : Grist ne lit que la première ligne d'une adresse, les groupes de la seconde seraient ignorés sans rien dire.
  const validEmail = () => {
    const address = email.value.trim();
    if (!/^\S+@\S+$/.test(address)) return 'Saisissez une adresse e-mail valide.';
    const twin = people.rows.find(r => sameName(String(r.values[people.lookupColId] || '').trim(), address));
    return twin
      ? `Cette adresse est déjà dans la table (ligne n° ${twin.id}) : Grist ne lit que la première ligne d'une adresse. Changez ses groupes avec « Groupes… » dans la liste des personnes.`
      : true;
  };
  const ok = await openWindow({ title: 'Ajouter une personne', content, okLabel: 'Ajouter', onOk: validEmail });
  if (!ok) return;
  const person = { email: email.value.trim(), name: name ? name.value.trim() : '', groups: checks ? checks.read() : [] };
  await actions.data(addPersonActions(people, people.column, person), { failed: "La personne n'a pas été ajoutée." });
}

function personItem(actions, people, row) {
  const names = groupNames(people, row);
  const address = String(row.values[people.lookupColId] || '(sans adresse)');
  return h(
    'li',
    { class: 'item' },
    h(
      'div',
      { class: 'row' },
      h('span', {}, address, h('small', {}, names.length ? names.join(', ') : 'Aucun groupe')),
      people.column ? btn('Groupes…', () => editGroups(actions, people, row), 'btn link') : null,
    ),
  );
}

// Les personnes d'un groupe : la fenêtre pour les cocher, avec de quoi en ajouter une nouvelle dans ce groupe. On relit `people` à chaque ouverture : le geste peut venir d'un message.
const openMembers = (store, actions, group) => {
  const people = store.people();
  const fresh = people && people.groups.find(g => String(g.value) === String(group.value));
  if (fresh) editMembers(store, actions, people, fresh, g => addPerson(actions, store.people(), [g.value]));
};

// La liste des groupes avec le nombre de personnes de chacun, et le geste pour choisir ces personnes.
function groupList(store, actions, people) {
  if (!people.groups.length) return h('p', { class: 'muted' }, "Aucun groupe pour l'instant.");
  const count = g =>
    people.rows.filter(r => people.column && groupsOfCell(r.values[people.groupsColId]).some(v => String(v) === String(g.value))).length;
  const line = g => {
    const n = count(g);
    return h(
      'li',
      { dataset: { group: g.label } },
      h('b', {}, g.label),
      h('small', {}, plural(n, 'personne', 'personnes')),
      people.column
        ? btn(n ? 'Personnes…' : 'Ajouter des personnes', () => openMembers(store, actions, g), 'btn link', {
            title: `Choisir les personnes du groupe « ${g.label} »`,
            'aria-label': `${n ? 'Personnes' : 'Ajouter des personnes'} du groupe ${g.label}`,
          })
        : null,
    );
  };
  return h('ul', { class: 'gl' }, people.groups.map(line));
}

// Ajoute un groupe (une valeur de la colonne des groupes) : le nom doit être dit et nouveau.
async function addGroup(store, actions, people, value) {
  const text = String(value || '')
    .trim()
    .slice(0, MAX_GROUP_NAME);
  if (!text) return store.set({ usersError: 'Saisissez un nom de groupe.' });
  if (people.groups.some(g => sameName(g.label, text))) return store.set({ usersError: 'Ce groupe existe déjà.' });
  store.state.usersError = '';
  const done = await actions.data(addGroupActions(people, people.column, text), { failed: `Le groupe « ${text} » n'a pas été ajouté.` });
  if (!done) return;
  const added = store.people()?.groups.find(g => sameName(g.label, text));
  const actionsOfNotice = added ? [{ label: 'Ajouter des personnes', run: () => openMembers(store, actions, added) }] : [];
  store.set({ notice: { kind: 'good', text: `Groupe « ${text} » ajouté : il apparaît dans la barre du haut.`, actions: actionsOfNotice } });
}

// Le champ pour nommer un nouveau groupe.
function groupForm(store, actions, people) {
  const name = h('input', {
    type: 'text',
    id: 'pp-group-name',
    placeholder: 'Nom du nouveau groupe',
    maxlength: MAX_GROUP_NAME,
    autocomplete: 'off',
    'aria-label': 'Nom du nouveau groupe',
  });
  const submit = e => {
    e.preventDefault();
    addGroup(store, actions, people, name.value);
  };
  return h('form', { class: 'gform', on: { submit } }, name, h('button', { type: 'submit', class: 'btn' }, 'Ajouter'));
}

// Les noms qu'on propose d'un clic (ceux qui n'existent pas encore).
function suggestionsLine(store, actions, people) {
  const names = SUGGESTIONS.filter(x => !people.groups.some(g => sameName(g.label, x)));
  if (!people.column || !names.length) return null;
  return h(
    'p',
    { class: 'muted' },
    'Suggestions : ',
    names.map(x => btn(x, () => addGroup(store, actions, people, x), 'btn link')),
  );
}

export function groupsColumn(store, actions) {
  const people = store.people();
  const head = h('h4', {}, '2. Quels groupes ?');
  if (!people) {
    const hint = "Reliez ou créez d'abord la table des personnes (étape 1) : les groupes apparaîtront ici et dans la barre du haut.";
    return h('div', {}, head, h('p', { class: 'muted' }, hint));
  }
  const list = h(
    'details',
    { class: 'people' },
    h('summary', {}, `Personnes (${people.rows.length})`),
    h(
      'ul',
      { class: 'list' },
      people.rows.map(row => personItem(actions, people, row)),
    ),
    btn('+ Ajouter une personne', () => addPerson(actions, people), 'btn'),
  );
  const { usersError } = store.state;
  return h(
    'div',
    {},
    head,
    groupList(store, actions, people),
    people.column ? groupForm(store, actions, people) : null,
    usersError ? h('p', { class: 'err', role: 'alert' }, usersError) : null,
    suggestionsLine(store, actions, people),
    list,
  );
}
