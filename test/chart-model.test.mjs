// Ce qu'un graphique dessine : premier champ en abscisse, séries suivantes, champs cachés retirés, tri des courbes et des secteurs, cases cachées ignorées.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chartModel } from '../js/app/views/chart-model.js';

const column = (colId, type = 'Text') => ({ colId, label: colId, type, widgetOptions: '' });
const table = { tableId: 'T', columns: [column('Nom'), column('Budget', 'Numeric'), column('Cout', 'Numeric')] };
const rows = [
  { id: 1, Nom: 'Refonte', Budget: 12000, Cout: 10 },
  { id: 2, Nom: 'Audit', Budget: 4300, Cout: 20 },
  { id: 3, Nom: 'Budget 2027', Budget: 25000, Cout: 30 },
];
const widget = (type, ids = ['Nom', 'Budget'], options = {}) => ({
  chart: { type, options },
  fieldDefs: ids.map((colId, i) => ({ id: i + 1, colId, options: {} })),
  layoutSpec: null,
});
const view = (extra = {}) => ({
  hiddenColumns: [],
  table: { update: 'allow' },
  rowAccess: {},
  censored: {},
  readOnlyCells: {},
  colState: {},
  removedRows: [],
  ...extra,
});
const input = { rows, loaded: true, text: (c, r) => String(r[c.colId]) };

test('barres : le premier champ donne les catégories (dans l’ordre des lignes), les autres les séries', () => {
  const m = chartModel(widget('bar', ['Nom', 'Budget', 'Cout']), table, view(), input);
  assert.deepEqual(m.categories, ['Refonte', 'Audit', 'Budget 2027']);
  assert.deepEqual(
    m.series.map(s => [s.label, s.ys]),
    [
      ['Budget', [12000, 4300, 25000]],
      ['Cout', [10, 20, 30]],
    ],
  );
  assert.equal(m.yTitle, '', 'deux séries : pas de titre d’ordonnée');
  assert.equal(chartModel(widget('bar'), table, view(), input).yTitle, 'Budget');
  assert.equal(m.xTitle, 'Nom');
});

test('courbes et aires sont rangées par abscisse croissante, pas les barres', () => {
  const line = chartModel(widget('line'), table, view(), input);
  assert.deepEqual(line.categories, ['Audit', 'Budget 2027', 'Refonte']);
  assert.deepEqual(line.series[0].ys, [4300, 25000, 12000]);
});

test('un champ dont la colonne est cachée disparaît : le suivant devient l’abscisse', () => {
  const m = chartModel(widget('bar', ['Nom', 'Budget', 'Cout']), table, view({ hiddenColumns: ['Nom'] }), input);
  assert.deepEqual(m.closed, ['Nom']);
  assert.deepEqual(m.categories, ['12000', '4300', '25000']);
  assert.deepEqual(
    m.series.map(s => s.label),
    ['Cout'],
  );
});

test('une case cachée ne compte pas, une ligne cachée est absente', () => {
  const m = chartModel(widget('bar'), table, view({ censored: { 1: ['Budget'] }, removedRows: [3] }), input);
  assert.deepEqual(m.categories, ['Refonte', 'Audit']);
  assert.deepEqual(m.series[0].ys, [null, 4300]);
});

test('secteurs : étiquettes triées par ordre alphabétique, valeurs positives seulement ; l’anneau garde un trou', () => {
  const pie = chartModel(widget('pie'), table, view(), input);
  assert.deepEqual(
    pie.slices.map(s => s.label),
    ['Audit', 'Budget 2027', 'Refonte'],
  );
  assert.equal(pie.hole, 0);
  const donut = chartModel(widget('donut', ['Nom', 'Budget'], { donutHoleSize: 0.5, showTotal: true }), table, view(), input);
  assert.equal(donut.hole, 0.5);
  assert.equal(donut.total, 41300);
});

test('sans lignes lues le cadre est vide ; des nombres en abscisse donnent un axe continu aux courbes', () => {
  assert.equal(chartModel(widget('bar'), table, view(), { ...input, loaded: false }).empty, true);
  const xy = chartModel(widget('line', ['Cout', 'Budget']), table, view(), input);
  assert.deepEqual(xy.xs, [10, 20, 30]);
  assert.equal(xy.categories, null);
});

test('« plusieurs séries » : une série par valeur du deuxième champ', () => {
  const data = [
    { id: 1, Nom: 'a', Groupe: 'x', Budget: 1 },
    { id: 2, Nom: 'a', Groupe: 'y', Budget: 2 },
    { id: 3, Nom: 'b', Groupe: 'x', Budget: 3 },
  ];
  const t = { tableId: 'T', columns: [column('Nom'), column('Groupe'), column('Budget', 'Numeric')] };
  const m = chartModel(widget('bar', ['Nom', 'Groupe', 'Budget'], { multiseries: true }), t, view(), {
    rows: data,
    loaded: true,
    text: (c, r) => String(r[c.colId]),
  });
  assert.deepEqual(
    m.series.map(s => [s.label, s.ys]),
    [
      ['x', [1, null, 3]],
      ['y', [null, 2, null]],
    ],
  );
});
