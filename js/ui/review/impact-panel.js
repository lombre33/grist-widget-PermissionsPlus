// L'impact avant validation : ce que « Valider » change, et pour qui. Un volet à droite du faux Grist, qui remplace l'ancienne fenêtre de confirmation : les changements en phrases,
// ce qui s'ouvre (à relire avant d'appliquer), ce qui se ferme, qui n'est pas touché, un export, et le bouton qui applique (avec sauvegarde ; « Autres options… » mène au choix sans sauvegarde).
// Les lignes sont courtes : le détail (les phrases de l'entrée, les noms des personnes) est dans l'info-bulle et lu par les lecteurs d'écran.
import { h } from '../../../kit/js/dom.js';
import { changeLines, changesText } from '../../app/actions/changes.js';
import { NOTE_MAX } from '../../app/actions/backups.js';
import { reportRows, toMarkdown, toTsv } from '../../app/actions/impact-report.js';
import { impactGroup, impactStrip, untouchedNote } from './impact-entries.js';
import { listed, partialTablesText, quoted } from '../../acl/words/wording.js';
import { ROW_LIMIT } from '../../app/state/store-load.js';
import { WORDS, longText } from '../parts/basics.js';
import { exportMenu, today } from '../parts/export-menu.js';
import { withTip } from '../parts/tips.js';

const SAVE_TIP =
  "Vos règles actuelles sont sauvegardées avant d'appliquer : vous pourrez revenir en arrière. Grist rechargera ensuite le document.";
const NOTE_TIP =
  "Quelques mots, comme le message d'un commit : ils servent de titre à la sauvegarde (onglet « Sauvegardes et modèles »), à côté de la liste des changements. Facultatif.";
const COUNT_TIP =
  'Lit les lignes de chaque table pour dire combien de lignes chacun voit en plus ou en moins (peut ralentir sur un gros document).';

const EXPORT_WORDS = {
  summary: 'Garder ce rapport : copier en texte pour un tableur, ou en Markdown',
  group: 'Exporter le rapport',
  titles: {
    tsv: "Une ligne par changement d'accès, séparée par des tabulations",
    md: 'Un compte rendu lisible, à garder avec la décision',
  },
  copied: { tsv: 'Rapport copié : collez-le dans un tableur.', md: 'Rapport copié en Markdown.' },
  refused: "Grist n'a pas permis de copier : le rapport est affiché plus bas, sélectionnez-le et copiez-le à la main.",
};

const note = (cls, ...children) => h('p', { class: `fnote ${cls}` }, ...children);
// Une table plus longue que ce que le widget lit : le dire, pour que les nombres de lignes ne passent pas pour ceux du document entier.
const partialTables = state => {
  const text = partialTablesText(state.rowTotals, ROW_LIMIT);
  return text ? note('muted', text) : null;
};
// Les tables dont on ne dit pas le nombre de lignes : une règle du document en cache déjà aux propriétaires, et Grist ne les montre alors pas non plus au widget (qui lit comme un propriétaire).
const uncountedNote = ({ uncounted }) =>
  uncounted.length
    ? h(
        'p',
        { class: 'fnote muted', id: 'pp-impact-uncounted' },
        `Les lignes de ${uncounted.length > 3 ? `${uncounted.length} tables` : listed(quoted(uncounted))} ne sont pas comptées : une règle du document les cache déjà aux propriétaires, et Grist ne les montre pas non plus à ce widget.`,
      )
    : null;
const linkButton = (id, label, run, extra = {}) => h('button', { type: 'button', class: 'lk', id, on: { click: run }, ...extra }, label);

// La description de la sauvegarde : une ligne, gardée dans l'état à chaque frappe (sans redessiner : le champ garde son point d'insertion).
function noteField(store) {
  return h(
    'label',
    { class: 'imp-note', title: NOTE_TIP },
    h('span', {}, 'Décrire ce changement'),
    h('input', {
      type: 'text',
      id: 'pp-impact-note',
      maxlength: NOTE_MAX,
      autocomplete: 'off',
      placeholder: 'Ex. : les stagiaires ne voient plus le budget',
      value: store.state.saveNote,
      on: {
        input: e => {
          store.state.saveNote = e.target.value;
        },
      },
    }),
  );
}

// Le titre, l'export et la phrase qui dit qu'une sauvegarde précède l'application.
function header(store, impact, list) {
  return [
    h(
      'div',
      { class: 'uph' },
      h(
        'h3',
        { title: "Ce que les règles du brouillon changent par rapport à celles du document, pour chaque type d'utilisateur" },
        'Avant de valider : ce qui change pour qui',
      ),
      exportMenu(store, {
        id: 'pp-impact',
        words: EXPORT_WORDS,
        fallback: true,
        textOf: format => (format === 'md' ? toMarkdown(impact, { changes: list, date: today() }) : toTsv(reportRows(impact))),
      }),
    ),
    h(
      'p',
      { class: 'imp-sub', ...withTip({}, SAVE_TIP) },
      "Pour tous les types d'utilisateurs, pas seulement celui que vous regardez. Une sauvegarde est faite avant d'appliquer.",
    ),
    noteField(store),
  ];
}

// Les mentions sous les groupes : ce qui bloque, ce qu'on ne sait pas dire, ce qui reste à relire.
function notes(store, actions, { impact, check, toCheck }) {
  const { state } = store;
  const { people } = impact;
  const hidden = people.total - people.untouched.length - people.touched.length;
  const countRows = linkButton('pp-impact-count', state.loading ? 'Lecture…' : 'Compter les lignes', () => actions.countRows(), {
    disabled: state.loading,
    title: COUNT_TIP,
  });
  return [
    check.errors.length ? h('div', { class: 'fnote bad', role: 'alert' }, longText(check.errors[0])) : null,
    ...(check.repairs || []).map(text => h('p', { class: 'fnote warn', id: 'pp-impact-repair' }, text)),
    impact.failed
      ? h(
          'p',
          { class: 'fnote warn', role: 'alert' },
          `L'impact n'a pas pu être calculé (${impact.failed}). Les changements restent ceux de la liste ci-dessus.`,
        )
      : null,
    !impact.entries.length && store.isDirty() && !impact.failed
      ? h('p', { class: 'fnote good', id: 'pp-impact-none' }, 'Aucun accès ne change pour personne.')
      : null,
    impactGroup(
      'opens',
      impact.entries.filter(e => e.kind === 'opens'),
    ),
    impactGroup(
      'closes',
      impact.entries.filter(e => e.kind === 'closes'),
    ),
    impact.rowsUnknown && !store.rowsCounted()
      ? h('p', { class: 'fnote muted', id: 'pp-impact-rows' }, 'Un accès dépend des lignes. ', countRows)
      : null,
    untouchedNote(impact),
    uncountedNote(impact),
    partialTables(state),
    people.capped ? note('muted', `Les ${hidden} dernières personnes de la table ne sont pas comparées une à une.`) : null,
    state.impactText
      ? h('textarea', { class: 'imp-fallback', readonly: true, rows: 5, 'aria-label': 'Le rapport, à copier à la main' }, state.impactText)
      : null,
    toCheck
      ? note(
          'warn',
          `${toCheck} point${toCheck > 1 ? 's' : ''} à vérifier. `,
          linkButton('pp-impact-lint', 'Voir la relecture', () => store.set({ lintOpen: true })),
        )
      : null,
  ];
}

// « J'ai relu » (quand un accès s'élargit), le retour aux règles et les boutons qui appliquent.
function footer(store, actions, { impact, count, blocked, ready }) {
  const ack = h(
    'label',
    { class: 'imp-ack' },
    h('input', {
      type: 'checkbox',
      id: 'pp-impact-ack',
      checked: ready,
      on: { change: e => store.acknowledgeImpact(impact, e.target.checked) },
    }),
    h('span', {}, impact.opens > 1 ? `J'ai relu les ${impact.opens} accès élargis` : "J'ai relu l'accès élargi"),
  );
  return h(
    'div',
    { class: 'imp-foot' },
    impact.opens ? ack : null,
    h('span', { class: 'sp' }),
    h(
      'button',
      {
        type: 'button',
        class: 'btn',
        id: 'pp-impact-back',
        title: 'Ne rien appliquer et revenir aux règles',
        on: { click: () => store.set({ impactOpen: false, rulesOpen: true }) },
      },
      WORDS.cancel,
    ),
    h(
      'button',
      { type: 'button', class: 'lk', id: 'pp-impact-options', disabled: blocked || !ready, on: { click: () => actions.applyOptions() } },
      'Autres options…',
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'btn primary',
        id: 'pp-impact-apply',
        disabled: blocked || !ready,
        title: !ready ? "Cochez « J'ai relu » : un accès s'élargit." : null,
        on: { click: () => actions.apply(true) },
      },
      count ? `Appliquer ${changesText(count)}` : 'Appliquer',
    ),
  );
}

// La table des personnes d'où vient « 6 sur 9 personnes » : son nom et le rôle sous lequel chacune est comparée.
function peopleSource(store) {
  const people = store.people();
  return people ? { table: people.tableId, role: store.state.groupRole } : null;
}

// `list` : les changements (changeList) ; `check` : { errors, warnings } de checkBeforeApply ; `toCheck` : le nombre de points de la relecture de sécurité à relire.
export function renderImpactPanel(store, actions, { impact, list, check, toCheck }) {
  const { state } = store;
  const ready = store.impactAcknowledged(impact);
  const blocked = !store.isDirty() || check.errors.length > 0 || state.busy || !store.canApply();
  const count = list.length;
  const changes = h(
    'details',
    { class: 'imp-changes', id: 'pp-impact-changes' },
    h('summary', {}, count > 1 ? `Voir les ${changesText(count)}` : 'Voir le changement'),
    h('pre', {}, changeLines(list, 20)),
  );
  return h(
    'section',
    { class: 'spanel impactp', id: 'pp-impact', 'aria-label': 'Impact avant validation' },
    ...header(store, impact, list),
    impactStrip(impact, count, peopleSource(store)),
    count ? changes : null,
    ...notes(store, actions, { impact, check, toCheck }),
    footer(store, actions, { impact, count, blocked, ready }),
  );
}
