// L'aperçu au centre : le document tel que la personne simulée le voit. Les tables d'abord ; avec la case
// « colonnes », leurs colonnes ; avec la case « données », leurs lignes. Ce qui est caché reste visible en
// fantôme (barré), pour pouvoir le rétablir d'un clic ; la case « fantômes » le retire pour voir ce que la
// personne voit vraiment.
import { h } from '../../kit/js/dom.js';
import { decodeCell } from '../acl/formula-eval.js';
import { askChoice } from './choice-form.js';
import { renderPages } from './pages-view.js';

const ROWS_SHOWN = 15;

function cellText(value) {
  const v = decodeCell(value);
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function tableState(view) {
  if (view.hidden) return { text: 'Masquée', cls: 'bad' };
  if (view.table.update === 'deny' && view.table.create === 'deny') return { text: 'Lecture seule', cls: 'warn' };
  if (view.table.read === 'mixed' || view.table.read === 'mixedColumns') return { text: 'Partiellement visible', cls: 'warn' };
  return { text: 'Visible', cls: 'good' };
}

function columnClass(view, colId) {
  const access = view.colState[colId];
  if (access.read === 'deny') return 'is-hidden';
  if (access.update === 'deny' && view.table.update !== 'deny') return 'is-readonly';
  return '';
}

function columnButtons(store, table, view, showGhost) {
  const buttons = table.columns.filter(c => showGhost || !view.hiddenColumns.includes(c.colId)).map(c => h('button', {
    type: 'button', class: `colbtn ${columnClass(view, c.colId)}`, title: `Agir sur la colonne ${c.label}`,
    on: { click: () => askChoice(store, { scope: 'column', tableId: table.tableId, colId: c.colId }) },
  }, c.label, h('small', {}, c.type.replace(/:.*/, ''))));
  return h('div', { class: 'cols' }, buttons);
}

function dataGrid(store, table, view, showGhost) {
  const { state } = store;
  const rows = store.rowsOf(table.tableId);
  const cols = table.columns.filter(c => showGhost || !view.hiddenColumns.includes(c.colId));
  const removed = new Set(view.removedRows);
  const shown = rows.filter(r => showGhost || !removed.has(r.id)).slice(0, ROWS_SHOWN);
  const head = h('tr', {}, ...cols.map(c => h('th', { class: view.hiddenColumns.includes(c.colId) ? 'is-hidden' : '' },
    h('button', { type: 'button', on: { click: () => askChoice(store, { scope: 'column', tableId: table.tableId, colId: c.colId }) } }, c.label))));
  const body = shown.map(r => h('tr', { class: removed.has(r.id) ? 'is-removed' : '' }, ...cols.map(c => {
    const hiddenCol = view.hiddenColumns.includes(c.colId);
    const censored = (view.censored[r.id] || []).includes(c.colId);
    const text = censored ? 'masqué' : cellText(r[c.colId]);
    return h('td', {
      class: `cell ${hiddenCol ? 'is-hidden' : ''} ${censored ? 'censored' : ''}`, title: 'Masquer des lignes comme celle-ci',
      on: { click: () => askChoice(store, { scope: 'rows', tableId: table.tableId, cell: { colId: c.colId, value: decodeCell(r[c.colId]) } }) },
    }, text);
  })));
  const hiddenCount = view.removedRows.length;
  const info = rows.length > ROWS_SHOWN || hiddenCount
    ? h('p', { class: 'more' }, `${rows.length} ligne${rows.length > 1 ? 's' : ''}${hiddenCount ? `, dont ${hiddenCount} masquée${hiddenCount > 1 ? 's' : ''} pour cette personne` : ''}${rows.length > ROWS_SHOWN ? ` (${ROWS_SHOWN} affichées)` : ''}.`)
    : null;
  void state;
  return [h('div', { class: 'gridwrap' }, h('table', { class: 'data' }, h('thead', {}, head), h('tbody', {}, body))), info];
}

function pagesLine(table) {
  if (!table.pages.length) return null;
  return h('div', { class: 'pages' }, `Affichée dans : ${table.pages.join(', ')}`);
}

function tableCard(store, table, view, detail, showGhost) {
  const st = tableState(view);
  const head = h('div', { class: 'card-head' },
    h('h3', {}, table.tableId),
    h('span', { class: `chip ${st.cls}` }, st.text),
    h('button', { type: 'button', class: 'btn link', on: { click: () => askChoice(store, { scope: 'table', tableId: table.tableId }) }, 'aria-label': `Agir sur la table ${table.tableId}` }, 'Masquer…'));
  const body = [pagesLine(table)];
  if (detail !== 'tables' && !view.hidden) body.push(columnButtons(store, table, view, showGhost));
  if (detail === 'data' && !view.hidden) body.push(...dataGrid(store, table, view, showGhost));
  return h('section', { class: `card ${view.hidden ? 'is-hidden' : ''}`, dataset: { table: table.tableId } }, head, ...body);
}

export function renderPreview(store, sim) {
  const { state } = store;
  if (state.detail === 'pages') return renderPages(store, sim);
  const showGhost = state.ghost;
  const user = store.userOf();
  const tables = [...state.schema.tables.values()].filter(t => !t.summary);
  const summaries = [...state.schema.tables.values()].filter(t => t.summary);
  const visible = list => list.filter(t => showGhost || !sim.tables.get(t.tableId).hidden);
  const wide = state.detail === 'data';
  const cards = visible(tables).map(t => tableCard(store, t, sim.tables.get(t.tableId), state.detail, showGhost));
  const sumCards = visible(summaries).map(t => tableCard(store, t, sim.tables.get(t.tableId), state.detail === 'data' ? 'columns' : state.detail, showGhost));
  const out = [h('div', { class: `cards ${wide ? 'wide' : ''}`, id: 'pp-cards' }, cards)];
  if (sumCards.length) out.push(h('h4', {}, 'Tables de synthèse'), h('div', { class: 'cards' }, sumCards));
  void user;
  return out;
}
