// Rattacher des personnes à un groupe depuis le groupe (js/app/actions/people-setup.js, js/acl/words/wording.js) : les actions écrites pour chaque façon de ranger les groupes
// (liste de choix multiple ou simple, références multiples ou simples), sans interface. Le geste complet dans un vrai Grist est dans test/reel/membres.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isSingleGroup, setMembersActions } from '../js/app/actions/people-setup.js';
import { membersSummary } from '../js/acl/words/wording.js';

// Des personnes numérotées de 1 à N, dont la colonne des groupes vaut `cells` (chaque essai dit qui est dans quoi).
const peopleOf = (type, cells) => ({
  tableId: 'Personnes',
  groupsColId: 'Groupes',
  column: { colId: 'Groupes', type },
  rows: cells.map((cell, i) => ({ id: i + 1, values: { Email: `p${i + 1}@exemple.fr`, Groupes: cell } })),
});
const apply = (people, value, ids) => setMembersActions(people, people.column, value, ids);
const update = (ids, cells) => [['BulkUpdateRecord', 'Personnes', ids, { Groupes: cells }]];

test("liste de choix multiple : le groupe s'ajoute aux autres et se retire seul", () => {
  const people = peopleOf('ChoiceList', [null, ['L', 'RH'], ['L', 'RH', 'Stagiaires']]);
  // Ana et Bob entrent dans « Stagiaires » (Cléo y est déjà) : une seule action, les lignes qui ne bougent pas n'y sont pas.
  assert.deepEqual(
    apply(people, 'Stagiaires', [1, 2, 3]),
    update(
      [1, 2],
      [
        ['L', 'Stagiaires'],
        ['L', 'RH', 'Stagiaires'],
      ],
    ),
  );
  // Cléo sort de « RH » et garde « Stagiaires » ; Bob reste dans « RH ».
  assert.deepEqual(apply(people, 'RH', [2]), update([3], [['L', 'Stagiaires']]));
  // Tout décocher vide le groupe sans toucher aux autres.
  assert.deepEqual(apply(people, 'RH', []), update([2, 3], [['L'], ['L', 'Stagiaires']]));
});

test("liste de choix simple : une personne cochée quitte son autre groupe, une personne décochée n'en a plus", () => {
  const people = peopleOf('Choice', ['', 'RH', 'Stagiaires']);
  assert.equal(isSingleGroup(people.column), true);
  // Ana entre, Cléo quitte « Stagiaires » pour « RH » ; Bob y est déjà : sa ligne ne bouge pas.
  assert.deepEqual(apply(people, 'RH', [1, 2, 3]), update([1, 3], ['RH', 'RH']));
  assert.deepEqual(apply(people, 'RH', []), update([2], ['']));
});

test('références multiples : des numéros de ligne, comparés comme du texte', () => {
  const people = peopleOf('RefList:Groupes', [null, ['L', 7], ['L', 7, 9]]);
  assert.equal(isSingleGroup(people.column), false);
  // La valeur du groupe peut arriver en texte : elle est rendue en nombre dans la cellule.
  assert.deepEqual(
    apply(people, '9', [1, 2, 3]),
    update(
      [1, 2],
      [
        ['L', 9],
        ['L', 7, 9],
      ],
    ),
  );
  assert.deepEqual(apply(people, 7, [3]), update([2], [['L']]));
});

test("référence simple : le numéro du groupe, 0 quand la personne n'en a plus", () => {
  const people = peopleOf('Ref:Groupes', [0, 7, 9]);
  assert.equal(isSingleGroup(people.column), true);
  assert.deepEqual(apply(people, 7, [1, 2, 3]), update([1, 3], [7, 7]));
  assert.deepEqual(apply(people, 7, []), update([2], [0]));
});

test('rien à changer : aucune action ; une cellule vide ou nulle vaut « aucun groupe »', () => {
  const people = peopleOf('ChoiceList', [null, '', ['L']]);
  assert.deepEqual(apply(people, 'RH', []), []);
  assert.deepEqual(apply(peopleOf('ChoiceList', [['L', 'RH']]), 'RH', [1]), []);
  assert.deepEqual(
    apply(people, 'RH', [1, 2, 3]),
    update(
      [1, 2, 3],
      [
        ['L', 'RH'],
        ['L', 'RH'],
        ['L', 'RH'],
      ],
    ),
  );
});

test('le décompte dit ce qui est ajouté et ce qui est retiré, sans mot en trop', () => {
  assert.equal(membersSummary(2, 0), '2 personnes ajoutées');
  assert.equal(membersSummary(0, 1), '1 personne retirée');
  assert.equal(membersSummary(1, 3), '1 personne ajoutée, 3 personnes retirées');
});
