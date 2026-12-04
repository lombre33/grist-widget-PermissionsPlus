// La barre du bas : une phrase d'état, les boutons des panneaux (« Qui voit quoi », « Règles d'accès »), « Annuler le dernier », « Refaire » et « Valider ».
// Un seul compteur partout : le nombre de changements (js/app/actions/changes.js), le même que dans « Valider (n) » et dans le volet d'impact avant validation.
import { h } from '../../../kit/js/dom.js';
import { icon } from '../parts/icons.js';
import { changesText } from '../../app/actions/changes.js';
import { withTip } from '../parts/tips.js';
import { lintButton } from '../review/lint-panel.js';

// Sans changement, la phrase dit le geste (l'état se lit dans « Valider », éteint) : c'est la seule consigne qui reste à l'écran une fois la bande « Premiers pas » fermée.
const DEFAULT_STATUS = 'Survolez un élément pour agir.';
const DEFAULT_WHY = 'Survolez un élément du faux Grist et cliquez sur une icône pour poser une règle.';

// « Abandonner » (le brouillon) : tout le brouillon d'un coup (« Annuler le dernier » défait un seul changement). Il n'existe que s'il y a un brouillon, et vit ici, à côté de la phrase qui le
// compte : dans la barre du haut il faisait sauter la mise en page (une rangée de plus) au premier changement posé. Un seul mot, pour que la phrase et le geste tiennent sur la même ligne.
const discardButton = actions =>
  h(
    'button',
    {
      type: 'button',
      class: 'lk',
      id: 'pp-discard',
      title: "Abandonner le brouillon : retire tous les changements d'un coup (« Annuler le dernier » les défait un par un)",
      'aria-label': 'Abandonner le brouillon',
      on: { click: () => actions.discard() },
    },
    'Abandonner',
  );

// La phrase d'état : le message en cours (avec ses gestes éventuels : { label, run }) ou, à défaut, où en est le brouillon.
function statusLine(store, actions, count) {
  const { notice } = store.state;
  const dirty = store.isDirty();
  if (notice) {
    return h(
      'p',
      { class: `status ${notice.kind || ''}`, role: 'status', 'aria-live': 'polite' },
      notice.text,
      ...(notice.actions || []).map(a => h('button', { type: 'button', class: 'lk', on: { click: a.run } }, a.label)),
      h('button', { type: 'button', class: 'lk', on: { click: () => store.set({ notice: null }) } }, 'Fermer'),
      dirty ? discardButton(actions) : null,
    );
  }
  const waiting = count ? `${changesText(count)} en attente.` : 'Changements en attente.';
  return h(
    'p',
    withTip(
      { class: 'status', role: 'status', 'aria-live': 'polite' },
      dirty ? "Ouvrez « Règles d'accès » pour les relire, puis « Valider »." : DEFAULT_WHY,
    ),
    dirty ? waiting : DEFAULT_STATUS,
    dirty ? discardButton(actions) : null,
  );
}

// Les deux boutons qui ouvrent un panneau à droite du faux Grist.
function panelButtons(store) {
  const { state } = store;
  return [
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
  ];
}

// Un bouton d'historique du brouillon : icône et texte (le texte est dit aux lecteurs d'écran et au survol).
// Éteint, il dit pourquoi dans son info-bulle (`why`) : rien à défaire, ou rien à refaire.
function historyButton({ id, name, title, why, enabled, run }) {
  return h(
    'button',
    { type: 'button', id, disabled: !enabled, title: enabled ? title : why, 'aria-label': enabled ? name : `${name} : ${why}`, on: { click: run } },
    icon(id === 'pp-undo' ? 'undo' : 'redo', { size: 14 }),
    h('span', { class: 't' }, name),
  );
}

function validateButton(store, actions, { check, count }) {
  const { state } = store;
  const canApply = store.canApply();
  return h(
    'button',
    {
      type: 'button',
      class: 'primary',
      id: 'pp-validate',
      disabled: !store.isDirty() || check.errors.length > 0 || state.busy || !canApply,
      'aria-expanded': String(Boolean(state.impactOpen)),
      'aria-controls': 'pp-impact',
      title: canApply
        ? 'Voir ce que ces changements modifient pour chacun, puis appliquer.'
        : 'Seul un propriétaire peut appliquer des règles.',
      on: { click: () => actions.validate() },
    },
    count ? `Valider (${count})` : 'Valider',
  );
}

// `changes` : la liste des changements (changeList). `points` : les points de la relecture de sécurité (js/acl/review/lint.js).
export function renderBottomBar(store, actions, check, changes, points = []) {
  return h(
    'footer',
    { class: 'bot' },
    statusLine(store, actions, changes.length),
    store.lintAvailable() ? lintButton(store, points) : null,
    ...panelButtons(store),
    historyButton({
      id: 'pp-undo',
      name: 'Annuler le dernier',
      title: 'Défait le dernier changement du brouillon',
      why: "Rien à annuler : aucun changement n'a encore été posé au brouillon.",
      enabled: store.canUndo(),
      run: () => store.undo(),
    }),
    historyButton({
      id: 'pp-redo',
      name: 'Refaire',
      title: "Refait le changement qu'on vient d'annuler",
      why: "Rien à refaire : aucun changement n'a été annulé.",
      enabled: store.canRedo(),
      run: () => store.redo(),
    }),
    validateButton(store, actions, { check, count: changes.length }),
  );
}
