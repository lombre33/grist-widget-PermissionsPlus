// La barre du haut : d'abord « voir en tant que » (le type d'utilisateur), puis ce que l'aperçu montre (colonnes, données, fantômes).
import { h } from '../../kit/js/dom.js';
import { hasRoleChoice, personaFromValue, personaOptions, personaValue } from '../app/persona.js';

function personaSelect(store) {
  const { state } = store;
  const people = store.people();
  const select = h('select', { id: 'pp-persona', 'aria-label': 'Voir en tant que' });
  let group = null;
  let holder = select;
  for (const o of personaOptions(people)) {
    if (o.group !== group) { group = o.group; holder = o.group ? h('optgroup', { label: o.group }) : select; if (o.group) select.append(holder); }
    holder.append(h('option', { value: o.value }, o.label));
  }
  select.value = personaValue(state.persona);
  select.addEventListener('change', () => store.set({ persona: personaFromValue(select.value, people, state.persona), cell: null }));
  return select;
}

function roleSelect(store) {
  const { state } = store;
  const role = h('select', { id: 'pp-role', 'aria-label': 'Rôle dans le document' }, h('option', { value: 'editors' }, 'Éditeur'), h('option', { value: 'viewers' }, 'Lecteur'));
  role.value = state.persona.role || 'editors';
  role.addEventListener('change', () => store.set({ persona: { ...state.persona, role: role.value } }));
  return role;
}

const check = (id, label, checked, onChange, title) => h('label', { class: 'check', title }, h('input', { type: 'checkbox', id, checked, on: { change: e => onChange(e.target.checked) } }), label);

export function renderBar(store) {
  const { state } = store;
  const email = state.persona.kind === 'email' ? h('input', {
    type: 'email', id: 'pp-persona-email', 'aria-label': 'Adresse e-mail simulée', placeholder: 'prenom.nom@exemple.fr', value: state.persona.email || '',
    on: { change: e => store.set({ persona: { ...state.persona, email: e.target.value.trim() } }) },
  }) : null;
  return h('header', { class: 'bar' },
    h('div', { class: 'brand' }, 'Permissions', h('b', {}, '+')),
    h('label', { class: 'field' }, h('span', {}, 'Voir en tant que'), personaSelect(store)),
    hasRoleChoice(state.persona) ? h('label', { class: 'field' }, h('span', {}, 'Rôle'), roleSelect(store)) : null,
    email,
    h('div', { class: 'checks', role: 'group', 'aria-label': 'Ce que l\'aperçu montre' },
      check('pp-cols', 'Colonnes', state.detail !== 'tables', on => store.setDetail(on ? 'columns' : 'tables'), 'Montrer les colonnes de chaque table'),
      check('pp-data', 'Données', state.detail === 'data', on => store.setDetail(on ? 'data' : 'columns'), 'Montrer aussi les lignes (affiche les colonnes)'),
      check('pp-ghost', 'Montrer ce qui est masqué', state.ghost, on => store.set({ ghost: on }), 'Garder en pointillés ce que cette personne ne voit pas, pour pouvoir le rétablir')));
}
