// La barre du bas : une phrase d'état, le bouton qui déplie le panneau « Règles d'accès », Annuler, Rétablir et Valider.
import { h } from '../../kit/js/dom.js';
import { icon } from './icons.js';
import { summaryText } from './rules-panel.js';
import { lintButton } from './lint-panel.js';

const DEFAULT_STATUS = 'Aucun changement.';
const DEFAULT_WHY = 'Survolez un élément du faux Grist et cliquez sur une icône pour poser une règle.';

export function renderBottomBar(store, actions, check, counts, points = []) {
  const { state } = store;
  const dirty = store.isDirty();
  const changes = counts.new + counts.mod + counts.del;
  const n = changes + (state.draft.link ? 1 : 0);
  const status = state.notice
    ? h('p', { class: `status ${state.notice.kind || ''}`, role: 'status', 'aria-live': 'polite' }, state.notice.text, h('button', { type: 'button', class: 'lk', on: { click: () => store.set({ notice: null }) } }, 'Fermer'))
    : h('p', { class: 'status', role: 'status', 'aria-live': 'polite', title: dirty ? 'Ouvrez « Règles d\'accès » pour les relire, puis « Valider ».' : DEFAULT_WHY }, dirty
      ? (changes ? `${summaryText({ ...counts, keep: 0 })} en attente.` : 'Changements en attente.')
      : DEFAULT_STATUS);
  const label = changes ? `Règles d'accès : ${summaryText(counts)}` : `Règles d'accès : ${counts.keep} existante${counts.keep > 1 ? 's' : ''}`;
  return h('footer', { class: 'bot' }, status, lintButton(store, points),
    h('button', { type: 'button', class: 'rules', id: 'pp-open-rules', 'aria-expanded': String(state.rulesOpen), 'aria-controls': 'pp-rules', on: { click: () => store.set({ rulesOpen: !state.rulesOpen }) } },
      label, h('span', { class: state.rulesOpen ? 'chev open' : 'chev' }, icon('chevron', { size: 14 }))),
    h('button', { type: 'button', id: 'pp-undo', disabled: !store.canUndo(), 'aria-label': 'Annuler le dernier changement', on: { click: () => store.undo() } }, icon('undo', { size: 14 }), 'Annuler'),
    h('button', { type: 'button', id: 'pp-redo', disabled: !store.canRedo(), 'aria-label': 'Rétablir le changement annulé', on: { click: () => store.redo() } }, icon('redo', { size: 14 }), 'Rétablir'),
    h('button', { type: 'button', class: 'primary', id: 'pp-validate', disabled: !dirty || check.errors.length > 0 || state.busy, on: { click: () => actions.validate() } }, n ? `Valider (${n})` : 'Valider'));
}
