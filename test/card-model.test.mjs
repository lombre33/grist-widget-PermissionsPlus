// La fiche comme Grist la range : rangées de deux sans disposition écrite, disposition du document sinon, champs cachés retirés sans trou.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardFields, cardTree, cellState, visibleCards } from '../js/app/views/card-model.js';

const column = (colId, type = 'Text', widgetOptions = '') => ({ colId, label: colId, type, widgetOptions });
const table = { columns: ['A', 'B', 'C', 'D', 'E'].map(c => column(c)) };
const widget = (ids, extra = {}) => ({
  fieldDefs: ids.map((id, i) => ({ id: 10 + i, colId: id, options: {} })),
  layoutSpec: null,
  ...extra,
});
const view = (extra = {}) => ({
  hiddenColumns: [],
  table: { update: 'allow' },
  rowAccess: {},
  censored: {},
  readOnlyCells: {},
  colState: {},
  ...extra,
});
const shape = node => (node.widget ? node.widget.column.colId : { [node.dir]: node.children.map(shape) });

test('sans disposition écrite : deux champs par rangée, le dernier seul', () => {
  const w = widget(['A', 'B', 'C', 'D', 'E']);
  const { fields } = cardFields(w, table, view());
  assert.deepEqual(shape(cardTree(w, fields)), { col: [{ row: ['A', 'B'] }, { row: ['C', 'D'] }, 'E'] });
});

test('la disposition du document est suivie : rangées, colonnes imbriquées et tailles', () => {
  const w = widget(['A', 'B', 'C'], {
    layoutSpec: {
      children: [
        {
          children: [
            { leaf: 10, size: 60 },
            { children: [{ leaf: 11 }, { leaf: 12 }], size: 40 },
          ],
        },
      ],
    },
  });
  const { fields } = cardFields(w, table, view());
  const tree = cardTree(w, fields);
  assert.deepEqual(shape(tree), { row: ['A', { col: ['B', 'C'] }] });
  assert.deepEqual(
    tree.children.map(c => c.size),
    [60, 40],
  );
});

test('un champ dont la colonne est cachée disparaît : la fiche se range sans lui, et on sait lequel manque', () => {
  const w = widget(['A', 'B', 'C', 'D']);
  const { fields, closed } = cardFields(w, table, view({ hiddenColumns: ['B'] }));
  assert.deepEqual(closed, ['B']);
  assert.deepEqual(shape(cardTree(w, fields)), { col: [{ row: ['A', 'C'] }, 'D'] });
});

test('une vue sans champs montre toutes les colonnes de la table ; plus aucun champ : pas de disposition', () => {
  const { fields } = cardFields(widget([]), table, view());
  assert.deepEqual(
    fields.map(f => f.column.colId),
    ['A', 'B', 'C', 'D', 'E'],
  );
  assert.equal(cardTree(widget([]), []), null);
});

test('les options propres au champ passent avant celles de la colonne', () => {
  const t = { columns: [column('M', 'Numeric', JSON.stringify({ numMode: 'currency', currency: 'EUR' }))] };
  const w = { fieldDefs: [{ id: 1, colId: 'M', options: { currency: 'USD' } }], layoutSpec: null };
  const opts = JSON.parse(cardFields(w, t, view()).fields[0].column.widgetOptions);
  assert.deepEqual(opts, { numMode: 'currency', currency: 'USD' });
});

test("l'état d'une case : cachée, ou en lecture seule par la table, la ligne, la colonne ou la case", () => {
  assert.deepEqual(cellState(view(), 'A', 1), { censored: false, locked: false });
  assert.equal(cellState(view({ censored: { 1: ['A'] } }), 'A', 1).censored, true);
  assert.equal(cellState(view({ table: { update: 'deny' } }), 'A', 1).locked, true);
  assert.equal(cellState(view({ rowAccess: { 1: { update: 'deny' } } }), 'A', 1).locked, true);
  assert.equal(cellState(view({ readOnlyCells: { 1: ['A'] } }), 'A', 1).locked, true);
  assert.equal(cellState(view({ colState: { A: { update: 'deny' } } }), 'A', 1).locked, true);
  assert.equal(cellState(view({ colState: { A: { update: 'deny' } } }), 'B', 1).locked, false);
});

test('les fiches montrées sont les lignes que la personne lit', () => {
  assert.deepEqual(visibleCards([{ id: 1 }, { id: 2 }, { id: 3 }], view({ removedRows: [2] })), [{ id: 1 }, { id: 3 }]);
});
