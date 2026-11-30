// La barre du haut : « voir en tant que » en pastilles (les rôles de Grist, puis les groupes), le bouton « Types d'utilisateurs », ce que le faux
// Grist montre (colonnes, données), puis le guide en trois étapes.
import { h } from '../../kit/js/dom.js';
import { personaChips, publicShort, samePersona, toneOf } from '../app/persona.js';
import { icon } from './icons.js';
import { structureButton } from './structure-panel.js';
import { helpLink } from './help.js';
import { withTip } from './tips.js';

// Le conseil d'une ligne, par niveau de détail ; la phrase entière est dans l'infobulle.
const HINT = {
  tables: ['Survolez une table pour régler ses droits.', 'Survolez ou touchez un nom de table, à gauche ou au centre.'],
  columns: ['Survolez une table ou une colonne.', 'Survolez ou touchez un nom de table (à gauche ou au centre) ou un en-tête de colonne.'],
  data: ['Survolez une table, une colonne, une ligne ou une cellule.', 'Survolez ou touchez un nom de table (à gauche ou au centre), un en-tête de colonne, un numéro de ligne ou une case.'],
};

function chip(store, c) {
  const checked = samePersona(c.persona, store.state.persona);
  return h('button', {
    type: 'button', class: `pc tone-${toneOf(c.persona)}`, role: 'radio', 'aria-checked': String(checked), title: c.desc, dataset: { persona: c.value },
    on: { click: () => store.set({ persona: { ...c.persona }, cell: null, pin: null }) },
  }, h('i', {}, c.ini), c.name, c.sub ? h('small', {}, c.sub) : null);
}

const check = (id, label, checked, onChange, title, extra) => h('label', { class: 'check', title }, h('input', { type: 'checkbox', id, checked, on: { change: e => onChange(e.target.checked) } }), label, extra || null);

// Le même choix, en liste déroulante groupée : quand les pastilles ne tiennent plus sur la rangée (fenêtre étroite, beaucoup de groupes), la barre garde une seule rangée
// (fitTopbar, dans main.js, choisit).
const GROUP_OF = { owner: 'Rôles', role: 'Rôles', anon: 'Rôles', all: 'Rôles', outsider: 'Connectés', group: 'Groupes' };
function whoSelect(store, chips) {
  const current = chips.find(c => samePersona(c.persona, store.state.persona));
  const labels = [...new Set(chips.map(c => GROUP_OF[c.kind] || 'Personnes'))];
  const option = c => h('option', { value: c.value, title: c.desc, selected: c === current }, c.sub ? `${c.name} · ${c.sub}` : c.name);
  return h('span', { class: 'who-pick' },
    current ? h('i', { class: `pc-cur tone-${toneOf(current.persona)}`, 'aria-hidden': 'true' }, current.ini) : null,
    h('select', { id: 'pp-who-select', 'aria-labelledby': 'pp-who', on: { change: e => { const c = chips.find(x => x.value === e.target.value); if (c) store.set({ persona: { ...c.persona }, cell: null, pin: null }); } } },
      labels.map(label => h('optgroup', { label }, chips.filter(c => (GROUP_OF[c.kind] || 'Personnes') === label).map(option)))));
}

// « Afficher » : « Colonnes » et « Données ». Quand la barre est compacte c'est un petit menu, ouvert par le bouton.
function showMenu(store) {
  const { state } = store;
  return h('div', { class: `show${state.showOpen ? ' is-open' : ''}`, role: 'group', 'aria-label': 'Ce que le faux Grist montre' },
    h('button', { type: 'button', class: 'show-btn', id: 'pp-show', 'aria-expanded': String(Boolean(state.showOpen)), 'aria-controls': 'pp-show-pop', on: { click: () => store.set({ showOpen: !state.showOpen }) } }, 'Afficher', h('span', { class: state.showOpen ? 'chev open' : 'chev' }, icon('chevron', { size: 14 }))),
    h('div', { class: 'show-pop', id: 'pp-show-pop' }, h('span', { class: 'lbl' }, 'Afficher'),
      check('pp-cols', 'Colonnes', state.detail !== 'tables', on => store.setDetail(on ? 'columns' : 'tables'), 'Montrer les colonnes de chaque table'),
      check('pp-data', 'Données', state.detail === 'data', on => store.setDetail(on ? 'data' : 'columns'),
        'Charge les lignes du document : peut ralentir un gros document. Décochée par défaut, et jamais retenue.', h('small', { class: 'lbl' }, '(peut ralentir)'))));
}

export function renderTopbar(store) {
  const { state } = store;
  const chips = personaChips(store.people(), state.types, state.persona, state.groupRole, state.publicAccess);
  const nodes = [];
  // Les connectés se disent en deux familles, seulement si une table des personnes est reliée : absents de la table, puis présents (un groupe, une personne).
  chips.forEach((c, i) => {
    const before = i ? chips[i - 1].kind : null;
    if (c.kind === 'outsider') nodes.push(h('span', { class: 'sep', 'aria-hidden': 'true' }), h('span', { class: 'cap' }, 'Connectés :'));
    if (c.kind === 'group' && before !== 'group') nodes.push(h('span', { class: 'sep', 'aria-hidden': 'true' }), h('span', { class: 'cap' }, before === 'outsider' ? 'présents dans la table :' : 'Connectés, présents dans la table :'));
    nodes.push(chip(store, c));
  });
  const open = state.publicAccess !== 'none';
  return h('header', { class: 'top' },
    h('h1', { class: 'brand' }, 'Permissions', h('b', {}, '+')),
    h('span', { class: 'lbl', id: 'pp-who' }, 'Voir en tant que'),
    h('div', { class: 'who', role: 'radiogroup', 'aria-labelledby': 'pp-who' }, ...nodes),
    whoSelect(store, chips),
    h('button', { type: 'button', class: `pubpill ${open ? 'is-open' : ''}`, id: 'pp-public', dataset: { source: state.publicSource || 'dit' },
      title: `Indication seulement : cela ne règle rien dans Grist et ne change pas le document. Permissions+ considère qu'il ${open ? 'est public, donc que des visiteurs sans compte peuvent l\'ouvrir' : 'n\'est pas public : aucun visiteur sans compte'}${state.publicSource === 'lu' ? ' (lu dans Grist)' : ''}. Cliquez pour la voir ou la corriger.`,
      on: { click: () => store.set({ usersOpen: true }) } }, icon(open ? 'eye' : 'lock', { size: 13 }), publicShort(state.publicAccess)),
    h('button', { type: 'button', class: 'mg', id: 'pp-users', 'aria-expanded': String(state.usersOpen), on: { click: () => store.set({ usersOpen: !state.usersOpen }) } }, icon('sliders', { size: 14 }), 'Types d\'utilisateurs'),
    showMenu(store));
}

// La ligne sous la barre : le conseil du moment, l'état de la structure (avec, quand elle rend les règles contournables, le geste pour la réserver), l'aide, et
// « Abandonner le brouillon » (tout le brouillon d'un coup ; « Annuler le dernier » défait un seul changement).
export function renderGuide(store, actions, { structureRisk = false } = {}) {
  const { state } = store;
  const dirty = store.isDirty();
  const [short, long] = HINT[state.detail];
  return h('section', { class: 'guide', 'aria-label': 'Conseil et actions' },
    h('span', withTip({ class: 'ghint' }, long), short),
    structureButton(store, { risk: structureRisk }),
    structureRisk ? h('button', { type: 'button', class: 'btn', id: 'pp-structure-lock', title: 'Pose la règle « user.Access != OWNER → -S » : plus personne que les propriétaires ne change tables, colonnes, formules et pages. Rien ne change avant « Valider ».',
      on: { click: () => store.setStructureLock(true) } }, icon('lock', { size: 14 }), 'Réserver aux propriétaires') : null,
    h('span', { class: 'gsp' }),
    helpLink('Tutoriels', 'index.html', { id: 'pp-help' }),
    h('button', { type: 'button', class: 'lk', id: 'pp-discard', title: 'Retire tous les changements du brouillon d\'un coup (« Annuler le dernier », en bas, les rend un par un)', disabled: !dirty, on: { click: () => actions.discard() } }, 'Abandonner le brouillon'));
}
