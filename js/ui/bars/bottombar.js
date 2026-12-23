// La barre du bas, toujours sur une ligne (bar-fit.js) : le compte des changements en attente, les boutons des panneaux (« Qui voit quoi », « Règles d'accès »), « Annuler le dernier »,
// « Refaire » et « Valider ». Un message (réussite, refus, « Valider » éteint) s'ouvre dans une bulle au-dessus d'elle : il ne pousse jamais le contenu.
// Un seul compteur partout : le nombre de changements (js/app/actions/changes.js), le même que dans « Valider (n) » et dans le volet d'impact avant validation.
import { wholeText } from '../../acl/words/details.js';
import { h } from '../../../kit/js/dom.js';
import { icon } from '../parts/icons.js';
import { FIXES } from '../../app/actions/actions.js';
import { blockedBy, shortReason } from '../../app/state/role.js';
import { changesText } from '../../app/actions/changes.js';
import { closeButton, longText, twoWords } from '../parts/basics.js';
import { withTip } from '../parts/tips.js';
import { lintButton } from '../review/lint-panel.js';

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

// Le geste qui lève l'obstacle (« Réparer », « Annuler le dernier »), à côté de la raison.
const fixButton = (store, why) => {
  const fix = FIXES[why.fix];
  return fix ? h('button', { type: 'button', class: 'lk', id: 'pp-blocked-fix', on: { click: () => fix.run(store) } }, fix.label) : null;
};

// Le message en cours, dans une bulle au-dessus de la barre : un titre éventuel, la phrase, les gestes proposés ({ label, run }) et « Fermer ». Elle reste tant qu'on ne la ferme pas.
function noticeBubble(store) {
  const { notice } = store.state;
  if (!notice) return null;
  const act = (label, run) => h('button', { type: 'button', class: 'lk', on: { click: run } }, label);
  return h(
    'div',
    { class: `status ${notice.kind || ''}`.trim(), id: 'pp-notice', role: 'status', 'aria-live': 'polite' },
    notice.title ? h('b', {}, notice.title) : null,
    longText(notice.text),
    h(
      'span',
      { class: 'acts' },
      (notice.actions || []).map(a => act(a.label, a.run)),
      closeButton(() => store.set({ notice: null })),
    ),
  );
}

// Où en est le brouillon : rien sans changement, sinon le compte, pourquoi « Valider » est éteint s'il l'est, et « Abandonner ». Quand la place manque, la raison et son geste passent derrière
// « Pourquoi… », qui les redit en entier dans la bulle.
function pendingLine(store, actions, count, why) {
  if (!store.isDirty()) return h('p', { class: 'pending', id: 'pp-status', role: 'status' });
  const waiting = count ? `${changesText(count)} en attente.` : 'Changements en attente.';
  return h(
    'div',
    { class: 'pending', role: 'status' },
    h(
      'span',
      withTip(
        { class: 'count', id: 'pp-status' },
        why ? `« Valider » est éteint : ${wholeText(why.text)}` : "Ouvrez « Règles d'accès » pour les relire, puis « Valider ».",
      ),
      waiting,
    ),
    why ? h('span', { class: 'off', id: 'pp-blocked-why' }, `« Valider » est éteint : ${shortReason(why)}.`) : null,
    why ? fixButton(store, why) : null,
    why
      ? h(
          'button',
          {
            type: 'button',
            class: 'lk',
            id: 'pp-blocked-ask',
            'aria-label': 'Pourquoi « Valider » est éteint',
            on: { click: () => actions.explainBlocked(why) },
          },
          twoWords('Pourquoi « Valider » est éteint', 'Pourquoi ?'),
        )
      : null,
    discardButton(actions),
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
        'aria-label': 'Qui voit quoi',
        title: "Tous les types d'utilisateurs d'un coup d'œil : qui voit et modifie quoi, avec le brouillon",
        on: { click: () => store.set({ matrixOpen: !state.matrixOpen, matrixCell: null }) },
      },
      icon('grid', { size: 14 }),
      h('span', { class: 't' }, 'Qui voit quoi'),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'rules',
        id: 'pp-open-rules',
        'aria-expanded': String(state.rulesOpen),
        'aria-controls': 'pp-rules',
        'aria-label': "Règles d'accès",
        on: { click: () => store.set({ rulesOpen: !state.rulesOpen }) },
      },
      twoWords("Règles d'accès", 'Règles'),
      h('span', { class: state.rulesOpen ? 'chev open' : 'chev' }, icon('chevron', { size: 14 })),
    ),
  ];
}

// Un bouton d'historique du brouillon : icône et texte (le texte est dit aux lecteurs d'écran et au survol).
// Éteint, il dit pourquoi dans son info-bulle (`why`) : rien à défaire, ou rien à refaire.
function historyButton({ id, name, title, why, enabled, run }) {
  return h(
    'button',
    {
      type: 'button',
      id,
      disabled: !enabled,
      title: enabled ? title : why,
      'aria-label': enabled ? name : `${name} : ${why}`,
      on: { click: run },
    },
    icon(id === 'pp-undo' ? 'undo' : 'redo', { size: 14 }),
    h('span', { class: 't' }, name),
  );
}

// « Valider ». Sans changement, il est éteint pour de bon (rien à valider). Avec un changement, un obstacle ne l'éteint jamais en silence : le bouton reste cliquable (aria-disabled), la
// barre dit la raison et le geste qui la lève, et un clic le redit en entier.
function validateButton(store, actions, { why, count }) {
  const { state } = store;
  const dirty = store.isDirty();
  let title = 'Voir ce que ces changements modifient pour chacun, puis appliquer.';
  if (!dirty) title = "Rien à valider : posez d'abord un changement (survolez un élément du faux Grist).";
  if (why) title = `« Valider » est éteint : ${wholeText(why.text)}`;
  return h(
    'button',
    {
      type: 'button',
      class: why ? 'primary blocked' : 'primary',
      id: 'pp-validate',
      disabled: !dirty,
      'aria-disabled': why ? 'true' : null,
      'aria-describedby': why ? 'pp-blocked-why' : null,
      'aria-expanded': String(Boolean(state.impactOpen)),
      'aria-controls': 'pp-impact',
      title,
      on: { click: () => (why ? actions.explainBlocked(why) : actions.validate()) },
    },
    count ? `Valider (${count})` : 'Valider',
  );
}

// `changes` : la liste des changements (changeList). `points` : les points de la relecture de sécurité (js/acl/review/lint.js).
export function renderBottomBar(store, actions, check, changes, points = []) {
  const why = blockedBy(store, check);
  return h(
    'footer',
    { class: 'bot' },
    noticeBubble(store),
    pendingLine(store, actions, changes.length, why),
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
    validateButton(store, actions, { why, count: changes.length }),
  );
}
