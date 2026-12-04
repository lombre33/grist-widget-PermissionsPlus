// La grille « Qui voit quoi » : l'en-tête (un type d'utilisateur par colonne) puis une ligne par table, par page, et celle de la structure du document.
// Chaque case est un bouton qui dit en une pastille ce que le type obtient ; toucher une case en donne le détail (matrix-panel.js).
import { h } from '../../../kit/js/dom.js';
import { toneChip } from '../parts/basics.js';
import { DRAG_HINT, headerDrag } from './matrix-columns.js';

// Ce que dit une case, pour les lecteurs d'écran : « Éditeurs, Projets : Modifie en partie (1 colonne masquée) ».
const sayCell = (subject, where, cell) => `${subject.label}, ${where} : ${cell.label}${cell.sub ? ` (${cell.sub})` : ''}`;

function cellButton(store, { subject, where, key, tone, label, sub, target, open }) {
  const picked = store.state.matrixCell;
  const pressed = Boolean(picked) && picked.subject === subject.id && picked.key === key;
  const say = sayCell(subject, where, { label, sub });
  return h(
    'button',
    {
      type: 'button',
      class: `mx-cell${pressed ? ' is-picked' : ''}${subject.public && open ? ' is-public' : ''}`,
      'aria-pressed': String(pressed),
      'aria-label': say,
      title: say,
      dataset: { subject: subject.id, cell: `${subject.id}~${key}` }, // `cell` : main.js y retrouve le focus après chaque dessin, il doit être unique
      on: { click: () => store.set({ matrixCell: pressed ? null : { subject: subject.id, key, where, target } }) },
    },
    toneChip(tone, subject.public && open ? `${label} · public` : label),
    sub ? h('small', {}, sub) : null,
  );
}

function headRow(store, matrix) {
  return h(
    'tr',
    {},
    h('th', { scope: 'col', class: 'mx-what' }, 'Quoi'),
    matrix.subjects.map(s =>
      h(
        'th',
        {
          scope: 'col',
          class: 'mx-col',
          title: `${s.public ? `${s.label} : le document est public` : s.label}. ${DRAG_HINT}`,
          dataset: { subject: s.id },
          ...headerDrag(store, s),
        },
        s.label,
        s.public ? h('small', {}, 'lien public') : null,
      ),
    ),
  );
}

const section = (matrix, title) =>
  h('tr', { class: 'mx-sec' }, h('th', { scope: 'colgroup', colspan: String(matrix.subjects.length + 1) }, title));

// Une ligne : son en-tête, puis une case par type d'utilisateur. `cellOf(i)` dit la case du i-ème type.
function gridRow(store, matrix, { dataset, head, cellOf }) {
  const cells = matrix.subjects.map((subject, i) => h('td', {}, cellButton(store, { subject, ...cellOf(i) })));
  return h('tr', { dataset }, head, cells);
}

const rowHead = (name, note = null) => h('th', { scope: 'row', class: 'mx-what' }, name, note);

function tableRow(store, matrix, row, storageTable) {
  return gridRow(store, matrix, {
    dataset: { table: row.tableId },
    head: rowHead(row.tableId, row.tableId === storageTable ? h('small', {}, 'table technique') : null),
    cellOf: i => ({
      where: `table « ${row.tableId} »`,
      key: `t|${row.tableId}`,
      tone: row.cells[i].tone,
      label: row.cells[i].label,
      sub: row.cells[i].sub,
      target: { kind: 'table', tableId: row.tableId },
      open: !row.cells[i].hidden,
    }),
  });
}

function pageRow(store, matrix, page) {
  return gridRow(store, matrix, {
    dataset: { page: String(page.viewId) },
    head: rowHead(page.name),
    cellOf: i => {
      const { visible, because } = page.cells[i];
      return {
        where: `page « ${page.name} »`,
        key: `p|${page.viewId}`,
        tone: visible ? 'read' : 'none',
        label: visible ? 'Visible' : 'Cachée',
        sub: visible ? '' : `car « ${because} » est fermée`,
        target: { kind: 'page', viewId: page.viewId },
        open: visible,
      };
    },
  });
}

function structureRow(store, matrix) {
  return gridRow(store, matrix, {
    dataset: { structure: 'true' },
    head: rowHead('Structure du document'),
    cellOf: i => ({
      where: 'structure du document',
      key: 's',
      tone: matrix.structure[i].tone,
      label: matrix.structure[i].label,
      sub: '',
      target: null,
      open: false,
    }),
  });
}

// Le tableau : les tables, les pages (s'il y en a), puis la structure.
export function matrixTable(store, matrix, storageTable) {
  return h(
    'table',
    { class: 'mx' },
    h('thead', {}, headRow(store, matrix)),
    h(
      'tbody',
      {},
      section(matrix, 'Tables'),
      matrix.tables.map(row => tableRow(store, matrix, row, storageTable)),
      matrix.pages.length ? [section(matrix, 'Pages'), matrix.pages.map(page => pageRow(store, matrix, page))] : null,
      section(matrix, 'Structure'),
      structureRow(store, matrix),
    ),
  );
}
