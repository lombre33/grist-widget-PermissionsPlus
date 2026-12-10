// « Ajouter des personnes » à un groupe : la fenêtre qui liste les personnes de la table, cochées si elles sont déjà dans le groupe, et qui écrit tout de suite la colonne des groupes.
// C'est l'autre sens de « Groupes… » (qui part de la personne) : on part du groupe qu'on vient de créer.
import { h } from '../../../kit/js/dom.js';
import { groupsOfCell, isSingleGroup, setMembersActions } from '../../app/actions/people-setup.js';
import { membersSummary } from '../../acl/words/wording.js';
import { btn } from '../parts/basics.js';
import { openWindow } from '../parts/window.js';

const FILTER_FROM = 8; // à partir de ce nombre de personnes, un champ pour chercher
const WRITES_NOW = 'Enregistrer écrit tout de suite dans la table des personnes, sans passer par « Valider ».';
const sameAddress = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

const addressOf = (people, row) => String(row.values[people.lookupColId] || '').trim();
const nameOf = (people, row) => (people.hasName && row.values.Nom ? String(row.values.Nom) : '');
const labelOf = (people, value) => people.groups.find(g => String(g.value) === String(value))?.label || String(value);

// La première ligne qui porte la même adresse (Grist ne lit que celle-là), si ce n'est pas celle-ci.
function firstTwin(people, row) {
  const address = addressOf(people, row);
  if (!address) return null;
  const first = people.rows.find(r => sameAddress(addressOf(people, r), address));
  return first && first.id !== row.id ? first : null;
}

// Une ligne de la fenêtre : la case, l'adresse, et une phrase sur les groupes de la personne (ou sur ce qui l'empêche d'entrer).
function memberLine(people, group, row) {
  const others = groupsOfCell(row.values[people.groupsColId]).filter(v => String(v) !== String(group.value));
  const member = groupsOfCell(row.values[people.groupsColId]).some(v => String(v) === String(group.value));
  const twin = firstTwin(people, row);
  const input = h('input', {
    type: 'checkbox',
    checked: member,
    disabled: Boolean(twin) && !member,
    dataset: { personId: String(row.id) },
  });
  const said = h('small', {});
  const say = () => {
    const names = others.map(v => labelOf(people, v));
    const single = isSingleGroup(people.column);
    if (twin && !member)
      said.textContent = `Même adresse que la ligne n° ${twin.id} : Grist ne lit que la première ligne d'une adresse. Ajoutez le groupe à celle-là.`;
    else if (single && input.checked && names.length) said.textContent = `Quitte « ${names.join(', ')} » (un seul groupe par personne).`;
    else if (single && member && !input.checked) said.textContent = "N'aura plus de groupe (un seul groupe par personne).";
    else said.textContent = names.length ? `Aussi : ${names.join(', ')}` : '';
    said.hidden = !said.textContent;
  };
  input.addEventListener('change', say);
  say();
  const address = addressOf(people, row) || '(sans adresse)';
  const name = nameOf(people, row);
  const text = `${address} ${name}`.toLowerCase();
  const label = h('label', { class: 'radio' }, input, h('span', {}, h('b', {}, address), name ? ` · ${name}` : '', said));
  return { label, input, id: row.id, text };
}

// La liste des lignes, avec un champ de recherche quand elles sont nombreuses.
function memberList(lines) {
  const list = h(
    'div',
    { class: 'members', id: 'pp-members-list' },
    lines.map(l => l.label),
  );
  if (lines.length < FILTER_FROM) return { node: list };
  const filter = h('input', {
    type: 'search',
    id: 'pp-members-filter',
    placeholder: 'Chercher une personne',
    'aria-label': 'Chercher une personne',
    autocomplete: 'off',
    on: {
      input: e => {
        const term = e.target.value.trim().toLowerCase();
        for (const l of lines) l.label.hidden = Boolean(term) && !l.text.includes(term);
      },
    },
  });
  return { node: h('div', { class: 'pp-form' }, filter, list) };
}

// Ouvre la fenêtre des personnes du groupe `group` (`{ value, label }` de people.groups). `addPerson(group)` ouvre l'ajout d'une personne neuve dans ce groupe.
export async function editMembers(store, actions, people, group, addPerson) {
  const lines = people.rows.map(row => memberLine(people, group, row));
  const empty = !lines.length;
  const intro = empty
    ? `Aucune personne dans la table « ${people.tableId} » : ajoutez-en une, elle entrera dans « ${group.label} ».`
    : isSingleGroup(people.column)
      ? "Ici une personne n'a qu'un groupe : cocher quelqu'un qui en a déjà un le fait changer de groupe."
      : `Cochez les personnes qui sont dans « ${group.label} ».`;
  const list = memberList(lines);
  const content = h(
    'div',
    { class: 'pp-form', id: 'pp-members' },
    h('p', { class: 'hint', title: WRITES_NOW }, intro),
    empty ? null : list.node,
    btn('+ Nouvelle personne dans ce groupe', () => addPerson(group), 'btn link', { id: 'pp-members-new' }),
  );
  const changes = () => {
    const chosen = lines.filter(l => l.input.checked).map(l => l.id);
    const was = new Set(
      people.rows.filter(r => groupsOfCell(r.values[people.groupsColId]).some(v => String(v) === String(group.value))).map(r => r.id),
    );
    return {
      chosen,
      added: chosen.filter(id => !was.has(id)).length,
      removed: [...was].filter(id => !chosen.includes(id)).length,
    };
  };
  const ok = await openWindow({
    title: `Personnes du groupe « ${group.label} »`,
    content,
    okLabel: 'Enregistrer',
    hideOk: empty,
    onOk: () =>
      changes().added + changes().removed
        ? true
        : `Rien à enregistrer : cochez les personnes à ajouter à « ${group.label} » (ou décochez celles à retirer).`,
  });
  if (!ok) return;
  const { chosen, added, removed } = changes();
  const done = await actions.data(setMembersActions(people, people.column, group.value, chosen), {
    failed: `Les personnes de « ${group.label} » n'ont pas été changées.`,
  });
  if (done)
    store.set({
      notice: { kind: 'good', text: `Groupe « ${group.label} » : ${membersSummary(added, removed)} (écrit dans « ${people.tableId} »).` },
    });
}
