// La barre du bas : une phrase d'état, les boutons des panneaux (« Qui voit quoi », « Règles d'accès »), « Annuler le dernier », « Refaire » et « Valider ».
// Un seul compteur partout : le nombre de changements (js/app/changes.js), le même que dans « Valider (n) » et dans le volet d'impact avant validation.
import { h } from '../../kit/js/dom.js';
import { icon } from './icons.js';
import { changesText } from '../app/changes.js';
import { withTip } from './tips.js';
import { lintButton } from './lint-panel.js';

const DEFAULT_STATUS = 'Aucun changement.';
const DEFAULT_WHY = 'Survolez un élément du faux Grist et cliquez sur une icône pour poser une règle.';

// `changes` : la liste des changements (changeList). Un message (`state.notice`) peut porter des gestes : { label, run }.
// `points` : les points de la relecture de sécurité (js/acl/lint.js).
export function renderBottomBar(store, actions, check, changes, points = []) {
  const { state } = store;
  const dirty = store.isDirty();
  const n = changes.length;
  const canApply = store.canApply();
  const notice = state.notice;
  const status = notice
    ? h(
        'p',
        { class: `status ${notice.kind || ''}`, role: 'status', 'aria-live': 'polite' },
        notice.text,
        ...(notice.actions || []).map(a => h('button', { type: 'button', class: 'lk', on: { click: a.run } }, a.label)),
        h('button', { type: 'button', class: 'lk', on: { click: () => store.set({ notice: null }) } }, 'Fermer'),
      )
    : h(
        'p',
        withTip(
          { class: 'status', role: 'status', 'aria-live': 'polite' },
          dirty ? "Ouvrez « Règles d'accès » pour les relire, puis « Valider »." : DEFAULT_WHY,
        ),
        dirty ? (n ? `${changesText(n)} en attente.` : 'Changements en attente.') : DEFAULT_STATUS,
      );
  return h(
    'footer',
    { class: 'bot' },
    status,
    store.lintAvailable() ? lintButton(store, points) : null,
    h(
      'button',
      {
        type: 'button',
        class: 'rules',
        id: 'pp-open-matrix',
        'aria-expanded': String(Boolean(state.matrixOpen)),
        'aria-controls': 'pp-matrix',
        title: "Tous les types d'utilisateurs d'un coup d'œil : qui voit et modifie quoi, avec le brouillon",
        on: { click: () => store.set({ matrixOpen: !state.matrixOpen, matrixCell: null }) },
      },
      icon('grid', { size: 14 }),
      'Qui voit quoi',
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'rules',
        id: 'pp-open-rules',
        'aria-expanded': String(state.rulesOpen),
        'aria-controls': 'pp-rules',
        on: { click: () => store.set({ rulesOpen: !state.rulesOpen }) },
      },
      "Règles d'accès",
      h('span', { class: state.rulesOpen ? 'chev open' : 'chev' }, icon('chevron', { size: 14 })),
    ),
    h(
      'button',
      {
        type: 'button',
        id: 'pp-undo',
        disabled: !store.canUndo(),
        title: 'Défait le dernier changement du brouillon',
        'aria-label': 'Annuler le dernier',
        on: { click: () => store.undo() },
      },
      icon('undo', { size: 14 }),
      h('span', { class: 't' }, 'Annuler le dernier'),
    ),
    h(
      'button',
      {
        type: 'button',
        id: 'pp-redo',
        disabled: !store.canRedo(),
        title: "Refait le changement qu'on vient d'annuler",
        'aria-label': 'Refaire',
        on: { click: () => store.redo() },
      },
      icon('redo', { size: 14 }),
      h('span', { class: 't' }, 'Refaire'),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'primary',
        id: 'pp-validate',
        disabled: !dirty || check.errors.length > 0 || state.busy || !canApply,
        'aria-expanded': String(Boolean(state.impactOpen)),
        'aria-controls': 'pp-impact',
        title: canApply
          ? 'Voir ce que ces changements modifient pour chacun, puis appliquer.'
          : 'Seul un propriétaire peut appliquer des règles.',
        on: { click: () => actions.validate() },
      },
      n ? `Valider (${n})` : 'Valider',
    ),
  );
}
