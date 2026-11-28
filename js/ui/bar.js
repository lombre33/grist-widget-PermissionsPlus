// La barre du haut : « voir en tant que », le niveau de détail de l'aperçu, et les fantômes.
import { h } from '../../kit/js/dom.js';

const LEVELS = [['tables', 'Tables'], ['columns', '+ Colonnes'], ['data', '+ Données'], ['pages', 'Pages']];

function personaValue(p) {
  return p.kind === 'person' ? `person:${p.personId}` : p.kind;
}

export function personaLabel(store) {
  const { persona } = store.state;
  const ppl = store.people();
  const role = persona.role === 'viewers' ? 'lecteur' : 'éditeur';
  switch (persona.kind) {
    case 'owner': return 'vous, propriétaire (tout est visible)';
    case 'anon': return `une personne non connectée (accès ${role})`;
    case 'outsider': return `une personne connectée mais absente de la table des personnes (${role})`;
    case 'email': return `${persona.email || 'une adresse à saisir'} (${role})`;
    default: {
      const row = ppl && ppl.rows.find(r => r.id === persona.personId);
      return `${row ? row.values[ppl.lookupColId] : 'cette personne'} (${role})`;
    }
  }
}

export function renderBar(store, actions) {
  const { state } = store;
  const ppl = store.people();
  const select = h('select', { id: 'pp-persona', 'aria-label': 'Voir en tant que' },
    h('option', { value: 'owner' }, 'Moi (propriétaire)'),
    h('option', { value: 'anon' }, 'Une personne non connectée'),
    ppl ? h('option', { value: 'outsider' }, 'Connectée, absente de la table des personnes') : null,
    ppl && ppl.rows.length ? h('optgroup', { label: 'Une personne de la table' }, ppl.rows.map(r => h('option', { value: `person:${r.id}` }, String(r.values[ppl.lookupColId] || `#${r.id}`)))) : null,
    h('option', { value: 'email' }, 'Une autre adresse e-mail…'));
  select.value = personaValue(state.persona);
  select.addEventListener('change', () => actions.setPersona(select.value));
  const role = h('select', { id: 'pp-role', 'aria-label': 'Rôle dans le document' },
    h('option', { value: 'editors' }, 'Éditeur'), h('option', { value: 'viewers' }, 'Lecteur'));
  role.value = state.persona.role || 'editors';
  role.addEventListener('change', () => store.set({ persona: { ...state.persona, role: role.value } }));
  const email = state.persona.kind === 'email' ? h('input', {
    type: 'email', id: 'pp-persona-email', 'aria-label': 'Adresse e-mail simulée', placeholder: 'prenom.nom@exemple.fr', value: state.persona.email || '',
    on: { change: e => store.set({ persona: { ...state.persona, email: e.target.value.trim() } }) },
  }) : null;
  return h('header', { class: 'bar' },
    h('div', { class: 'brand' }, 'Permissions', h('b', {}, '+')),
    h('label', { class: 'field' }, h('span', {}, 'Voir en tant que'), select),
    state.persona.kind !== 'owner' ? h('label', { class: 'field' }, h('span', {}, 'Rôle'), role) : null,
    email,
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Niveau de détail' }, LEVELS.map(([id, label]) => h('button', {
      type: 'button', 'aria-pressed': String(state.detail === id), on: { click: () => store.setDetail(id) },
    }, label))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'pp-ghost', checked: state.ghost, on: { change: e => store.set({ ghost: e.target.checked }) } }), 'Montrer ce qui est masqué'));
}
