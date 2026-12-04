// La page comme Grist la dispose (js/app/pages/page-layout.js) et les phrases courtes des pastilles (js/ui/stage/strip.js).
// Les textes de disposition ci-dessous sont ceux que Grist 1.7 écrit dans `_grist_Views.layoutSpec` (mesurés en réduisant des widgets avec la souris, voir test/reel/page-fidele.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageLayout, flexSize } from '../js/app/pages/page-layout.js';
import { chipText, detailText, groupByAudience, plainSentence, shortSentence } from '../js/ui/stage/strip.js';

const widgets = ids => ids.map(id => ({ id, parentPos: id, tableId: 'T', kind: 'record' }));
const page = (ids, layout = null) => ({ widgets: widgets(ids), layout });

// Une boîte en une ligne : un numéro de widget, ou [sens, ...enfants].
const dump = node => (!node ? null : node.widget ? node.widget.id : [node.dir, ...node.children.map(dump)]);
const ids = list => list.map(w => w.id);

test('sans disposition, Grist range les widgets deux par ligne, le dernier seul s’ils sont en nombre impair', () => {
  assert.equal(pageLayout(page([])).tree, null);
  assert.deepEqual(dump(pageLayout(page([1])).tree), 1);
  assert.deepEqual(dump(pageLayout(page([1, 2])).tree), ['row', 1, 2], 'deux widgets : côte à côte');
  assert.deepEqual(dump(pageLayout(page([1, 2, 3])).tree), ['col', ['row', 1, 2], 3]);
  assert.deepEqual(
    dump(pageLayout(page([1, 2, 3, 4, 5])).tree),
    ['col', ['row', 1, 2], ['row', 3, 4], 5],
    'mesuré dans Grist : (1,2) (3,4) (5)',
  );
  assert.deepEqual(dump(pageLayout(page([1, 2, 3, 4, 5, 6])).tree), ['col', ['row', 1, 2], ['row', 3, 4], ['row', 5, 6]]);
});

test('une disposition écrite par Grist est reprise telle quelle : les rangées empilées, leurs widgets côte à côte', () => {
  const spec = { children: [{ children: [{ leaf: 10 }, { leaf: 11 }] }, { leaf: 12 }], collapsed: [{ leaf: 13 }] };
  const layout = pageLayout(page([10, 11, 12, 13], spec));
  assert.deepEqual(dump(layout.tree), ['col', ['row', 10, 11], 12]);
  assert.deepEqual(ids(layout.collapsed), [13], 'le widget réduit n’est pas dans la disposition, il est dans la barre du haut');
});

test('les widgets réduits gardent l’ordre de Grist, et une pile de deux widgets est une pile', () => {
  const spec = { children: [{ leaf: 11 }, { leaf: 12 }], collapsed: [{ leaf: 13 }, { leaf: 10 }] };
  const layout = pageLayout(page([10, 11, 12, 13], spec));
  assert.deepEqual(dump(layout.tree), ['col', 11, 12]);
  assert.deepEqual(ids(layout.collapsed), [13, 10]);
});

test('une rangée seule reste une rangée (côte à côte), et les niveaux suivants changent de sens', () => {
  assert.deepEqual(dump(pageLayout(page([1, 2], { children: [{ children: [{ leaf: 1 }, { leaf: 2 }] }] })).tree), ['row', 1, 2]);
  const deep = { children: [{ children: [{ leaf: 1 }, { children: [{ leaf: 2 }, { leaf: 3 }] }] }] };
  assert.deepEqual(dump(pageLayout(page([1, 2, 3], deep)).tree), ['row', 1, ['col', 2, 3]]);
});

test('la taille relative d’une boîte (`size`) est gardée, 100 quand elle manque', () => {
  const layout = pageLayout(page([1, 2], { children: [{ leaf: 1, size: 300 }, { leaf: 2 }] }));
  assert.deepEqual(layout.tree.children.map(flexSize), [300, 100]);
  assert.equal(flexSize({ size: 0 }), 100);
  assert.equal(flexSize({ size: 'grand' }), 100);
});

test('un widget que la disposition ne cite pas est ajouté comme le fait Grist ; un widget disparu est oublié', () => {
  const spec = { children: [{ children: [{ leaf: 1 }, { leaf: 2 }] }, { leaf: 3 }] };
  assert.deepEqual(
    dump(pageLayout(page([1, 2, 3, 4], spec)).tree),
    ['col', ['row', 1, 2], ['row', 3, 4]],
    'à côté du dernier, seul sur sa ligne',
  );
  assert.deepEqual(dump(pageLayout(page([1, 3], spec)).tree), ['col', 1, 3], 'le 2 a disparu : la rangée n’a plus qu’un widget');
  assert.deepEqual(dump(pageLayout(page([1, 2, 3, 5], { children: [{ leaf: 1 }, { children: [{ leaf: 2 }, { leaf: 3 }] }] })).tree), [
    'col',
    1,
    ['row', 2, 3],
    5,
  ]);
});

test('les widgets dont la table est cachée à la personne ne comptent ni dans la disposition ni dans la barre du haut', () => {
  const spec = { children: [{ leaf: 1 }, { leaf: 2 }, { leaf: 3 }], collapsed: [{ leaf: 4 }, { leaf: 5 }] };
  const layout = pageLayout(page([1, 2, 3, 4, 5], spec), w => w.id !== 2 && w.id !== 4);
  assert.deepEqual(dump(layout.tree), ['col', 1, 3]);
  assert.deepEqual(ids(layout.collapsed), [5]);
  assert.equal(pageLayout(page([1], spec), () => false).tree, null);
});

test('un widget cité deux fois, ou réduit et dans la disposition, ne se dessine qu’une fois (le réduit l’emporte)', () => {
  const spec = { children: [{ leaf: 1 }, { leaf: 1 }, { leaf: 2 }], collapsed: [{ leaf: 2 }] };
  const layout = pageLayout(page([1, 2], spec));
  assert.deepEqual(dump(layout.tree), 1);
  assert.deepEqual(ids(layout.collapsed), [2]);
});

test('un texte de disposition abîmé ne casse rien : la disposition par défaut s’applique', () => {
  for (const layout of ['', 'oups', 12, [], { children: 'x' }, { children: [null, 3, { leaf: 99 }] }, { collapsed: 'x' }])
    assert.deepEqual(dump(pageLayout(page([1, 2, 3], layout)).tree), ['col', ['row', 1, 2], 3], JSON.stringify(layout));
});

test('l’ordre des widgets que la disposition ne cite pas est celui de la page (place, puis numéro)', () => {
  const unsorted = {
    widgets: [
      { id: 5, parentPos: 3 },
      { id: 3, parentPos: 1 },
      { id: 4, parentPos: 1 },
    ],
    layout: null,
  };
  assert.deepEqual(dump(pageLayout(unsorted).tree), ['col', ['row', 3, 4], 5]);
});

test('une condition de ligne se dit en phrase courte, une même colonne ne se répète pas', () => {
  assert.equal(
    shortSentence('Type_projet est différent de « Projet » et Type_projet est différent de « prolongation »'),
    'Type_projet ≠ « Projet », « prolongation »',
  );
  assert.equal(shortSentence('Statut est égal à « Secret »'), 'Statut = « Secret »');
  assert.equal(shortSentence('Statut est égal à « A » et Budget est supérieur à « 5 »'), 'Statut = « A » et Budget > « 5 »');
  assert.equal(shortSentence('Statut est vide'), 'Statut est vide');
  assert.equal(shortSentence('A est égal à « x » et B est égal à « y » et B est égal à « z »'), 'A = « x » et B = « y », « z »');
});

test('la pastille d’une règle de lignes dit l’effet puis la condition courte ; les autres gardent leur phrase', () => {
  const rows = { scope: 'rows', effect: 'hide', conditionText: 'Statut est égal à « Secret »', condition: '$Statut == "Secret"' };
  assert.equal(chipText(rows), 'Cachées : Statut = « Secret »');
  assert.equal(chipText({ ...rows, effect: 'noupdate' }), 'Non modifiables : Statut = « Secret »');
  assert.equal(chipText({ scope: 'rows', effect: 'hide', rowId: 3, condition: '$id == 3' }), 'Ligne n° 3 cachée');
  assert.equal(chipText({ scope: 'column', effect: 'hide', colId: 'Salaire' }), 'Colonne Salaire cachée');
});

test('le détail de la barre « Limité » se dit avec des mots, sans symbole', () => {
  assert.equal(
    plainSentence('Type_projet est différent de « Projet » et Type_projet est différent de « prolongation »'),
    "Type_projet n'est ni « Projet » ni « prolongation »",
  );
  assert.equal(
    plainSentence('T est différent de « A » et T est différent de « B » et T est différent de « C »'),
    "T n'est ni « A » ni « B » ni « C »",
  );
  assert.equal(plainSentence('Statut est égal à « Secret »'), 'Statut est égal à « Secret »', 'une autre condition reste telle quelle');
  const rows = { scope: 'rows', effect: 'hide', conditionText: 'Statut est égal à « Secret »' };
  assert.equal(detailText(rows), 'Cachées quand Statut est égal à « Secret »');
  assert.equal(detailText({ scope: 'column', colId: 'Salaire', effect: 'hide' }), 'Colonne Salaire cachée');
});

test('le détail de la barre « Limité » range les règles sous le public qu’elles visent, dans l’ordre où elles paraissent', () => {
  const a = { colId: 'Salaire', who: 'les éditeurs du groupe « RH »' };
  const b = { colId: 'Nom', who: 'tout le monde' };
  const c = { colId: 'Statut', who: 'les éditeurs du groupe « RH »' };
  const d = { colId: 'Note' };
  assert.deepEqual(groupByAudience([a, b, c, d]), [
    { who: 'les éditeurs du groupe « RH »', items: [a, c] },
    { who: 'tout le monde', items: [b] },
    { who: '', items: [d] },
  ]);
  assert.deepEqual(groupByAudience([]), []);
});
