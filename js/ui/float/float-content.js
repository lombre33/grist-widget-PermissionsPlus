// Ce que la barre flottante des droits propose pour l'objet qu'elle vise : une table, une colonne, une ligne, ou « toutes les lignes où cette colonne vaut comme ici ».
// La clé de l'objet (voir keyOf dans float.js) a la forme `t|Table`, `c|Table|Col`, `r|Table|id` ou `q|Table|Col|id`.
import { h } from '../../../kit/js/dom.js';
import { cellCondition, conditionFormula } from '../../acl/formula/condition.js';
import { matchingRows } from '../../acl/simulate/rules-applied.js';
import { cellView } from '../stage/cell.js';
import { conditionButton, effectButtons, lockNote, onlySwitch } from './tools.js';

// Rend { nodes, ids? } (les boutons de la barre, et les lignes que la condition retient pour une case), ou null quand la clé ne vise plus rien.
export function floatContent(store, sim, key) {
  const [kind, tableId, a, b] = key.split('|');
  const table = store.state.schema.tables.get(tableId);
  if (!table) return null;
  if (kind === 't')
    return { nodes: [lockNote(store), ...effectButtons(store, sim, 'table', { tableId }, { what: `La table « ${tableId} »` })] };
  if (kind === 'c') {
    const target = { tableId, colId: a };
    return {
      nodes: [
        lockNote(store),
        onlySwitch(store, sim, 'column', target),
        ...effectButtons(store, sim, 'column', target, { what: `La colonne « ${a} »` }),
        store.state.onlyMode ? null : conditionButton(store, target), // « Rien sauf ça » n'a pas de condition : le bouton s'efface tant que l'interrupteur est allumé
      ],
    };
  }
  if (kind === 'r') return rowContent(store, sim, tableId, Number(a));
  return cellContent(store, sim, table, a, b);
}

function rowContent(store, sim, tableId, rowId) {
  const target = { tableId, rowId, condition: `$id == ${rowId}`, conditionText: `la ligne n° ${rowId}` };
  const opts = { what: `La ligne n° ${rowId}` };
  return { nodes: [lockNote(store), onlySwitch(store, sim, 'rows', target), ...effectButtons(store, sim, 'rows', target, opts)] };
}

// La valeur de la fiche que désigne une référence : la condition la dit avec cette valeur plutôt qu'avec le numéro de la fiche.
function shownValue(col, row) {
  if (!row || !(col.type.startsWith('Ref:') || col.type.startsWith('RefList:'))) return null;
  const shown = cellView(col, row);
  return shown.chips ? shown.chips[0] : shown.text;
}

const caption = (text, ids) =>
  h(
    'div',
    { class: 'fcap' },
    'Toutes les lignes où ',
    h('strong', {}, text),
    ids ? h('span', {}, `${ids.length} ligne${ids.length > 1 ? 's' : ''}`) : null,
  );

// La case choisie : les lignes où la colonne vaut comme dans cette case (`colId` et `rowKey` viennent de la clé).
function cellContent(store, sim, table, colId, rowKey) {
  const sel = store.state.cell;
  const col = table.columns.find(c => c.colId === colId);
  if (!sel || !col || String(sel.rowId) !== rowKey) return null;
  const people = store.people();
  const row = store.rowsOf(table.tableId).find(r => r.id === sel.rowId);
  const { cond, text } = cellCondition(col, sel.value, shownValue(col, row));
  const condition = conditionFormula(cond, people && people.attrName);
  if (!condition) return null;
  const ids = store.state.rows.has(table.tableId) ? matchingRows(condition, store.rowsOf(table.tableId), store.userOf()) : null;
  const target = { tableId: table.tableId, condition, conditionText: text };
  const opts = { fixed: 'off', what: 'Ces lignes' };
  return {
    ids,
    nodes: [
      caption(text, ids),
      lockNote(store),
      onlySwitch(store, sim, 'rows', target),
      ...effectButtons(store, sim, 'rows', target, opts),
    ],
  };
}
