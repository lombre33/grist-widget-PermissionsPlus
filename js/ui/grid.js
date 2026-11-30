// Le tableau, à la façon de Grist : une colonne de numéros, des en-têtes, des lignes. Les icônes ne sont pas dans le tableau : elles
// apparaissent au survol d'un en-tête ou d'un numéro de ligne (float.js), et un clic sur une case propose de viser toutes les lignes qui lui
// ressemblent. Ce qui est caché n'est pas dessiné : il est rappelé sous la table (strip.js), d'où on le rétablit.
import { h } from '../../kit/js/dom.js';
import { alignOf, cellView } from './cell.js';
import { cellTarget, focusable, keyOf } from './float.js';
import { icon } from './icons.js';

const ROWS_SHOWN = 15;

function chips(list) { return h('span', { class: 'chips' }, list.map(c => h('span', { class: 'cellchip' }, c))); }

function cellContent(view) {
  if (view.kind === 'bool') return h('span', { class: `box ${view.checked ? 'checked' : ''}`, role: 'img', 'aria-label': view.checked ? 'coché' : 'décoché' });
  if (view.kind === 'chips') return chips(view.chips);
  return view.text;
}

function headCell(table, col, locked) {
  return h('th', focusable({ class: 'col', dataset: { col: col.colId }, title: `${col.label} (${col.type.replace(/:.*/, '')})` }, keyOf.column(table.tableId, col.colId), `Régler la colonne ${col.label}`),
    col.label, locked ? icon('lock', { size: 12 }) : null);
}

// Les petits repères d'une ligne : modification ou suppression interdites (sauf si toute la table l'est déjà).
function marks(view, access) {
  const out = [];
  if (access.update === 'deny' && view.table.update !== 'deny') out.push(h('span', { class: 'mk', title: 'Modification interdite' }, icon('pencil', { slash: true, size: 11 })));
  if (access.delete === 'deny' && view.table.delete !== 'deny') out.push(h('span', { class: 'mk', title: 'Suppression interdite' }, icon('trash', { slash: true, size: 11 })));
  return out;
}

function bodyRow(store, table, view, cols, row, index) {
  const access = view.rowAccess[row.id] || {};
  const sel = store.state.cell;
  const readOnlyRow = view.table.update === 'deny' || access.update === 'deny';
  return h('tr', { class: 'row', dataset: { row: row.id } },
    h('td', focusable({ class: 'rn' }, keyOf.row(table.tableId, row.id), `Régler la ligne ${index + 1}`), String(index + 1), marks(view, access)),
    cols.map((c, at) => {
      const censored = (view.censored[row.id] || []).includes(c.colId);
      const selected = sel && sel.tableId === table.tableId && sel.colId === c.colId && sel.rowId === row.id;
      const locked = readOnlyRow || (view.colState[c.colId] && view.colState[c.colId].update === 'deny');
      return h('td', {
        class: ['cell', `al-${alignOf(c.type)}`, censored ? 'censored' : '', selected ? 'is-selected' : '', locked ? 'ro' : ''].filter(Boolean).join(' '),
        dataset: { cc: `${table.tableId}|${c.colId}`, cell: `${table.tableId}|${c.colId}|${row.id}`, ...(selected ? { fk: keyOf.cell(sel) } : {}) },
        tabindex: index === 0 && at === 0 ? 0 : -1, // une seule case dans l'ordre de tabulation ; les flèches font le reste (grid-keys.js)
        title: 'Cliquez (ou Entrée) pour viser les lignes comme celle-ci',
        on: { click: () => store.selectCell(cellTarget(table, c, row)) },
      }, censored ? h('em', {}, 'masqué') : cellContent(cellView(c, row)));
    }));
}

// La ligne « Nouvelle ligne » (sauf quand ce type d'utilisateur ne peut pas créer) après les lignes visibles.
function gridBody(store, table, view, cols, rows) {
  const shown = rows.filter(r => !view.removedRows.includes(r.id)).slice(0, ROWS_SHOWN);
  const blank = view.table.create === 'deny' ? null : h('tr', { class: 'row newrow' }, h('td', { class: 'rn' }, '+'), h('td', { colspan: cols.length }, 'Nouvelle ligne'));
  return [...shown.map((r, i) => bodyRow(store, table, view, cols, r, i)), blank];
}

// Une ligne qui dit pourquoi il n'y a pas de données à montrer.
const placeholderRow = (cols, note) => h('tr', {}, h('td', { class: 'rn' }), h('td', { colspan: cols.length, class: 'soft' }, note));

// Combien de lignes on montre sur combien ; rien quand tout est montré. Les lignes cachées sont dites une fois, par la bande rouge sous la table (strip.js).
function rowsInfo(total) {
  if (total <= ROWS_SHOWN) return null;
  return h('p', { class: 'more' }, `${total} ligne${total > 1 ? 's' : ''} (${ROWS_SHOWN} affichées).`);
}

// `columns` : les colonnes de la vue (toutes ou celles d'un widget) ; `showData` : avec les lignes, ou seulement les en-têtes.
export function renderGrid(store, sim, table, view, { columns, showData }) {
  const cols = columns.filter(c => !view.hiddenColumns.includes(c.colId));
  if (!cols.length) return h('p', { class: 'hint' }, 'Toutes les colonnes de cette vue sont cachées pour ce type d\'utilisateur.');
  const head = h('tr', {}, h('th', { class: 'rn' }), cols.map(c => headCell(table, c, view.table.update !== 'deny' && view.colState[c.colId] && view.colState[c.colId].update === 'deny')));
  const loaded = store.state.rows.has(table.tableId);
  const rows = showData ? store.rowsOf(table.tableId) : [];
  const body = showData && loaded ? gridBody(store, table, view, cols, rows) : [placeholderRow(cols, showData ? 'Chargement des lignes…' : 'Cochez « Données » pour voir et régler les lignes.')];
  const info = showData && loaded ? rowsInfo(rows.length) : null;
  return [h('div', { class: 'gridwrap' }, h('table', { class: 'grid' }, h('thead', {}, head), h('tbody', {}, body))), info];
}
