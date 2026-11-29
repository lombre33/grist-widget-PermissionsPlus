// Le tableau, à la façon de Grist : une colonne de numéros, des en-têtes, des lignes. Chaque en-tête a ses icônes, chaque ligne aussi (au
// survol) ; un clic sur une cellule propose de viser toutes les lignes qui lui ressemblent. Ce qui est caché reste visible en fantôme.
import { h } from '../../kit/js/dom.js';
import { decodeCell } from '../acl/formula-eval.js';
import { alignOf, cellView } from './cell.js';
import { effectGroup } from './tools.js';

const ROWS_SHOWN = 15;

function chips(list) { return h('span', { class: 'chips' }, list.map(c => h('span', { class: 'cellchip' }, c))); }

function cellContent(view) {
  if (view.kind === 'bool') return h('span', { class: `box ${view.checked ? 'checked' : ''}`, role: 'img', 'aria-label': view.checked ? 'coché' : 'décoché' });
  if (view.kind === 'chips') return chips(view.chips);
  return view.text;
}

function headCell(store, sim, table, col, hidden) {
  return h('th', { class: `col ${hidden ? 'is-hidden' : ''}`, dataset: { col: col.colId }, title: `${col.label} (${col.type.replace(/:.*/, '')})` },
    h('div', { class: 'colhead' }, h('span', { class: 'colname' }, col.label),
      effectGroup(store, sim, 'column', { tableId: table.tableId, colId: col.colId }, { label: `Droits sur la colonne ${col.label}`, what: `La colonne « ${col.label} »` })));
}

function rowTools(store, sim, table, row) {
  const target = { tableId: table.tableId, rowId: row.id, condition: `$id == ${row.id}`, conditionText: `la ligne n° ${row.id}` };
  return effectGroup(store, sim, 'rows', target, { label: `Droits sur la ligne ${row.id}`, what: `La ligne n° ${row.id}` });
}

function bodyRow(store, sim, table, view, cols, row, index) {
  const removed = view.removedRows.includes(row.id);
  const access = view.rowAccess[row.id] || {};
  const cls = ['row', removed ? 'is-removed' : '', access.update === 'deny' ? 'is-locked' : ''].filter(Boolean).join(' ');
  const sel = store.state.cell;
  return h('tr', { class: cls, dataset: { row: row.id } },
    h('td', { class: 'rn' }, h('span', { class: 'num' }, String(index + 1)), rowTools(store, sim, table, row)),
    cols.map(c => {
      const hiddenCol = view.hiddenColumns.includes(c.colId);
      const censored = (view.censored[row.id] || []).includes(c.colId);
      const selected = sel && sel.tableId === table.tableId && sel.colId === c.colId && sel.rowId === row.id;
      const locked = view.colState[c.colId] && view.colState[c.colId].update === 'deny';
      return h('td', {
        class: ['cell', `al-${alignOf(c.type)}`, hiddenCol ? 'is-hidden' : '', censored ? 'censored' : '', selected ? 'is-selected' : '', locked ? 'is-locked' : ''].filter(Boolean).join(' '),
        title: 'Cliquez pour viser les lignes comme celle-ci',
        on: { click: () => store.selectCell({ tableId: table.tableId, colId: c.colId, rowId: row.id, value: decodeCell(row[c.colId]) }) },
      }, censored ? h('em', {}, 'masqué') : cellContent(cellView(c, row)));
    }));
}

// `columns` : les colonnes de la vue (toutes ou celles d'un widget) ; `showData` : avec les lignes, ou seulement les en-têtes.
export function renderGrid(store, sim, table, view, { columns, showData }) {
  const ghost = store.state.ghost;
  const cols = columns.filter(c => ghost || !view.hiddenColumns.includes(c.colId));
  const head = h('tr', {}, h('th', { class: 'rn' }), cols.map(c => headCell(store, sim, table, c, view.hiddenColumns.includes(c.colId))));
  const rows = showData ? store.rowsOf(table.tableId) : [];
  const shown = rows.filter(r => ghost || !view.removedRows.includes(r.id)).slice(0, ROWS_SHOWN);
  const blank = h('tr', { class: `row newrow ${view.table.create === 'deny' ? 'is-locked' : ''}` },
    h('td', { class: 'rn' }, '*'), cols.map(() => h('td', { class: 'cell' })));
  const body = [...shown.map((r, i) => bodyRow(store, sim, table, view, cols, r, i)), blank];
  const hiddenCount = view.removedRows.length;
  const info = showData && (rows.length > ROWS_SHOWN || hiddenCount)
    ? h('p', { class: 'more' }, `${rows.length} ligne${rows.length > 1 ? 's' : ''}${hiddenCount ? `, dont ${hiddenCount} masquée${hiddenCount > 1 ? 's' : ''} pour cette personne` : ''}${rows.length > ROWS_SHOWN ? ` (${ROWS_SHOWN} affichées)` : ''}.` ) : null;
  return [h('div', { class: 'gridwrap' }, h('table', { class: 'grid' }, h('thead', {}, head), h('tbody', {}, body))), info];
}
