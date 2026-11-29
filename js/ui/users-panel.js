// Le panneau « Types d'utilisateurs » : qui sont-ils dans ce document ? 1. les rôles de Grist (et quelques autres types) qu'on veut voir dans la
// barre, 2. comment reconnaître les groupes (une table du document, ou la créer, ou pas de groupes), 3. les groupes reconnus, avec leurs
// effectifs, et de quoi en ajouter ; et les personnes elles-mêmes.
import { h } from '../../kit/js/dom.js';
import { Dialogs } from '../../kit/js/dialogs.js';
import { addGroupActions, addPersonActions, createPeopleActions, groupsOfCell, linkFor, setGroupsActions } from '../app/people-setup.js';
import { OTHER_CHIPS, PUBLIC_ACCESS, ROLE_CHIPS, personaChips, samePersona } from '../app/persona.js';
import { openWindow } from './window.js';
import { helpLink } from './help.js';

const SUGGESTIONS = ['Équipe', 'Direction', 'Invités'];
// Les trois réponses à « Votre document est-il public ? » : ce que dit Permissions+, jamais un réglage de Grist.
const SHARING = {
  none: { title: 'Il est privé', note: 'Seules les personnes invitées l\'ouvrent : pas de « Visiteurs » dans la barre.' },
  viewers: { title: 'Il est public, en lecture', note: 'Toute personne qui a le lien le lit sans compte : Permissions+ ajoute « Visiteurs » dans la barre, en lecture seule.' },
  editors: { title: 'Il est public, en modification', note: 'Toute personne qui a le lien le modifie sans compte : Permissions+ ajoute « Visiteurs » dans la barre, avec les droits d\'un éditeur.' },
};
const btn = (label, onClick, cls = 'btn', extra = {}) => h('button', { type: 'button', class: cls, on: { click: onClick }, ...extra }, label);
const realTables = state => [...state.schema.tables.values()].filter(t => !t.summary && !t.tableId.startsWith('PermissionsPlus'));

// ---- 1. Les types à montrer dans la barre.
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
    return h('label', { class: 'rc' }, h('input', { type: 'checkbox', checked: Boolean(state.types[chip.id]), dataset: { type: chip.id }, on: { change: e => toggle(chip, e.target.checked) } }),
      h('span', {}, h('b', {}, chip.name, chip.sub ? h('em', {}, chip.sub) : null), h('small', {}, chip.desc)));
  };
  const person = people && people.rows.length ? h('label', { class: 'sel' }, 'Une personne précise',
    h('select', { id: 'pp-person', 'aria-label': 'Voir en tant que une personne précise', on: { change: e => e.target.value && store.set({ persona: { kind: 'person', personId: Number(e.target.value), role: state.groupRole }, cell: null, pin: null }) } },
      h('option', { value: '' }, 'Choisir…'), ...people.rows.map(r => h('option', { value: String(r.id), selected: state.persona.kind === 'person' && state.persona.personId === r.id }, String(r.values[people.lookupColId] || `#${r.id}`))))) : null;
  return h('div', {},
    h('h4', {}, '1. Rôles Grist'),
    ROLE_CHIPS.filter(c => c.id !== 'anon').map(box),
    h('p', { class: 'muted' }, 'Proposés par défaut : Grist les reconnaît tout seul.'),
    // Le partage public : un widget ne peut pas le lire dans le document (il est dans les réglages du serveur). Permissions+ le lit comme un visiteur sans compte, ou la personne le dit ici.
    // Ce n'est qu'une indication pour savoir s'il existe des visiteurs sans compte : rien n'est réglé dans Grist, et c'est écrit en toutes lettres.
    h('h4', {}, 'Votre document est-il public ?'),
    h('p', { class: 'banner', id: 'pp-public-warn' }, h('b', {}, 'Cela ne règle rien dans Grist et ne change pas votre document. '),
      'Vous dites seulement à Permissions+ comment il est partagé, pour qu\'il montre ou non les visiteurs sans compte. Le partage se règle dans Grist (bouton « Partager »).'),
    ...Object.keys(PUBLIC_ACCESS).map(value => h('label', { class: 'rd' }, h('input', { type: 'radio', name: 'pp-public', checked: state.publicAccess === value, dataset: { public: value }, on: { change: () => store.setPublicAccess(value) } }),
      h('span', {}, h('b', {}, SHARING[value].title), h('small', {}, SHARING[value].note)))),
    h('p', { class: 'muted', id: 'pp-public-note' }, state.publicNote || (state.publicSource === 'lu'
      ? 'Permissions+ l\'a lu dans Grist, comme le ferait un visiteur sans compte (une requête sans compte ni cookie vers votre serveur Grist, sans donnée du document). Rien n\'a été modifié.'
      : 'Permissions+ n\'a pas pu le lire : indiquez ci-dessus ce que vous avez réglé dans Grist (bouton « Partager », « Accès public »). Rien n\'est modifié dans le document.')),
    btn('Relire depuis Grist', () => actions.readSharing(), 'btn', { id: 'pp-public-read', title: 'Une requête sans compte ni cookie vers votre serveur Grist : elle dit seulement si le document est public, et à quel niveau. Rien n\'est modifié.' }),
    h('h4', {}, 'Autres types'),
    OTHER_CHIPS.filter(c => !c.needsPeople || people).map(box),
    h('label', { class: 'sel' }, 'Les membres d\'un groupe ou une personne sont simulés comme',
      h('select', { id: 'pp-role', 'aria-label': 'Rôle simulé', on: { change: e => store.set({ groupRole: e.target.value, persona: ['group', 'person', 'email'].includes(state.persona.kind) ? { ...state.persona, role: e.target.value } : state.persona }) } },
        h('option', { value: 'editors', selected: state.groupRole === 'editors' }, 'Éditeurs'), h('option', { value: 'viewers', selected: state.groupRole === 'viewers' }, 'Lecteurs'))),
    person,
    h('label', { class: 'sel' }, 'Ou une adresse e-mail',
      h('input', { type: 'email', id: 'pp-persona-email', placeholder: 'prenom.nom@exemple.fr', 'aria-label': 'Adresse e-mail simulée', value: state.persona.kind === 'email' ? state.persona.email || '' : '',
        on: { change: e => e.target.value.trim() && store.set({ persona: { kind: 'email', email: e.target.value.trim(), role: state.groupRole }, cell: null, pin: null }) } })));
}

// ---- 2. Comment reconnaître les groupes.
function sourceColumn(store, actions) {
  const { state } = store;
  const people = store.people();
  const tables = realTables(state);
  const source = state.usersSource || (tables.length ? 'table' : 'create');
  const pick = value => store.set({ usersSource: value });
  const radio = (value, title, note) => h('label', { class: 'rd' }, h('input', { type: 'radio', name: 'pp-source', checked: source === value, dataset: { source: value }, on: { change: () => pick(value) } }), h('span', {}, h('b', {}, title), h('small', {}, note)));
  const head = h('h4', {}, '2. Groupes : comment les reconnaître ?');
  // Les deux listes (table, colonne e-mail). `current` : la table déjà reliée, présélectionnée quand on veut en changer.
  const picker = current => {
    const table = h('select', { id: 'pp-existing-table', 'aria-label': 'Table des personnes' }, ...tables.map(t => h('option', { value: t.tableId, selected: Boolean(current) && t.tableId === current.tableId }, t.tableId)));
    const column = h('select', { id: 'pp-existing-col', 'aria-label': 'Colonne des adresses e-mail' });
    const fill = () => {
      const t = state.schema.tables.get(table.value);
      column.replaceChildren(...(t ? t.columns : []).map(c => h('option', { value: c.colId }, c.label)));
      const email = current && table.value === current.tableId ? t.columns.find(c => c.colId === current.lookupColId) : t && t.columns.find(c => /mail|courriel/i.test(c.colId));
      if (email) column.value = email.colId;
    };
    table.addEventListener('change', fill);
    fill();
    return { table, column };
  };
  if (people) {
    const doc = state.link; // le lien écrit dans les règles du document (rien à voir avec le brouillon)
    const pending = state.draft.link;
    // Se tromper de table : on peut en changer. Pour un lien déjà dans les règles du document, c'est cette ligne des règles qui change, à la validation du brouillon seulement.
    if (state.usersChange) {
      const attrName = pending ? pending.attrName : doc ? doc.attrName : 'Personne';
      const { table, column } = picker(people);
      const used = state.model.resources.flatMap(r => r.rules).filter(r => String(r.aclFormula || '').includes(`user.${attrName}.`)).length;
      const apply = async () => {
        const wanted = linkFor(table.value, column.value, attrName);
        const same = o => Boolean(o) && o.tableId === wanted.tableId && o.lookupColId === wanted.lookupColId;
        if (same(doc)) await store.setLink(null); // la table du document : on revient simplement à elle
        else if (!same(people)) await store.setLink(wanted);
        store.set({ usersChange: false });
      };
      return h('div', {}, head,
        h('p', {}, 'Choisissez la table qui contient les personnes de ce document (une ligne par personne, avec son adresse e-mail).'),
        doc ? h('p', { class: 'banner warn' }, `Ce lien est écrit dans les règles de votre document (« Propriétés de l'utilisateur »). Le changer le modifiera dans le document, mais seulement quand vous validerez le brouillon : rien n'est écrit avant.${used ? ` ${used} règle${used > 1 ? 's' : ''} du document s'en servent : elle${used > 1 ? 's liront' : ' lira'} la nouvelle table.` : ''}`) : null,
        h('div', { class: 'sel3' }, h('label', {}, 'Table', table), h('label', {}, 'Colonne e-mail', column),
          btn('Utiliser cette table', apply, 'btn cta', { id: 'pp-change-apply' }), btn('Annuler', () => store.set({ usersChange: false }), 'btn link', { id: 'pp-change-cancel' })));
    }
    const select = h('select', { id: 'pp-groups-col', 'aria-label': 'Colonne des groupes', on: { change: e => actions.setGroupsColumn(e.target.value) } }, ...people.candidates.map(c => h('option', { value: c.colId, selected: c.colId === people.groupsColId }, c.label)));
    return h('div', {}, head,
      h('p', {}, 'Avec la table « ', h('b', {}, people.tableId), ' » (adresse e-mail : ', h('b', {}, people.lookupColId), ').'),
      pending ? h('p', { class: 'ok', id: 'pp-link-note' }, doc ? `Pas encore appliqué : jusqu'à la validation du brouillon, les règles du document gardent la table « ${doc.tableId} ».` : 'Le lien avec cette table sera posé à la validation du brouillon.')
        : doc ? h('p', { class: 'muted', id: 'pp-link-note' }, 'Ce lien est écrit dans les règles de votre document (« Propriétés de l\'utilisateur »).') : null,
      h('p', {}, btn('Ce n\'est pas la bonne table ? Changer', () => store.set({ usersChange: true }), 'btn', { id: 'pp-change-table' }),
        pending ? btn(doc ? `Revenir à « ${doc.tableId} »` : 'Ne pas relier', () => store.setLink(null), 'btn link', { id: 'pp-unlink' }) : null),
      people.candidates.length ? h('label', { class: 'sel' }, 'Colonne des groupes', select)
        : h('p', { class: 'banner warn' }, 'Cette table n\'a pas de colonne de groupes (liste de choix ou référence). Ajoutez-en une dans Grist pour viser des groupes.'),
      h('p', { class: 'muted' }, 'Une personne peut être dans plusieurs groupes (choix multiple ou référence multiple).'));
  }
  const { table, column } = picker(null);
  const mode = h('select', { id: 'pp-new-mode', 'aria-label': 'Façon de ranger les groupes' }, h('option', { value: 'choice' }, 'Liste de choix (la plus simple)'), h('option', { value: 'reflist' }, 'Références vers une table « Groupes »'));
  const names = h('input', { type: 'text', id: 'pp-new-groups', placeholder: 'Ex. : RH, Stagiaires, Direction', 'aria-label': 'Groupes de départ' });
  return h('fieldset', { class: 'srcs' }, h('legend', {}, 'Comment reconnaître les groupes ?'), head,
    radio('table', 'Avec une table de ce document', 'Une personne peut être dans plusieurs groupes (choix multiple ou référence multiple).'),
    source === 'table' ? h('div', { class: 'sel3' }, tables.length ? [h('label', {}, 'Table', table), h('label', {}, 'Colonne e-mail', column), btn('Relier cette table', () => store.setLink(linkFor(table.value, column.value)), 'btn cta')]
      : h('p', { class: 'muted' }, 'Aucune table dans ce document : créez-en une ci-dessous.')) : null,
    radio('create', 'Je n\'ai pas de table : la créer', 'Crée « Personnes » (e-mail, nom, groupes) et, au choix, « Groupes ».'),
    source === 'create' ? h('div', { class: 'sel3' }, h('label', {}, 'Groupes rangés en', mode), h('label', {}, 'Groupes de départ (séparés par des virgules)', names),
      btn('Créer la table « Personnes » et la relier', async () => {
        const list = names.value.split(',').map(s => s.trim()).filter(Boolean);
        const ok = await Dialogs.confirm({ title: 'Créer la table « Personnes » ?', message: `Une table « Personnes » (adresse e-mail, nom, groupes)${mode.value === 'reflist' ? ' et une table « Groupes »' : ''} sera ajoutée au document. Les règles ne changent qu'à la validation du brouillon.`, confirmLabel: 'Créer' });
        if (!ok) return;
        await actions.data(createPeopleActions({ mode: mode.value, names: list }), { link: linkFor() });
        store.set({ notice: { kind: 'good', text: 'Tables créées. Pensez à les cacher aux autres types d\'utilisateurs (survolez-les dans « Tables »).' } });
      }, 'btn cta')) : null,
    radio('none', 'Pas de groupes', 'Seuls les rôles Grist et les visiteurs sont proposés.'));
}

// ---- 3. Les groupes reconnus, et les personnes.
function groupsColumn(store, actions) {
  const people = store.people();
  const head = h('h4', {}, '3. Groupes reconnus');
  if (!people) return h('div', {}, head, h('p', { class: 'muted' }, 'Reliez ou créez d\'abord la table des personnes (colonne de gauche) : les groupes apparaîtront ici et dans la barre du haut.'));
  const count = g => people.rows.filter(r => people.column && groupsOfCell(r.values[people.groupsColId]).some(v => String(v) === String(g.value))).length;
  const name = h('input', { type: 'text', id: 'pp-group-name', placeholder: 'Nom du nouveau groupe', maxlength: 40, autocomplete: 'off', 'aria-label': 'Nom du nouveau groupe' });
  const add = async value => {
    const text = String(value || '').trim().slice(0, 40);
    if (!text) { store.set({ usersError: 'Saisissez un nom de groupe.' }); return; }
    if (people.groups.some(g => String(g.label).toLowerCase() === text.toLowerCase())) { store.set({ usersError: 'Ce groupe existe déjà.' }); return; }
    store.state.usersError = '';
    await actions.data(addGroupActions(people, people.column, text));
    store.set({ notice: { kind: 'good', text: `Groupe « ${text} » ajouté : il apparaît dans la barre du haut.` } });
  };
  const suggestions = SUGGESTIONS.filter(x => !people.groups.some(g => String(g.label).toLowerCase() === x.toLowerCase()));
  return h('div', {}, head,
    people.groups.length ? h('ul', { class: 'gl' }, people.groups.map(g => h('li', {}, h('b', {}, g.label), h('small', {}, `${count(g)} personne${count(g) > 1 ? 's' : ''}`)))) : h('p', { class: 'muted' }, 'Aucun groupe pour l\'instant.'),
    people.column ? h('form', { class: 'gform', on: { submit: e => { e.preventDefault(); add(name.value); } } }, name, h('button', { type: 'submit', class: 'btn' }, 'Ajouter')) : null,
    store.state.usersError ? h('p', { class: 'err', role: 'alert' }, store.state.usersError) : null,
    people.column && suggestions.length ? h('p', { class: 'muted' }, 'Suggestions : ', suggestions.map(x => btn(x, () => add(x), 'btn link'))) : null,
    h('details', { class: 'people' }, h('summary', {}, `Personnes (${people.rows.length})`),
      h('ul', { class: 'list' }, people.rows.map(r => personItem(store, actions, people, r))), btn('+ Ajouter une personne', () => addPerson(actions, people), 'btn')));
}

function personItem(store, actions, ppl, row) {
  const mine = ppl.column ? groupsOfCell(row.values[ppl.groupsColId]).map(v => ppl.groups.find(g => String(g.value) === String(v))?.label || v) : [];
  return h('li', { class: 'item' }, h('div', { class: 'row' },
    h('span', {}, String(row.values[ppl.lookupColId] || '(sans adresse)'), h('small', {}, mine.length ? mine.join(', ') : 'Aucun groupe')),
    ppl.column ? btn('Groupes…', () => editGroups(actions, ppl, row), 'btn link') : null));
}

function groupChecks(ppl, selected) {
  const single = ppl.groupsType === 'Choice' || ppl.groupsType === 'Ref';
  const boxes = ppl.groups.map(g => ({ g, input: h('input', { type: single ? 'radio' : 'checkbox', name: 'pp-g', checked: selected.some(v => String(v) === String(g.value)) }) }));
  return { node: h('div', { class: 'pp-form' }, boxes.map(({ g, input }) => h('label', { class: 'radio' }, input, h('span', {}, g.label)))), read: () => boxes.filter(b => b.input.checked).map(b => b.g.value) };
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
  const content = h('div', { class: 'pp-form' }, h('label', {}, 'Adresse e-mail', email), name && h('label', {}, 'Nom (facultatif)', name), checks && h('span', { class: 'label' }, 'Groupes'), checks && checks.node);
  const ok = await openWindow({
    title: 'Ajouter une personne', content, okLabel: 'Ajouter',
    onOk() { return /^\S+@\S+$/.test(email.value.trim()) ? true : 'Saisissez une adresse e-mail valide.'; },
  });
  if (ok) await actions.data(addPersonActions(ppl, ppl.column, { email: email.value.trim(), name: name ? name.value.trim() : '', groups: checks ? checks.read() : [] }));
}

export function renderUsersPanel(store, actions) {
  return h('section', { class: 'up', 'aria-label': 'Types d\'utilisateurs' },
    h('div', { class: 'uph' }, h('h3', {}, 'Types d\'utilisateurs : qui sont-ils dans ce document ?'), helpLink('Aide : choisir qui regarder (tutoriel)', 'widget.html#qui'), btn('Fermer', () => store.set({ usersOpen: false }), 'lk')),
    h('div', { class: 'ucols' }, typesColumn(store, actions), sourceColumn(store, actions), groupsColumn(store, actions)));
}
