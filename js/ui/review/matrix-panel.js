// « Qui voit quoi » : tous les types d'utilisateurs d'un coup d'œil. Un volet à droite du faux Grist avec une grille (une ligne par table, par page, puis la structure ; une colonne
// par type d'utilisateur, et par personne si on le demande) calculée avec les règles du document et le brouillon. Une case se touche : le détail s'écrit dessous, avec le geste
// « Voir comme ce type », qui ramène au faux Grist. L'export copie la grille (tabulations pour un tableur, ou Markdown).
import { h } from '../../../kit/js/dom.js';
import { matrixMarkdown, matrixRows, toTsv } from '../../app/actions/impact-report.js';
import { partialTablesText, plural } from '../../acl/words/wording.js';
import { ROW_LIMIT } from '../../app/state/store-load.js';
import { WORDS } from '../parts/basics.js';
import { exportMenu, today } from '../parts/export-menu.js';
import { icon } from '../parts/icons.js';
import { columnsMenu } from './matrix-columns.js';
import { matrixTable } from './matrix-grid.js';

const EXPORT_WORDS = {
  summary: 'Garder cette grille : copier en texte pour un tableur, ou en Markdown',
  group: 'Exporter la grille',
  titles: { tsv: 'Une ligne par table, par page, séparée par des tabulations', md: 'Un tableau Markdown, à garder avec les décisions' },
  copied: { tsv: 'Grille copiée : collez-la dans un tableur.', md: 'Grille copiée en Markdown.' },
  refused: "Grist n'a pas permis de copier : copiez la grille à la main.",
};

const STRUCTURE_SAYS = {
  Réservée: 'Ne peut changer ni les tables, ni les colonnes, ni les formules, ni les pages.',
  Ouverte: "Peut changer les tables, les colonnes, les formules et les pages (et donc lire ce qu'on lui cache).",
};

// Le titre et les phrases de la case touchée, selon ce qu'elle dit : une table, une page ou la structure.
function cellDetail(picked, matrix, index) {
  if (picked.key.startsWith('t|')) {
    const cell = matrix.tables.find(t => `t|${t.tableId}` === picked.key).cells[index];
    return { head: `${cell.label}${cell.sub ? ` (${cell.sub})` : ''}`, lines: cell.detail };
  }
  if (picked.key.startsWith('p|')) {
    const cell = matrix.pages.find(p => `p|${p.viewId}` === picked.key).cells[index];
    const why = `La page disparaît parce que la table « ${cell.because} » est fermée à ce type d'utilisateur.`;
    return { head: cell.visible ? 'Visible' : 'Cachée', lines: [cell.visible ? 'Toutes les tables de la page sont lisibles.' : why] };
  }
  const cell = matrix.structure[index];
  return { head: cell.label, lines: [STRUCTURE_SAYS[cell.label] || "Dépend d'une condition."] };
}

// Le détail de la case touchée : qui, où, ce que la personne obtient, et le geste qui ramène au faux Grist vu par ce type.
function detail(store, matrix) {
  const picked = store.state.matrixCell;
  const index = picked ? matrix.subjects.findIndex(s => s.id === picked.subject) : -1;
  if (index < 0) return h('p', { class: 'fnote muted', id: 'pp-matrix-hint' }, 'Touchez une case pour lire ce que cette personne obtient.');
  const subject = matrix.subjects[index];
  const { head, lines } = cellDetail(picked, matrix, index);
  const seeAs = () =>
    store.set({
      persona: { ...subject.persona },
      matrixOpen: false,
      matrixCell: null,
      selected: picked.target || store.state.selected,
      cell: null,
      pin: null,
    });
  return h(
    'section',
    { class: 'mx-detail', id: 'pp-matrix-detail', 'aria-live': 'polite' },
    h('h4', {}, `${subject.label} · ${picked.where}`),
    h('p', { class: 'mx-head' }, head),
    h(
      'ul',
      {},
      lines.map(l => h('li', {}, l)),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'btn',
        id: 'pp-matrix-see',
        title: "Ferme la grille et montre le faux Grist tel que ce type d'utilisateur le voit.",
        on: { click: seeAs },
      },
      icon('eye', { size: 14 }),
      'Voir comme ce type',
    ),
  );
}

// Le décompte sous le titre : « 4 types d'utilisateurs · 2 personnes · 3 tables · 1 page ».
function countsLine(matrix) {
  const people = matrix.subjects.filter(s => s.group === 'person').length;
  const types = matrix.subjects.length - people;
  const parts = [
    types ? `${types} type${types > 1 ? 's' : ''} d'utilisateurs` : null,
    people ? plural(people, 'personne', 'personnes') : null,
    plural(matrix.tables.length, 'table', 'tables'),
    plural(matrix.pages.length, 'page', 'pages'),
  ];
  return parts.filter(Boolean).join(' · ');
}

// « Avec les personnes » : la grille passe des types aux premières personnes de la table des personnes.
function peopleOption(store, matrix) {
  const people = store.people();
  if (!people || !people.rows.length) return null;
  const more = matrix.peopleShown && matrix.peopleTotal > matrix.peopleShown;
  return h(
    'label',
    { class: 'mx-opt' },
    h('input', {
      type: 'checkbox',
      id: 'pp-matrix-people',
      checked: store.state.matrixPeople,
      on: { change: e => store.set({ matrixPeople: e.target.checked, matrixCell: null }) },
    }),
    h('span', {}, 'Avec les personnes'),
    more ? h('small', { class: 'soft' }, `les ${matrix.peopleShown} premières sur ${matrix.peopleTotal}`) : null,
  );
}

// Quand un accès dépend des lignes et qu'elles ne sont pas lues : la grille dit « selon les lignes » et propose de les compter.
function rowsNote(store, matrix) {
  const dependsOnRows = matrix.tables.some(t => t.cells.some(c => c.sub === 'selon les lignes'));
  if (!dependsOnRows || matrix.rowsCounted) return null;
  const count = h(
    'button',
    { type: 'button', class: 'lk', id: 'pp-matrix-count', disabled: store.state.loading, on: { click: () => store.countRows() } },
    store.state.loading ? 'Lecture…' : 'Compter les lignes',
  );
  return h('p', { class: 'fnote muted', id: 'pp-matrix-rows' }, 'Un accès dépend des lignes. ', count);
}

// Une table plus longue que ce que le widget lit : ses lignes sont comptées sur les premières seulement (les accès « selon les lignes » aussi).
function partialTables(state) {
  const text = partialTablesText(state.rowTotals, ROW_LIMIT);
  return text ? h('p', { class: 'fnote muted', id: 'pp-matrix-partial' }, text) : null;
}

// `matrix` : store.matrix() ; `storageTable` : la table technique de Permissions+ (marquée).
export function renderMatrixPanel(store, { matrix, storageTable }) {
  return h(
    'section',
    { class: 'spanel matrixp', id: 'pp-matrix', 'aria-label': 'Qui voit quoi' },
    h(
      'div',
      { class: 'uph' },
      h(
        'h3',
        { title: "Ce que chaque type d'utilisateur obtient de chaque table, avec les règles du document et le brouillon" },
        'Qui voit quoi',
      ),
      columnsMenu(store, matrix),
      exportMenu(store, {
        id: 'pp-matrix',
        words: EXPORT_WORDS,
        textOf: format => (format === 'md' ? matrixMarkdown(matrix, { date: today() }) : toTsv(matrixRows(matrix))),
      }),
      h(
        'button',
        { type: 'button', class: 'lk', id: 'pp-matrix-close', on: { click: () => store.set({ matrixOpen: false, matrixCell: null }) } },
        WORDS.close,
      ),
    ),
    h('p', { class: 'imp-sub' }, `${countsLine(matrix)}${store.isDirty() ? ' · avec le brouillon' : ''}`),
    matrix.failed ? h('p', { class: 'fnote warn', role: 'alert' }, `La grille n'a pas pu être calculée (${matrix.failed}).`) : null,
    peopleOption(store, matrix),
    h(
      'div',
      {
        class: 'mx-wrap',
        role: 'region',
        'aria-label': "Grille : une ligne par table et par page, une colonne par type d'utilisateur",
        tabindex: 0,
      },
      matrixTable(store, matrix, storageTable),
    ),
    rowsNote(store, matrix),
    partialTables(store.state),
    detail(store, matrix),
  );
}
