// La structure du document (tables, colonnes, formules, pages) : qui peut la changer, lu dans les règles du document, et ce que ça change pour les gens.
// Un bouton dans la ligne des étapes dit l'état (« ouverte aux éditeurs », « réservée aux propriétaires ») ; il ouvre un volet qui écrit les conséquences et
// propose de réserver la structure aux propriétaires (ou de la rouvrir). Rien ne change dans le document avant « Valider » (un choix du brouillon, annulable).
import { h } from '../../kit/js/dom.js';
import { icon } from './icons.js';
import { STRUCTURE_MEMO, hasReadLimits, structureImpacts, structureLabel } from '../acl/structure.js';
import { STORAGE_MEMO } from '../app/storage.js';
import { helpLink } from './help.js';

// Le bouton de la ligne des étapes : l'état de la structure, tel qu'il sera après « Valider ».
export function structureButton(store) {
  const { saved, next } = store.structure();
  const changed = saved.locked !== next.locked;
  const open = store.state.structureOpen;
  return h('button', {
    type: 'button', class: `step struct ${next.editors === 'allow' ? 'is-open' : next.editors === 'deny' ? 'is-locked' : ''}`, id: 'pp-structure', 'aria-expanded': String(Boolean(open)),
    title: 'Qui peut changer la structure du document (tables, colonnes, formules, pages) : ce que ça change pour les gens',
    on: { click: () => store.set({ structureOpen: !open }) },
  }, h('b', {}, icon('lock', { size: 12 })), h('span', {}, 'Structure : ', h('em', {}, structureLabel(next)), changed ? ' (au brouillon)' : ''));
}

export function renderStructurePanel(store) {
  const { saved, next } = store.structure();
  const model = store.effectiveModel();
  const notes = structureImpacts(next, { readLimits: hasReadLimits(model, [STORAGE_MEMO, STRUCTURE_MEMO]), storage: store.storage.exists });
  const changed = saved.locked !== next.locked;
  const lock = next.editors !== 'deny';
  const rule = next.standard || (store.state.draft.structure === 'lock' ? { id: null } : null);
  return h('section', { class: 'spanel', id: 'pp-structure-panel', 'aria-label': 'Structure du document' },
    h('div', { class: 'uph' }, h('h3', {}, 'Structure du document : qui peut changer les tables, les colonnes, les formules et les pages ?'),
      h('button', { type: 'button', class: 'lk', on: { click: () => store.set({ structureOpen: false }) } }, 'Fermer')),
    h('p', { class: 'sstate' }, 'Dans le document aujourd\'hui : ', h('b', {}, `structure ${structureLabel(saved)}`),
      changed ? [' · après « Valider » : ', h('b', {}, `structure ${structureLabel(next)}`)] : null),
    h('ul', { class: 'snotes' }, notes.map(n => h('li', { class: `fnote ${n.kind}` }, n.text))),
    h('p', { class: 'shelp' }, 'Pourquoi cela compte : ', helpLink('les pièges des permissions avancées (tutoriel)', 'permissions.html#pieges')),
    h('div', { class: 'sact' },
      h('button', { type: 'button', class: 'btn', id: 'pp-structure-toggle', on: { click: () => store.setStructureLock(lock) } }, icon('lock', { size: 14 }),
        lock ? 'Réserver la structure aux propriétaires' : 'Rouvrir la structure aux éditeurs'),
      h('small', {}, rule || !lock ? 'Rien ne change dans le document avant « Valider » ; « Annuler » défait ce choix.' : 'Pose la règle « user.Access != OWNER → -S » sur tout le document ; rien ne change avant « Valider ».')));
}
