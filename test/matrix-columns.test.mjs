// Les colonnes de « Qui voit quoi » : cocher, ranger, tout remettre, et ce que le widget en garde dans l'onglet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MATRIX_PEOPLE, arrangeColumns, movedBy, movedNear, toggledOff } from '../js/app/state/matrix-columns.js';
import { createImpact } from '../js/app/state/store-impact.js';

const subject = (id, group = 'type') => ({ id, label: id, group });
const LIST = [
  subject('owner'),
  subject('editors'),
  subject('viewers'),
  subject('group:RH'),
  subject('person:1', 'person'),
  subject('person:2', 'person'),
];
const ids = list => list.map(c => c.id);

test("les colonnes par défaut : les types d'utilisateurs dans l'ordre d'origine, toutes cochées, sans les personnes", () => {
  const { columns, peopleTotal, peopleShown } = arrangeColumns(LIST);
  assert.deepEqual(ids(columns), ['owner', 'editors', 'viewers', 'group:RH']);
  assert.ok(columns.every(c => c.on));
  assert.deepEqual([peopleTotal, peopleShown], [2, 0]);
});

test('les personnes : les premières seulement, après les types', () => {
  const many = [subject('owner'), ...Array.from({ length: MATRIX_PEOPLE + 5 }, (_, i) => subject(`person:${i}`, 'person'))];
  const { columns, peopleTotal, peopleShown } = arrangeColumns(many, { withPeople: true });
  assert.equal(columns.length, 1 + MATRIX_PEOPLE);
  assert.deepEqual([peopleTotal, peopleShown], [MATRIX_PEOPLE + 5, MATRIX_PEOPLE]);
  assert.equal(columns[0].id, 'owner');
});

test("l'ordre rangé passe devant ; une colonne jamais rangée (un groupe ajouté depuis) se place après, dans l'ordre d'origine", () => {
  const order = ['viewers', 'owner'];
  assert.deepEqual(ids(arrangeColumns(LIST, { order }).columns), ['viewers', 'owner', 'editors', 'group:RH']);
  assert.deepEqual(
    ids(arrangeColumns(LIST, { order: ['person:2', 'owner', 'ancien-groupe'], withPeople: true }).columns),
    ['person:2', 'owner', 'editors', 'viewers', 'group:RH', 'person:1'],
    "une personne rangée avant les types y reste ; un identifiant qui n'existe plus est ignoré",
  );
});

test('les colonnes décochées restent dans la liste (pour être recochées) avec on: false', () => {
  const { columns } = arrangeColumns(LIST, { off: ['editors', 'inconnu'] });
  assert.deepEqual(
    columns.map(c => [c.id, c.on]),
    [
      ['owner', true],
      ['editors', false],
      ['viewers', true],
      ['group:RH', true],
    ],
  );
});

test('déplacer une colonne : de quelques places, ou à côté d’une autre ; rien ne bouge au bout de la liste', () => {
  const base = ['a', 'b', 'c', 'd'];
  assert.deepEqual(movedBy(base, 'c', -1), ['a', 'c', 'b', 'd']);
  assert.deepEqual(movedBy(base, 'a', 1), ['b', 'a', 'c', 'd']);
  assert.deepEqual(movedBy(base, 'a', -1), base, 'déjà la première');
  assert.deepEqual(movedBy(base, 'd', 1), base, 'déjà la dernière');
  assert.deepEqual(movedBy(base, 'zz', 1), base, 'colonne inconnue');
  assert.deepEqual(movedNear(base, 'd', 'b'), ['a', 'd', 'b', 'c'], 'avant « b »');
  assert.deepEqual(movedNear(base, 'a', 'c', true), ['b', 'c', 'a', 'd'], 'après « c »');
  assert.deepEqual(movedNear(base, 'a', 'a'), base, 'sur soi-même');
  assert.deepEqual(movedNear(base, 'a', 'zz'), base, 'cible inconnue');
});

test('décocher : la dernière colonne cochée reste ; recocher est toujours permis', () => {
  const off = ['owner', 'editors', 'viewers'];
  const columns = arrangeColumns(LIST, { off }).columns; // seule « RH » est cochée
  assert.deepEqual(toggledOff(off, columns, 'group:RH', false), off, 'la dernière reste cochée');
  assert.deepEqual(toggledOff(off, columns, 'owner', true), ['editors', 'viewers'], 'recocher est toujours permis');
  const all = arrangeColumns(LIST).columns;
  assert.deepEqual(toggledOff([], all, 'owner', false), ['owner'], 'il en reste d’autres : on peut décocher');
});

test('le store : cocher, déplacer et tout remettre changent ce que la grille montre, et redessinent', () => {
  let drawn = 0;
  const state = {
    matrixOrder: [],
    matrixOff: [],
    matrixPeople: false,
    matrixCell: { subject: 'viewers', key: 't|A', where: 'table « A »' },
    publicAccess: 'none',
    groupRole: 'editors',
  };
  const store = createImpact({
    state,
    people: () => null,
    userOf: () => ({}),
    effectiveModel: () => null,
    rowsOf: () => [],
    loadAllRows: async () => {},
    emit: () => drawn++,
  });
  store.moveMatrixColumn('viewers', { by: -2 });
  assert.deepEqual(state.matrixOrder, ['viewers', 'owner', 'editors']);
  store.moveMatrixColumn('owner', { near: 'editors', after: true });
  assert.deepEqual(state.matrixOrder, ['viewers', 'editors', 'owner']);
  store.setMatrixColumn('viewers', false);
  assert.deepEqual(state.matrixOff, ['viewers']);
  assert.equal(state.matrixCell, null, 'la case touchée dans une colonne qui disparaît est lâchée');
  store.setMatrixColumn('editors', false);
  store.setMatrixColumn('owner', false);
  assert.deepEqual(state.matrixOff, ['viewers', 'editors'], 'la dernière colonne cochée ne se décoche pas');
  store.setMatrixColumn('viewers', true);
  assert.deepEqual(state.matrixOff, ['editors']);
  store.resetMatrixColumns();
  assert.deepEqual([state.matrixOrder, state.matrixOff], [[], []]);
  assert.equal(drawn, 7, 'chaque geste redessine une fois, même celui que la règle ignore');
});
