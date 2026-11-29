// La barre du haut : « voir en tant que » en pastilles (les rôles de Grist, puis les groupes), le bouton « Types d'utilisateurs », ce que le faux
// Grist montre (colonnes, données), puis le guide en trois étapes.
import { h } from '../../kit/js/dom.js';
import { personaChips, samePersona, toneOf } from '../app/persona.js';
import { levelLabel } from './stage.js';
import { icon } from './icons.js';
import { structureButton } from './structure-panel.js';

const HINT = {
  tables: 'un nom de table, à gauche ou au centre',
  columns: 'un nom de table (à gauche ou au centre) ou un en-tête de colonne',
  data: 'un nom de table (à gauche ou au centre), un en-tête de colonne, un numéro de ligne ou une case',
};

function chip(store, c) {
  const checked = samePersona(c.persona, store.state.persona);
  return h('button', {
    type: 'button', class: `pc tone-${toneOf(c.persona)}`, role: 'radio', 'aria-checked': String(checked), title: c.desc, dataset: { persona: c.value },
    on: { click: () => store.set({ persona: { ...c.persona }, cell: null, pin: null }) },
  }, h('i', {}, c.ini), c.name, c.sub ? h('small', {}, c.sub) : null);
}

const check = (id, label, checked, onChange, title, extra) => h('label', { class: 'check', title }, h('input', { type: 'checkbox', id, checked, on: { change: e => onChange(e.target.checked) } }), label, extra || null);

export function renderTopbar(store) {
  const { state } = store;
  const chips = personaChips(store.people(), state.types, state.persona, state.groupRole);
  const nodes = [];
  chips.forEach((c, i) => {
    if (i && c.kind === 'group' && chips[i - 1].kind !== 'group') nodes.push(h('span', { class: 'sep', 'aria-hidden': 'true' }));
    nodes.push(chip(store, c));
  });
  return h('header', { class: 'top' },
    h('div', { class: 'brand' }, 'Permissions', h('b', {}, '+')),
    h('span', { class: 'lbl', id: 'pp-who' }, 'Voir en tant que'),
    h('div', { class: 'who', role: 'radiogroup', 'aria-labelledby': 'pp-who' }, ...nodes,
      h('button', { type: 'button', class: 'mg', id: 'pp-users', 'aria-expanded': String(state.usersOpen), on: { click: () => store.set({ usersOpen: !state.usersOpen }) } }, icon('sliders', { size: 14 }), 'Types d\'utilisateurs')),
    h('div', { class: 'show', role: 'group', 'aria-label': 'Ce que le faux Grist montre' }, h('span', { class: 'lbl' }, 'Afficher'),
      check('pp-cols', 'Colonnes', state.detail !== 'tables', on => store.setDetail(on ? 'columns' : 'tables'), 'Montrer les colonnes de chaque table'),
      check('pp-data', 'Données', state.detail === 'data', on => store.setDetail(on ? 'data' : 'columns'),
        'Charge les lignes du document : peut ralentir un gros document. Décochée par défaut, et jamais retenue.', h('small', { class: 'lbl' }, '(peut ralentir)'))));
}

export function renderGuide(store, actions) {
  const { state } = store;
  const chips = personaChips(store.people(), state.types, state.persona, state.groupRole);
  const mine = chips.find(c => samePersona(c.persona, state.persona));
  const dirty = store.isDirty();
  const step = (n, done, now, children) => h('span', { class: `step ${done ? 'done' : now ? 'now' : ''}` }, h('b', {}, done ? icon('check', { size: 12 }) : String(n)), h('span', {}, children));
  return h('div', { class: 'guide' },
    step(1, true, false, ['Qui : ', h('em', {}, mine ? mine.name : '…')]),
    step(2, state.detail !== 'tables', state.detail === 'tables', ['Détail : ', h('em', {}, levelLabel(state.detail))]),
    step(3, dirty, !dirty, ['Réglez : survolez ou touchez ', h('em', {}, HINT[state.detail])]),
    structureButton(store),
    h('span', { class: 'gsp' }),
    h('button', { type: 'button', class: 'lk', id: 'pp-discard', disabled: !dirty, on: { click: () => actions.discard() } }, 'Annuler mes changements'));
}
