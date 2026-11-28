// L'onglet « Personnes » : accompagne la création de la table des personnes (l'appairage des adresses e-mail aux
// règles) et des groupes, puis permet d'ajouter des groupes et des personnes sans quitter le widget.
import { h } from '../../kit/js/dom.js';
import { Dialogs } from '../../kit/js/dialogs.js';
import { addGroupActions, addPersonActions, createPeopleActions, groupsOfCell, linkFor, setGroupsActions } from '../app/people-setup.js';
import { openWindow } from './window.js';

export function renderPeople(store, actions) {
  return store.people() ? linked(store, actions) : unlinked(store, actions);
}

const btn = (label, onClick, cls = 'btn') => h('button', { type: 'button', class: cls, on: { click: onClick } }, label);

function unlinked(store, actions) {
  const { state } = store;
  const tables = [...state.schema.tables.values()].filter(t => !t.summary && !t.tableId.startsWith('PermissionsPlus'));
  const table = h('select', { id: 'pp-existing-table', 'aria-label': 'Table des personnes' }, ...tables.map(t => h('option', { value: t.tableId }, t.tableId)));
  const column = h('select', { id: 'pp-existing-col', 'aria-label': 'Colonne des adresses e-mail' });
  const fillCols = () => {
    const t = state.schema.tables.get(table.value);
    column.replaceChildren(...(t ? t.columns : []).map(c => h('option', { value: c.colId }, c.label)));
    const email = t && t.columns.find(c => /mail|courriel/i.test(c.colId));
    if (email) column.value = email.colId;
  };
  table.addEventListener('change', fillCols);
  fillCols();
  const mode = h('select', { id: 'pp-new-mode', 'aria-label': 'Façon de ranger les groupes' },
    h('option', { value: 'choice' }, 'Liste de choix (la plus simple)'), h('option', { value: 'reflist' }, 'Références vers une table « Groupes »'));
  const names = h('input', { type: 'text', id: 'pp-new-groups', placeholder: 'Ex. : RH, Stagiaires, Direction', 'aria-label': 'Groupes de départ' });
  return [
    h('p', {}, 'Pour donner des droits à des personnes ou des groupes, Permissions+ doit savoir qui est qui : une table qui liste les adresses e-mail des personnes, et leurs groupes.'),
    h('ol', { class: 'steps' }, h('li', {}, 'Choisissez ou créez la table des personnes'), h('li', {}, 'Définissez vos groupes'), h('li', {}, 'Ajoutez les personnes (adresse e-mail et groupes)')),
    h('h4', {}, 'J\'ai déjà une table de personnes'),
    h('div', { class: 'pp-form' }, h('label', {}, 'Table', table), h('label', {}, 'Colonne des adresses e-mail', column),
      btn('Relier cette table', () => store.setLink(linkFor(table.value, column.value)), 'btn primary')),
    h('h4', {}, 'Je n\'en ai pas : la créer'),
    h('div', { class: 'pp-form' }, h('label', {}, 'Groupes rangés en', mode), h('label', {}, 'Groupes de départ (séparés par des virgules)', names),
      btn('Créer la table « Personnes » et la relier', async () => {
        const list = names.value.split(',').map(s => s.trim()).filter(Boolean);
        const ok = await Dialogs.confirm({ title: 'Créer la table « Personnes » ?', message: `Une table « Personnes » (adresse e-mail, nom, groupes)${mode.value === 'reflist' ? ' et une table « Groupes »' : ''} sera ajoutée au document. Les règles ne changent qu'à la validation du brouillon.`, confirmLabel: 'Créer' });
        if (!ok) return;
        await actions.data(createPeopleActions({ mode: mode.value, names: list }), { link: linkFor() });
      }, 'btn primary')),
  ];
}

function linked(store, actions) {
  const ppl = store.people();
  const { state } = store;
  const select = h('select', { id: 'pp-groups-col', 'aria-label': 'Colonne des groupes' }, ...ppl.candidates.map(c => h('option', { value: c.colId }, c.label)));
  if (ppl.groupsColId) select.value = ppl.groupsColId;
  select.addEventListener('change', () => actions.setGroupsColumn(select.value));
  const draftNote = state.draft.link ? h('p', { class: 'banner' }, 'Le lien avec la table des personnes sera posé à la validation du brouillon.') : null;
  const groupsBlock = ppl.column
    ? [h('h4', {}, 'Groupes'), h('div', { class: 'actions' }, ...ppl.groups.map(g => h('span', { class: 'chip' }, g.label)), btn('+ Ajouter un groupe', () => addGroup(store, actions, ppl), 'btn link'))]
    : [h('p', { class: 'banner warn' }, 'La table des personnes n\'a pas de colonne de groupes (liste de choix ou référence). Ajoutez-en une dans Grist pour viser des groupes.')];
  return [
    draftNote,
    h('p', {}, `Table des personnes : « ${ppl.tableId} » (adresse e-mail : ${ppl.lookupColId}).`),
    ppl.candidates.length > 1 ? h('label', { class: 'pp-form' }, 'Colonne des groupes', select) : null,
    ...groupsBlock,
    h('h4', {}, `Personnes (${ppl.rows.length})`),
    h('ul', { class: 'list' }, ppl.rows.map(r => personItem(store, actions, ppl, r))),
    btn('+ Ajouter une personne', () => addPerson(store, actions, ppl), 'btn'),
  ];
}

function personItem(store, actions, ppl, row) {
  const mine = ppl.column ? groupsOfCell(row.values[ppl.groupsColId]).map(v => ppl.groups.find(g => String(g.value) === String(v))?.label || v) : [];
  return h('li', { class: 'item' }, h('div', { class: 'row' },
    h('span', {}, String(row.values[ppl.lookupColId] || '(sans adresse)'), h('small', {}, mine.length ? mine.join(', ') : 'Aucun groupe')),
    ppl.column ? btn('Groupes…', () => editGroups(store, actions, ppl, row), 'btn link') : null));
}

async function addGroup(store, actions, ppl) {
  const name = await Dialogs.prompt({ title: 'Nouveau groupe', label: 'Nom du groupe', confirmLabel: 'Ajouter' });
  if (!name || !name.trim()) return;
  await actions.data(addGroupActions(ppl, ppl.column, name.trim()));
}

function groupChecks(ppl, selected) {
  const boxes = ppl.groups.map(g => ({ g, input: h('input', { type: ppl.groupsType === 'Choice' || ppl.groupsType === 'Ref' ? 'radio' : 'checkbox', name: 'pp-g', checked: selected.some(v => String(v) === String(g.value)) }) }));
  return { node: h('div', { class: 'pp-form' }, boxes.map(({ g, input }) => h('label', { class: 'radio' }, input, h('span', {}, g.label)))), read: () => boxes.filter(b => b.input.checked).map(b => b.g.value) };
}

async function editGroups(store, actions, ppl, row) {
  const checks = groupChecks(ppl, groupsOfCell(row.values[ppl.groupsColId]));
  const content = h('div', { class: 'pp-form' }, h('p', {}, String(row.values[ppl.lookupColId])), checks.node);
  const ok = await openWindow({ title: 'Groupes de cette personne', content, okLabel: 'Enregistrer' });
  if (ok) await actions.data(setGroupsActions(ppl, ppl.column, row.id, checks.read()));
}

async function addPerson(store, actions, ppl) {
  const email = h('input', { type: 'email', id: 'pp-person-email', placeholder: 'prenom.nom@exemple.fr', 'aria-label': 'Adresse e-mail' });
  const name = ppl.hasName ? h('input', { type: 'text', id: 'pp-person-name', 'aria-label': 'Nom' }) : null;
  const checks = ppl.column ? groupChecks(ppl, []) : null;
  const content = h('div', { class: 'pp-form' }, h('label', {}, 'Adresse e-mail', email), name && h('label', {}, 'Nom (facultatif)', name), checks && h('span', { class: 'label' }, 'Groupes'), checks && checks.node);
  const ok = await openWindow({
    title: 'Ajouter une personne', content, okLabel: 'Ajouter',
    onOk() { return /^\S+@\S+$/.test(email.value.trim()) ? true : 'Saisissez une adresse e-mail valide.'; },
  });
  if (ok) await actions.data(addPersonActions(ppl, ppl.column, { email: email.value.trim(), name: name ? name.value.trim() : '', groups: checks ? checks.read() : [] }));
}
