// La structure du document (tables, colonnes, formules, pages) : qui peut la changer, lu dans les règles du document, et ce que ça change pour les gens.
// Un bouton dans la ligne des étapes dit l'état (« ouverte aux éditeurs », « réservée aux propriétaires ») ; il ouvre un volet qui écrit les conséquences et
// propose de réserver la structure aux propriétaires (ou de la rouvrir). Rien ne change dans le document avant « Valider » (un choix du brouillon, annulable).
import { h } from '../../../kit/js/dom.js';
import { icon } from '../parts/icons.js';
import { STRUCTURE_MEMO, hasReadLimits, structureHeadline, structureImpacts, structureLabel } from '../../acl/rules/structure.js';
import { STORAGE_MEMO } from '../../app/actions/storage.js';
import { WORDS, helpLink } from '../parts/basics.js';
import { tipMark } from '../parts/tips.js';

// Le bouton de la ligne des étapes : l'état de la structure, tel qu'il sera après « Valider ».
export function structureButton(store, { risk = false } = {}) {
  const { saved, next } = store.structure();
  const changed = saved.locked !== next.locked;
  const open = store.state.structureOpen;
  return h(
    'button',
    {
      type: 'button',
      class: `step struct ${next.editors === 'allow' ? (risk ? 'is-risk' : 'is-open') : next.editors === 'deny' ? 'is-locked' : ''}`,
      id: 'pp-structure',
      'aria-expanded': String(Boolean(open)),
      title: risk
        ? 'Les éditeurs peuvent changer la structure, donc écrire une formule qui lit ce que vos règles leur cachent : cliquez pour voir pourquoi.'
        : 'Qui peut changer la structure du document (tables, colonnes, formules, pages) : ce que ça change pour les gens',
      on: { click: () => store.set({ structureOpen: !open }) },
    },
    h('b', {}, icon(risk ? 'alert' : 'lock', { size: 12 })),
    h('span', {}, 'Structure', h('span', { class: 'st-now' }, ' : ', h('em', {}, structureLabel(next)), changed ? ' (au brouillon)' : '')), // l'état se cache quand la barre manque de place
  );
}

export function renderStructurePanel(store) {
  const { saved, next } = store.structure();
  const model = store.effectiveModel();
  const around = { readLimits: hasReadLimits(model, [STORAGE_MEMO, STRUCTURE_MEMO]), storage: store.storage.exists };
  const notes = structureImpacts(next, around);
  const headline = structureHeadline(next, around);
  const changed = saved.locked !== next.locked;
  const lock = next.editors !== 'deny';
  const rule = next.standard || (store.state.draft.structure === 'lock' ? { id: null } : null);
  return h(
    'section',
    { class: 'spanel', id: 'pp-structure-panel', 'aria-label': 'Structure du document' },
    h(
      'div',
      { class: 'uph' },
      h(
        'h3',
        {},
        'Structure du document',
        tipMark('Tables, colonnes, formules et pages : qui peut les changer, et ce que ça change pour les gens.'),
      ),
      h('button', { type: 'button', class: 'lk', on: { click: () => store.set({ structureOpen: false }) } }, WORDS.close),
    ),
    h(
      'p',
      { class: 'sstate' },
      "Aujourd'hui : ",
      h('b', {}, `structure ${structureLabel(saved)}`),
      changed ? [' · après « Valider » : ', h('b', {}, `structure ${structureLabel(next)}`)] : null,
    ),
    h('p', { class: `fnote ${headline.kind}`, id: 'pp-structure-headline' }, headline.text),
    h(
      'details',
      { class: 'swhy' },
      h('summary', {}, 'Le détail'),
      h(
        'ul',
        { class: 'snotes' },
        notes.map(n => h('li', { class: `fnote ${n.kind}` }, n.text)),
      ),
      h('p', { class: 'shelp' }, helpLink('Pourquoi cela compte : les pièges des permissions avancées', 'permissions.html#pieges')),
    ),
    h(
      'div',
      { class: 'sact' },
      h(
        'button',
        { type: 'button', class: 'btn', id: 'pp-structure-toggle', on: { click: () => store.setStructureLock(lock) } },
        icon('lock', { size: 14 }),
        lock ? 'Réserver la structure aux propriétaires' : 'Rouvrir la structure aux éditeurs',
      ),
      h(
        'small',
        { title: rule || !lock ? '« Annuler » défait ce choix.' : 'Pose la règle « user.Access != OWNER → -S » sur tout le document.' },
        'Rien ne change avant « Valider ».',
      ),
    ),
  );
}
